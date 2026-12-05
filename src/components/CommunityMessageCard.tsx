import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Copy, Check, ExternalLink, Link2, SmilePlus } from 'lucide-react'
import {
  REACTION_EMOJIS,
  parseMessageSegments,
  extractUrlsFromText,
  copyToClipboard,
  type EmojiCount,
} from '@/lib/community'

interface BurstParticle {
  id: number
  emoji: string
  x: number
  y: number
  rotate: number
  scale: number
}

interface CommunityMessageCardProps {
  id: string
  message: string
  createdAt: string
  bgClass?: string
  senderLabel?: string
  isNew?: boolean
  reactions?: EmojiCount[]
  canReact?: boolean
  onToggleReaction?: (messageId: string, emoji: string, currentlyReacted: boolean) => void
}

const BURST_OFFSETS = [
  { x: -20, y: -42, rotate: -22, scale: 1.15 },
  { x: -6, y: -56, rotate: 10, scale: 1.3 },
  { x: 10, y: -48, rotate: -12, scale: 1.2 },
  { x: 22, y: -36, rotate: 24, scale: 1.05 },
  { x: 0, y: -32, rotate: 0, scale: 0.95 },
]

export function CommunityMessageCard({
  id,
  message,
  createdAt,
  bgClass = 'bg-[#454ADE]/15',
  senderLabel = 'SkillFlow Admin',
  isNew = false,
  reactions = [],
  canReact = true,
  onToggleReaction,
}: CommunityMessageCardProps) {
  const [copiedHref, setCopiedHref] = useState<string | null>(null)
  const [burstByEmoji, setBurstByEmoji] = useState<Record<string, BurstParticle[]>>({})
  const [poppingEmoji, setPoppingEmoji] = useState<string | null>(null)

  const segments = parseMessageSegments(message)
  const links = extractUrlsFromText(message)

  const reactionMap = new Map<string, EmojiCount>(
    reactions.map(r => [r.emoji, r])
  )
  const extraEmojis = reactions
    .filter(r => !(REACTION_EMOJIS as readonly string[]).includes(r.emoji))
    .map(r => r.emoji)
  const displayEmojis = [...REACTION_EMOJIS, ...extraEmojis]

  const handleCopyLink = async (href: string, rawDisplay: string) => {
    const ok = await copyToClipboard(href || rawDisplay)
    if (ok) {
      setCopiedHref(href)
      setTimeout(() => {
        setCopiedHref(prev => (prev === href ? null : prev))
      }, 2000)
    }
  }

  const handleReactClick = (emoji: string) => {
    if (!canReact || !onToggleReaction) return
    const info = reactionMap.get(emoji)
    const currentlyReacted = Boolean(info?.reactedByMe)

    onToggleReaction(id, emoji, currentlyReacted)

    if (!currentlyReacted) {
      const seed = Date.now()
      const particles: BurstParticle[] = BURST_OFFSETS.map((off, idx) => ({
        id: seed + idx,
        emoji,
        x: off.x,
        y: off.y,
        rotate: off.rotate,
        scale: off.scale,
      }))

      setPoppingEmoji(emoji)
      setBurstByEmoji(prev => ({ ...prev, [emoji]: particles }))

      setTimeout(() => {
        setPoppingEmoji(prev => (prev === emoji ? null : prev))
      }, 420)

      setTimeout(() => {
        setBurstByEmoji(prev => {
          const next = { ...prev }
          delete next[emoji]
          return next
        })
      }, 800)
    }
  }

  const totalReactions = reactions.reduce((sum, r) => sum + r.count, 0)

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-2xl p-4 sm:p-5 flex flex-col gap-3 transition-shadow duration-200 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.22)] ${bgClass}`}
    >
      {/* Top Row: Sender + NEW Badge + Timestamp */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="-rotate-2 text-[11px] font-semibold px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white uppercase tracking-wider">
            {senderLabel}
          </span>
          {isNew && (
            <motion.span
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="px-2.5 py-0.5 rounded-full bg-[#FF3040] text-white text-[10px] font-bold tracking-wide uppercase shadow-xs"
            >
              New
            </motion.span>
          )}
        </div>
        <span className="text-xs font-medium text-[#222222]/60 shrink-0">
          {new Date(createdAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
      </div>

      {/* Message Body with Clickable Links */}
      <p className="text-sm md:text-base text-[#0A0A0A] leading-relaxed whitespace-pre-wrap font-medium break-words select-text">
        {segments.map((seg, i) =>
          seg.type === 'link' && seg.href ? (
            <a
              key={i}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#454ADE] underline underline-offset-2 decoration-[#454ADE]/50 hover:decoration-[#454ADE] font-semibold break-all"
            >
              {seg.value}
            </a>
          ) : (
            <span key={i}>{seg.value}</span>
          )
        )}
      </p>

      {/* Extracted Link Cards with Copy Link Button */}
      {links.length > 0 && (
        <div className="flex flex-col gap-2">
          {links.map((link) => {
            const isCopied = copiedHref === link.href
            return (
              <div
                key={link.href}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl bg-white/85 border border-[#0A0A0A]/10 px-3 py-2 shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-7 h-7 rounded-lg bg-[#454ADE]/12 text-[#454ADE] flex items-center justify-center shrink-0">
                    <Link2 className="w-3.5 h-3.5" />
                  </div>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[#0A0A0A] hover:text-[#454ADE] truncate transition-colors"
                    title={link.href}
                  >
                    {link.display}
                  </a>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e8e8e8] text-[#0A0A0A] text-[11px] font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Open
                  </a>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => handleCopyLink(link.href, link.display)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                      isCopied
                        ? 'bg-[#439775] text-white'
                        : 'bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3 h-3" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy Link
                      </>
                    )}
                  </motion.button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Reaction Icons Row Below Message */}
      <div className="pt-1.5 border-t border-[#0A0A0A]/8 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-white/75 text-[#222222]/60 mr-0.5"
            title="React to message"
          >
            <SmilePlus className="w-3.5 h-3.5" />
          </span>

          {displayEmojis.map((emoji) => {
            const info = reactionMap.get(emoji)
            const count = info?.count ?? 0
            const reactedByMe = Boolean(info?.reactedByMe)
            const bursts = burstByEmoji[emoji] || []
            const isPopping = poppingEmoji === emoji

            return (
              <div key={emoji} className="relative inline-flex">
                {/* Floating Emoji Burst Animation */}
                <AnimatePresence>
                  {bursts.map((particle) => (
                    <motion.span
                      key={particle.id}
                      initial={{ opacity: 1, x: 0, y: 0, scale: 0.4, rotate: 0 }}
                      animate={{
                        opacity: [1, 1, 0],
                        x: particle.x,
                        y: particle.y,
                        scale: [0.6, particle.scale, 0.85],
                        rotate: particle.rotate,
                      }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.72, ease: 'easeOut' }}
                      className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 text-base select-none z-20"
                    >
                      {particle.emoji}
                    </motion.span>
                  ))}
                </AnimatePresence>

                {/* Expanding Pulse Ring on React */}
                <AnimatePresence>
                  {isPopping && (
                    <motion.span
                      initial={{ scale: 0.85, opacity: 0.7 }}
                      animate={{ scale: 1.75, opacity: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.42, ease: 'easeOut' }}
                      className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#FF3040]"
                    />
                  )}
                </AnimatePresence>

                <motion.button
                  type="button"
                  disabled={!canReact}
                  whileTap={canReact ? { scale: 0.86 } : undefined}
                  animate={
                    isPopping
                      ? { scale: [1, 1.28, 0.92, 1.06, 1] }
                      : { scale: 1 }
                  }
                  transition={{ duration: 0.38 }}
                  onClick={() => handleReactClick(emoji)}
                  aria-label={`React with ${emoji}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold transition-all select-none ${
                    canReact ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    reactedByMe
                      ? 'bg-[#FF3040]/15 text-[#0A0A0A] ring-2 ring-[#FF3040]/70 shadow-xs'
                      : count > 0
                        ? 'bg-white/90 hover:bg-white text-[#0A0A0A] border border-[#0A0A0A]/12'
                        : 'bg-white/65 hover:bg-white text-[#222222]/80 border border-transparent hover:border-[#0A0A0A]/10'
                  }`}
                >
                  <span className="text-sm leading-none">{emoji}</span>
                  {count > 0 && (
                    <motion.span
                      key={count}
                      initial={{ scale: 0.7, opacity: 0.5 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={`text-[11px] font-bold tabular-nums ${
                        reactedByMe ? 'text-[#FF3040]' : 'text-[#0A0A0A]'
                      }`}
                    >
                      {count}
                    </motion.span>
                  )}
                </motion.button>
              </div>
            )
          })}
        </div>

        {totalReactions > 0 && (
          <span className="text-[11px] font-semibold text-[#222222]/55">
            {totalReactions} reaction{totalReactions === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </motion.div>
  )
}
