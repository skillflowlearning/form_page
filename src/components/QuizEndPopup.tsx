import { useEffect, useMemo, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { parseMessageSegments } from '@/lib/community'

export interface QuizEndPopupProps {
  isOpen: boolean
  title?: string
  message: string
  linkUrl?: string
  onClose: () => void
}

interface CrackerParticle {
  id: number
  angleDeg: number
  distance: number
  size: number
  width: number
  height: number
  color: string
  delay: number
  duration: number
  rotate: number
  isSpark: boolean
}

const CRACKER_COLORS = [
  '#FF0F67',
  '#FFF07C',
  '#454ADE',
  '#439775',
  '#3ABFF8',
  '#FF8A00',
  '#A855F7',
]

function buildCrackerParticles(): CrackerParticle[] {
  const particles: CrackerParticle[] = []
  const total = 56

  for (let i = 0; i < total; i++) {
    const wave = i < 30 ? 0 : 1
    const baseAngle = i * (360 / (wave === 0 ? 30 : 26)) + (wave === 1 ? 9 : 0)
    const angleDeg = baseAngle + ((i * 17) % 15) - 7
    const distance = (wave === 0 ? 210 : 255) + ((i * 31) % 125)
    const isSpark = i % 3 === 0
    const size = isSpark ? 7 + (i % 4) * 2 : 8 + (i % 3) * 2

    particles.push({
      id: i,
      angleDeg,
      distance,
      size,
      width: isSpark ? size : size * 1.45,
      height: isSpark ? size : size * 0.65,
      color: CRACKER_COLORS[i % CRACKER_COLORS.length],
      delay: wave === 0 ? (i % 4) * 0.025 : 0.25 + (i % 5) * 0.035,
      duration: 1.5 + (i % 4) * 0.2,
      rotate: (i % 2 === 0 ? 1 : -1) * (180 + ((i * 45) % 240)),
      isSpark,
    })
  }

  return particles
}

export function QuizEndPopup({
  isOpen,
  title = 'Reminder',
  message,
  linkUrl,
  onClose,
}: QuizEndPopupProps) {
  const openedAtRef = useRef<number>(0)

  useEffect(() => {
    if (!isOpen) return
    openedAtRef.current = Date.now()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && Date.now() - openedAtRef.current > 450) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  const handleBackdropClick = () => {
    if (Date.now() - openedAtRef.current > 450) {
      onClose()
    }
  }

  const trimmedLink = linkUrl?.trim() || ''
  const segments = parseMessageSegments(message)
  const crackerParticles = useMemo(() => buildCrackerParticles(), [])

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="quiz-end-popup-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={handleBackdropClick}
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6 bg-black/35 backdrop-blur-md overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quiz-end-popup-title"
        >
          {/* Cracker / Fireworks Burst Layer BEHIND the popup */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
          >
            {/* Soft radial celebration flash behind card */}
            <motion.div
              initial={{ scale: 0.2, opacity: 0.9 }}
              animate={{ scale: 2.3, opacity: 0 }}
              transition={{ duration: 0.95, ease: 'easeOut' }}
              style={{
                background:
                  'radial-gradient(circle, rgba(255,240,124,0.75) 0%, rgba(255,15,103,0.35) 45%, transparent 72%)',
              }}
              className="absolute w-56 h-56 rounded-full blur-2xl"
            />
            <motion.div
              initial={{ scale: 0.2, opacity: 0.8 }}
              animate={{ scale: 2.6, opacity: 0 }}
              transition={{ duration: 1.1, delay: 0.26, ease: 'easeOut' }}
              style={{
                background:
                  'radial-gradient(circle, rgba(69,74,222,0.55) 0%, rgba(67,151,117,0.35) 45%, transparent 72%)',
              }}
              className="absolute w-52 h-52 rounded-full blur-2xl"
            />

            {/* Bursting cracker sparks & confetti ribbons */}
            {crackerParticles.map(p => {
              const rad = (p.angleDeg * Math.PI) / 180
              const targetX = Math.cos(rad) * p.distance
              const targetY = Math.sin(rad) * p.distance + 28

              return (
                <motion.span
                  key={p.id}
                  initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }}
                  animate={{
                    x: [0, targetX * 0.78, targetX],
                    y: [0, targetY * 0.72 - 18, targetY + 34],
                    scale: [0.3, 1.15, 0.75],
                    opacity: [0, 1, 1, 0],
                    rotate: p.rotate,
                  }}
                  transition={{
                    duration: p.duration,
                    delay: p.delay,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  style={{
                    width: `${p.width}px`,
                    height: `${p.height}px`,
                    backgroundColor: p.color,
                    borderRadius: p.isSpark ? '9999px' : '3px',
                    boxShadow: p.isSpark ? `0 0 10px ${p.color}` : 'none',
                  }}
                  className="absolute block"
                />
              )
            })}
          </div>

          {/* Centered macOS / iOS Style Popup Sheet */}
          <motion.div
            key="quiz-end-popup-sheet"
            initial={{ opacity: 0, scale: 0.88, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.9 }}
            onClick={e => e.stopPropagation()}
            className="relative z-10 w-full max-w-[380px] rounded-[28px] bg-gradient-to-b from-white/95 via-white/92 to-[#f3f3f6]/95 backdrop-blur-2xl border border-white/80 shadow-[0_24px_60px_-12px_rgba(15,10,30,0.32),0_0_0_1px_rgba(15,10,30,0.06)] overflow-hidden select-none"
          >
            {/* Subtle glossy top sheen */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-white/75 to-transparent" />

            {/* Clean Centered Title (No bell or 3-line icons) */}
            <div className="relative px-6 pt-6 pb-2 text-center">
              <h3
                id="quiz-end-popup-title"
                className="text-[21px] font-bold tracking-tight text-[#221036] truncate"
              >
                {(title ?? '').trim() || 'Reminder'}
              </h3>
            </div>

            {/* Centered Message Body */}
            <div className="relative px-7 pt-2 pb-7 text-center">
              <p className="text-[16px] leading-snug font-medium text-[#1b1228] whitespace-pre-wrap break-words">
                {segments.length > 0
                  ? segments.map((seg, idx) =>
                      seg.type === 'link' && seg.href ? (
                        <a
                          key={idx}
                          href={seg.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#454ADE] font-semibold underline decoration-[#454ADE]/40 underline-offset-2 hover:decoration-[#454ADE]"
                        >
                          {seg.value}
                        </a>
                      ) : (
                        <span key={idx}>{seg.value}</span>
                      )
                    )
                  : message}
              </p>
            </div>

            {/* Bottom Split Action Bar: Go to Link | Back to Dashboard */}
            {trimmedLink ? (
              <div className="grid grid-cols-2 border-t border-[#1b1228]/12 divide-x divide-[#1b1228]/12">
                <a
                  href={trimmedLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleBackdropClick}
                  className="py-3.5 px-4 bg-[#1b1228]/[0.08] hover:bg-[#1b1228]/[0.14] text-[#1b1228] text-[15px] font-medium italic text-center transition-colors flex items-center justify-center"
                >
                  Go to Link
                </a>
                <button
                  type="button"
                  onClick={handleBackdropClick}
                  className="py-3.5 px-4 bg-white/40 hover:bg-[#1b1228]/[0.05] text-[#1b1228] text-[15px] font-medium italic text-center transition-colors cursor-pointer flex items-center justify-center"
                >
                  Back to Dashboard
                </button>
              </div>
            ) : (
              <div className="border-t border-[#1b1228]/12">
                <button
                  type="button"
                  onClick={handleBackdropClick}
                  className="w-full py-3.5 px-4 bg-[#1b1228]/[0.06] hover:bg-[#1b1228]/[0.11] text-[#1b1228] text-[15px] font-medium italic text-center transition-colors cursor-pointer"
                >
                  Back to Dashboard
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
