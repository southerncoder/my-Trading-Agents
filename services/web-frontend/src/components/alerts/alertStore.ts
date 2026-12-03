import { useEffect, useState } from 'react'
import { parseAlertBadges, parseUnavailable, type AlertBadge } from './alertModel'

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api'

// Badges are asked for in small batches (a cold lookup is ~1.5s per ticker and the API gives up at 30s) and kept for 10 minutes.
const BATCH = 8
const TTL_MS = 10 * 60 * 1000
const known = new Map<string, { badge: AlertBadge | null; at: number }>()
const waiting = new Map<string, Array<(b: AlertBadge | null) => void>>()
let timer: ReturnType<typeof setTimeout> | null = null
let inFlight = false

function schedule() {
  if (!timer && !inFlight && waiting.size) timer = setTimeout(flush, 20)
}

function flush() {
  timer = null
  if (inFlight) return
  const tickers = [...waiting.keys()].slice(0, BATCH)
  if (!tickers.length) return
  inFlight = true
  // `ok` is false when the lookup failed; `unavailable` lists tickers the API could not fully check. Neither is remembered
  // as "nothing to notice", so the next view asks again.
  const done = (badges: Record<string, AlertBadge>, unavailable: string[], ok: boolean) => {
    for (const t of tickers) {
      const b = badges[t] ?? null
      if (ok && !unavailable.includes(t)) known.set(t, { badge: b, at: Date.now() })
      for (const cb of waiting.get(t) ?? []) cb(b) // includes components that joined while this batch was in flight
      waiting.delete(t)
    }
    inFlight = false
    schedule()
  }
  fetch(`${API_BASE_URL}/nightly/alerts?tickers=${tickers.map(encodeURIComponent).join(',')}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((body: { data?: unknown; unavailable?: unknown }) => done(parseAlertBadges(body.data), parseUnavailable(body.unavailable), true))
    .catch(() => done({}, [], false))
}

/** Asks for a ticker's badge; the callback runs once with the badge, or null when there is nothing to show. */
export function requestAlertBadge(ticker: string, cb: (b: AlertBadge | null) => void) {
  const cached = fresh(ticker)
  if (cached !== undefined) return cb(cached)
  waiting.set(ticker, [...(waiting.get(ticker) ?? []), cb])
  schedule()
}

/** Forgets everything, for tests. */
export function resetAlertStore() {
  known.clear()
  waiting.clear()
  if (timer) clearTimeout(timer)
  timer = null
  inFlight = false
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
    requestAlertBadge(ticker, (b) => live && setGot({ ticker, badge: b }))
    return () => {
      live = false
    }
  }, [ticker])
  const cached = fresh(ticker)
  if (cached !== undefined) return cached
  return got?.ticker === ticker ? got.badge : null
}
