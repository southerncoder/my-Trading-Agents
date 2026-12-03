import { useState } from 'react'
import { useBrand } from './brandStore'
import { badgeColor, faviconUrl, simpleIconSlug, simpleIconUrl } from './brand'

/**
 * Logo addresses that already failed to load. Many company names have no Simple Icons page, so the guessed
 * address answers 404; remembering it for the browser session means every later icon skips straight to the
 * next source instead of asking again (and logging another network error for each one).
 */
const MISSES = new Set<string>(
  (() => {
    try {
      return JSON.parse(sessionStorage.getItem('brand-misses') ?? '[]') as string[]
    } catch {
      return []
    }
  })(),
)
function remember(url: string) {
  MISSES.add(url)
  try {
    sessionStorage.setItem('brand-misses', JSON.stringify([...MISSES].slice(-500)))
  } catch {
    // Storage unavailable (private mode): the in-memory set still works for this page.
  }
}

/**
 * The company's mark, best source first: its Simple Icons logo, its own site icon, then a lettered badge.
 * Images are loaded by the browser when shown, never copied or stored here.
 */
export function BrandIcon({ ticker, size = 20, className = '' }: { ticker: string; size?: number; className?: string }) {
  const brand = useBrand(ticker)
  // Logos come from third-party sites, which see which tickers you view. Build with VITE_REMOTE_LOGOS=off to use lettered badges only.
  const remote = import.meta.env.VITE_REMOTE_LOGOS !== 'off'
  const sources = !remote ? [] : [
    ...(brand?.name ? [simpleIconUrl(simpleIconSlug(brand.name))] : []),
    ...(brand?.domain ? [faviconUrl(brand.domain)] : []),
  ].filter((u) => !MISSES.has(u))
  const [, redraw] = useState(0)
  const src = sources[0]
  const miss = (url: string) => {
    remember(url)
    redraw((n) => n + 1)
  }
  const box: React.CSSProperties = { width: size, height: size, borderRadius: Math.max(4, size / 5), flexShrink: 0 }

  if (src) {
    return (
      <span className={`inline-flex items-center justify-center overflow-hidden ${className}`} style={{ ...box, background: '#fff', border: '1px solid var(--color-border, #e2e8f0)' }}>
        <img
          src={src}
          alt=""
          width={Math.round(size * 0.72)}
          height={Math.round(size * 0.72)}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => miss(src)}
          // The favicon service answers a missing icon with a tiny placeholder; treat it as missing.
          onLoad={(e) => e.currentTarget.naturalWidth <= 1 && miss(src)}
        />
      </span>
    )
  }
  const letters = ticker.replace(/[^A-Z0-9]/gi, '').slice(0, size >= 32 ? 4 : 3)
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center font-bold text-white ${className}`}
      style={{ ...box, background: badgeColor(ticker), fontSize: Math.max(8, size * (letters.length > 2 ? 0.32 : 0.42)), letterSpacing: '-0.02em' }}
    >
      {letters}
    </span>
  )
}
