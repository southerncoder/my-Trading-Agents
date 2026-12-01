import { useEffect, useState } from 'react'
import { parseAlertBadges, type AlertBadge } from './alertModel'

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api'

// Badges are asked for in small batches (a cold lookup is ~1.5s per ticker and the API gives up at 30s) and kept for 10 minutes.
const BATCH = 8
const TTL_MS = 10 * 60 * 1000
const known = new Map<string, { badge: AlertBadge | null; at: number }>()
const waiting = new Map<string, Array<(b: AlertBadge | null) => void>>()
let timer: ReturnType<typeof setTimeout> | null = null

function flush() {
  timer = null
  const tickers = [...waiting.keys()].slice(0, BATCH)
  if (!tickers.length) return
  const done = (badges: Record<string, AlertBadge>, ok: boolean) => {
    for (const t of tickers) {
      const b = badges[t] ?? null
      if (ok) known.set(t, { badge: b, at: Date.now() })
      for (const cb of waiting.get(t) ?? []) cb(b)
      waiting.delete(t)
    }
    if (waiting.size) timer = setTimeout(flush, 20)
  }
  fetch(`${API_BASE_URL}/nightly/alerts?tickers=${tickers.map(encodeURIComponent).join(',')}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((body: { data?: unknown }) => done(parseAlertBadges(body.data), true))
    .catch(() => done({}, false)) // a failed lookup shows no badge and is not remembered, so the next view tries again
}

function ask(ticker: string, cb: (b: AlertBadge | null) => void) {
  waiting.set(ticker, [...(waiting.get(ticker) ?? []), cb])
  timer ??= setTimeout(flush, 20)
}

function fresh(ticker: string): AlertBadge | null | undefined {
  const k = known.get(ticker)
  return k && Date.now() - k.at < TTL_MS ? k.badge : undefined
}

/** The alert/watch badge for a ticker, or null when there is nothing to notice (or it could not be checked). */
export function useAlertBadge(ticker: string): AlertBadge | null {
  const [got, setGot] = useState<{ ticker: string; badge: AlertBadge | null } | null>(null)
  useEffect(() => {
    if (fresh(ticker) !== undefined) return
    let live = true
    ask(ticker, (b) => live && setGot({ ticker, badge: b }))
    return () => {
      live = false
    }
  }, [ticker])
  const cached = fresh(ticker)
  if (cached !== undefined) return cached
  return got?.ticker === ticker ? got.badge : null
}