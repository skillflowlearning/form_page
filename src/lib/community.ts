import { supabase } from '@/lib/supabase'

export const REACTION_EMOJIS = ['❤️', '🔥', '👏', '👍', '🚀'] as const

export interface ReactionRecord {
  id?: string
  message_id: string
  user_id: string
  emoji: string
}

export interface EmojiCount {
  emoji: string
  count: number
  reactedByMe: boolean
}

export type ReactionsByMessage = Record<string, EmojiCount[]>

export interface MessageSegment {
  type: 'text' | 'link'
  value: string
  href?: string
}

export interface ExtractedLink {
  display: string
  href: string
}

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi

function trimTrailingPunctuation(rawUrl: string): string {
  let url = rawUrl
  while (url.length > 0 && /[.,!?;:'"]$/.test(url)) {
    url = url.slice(0, -1)
  }
  // Balance trailing ')' if there's no matching '(' inside
  while (url.endsWith(')')) {
    const opens = (url.match(/\(/g) || []).length
    const closes = (url.match(/\)/g) || []).length
    if (closes > opens) {
      url = url.slice(0, -1)
    } else {
      break
    }
  }
  return url
}

export function normalizeUrlHref(rawUrl: string): string {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl
  return `https://${rawUrl}`
}

export function parseMessageSegments(text: string): MessageSegment[] {
  if (!text) return []
  const segments: MessageSegment[] = []
  let lastIndex = 0
  const rx = new RegExp(URL_REGEX.source, 'gi')

  let match: RegExpExecArray | null
  while ((match = rx.exec(text)) !== null) {
    const rawMatched = match[0]
    const cleanUrl = trimTrailingPunctuation(rawMatched)
    if (!cleanUrl) continue

    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) })
    }

    segments.push({
      type: 'link',
      value: cleanUrl,
      href: normalizeUrlHref(cleanUrl),
    })

    const trailingLen = rawMatched.length - cleanUrl.length
    lastIndex = match.index + rawMatched.length - trailingLen
    rx.lastIndex = lastIndex
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) })
  }

  return segments
}

export function extractUrlsFromText(text: string): ExtractedLink[] {
  const seen = new Set<string>()
  const links: ExtractedLink[] = []
  for (const seg of parseMessageSegments(text)) {
    if (seg.type === 'link' && seg.href && !seen.has(seg.href)) {
      seen.add(seg.href)
      links.push({ display: seg.value, href: seg.href })
    }
  }
  return links
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function buildReactionsMap(
  records: ReactionRecord[],
  currentUserId?: string
): ReactionsByMessage {
  const grouped: Record<string, Record<string, { count: number; reactedByMe: boolean }>> = {}

  for (const rec of records) {
    if (!grouped[rec.message_id]) grouped[rec.message_id] = {}
    if (!grouped[rec.message_id][rec.emoji]) {
      grouped[rec.message_id][rec.emoji] = { count: 0, reactedByMe: false }
    }
    grouped[rec.message_id][rec.emoji].count += 1
    if (currentUserId && rec.user_id === currentUserId) {
      grouped[rec.message_id][rec.emoji].reactedByMe = true
    }
  }

  const result: ReactionsByMessage = {}
  for (const [msgId, emojiMap] of Object.entries(grouped)) {
    result[msgId] = Object.entries(emojiMap).map(([emoji, info]) => ({
      emoji,
      count: info.count,
      reactedByMe: info.reactedByMe,
    }))
  }
  return result
}

export function applyOptimisticReaction(
  prev: ReactionsByMessage,
  messageId: string,
  emoji: string,
  currentlyReacted: boolean
): ReactionsByMessage {
  const existing = prev[messageId] || []
  const found = existing.find(e => e.emoji === emoji)
  let updated: EmojiCount[]

  if (currentlyReacted) {
    updated = existing
      .map(e =>
        e.emoji === emoji
          ? { ...e, count: Math.max(0, e.count - 1), reactedByMe: false }
          : e
      )
      .filter(e => e.count > 0)
  } else if (found) {
    updated = existing.map(e =>
      e.emoji === emoji ? { ...e, count: e.count + 1, reactedByMe: true } : e
    )
  } else {
    updated = [...existing, { emoji, count: 1, reactedByMe: true }]
  }

  return { ...prev, [messageId]: updated }
}

const LOCAL_REACTIONS_KEY = 'skillflow_community_reactions_local'

function readLocalReactions(): ReactionRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_REACTIONS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocalReactions(records: ReactionRecord[]) {
  try {
    localStorage.setItem(LOCAL_REACTIONS_KEY, JSON.stringify(records))
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchCommunityReactions(
  messageIds: string[],
  currentUserId?: string
): Promise<{ map: ReactionsByMessage; records: ReactionRecord[]; usingFallback: boolean }> {
  if (messageIds.length === 0) {
    return { map: {}, records: [], usingFallback: false }
  }

  const { data, error } = await supabase
    .from('community_reactions')
    .select('id, message_id, user_id, emoji')
    .in('message_id', messageIds)

  if (error) {
    const local = readLocalReactions().filter(r => messageIds.includes(r.message_id))
    return {
      map: buildReactionsMap(local, currentUserId),
      records: local,
      usingFallback: true,
    }
  }

  const rows = (data || []) as ReactionRecord[]
  return {
    map: buildReactionsMap(rows, currentUserId),
    records: rows,
    usingFallback: false,
  }
}

export async function toggleCommunityReaction(
  messageId: string,
  userId: string,
  emoji: string,
  currentlyReacted: boolean
): Promise<{ ok: boolean; usingFallback: boolean }> {
  if (currentlyReacted) {
    const { error } = await supabase
      .from('community_reactions')
      .delete()
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', emoji)

    if (!error) return { ok: true, usingFallback: false }
  } else {
    const { error } = await supabase.from('community_reactions').insert({
      message_id: messageId,
      user_id: userId,
      emoji,
    })

    if (!error) return { ok: true, usingFallback: false }
  }

  // Fallback to localStorage if table doesn't exist yet
  const local = readLocalReactions()
  const next = currentlyReacted
    ? local.filter(
        r => !(r.message_id === messageId && r.user_id === userId && r.emoji === emoji)
      )
    : [...local, { message_id: messageId, user_id: userId, emoji }]
  writeLocalReactions(next)
  return { ok: true, usingFallback: true }
}

const lastSeenKey = (userId: string) => `community_last_seen_${userId}`

export function getCommunityLastSeen(userId: string): string | null {
  try {
    return localStorage.getItem(lastSeenKey(userId))
  } catch {
    return null
  }
}

export function setCommunityLastSeen(userId: string, isoTimestamp: string) {
  try {
    localStorage.setItem(lastSeenKey(userId), isoTimestamp)
  } catch {
    // ignore
  }
}

export function getUnreadCommunityMessages<T extends { id: string; created_at: string }>(
  messages: T[],
  lastSeenIso: string | null
): T[] {
  if (!lastSeenIso) return messages
  const lastSeenMs = new Date(lastSeenIso).getTime()
  if (Number.isNaN(lastSeenMs)) return messages
  return messages.filter(m => new Date(m.created_at).getTime() > lastSeenMs)
}
