/**
 * Kalshi odds, the rest of the public API: daily price history (candlesticks), how a market settled, and the order
 * book. Same shapes as the Polymarket readers in oddsExtras.ts, so the routes and the page treat both venues alike.
 */
import { KALSHI_BASE, splitToken, type KalshiDeps } from './kalshi.js'
import { readBook, type Book, type PricePoint } from './oddsExtras.js'

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const tickerOf = (id: string) => (/^kalshi:([A-Z0-9][A-Z0-9._-]{0,99})$/.exec(id)?.[1] ?? null)

type Candle = { end_period_ts?: unknown; volume_fp?: unknown; price?: { close_dollars?: unknown }; yes_bid?: { close_dollars?: unknown }; yes_ask?: { close_dollars?: unknown } }

/**
 * Daily candles as one probability per day: the last trade when the day traded, else the middle of the closing bid
 * and ask. A candle ends at midnight New York time, so its day is the one twelve hours before the end.
 */
export function readCandles(data: unknown): PricePoint[] {
  const rows = (data as { candlesticks?: unknown } | null)?.candlesticks
  if (!Array.isArray(rows)) return []
  const byDay = new Map<string, number>()
  for (const c of rows as Candle[]) {
    const end = num(c?.end_period_ts)
    if (end === null) continue
    const traded = (num(c.volume_fp) ?? 0) > 0 ? num(c.price?.close_dollars) : null
    const bid = num(c.yes_bid?.close_dollars), ask = num(c.yes_ask?.close_dollars)
    const p = traded ?? (bid !== null && ask !== null && ask > 0 ? (bid + ask) / 2 : null)
    if (p === null || p < 0 || p > 1) continue
    const ms = (end > 1e12 ? end : end * 1000) - 12 * 3_600_000
    byDay.set(new Date(ms).toISOString().slice(0, 10), p)
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, p]) => ({ day, p }))
}

/** About a month of daily prices for one market (token kalshi:SERIES:MARKET). */
export async function loadKalshiHistory(deps: KalshiDeps, token: string): Promise<PricePoint[]> {
  const t = splitToken(token)
  if (!t) throw new Error('Bad token')
  const end = Math.floor((deps.now ?? new Date()).getTime() / 1000)
  const url = `${deps.base ?? KALSHI_BASE}/series/${t.series}/markets/${t.ticker}/candlesticks?start_ts=${end - 31 * 86_400}&end_ts=${end}&period_interval=1440`
  return readCandles(JSON.parse(await deps.fetchText(url)) as unknown)
}

/** Whether a settled market went Yes (the side shown is always Yes). Open, unresolved and void markets are not settled. */
export function readKalshiOutcome(data: unknown): { settled: false } | { settled: true; won: boolean } {
  const m = (data as { market?: { status?: unknown; result?: unknown } } | null)?.market
  if (!m || (m.status !== 'finalized' && m.status !== 'settled')) return { settled: false }
  if (m.result === 'yes') return { settled: true, won: true }
  if (m.result === 'no') return { settled: true, won: false }
  return { settled: false }
}

/** Looks each market up (one at a time: the fetch is throttled) and returns the settled ones; a failed lookup is left for tomorrow. */
export async function loadKalshiOutcomes(deps: KalshiDeps, ids: string[]): Promise<{ id: string; won: boolean }[]> {
  const out: { id: string; won: boolean }[] = []
  for (const id of ids) {
    const ticker = tickerOf(id)
    if (!ticker) continue
    try {
      const r = readKalshiOutcome(JSON.parse(await deps.fetchText(`${deps.base ?? KALSHI_BASE}/markets/${ticker}`)) as unknown)
      if (r.settled) out.push({ id, won: r.won })
    } catch { /* leave it for tomorrow */ }
  }
  return out
}

/**
 * Kalshi's book lists only bids, for Yes and for No ([price, contracts] pairs). Selling Yes at p is the same as a bid
 * on No at 1 - p, so each No bid is a Yes ask at one dollar minus its price. Then it is the same Book as Polymarket's.
 */
export function readKalshiBook(data: unknown): Book {
  const b = (data as { orderbook_fp?: { yes_dollars?: unknown; no_dollars?: unknown } } | null)?.orderbook_fp
  const pairs = (v: unknown) => (Array.isArray(v) ? (v as unknown[][]) : []).flatMap((l) => {
    const price = num(l?.[0]), size = num(l?.[1])
    return price === null || size === null ? [] : [{ price, size }]
  })
  return readBook({
    bids: pairs(b?.yes_dollars),
    asks: pairs(b?.no_dollars).map((l) => ({ price: Math.round((1 - l.price) * 10_000) / 10_000, size: l.size })),
  })
}

export async function loadKalshiBook(deps: KalshiDeps, token: string): Promise<Book> {
  const t = splitToken(token)
  if (!t) throw new Error('Bad token')
  return readKalshiBook(JSON.parse(await deps.fetchText(`${deps.base ?? KALSHI_BASE}/markets/${t.ticker}/orderbook?depth=50`)) as unknown)
}
