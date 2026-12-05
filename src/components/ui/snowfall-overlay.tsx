import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

interface FlakeConfig {
  id: number
  left: number
  size: number
  duration: number
  delay: number
  drift: number
  opacity: number
  isSymbol?: boolean
  tone?: 'sky' | 'indigo'
}

const SNOW_FLAKES: FlakeConfig[] = [
  // Left edge zone (1% - 18%) — clearly visible without touching main text
  { id: 1, left: 2, size: 7, duration: 10.5, delay: 0, drift: 12, opacity: 0.72, tone: 'sky' },
  { id: 2, left: 6, size: 14, duration: 13.5, delay: 1.2, drift: -14, opacity: 0.68, isSymbol: true, tone: 'indigo' },
  { id: 3, left: 10, size: 6, duration: 9.2, delay: 2.8, drift: 10, opacity: 0.65, tone: 'sky' },
  { id: 4, left: 14, size: 13, duration: 12.2, delay: 0.6, drift: -10, opacity: 0.62, isSymbol: true, tone: 'sky' },
  { id: 5, left: 17, size: 5, duration: 10, delay: 4.1, drift: 13, opacity: 0.58, tone: 'indigo' },
  { id: 6, left: 4, size: 12, duration: 14.5, delay: 5.5, drift: 15, opacity: 0.6, isSymbol: true, tone: 'sky' },
  { id: 7, left: 12, size: 6, duration: 11.8, delay: 2.1, drift: -12, opacity: 0.64, tone: 'indigo' },
  { id: 8, left: 8, size: 5, duration: 8.6, delay: 4.9, drift: 9, opacity: 0.6, tone: 'sky' },

  // Right edge zone (82% - 98%) — clearly visible
  { id: 9, left: 83, size: 7, duration: 11.4, delay: 0.3, drift: -12, opacity: 0.72, tone: 'sky' },
  { id: 10, left: 87, size: 15, duration: 14.8, delay: 1.8, drift: 14, opacity: 0.68, isSymbol: true, tone: 'indigo' },
  { id: 11, left: 91, size: 6, duration: 9.6, delay: 3.7, drift: -11, opacity: 0.66, tone: 'sky' },
  { id: 12, left: 95, size: 13, duration: 12.8, delay: 1.0, drift: 9, opacity: 0.64, isSymbol: true, tone: 'sky' },
  { id: 13, left: 97, size: 5, duration: 9.0, delay: 3.3, drift: -13, opacity: 0.6, tone: 'indigo' },
  { id: 14, left: 85, size: 6, duration: 13.6, delay: 5.4, drift: -14, opacity: 0.62, tone: 'indigo' },
  { id: 15, left: 93, size: 12, duration: 11.2, delay: 2.5, drift: 12, opacity: 0.64, isSymbol: true, tone: 'sky' },
  { id: 16, left: 89, size: 5, duration: 9.4, delay: 6.1, drift: -9, opacity: 0.6, tone: 'sky' },

  // Sparse light flakes across middle (low opacity so text stays crystal clear)
  { id: 17, left: 25, size: 5, duration: 12.5, delay: 1.0, drift: 10, opacity: 0.28, tone: 'sky' },
  { id: 18, left: 36, size: 11, duration: 14.5, delay: 3.5, drift: -10, opacity: 0.26, isSymbol: true, tone: 'indigo' },
  { id: 19, left: 48, size: 5, duration: 11.2, delay: 0.4, drift: 8, opacity: 0.24, tone: 'sky' },
  { id: 20, left: 60, size: 11, duration: 15.2, delay: 4.2, drift: -12, opacity: 0.26, isSymbol: true, tone: 'sky' },
  { id: 21, left: 72, size: 5, duration: 12.0, delay: 2.3, drift: 10, opacity: 0.28, tone: 'indigo' },
]

interface SnowfallOverlayProps {
  variant?: 'dark' | 'light'
  className?: string
}

export function SnowfallOverlay({ variant = 'dark', className }: SnowfallOverlayProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none select-none overflow-hidden inset-0',
        className
      )}
    >
      {SNOW_FLAKES.map((flake) => (
        <motion.span
          key={flake.id}
          initial={{ y: '-8vh', x: 0, opacity: 0 }}
          animate={{
            y: '108vh',
            x: [0, flake.drift, -flake.drift * 0.5, 0],
            opacity: [0, flake.opacity, flake.opacity, 0],
          }}
          transition={{
            y: {
              duration: flake.duration,
              repeat: Infinity,
              delay: flake.delay,
              ease: 'linear',
            },
            x: {
              duration: flake.duration * 0.85,
              repeat: Infinity,
              delay: flake.delay,
              ease: 'easeInOut',
            },
            opacity: {
              duration: flake.duration,
              repeat: Infinity,
              delay: flake.delay,
              times: [0, 0.12, 0.88, 1],
              ease: 'linear',
            },
          }}
          style={{
            left: `${flake.left}%`,
            top: 0,
            width: flake.isSymbol ? 'auto' : flake.size,
            height: flake.isSymbol ? 'auto' : flake.size,
            fontSize: flake.isSymbol ? flake.size : undefined,
          }}
          className={cn(
            'absolute leading-none',
            flake.isSymbol
              ? variant === 'dark'
                ? 'text-sky-100 drop-shadow-[0_0_6px_rgba(186,230,253,0.85)]'
                : flake.tone === 'indigo'
                  ? 'text-[#454ADE] drop-shadow-[0_1px_3px_rgba(69,74,222,0.25)]'
                  : 'text-sky-500 drop-shadow-[0_1px_3px_rgba(14,165,233,0.3)]'
              : variant === 'dark'
                ? 'rounded-full bg-white shadow-[0_0_8px_rgba(186,230,253,0.85)]'
                : flake.tone === 'indigo'
                  ? 'rounded-full bg-[#454ADE]/75 ring-1 ring-[#454ADE]/25'
                  : 'rounded-full bg-sky-400/85 ring-1 ring-sky-200'
          )}
        >
          {flake.isSymbol ? '❄' : null}
        </motion.span>
      ))}
    </div>
  )
}
