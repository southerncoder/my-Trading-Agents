/**
 * Polymarket odds, the rest of the free API: daily price history (Data API v2), order book (CLOB, public) and the outcome of a
 * settled market (Gamma). Pure readers plus loaders that take fetchText, so they test without the network.
 */
import type { OddsDeps } from './odds.js'

const CLOB = 'https://clob.polymarket.com'
const GAMMA = 'https://gamma-api.polymarket.com'
const DATA_API = 'https://data-api.polymarket.com'
const isToken = (t: string) => /^\d{1,100}$/.test(t)
const isId = (t: string) => /^\d{1,20}$/.test(t)
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export interface PricePoint { day: string; p: number }

/**
 * Data API v2 history ({data:[{timestamp,price}]}) as one probability per UTC day; unreadable points are dropped.
 * The raw API sends epoch seconds and a number, the SDK docs say milliseconds and a string: both are read.
 */
export function readHistory(data: unknown): PricePoint[] {
  const rows = (data as { data?: unknown } | null)?.data
  if (!Array.isArray(rows)) return []
  const byDay = new Map<string, number>()
  for (const r of rows as { timestamp?: unknown; price?: unknown }[]) {
    const t = num(r?.timestamp)
    const p = num(r?.price)
    if (t === null || p === null) continue
    byDay.set(new Date(t > 1e12 ? t : t * 1000).toISOString().slice(0, 10), p)
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, p]) => ({ day, p }))
}

/** A month of daily prices. The CLOB /prices-history route was retired (410 Gone) in favour of Data API v2. */
export async function loadPriceHistory(deps: OddsDeps, token: string): Promise<PricePoint[]> {
  if (!isToken(token)) throw new Error('Bad token')
  return readHistory(JSON.parse(await deps.fetchText(`${DATA_API}/v2/prices-history?token_id=${token}&interval=1m&bucket_seconds=86400`)) as unknown)
}

export interface Book { bestBid: number | null; bestAsk: number | null; bidDepth: number; askDepth: number }
type Level = { price?: unknown; size?: unknown }
const levels = (v: unknown): { price: number; size: number }[] =>
  (Array.isArray(v) ? (v as Level[]) : []).flatMap((l) => {
    const price = num(l?.price), size = num(l?.size)
    return price === null || size === null ? [] : [{ price, size }]
  })

/** Best prices and the dollars standing within 5 cents of them. The API's ordering is not relied on. */
export function readBook(data: unknown): Book {
  const d = data as { bids?: unknown; asks?: unknown } | null
  const bids = levels(d?.bids), asks = levels(d?.asks)
  const bestBid = bids.length ? Math.max(...bids.map((l) => l.price)) : null
  const bestAsk = asks.length ? Math.min(...asks.map((l) => l.price)) : null
  const sum = (ls: { price: number; size: number }[]) => ls.reduce((a, l) => a + l.price * l.size, 0)
  return {
    bestBid, bestAsk,
    bidDepth: bestBid === null ? 0 : sum(bids.filter((l) => l.price >= bestBid - 0.05)),
    askDepth: bestAsk === null ? 0 : sum(asks.filter((l) => l.price <= bestAsk + 0.05)),
  }
}

export async function loadBook(deps: OddsDeps, token: string): Promise<Book> {
  if (!isToken(token)) throw new Error('Bad token')
  return readBook(JSON.parse(await deps.fetchText(`${CLOB}/book?token_id=${token}`)) as unknown)
}

const arr = (v: unknown): unknown[] | null => {
  if (Array.isArray(v)) return v
  if (typeof v !== 'string') return null
  try { const p: unknown = JSON.parse(v); return Array.isArray(p) ? p : null } catch { return null }
}

/** Whether a settled market went the way the crowd's leading side said. Open, unresolved and void markets are not settled. */
export function readOutcome(m: unknown, leading: string): { settled: false } | { settled: true; won: boolean } {
  const x = m as { closed?: unknown; umaResolutionStatus?: unknown; outcomes?: unknown; outcomePrices?: unknown } | null
  const names = arr(x?.outcomes), prices = arr(x?.outcomePrices)?.map(num)
  if (!x || x.closed !== true || x.umaResolutionStatus !== 'resolved' || !names || !prices || names.length !== prices.length) return { settled: false }
  if (!prices.some((p) => p !== null && p >= 0.99)) return { settled: false }
  const at = names.findIndex((n) => String(n) === leading)
  const p = at >= 0 ? prices[at] : null
  return p === null ? { settled: false } : { settled: true, won: p >= 0.99 }
}

/** Looks each market up by id (a few at a time) and returns the settled ones; a lookup that fails is skipped. */
export async function loadOutcomes(deps: OddsDeps, markets: { id: string; leading: string }[]): Promise<{ id: string; won: boolean }[]> {
  const out: { id: string; won: boolean }[] = []
  let next = 0
  const worker = async () => {
    for (let i = next++; i < markets.length; i = next++) {
      const { id, leading } = markets[i]
      if (!isId(id)) continue
      try {
        const r = readOutcome(JSON.parse(await deps.fetchText(`${GAMMA}/markets/${id}`)) as unknown, leading)
        if (r.settled) out.push({ id, won: r.won })
      } catch { /* leave it for tomorrow */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, markets.length) }, worker))
  return out
}
