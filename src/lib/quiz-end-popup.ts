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

const LOCAL_POPUP_STORAGE_KEY = 'skillflow_quiz_end_popup_local_v1'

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
    msg.includes('quiz_end_popups') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  )
}

function readLocalPopup(targetDate: string): QuizEndPopupConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_POPUP_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as QuizEndPopupConfig
    if (parsed && parsed.target_date === targetDate && parsed.is_active && parsed.message?.trim()) {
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

export async function fetchTodayQuizEndPopup(): Promise<{
  config: QuizEndPopupConfig | null
  usingFallback: boolean
}> {
  const todayIST = getISTDateString()

  const { data, error } = await supabase
    .from('quiz_end_popups')
    .select('id, target_date, title, message, link_url, is_active, updated_at')
    .eq('target_date', todayIST)
    .maybeSingle()

  if (!error) {
    if (!data || !data.is_active || !String(data.message || '').trim()) {
      return { config: null, usingFallback: false }
    }
    return {
      config: {
        id: data.id,
        target_date: data.target_date,
        title: data.title || 'Reminder',
        message: data.message || '',
        link_url: data.link_url || '',
        is_active: true,
        updated_at: data.updated_at,
      },
      usingFallback: false,
    }
  }

  if (isMissingTableError(error)) {
    return { config: readLocalPopup(todayIST), usingFallback: true }
  }

  console.warn('[quiz-end-popup] fetch error:', error)
  throw error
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
    return clearTodayQuizEndPopup()
  }

  const payload: QuizEndPopupConfig = {
    target_date: todayIST,
    title: input.title?.trim() || 'Reminder',
    message: cleanMsg,
    link_url: sanitizeOptionalUrl(input.link_url),
    is_active: true,
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await supabase
    .from('quiz_end_popups')
    .upsert(
      {
        target_date: payload.target_date,
        title: payload.title,
        message: payload.message,
        link_url: payload.link_url,
        link_label: '',
        is_active: true,
        updated_by: input.userId || null,
        updated_at: payload.updated_at,
      },
      { onConflict: 'target_date' }
    )
    .select('id, target_date, title, message, link_url, is_active, updated_at')
    .single()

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
    return { config: saved, usingFallback: false }
  }

  if (isMissingTableError(error)) {
    writeLocalPopup(payload)
    return { config: payload, usingFallback: true }
  }

  throw error
}

export async function clearTodayQuizEndPopup(): Promise<{
  config: null
  usingFallback: boolean
}> {
  const todayIST = getISTDateString()
  writeLocalPopup(null)

  const { error } = await supabase
    .from('quiz_end_popups')
    .delete()
    .eq('target_date', todayIST)

  if (!error) {
    return { config: null, usingFallback: false }
  }

  if (isMissingTableError(error)) {
    return { config: null, usingFallback: true }
  }

  throw error
}
