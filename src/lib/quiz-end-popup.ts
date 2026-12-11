import { supabase } from '@/lib/supabase'
import { normalizeUrlHref } from '@/lib/community'

export interface QuizEndPopupConfig {
  id?: string
  target_date: string
  title: string
  message: string
  link_url: string
  is_active: boolean
  updated_at?: string
}

export const POPUP_SYNC_PREFIX = '__SKILLFLOW_POPUP__:'
const LOCAL_POPUP_STORAGE_KEY = 'skillflow_quiz_end_popup_local_v1'

export function isPopupSyncMessage(message?: string | null): boolean {
  return typeof message === 'string' && message.startsWith(POPUP_SYNC_PREFIX)
}

/**
 * Deterministic IST (UTC+05:30) YYYY-MM-DD date string independent of browser locale.
 */
export function getISTDateString(date = new Date()): string {
  const istMs = date.getTime() + 330 * 60 * 1000
  return new Date(istMs).toISOString().slice(0, 10)
}

function isMissingTableError(error: any): boolean {
  if (!error) return false
  const code = String(error.code || '')
  const msg = String(error.message || '').toLowerCase()
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  )
}

function readLocalPopup(targetDates: string[]): QuizEndPopupConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_POPUP_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as QuizEndPopupConfig
    if (
      parsed &&
      targetDates.includes(parsed.target_date) &&
      parsed.is_active &&
      parsed.message?.trim()
    ) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

function writeLocalPopup(config: QuizEndPopupConfig | null) {
  try {
    if (!config) {
      localStorage.removeItem(LOCAL_POPUP_STORAGE_KEY)
    } else {
      localStorage.setItem(LOCAL_POPUP_STORAGE_KEY, JSON.stringify(config))
    }
  } catch {
    // ignore storage quota errors
  }
}

export function sanitizeOptionalUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return normalizeUrlHref(trimmed)
}

function parsePopupSyncMessage(rawMessage: string): QuizEndPopupConfig | null {
  if (!isPopupSyncMessage(rawMessage)) return null
  const withoutPrefix = rawMessage.slice(POPUP_SYNC_PREFIX.length)
  const firstColon = withoutPrefix.indexOf(':')
  const jsonPart =
    withoutPrefix.startsWith('{')
      ? withoutPrefix
      : firstColon > 0
      ? withoutPrefix.slice(firstColon + 1)
      : ''

  if (!jsonPart) return null
  try {
    const parsed = JSON.parse(jsonPart) as Partial<QuizEndPopupConfig>
    if (!parsed || typeof parsed.target_date !== 'string') return null
    return {
      target_date: parsed.target_date,
      title: String(parsed.title || 'Reminder'),
      message: String(parsed.message || ''),
      link_url: String(parsed.link_url || ''),
      is_active: Boolean(parsed.is_active),
      updated_at: parsed.updated_at ? String(parsed.updated_at) : undefined,
    }
  } catch {
    return null
  }
}

function encodePopupSyncMessage(config: QuizEndPopupConfig): string {
  return `${POPUP_SYNC_PREFIX}${config.target_date}:${JSON.stringify(config)}`
}

async function fetchPopupFromBroadcastSync(targetDates: string[]): Promise<{
  found: boolean
  config: QuizEndPopupConfig | null
  updatedAt?: string
}> {
  const { data, error } = await supabase
    .from('community_messages')
    .select('id, message, created_at')
    .like('message', `${POPUP_SYNC_PREFIX}%`)
    .order('created_at', { ascending: false })
    .limit(15)

  if (error || !Array.isArray(data)) {
    return { found: false, config: null }
  }

  for (const dateStr of targetDates) {
    for (const row of data) {
      const parsed = parsePopupSyncMessage(row.message)
      if (!parsed || parsed.target_date !== dateStr) continue
      const effectiveUpdatedAt = parsed.updated_at || row.created_at
      if (!parsed.is_active || !parsed.message.trim()) {
        return { found: true, config: null, updatedAt: effectiveUpdatedAt }
      }
      return {
        found: true,
        updatedAt: effectiveUpdatedAt,
        config: {
          ...parsed,
          id: row.id,
          updated_at: effectiveUpdatedAt,
        },
      }
    }
  }

  return { found: false, config: null }
}

async function clearBroadcastSyncMessages(targetDate: string): Promise<boolean> {
  const { error } = await supabase
    .from('community_messages')
    .delete()
    .like('message', `${POPUP_SYNC_PREFIX}${targetDate}:%`)

  return !error
}

function toTimestampMs(iso?: string): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

export async function fetchTodayQuizEndPopup(preferredDates?: string[]): Promise<{
  config: QuizEndPopupConfig | null
  usingFallback: boolean
}> {
  const todayIST = getISTDateString()
  const targetDates = Array.from(
    new Set([todayIST, ...(preferredDates || []).map(d => d?.trim()).filter(Boolean) as string[]])
  )

  const [{ data, error }, syncRes] = await Promise.all([
    supabase
      .from('quiz_end_popups')
      .select('id, target_date, title, message, link_url, is_active, updated_at')
      .in('target_date', targetDates),
    fetchPopupFromBroadcastSync(targetDates).catch(() => ({ found: false, config: null, updatedAt: undefined })),
  ])

  if (!error && Array.isArray(data)) {
    let primaryRow: any = null
    for (const dateStr of targetDates) {
      const found = data.find(r => r.target_date === dateStr)
      if (found) {
        primaryRow = found
        break
      }
    }

    const primaryConfig: QuizEndPopupConfig | null =
      primaryRow && primaryRow.is_active && String(primaryRow.message || '').trim()
        ? {
            id: primaryRow.id,
            target_date: primaryRow.target_date,
            title: primaryRow.title || 'Reminder',
            message: primaryRow.message || '',
            link_url: primaryRow.link_url || '',
            is_active: true,
            updated_at: primaryRow.updated_at,
          }
        : null

    if (syncRes.found) {
      const syncUpdatedMs = toTimestampMs(syncRes.updatedAt || syncRes.config?.updated_at)
      const primaryUpdatedMs = toTimestampMs(primaryRow?.updated_at)
      if (!primaryRow || syncUpdatedMs >= primaryUpdatedMs) {
        return { config: syncRes.config, usingFallback: false }
      }
    }

    return { config: primaryConfig, usingFallback: false }
  }

  // Primary table missing or unreadable: use shared community_messages sync if available
  if (syncRes.found) {
    return { config: syncRes.config, usingFallback: false }
  }

  if (!isMissingTableError(error)) {
    console.warn('[quiz-end-popup] fetch error:', error)
  }

  return { config: readLocalPopup(targetDates), usingFallback: true }
}

export async function saveTodayQuizEndPopup(input: {
  title?: string
  message: string
  link_url: string
  userId?: string
}): Promise<{ config: QuizEndPopupConfig | null; usingFallback: boolean }> {
  const todayIST = getISTDateString()
  const cleanMsg = input.message.trim()

  if (!cleanMsg) {
    return clearTodayQuizEndPopup(input.userId)
  }

  const payload: QuizEndPopupConfig = {
    target_date: todayIST,
    title: input.title?.trim() || 'Reminder',
    message: cleanMsg,
    link_url: sanitizeOptionalUrl(input.link_url),
    is_active: true,
    updated_at: new Date().toISOString(),
  }

  const upsertRow = async (updatedBy: string | null) =>
    supabase
      .from('quiz_end_popups')
      .upsert(
        {
          target_date: payload.target_date,
          title: payload.title,
          message: payload.message,
          link_url: payload.link_url,
          link_label: '',
          is_active: true,
          updated_by: updatedBy,
          updated_at: payload.updated_at,
        },
        { onConflict: 'target_date' }
      )
      .select('id, target_date, title, message, link_url, is_active, updated_at')
      .single()

  let { data, error } = await upsertRow(input.userId || null)

  // Retry without updated_by if profiles FK blocks it
  if (error && input.userId && String(error.code || '') === '23503') {
    const retry = await upsertRow(null)
    data = retry.data
    error = retry.error
  }

  if (!error && data) {
    const saved: QuizEndPopupConfig = {
      id: data.id,
      target_date: data.target_date,
      title: data.title || 'Reminder',
      message: data.message || '',
      link_url: data.link_url || '',
      is_active: Boolean(data.is_active),
      updated_at: data.updated_at,
    }
    writeLocalPopup(saved)
    await clearBroadcastSyncMessages(todayIST).catch(() => {})
    return { config: saved, usingFallback: false }
  }

  // Fallback to shared community_messages sync so ALL students see the popup even if 011_quiz_end_popup.sql wasn't run or RLS blocked it
  let senderId = input.userId
  if (!senderId) {
    const { data: userData } = await supabase.auth.getUser()
    senderId = userData.user?.id
  }

  if (senderId) {
    await clearBroadcastSyncMessages(todayIST).catch(() => {})
    const { data: syncRow, error: syncErr } = await supabase
      .from('community_messages')
      .insert({
        sender_id: senderId,
        message: encodePopupSyncMessage(payload),
      })
      .select('id, created_at')
      .single()

    if (!syncErr && syncRow) {
      const saved: QuizEndPopupConfig = {
        ...payload,
        id: syncRow.id,
        updated_at: payload.updated_at || syncRow.created_at,
      }
      writeLocalPopup(saved)
      return { config: saved, usingFallback: false }
    }
  }

  // Last resort: local preview only
  writeLocalPopup(payload)
  if (isMissingTableError(error)) {
    return { config: payload, usingFallback: true }
  }

  return { config: payload, usingFallback: true }
}

export async function clearTodayQuizEndPopup(userId?: string): Promise<{
  config: null
  usingFallback: boolean
}> {
  const todayIST = getISTDateString()
  writeLocalPopup(null)

  const { error: deleteErr } = await supabase
    .from('quiz_end_popups')
    .delete()
    .eq('target_date', todayIST)

  let primaryCleared = !deleteErr

  // If DELETE was blocked on quiz_end_popups, try deactivating the row via upsert
  if (deleteErr && !isMissingTableError(deleteErr)) {
    const { error: deactivateErr } = await supabase
      .from('quiz_end_popups')
      .upsert(
        {
          target_date: todayIST,
          title: 'Reminder',
          message: '',
          link_url: '',
          link_label: '',
          is_active: false,
          updated_by: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'target_date' }
      )
    if (!deactivateErr) {
      primaryCleared = true
    }
  }

  let syncedToDb = primaryCleared
  const deletedBroadcastSync = await clearBroadcastSyncMessages(todayIST).catch(() => false)

  if (deletedBroadcastSync && isMissingTableError(deleteErr)) {
    syncedToDb = true
  }

  // Always insert an inactive marker if primary table clear failed OR broadcast sync delete failed
  if (!primaryCleared || !deletedBroadcastSync) {
    let senderId = userId
    if (!senderId) {
      const { data: userData } = await supabase.auth.getUser()
      senderId = userData.user?.id
    }
    if (senderId) {
      const inactiveMarker: QuizEndPopupConfig = {
        target_date: todayIST,
        title: '',
        message: '',
        link_url: '',
        is_active: false,
        updated_at: new Date().toISOString(),
      }
      const { error: markerErr } = await supabase
        .from('community_messages')
        .insert({
          sender_id: senderId,
          message: encodePopupSyncMessage(inactiveMarker),
        })
      if (!markerErr) {
        syncedToDb = true
      }
    }
  }

  return { config: null, usingFallback: !syncedToDb }
}
