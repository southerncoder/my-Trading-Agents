/**
 * Links to the polymarket.us page of a bet, where the US site has it. The odds themselves still come from
 * polymarket.com, whose catalogue is larger and uses different slugs (the US exchange's Fed decision in March
 * is `usfed-fomc-2027-03-17`), so a .com address can't be turned into a US one by swapping the host. Instead the
 * public US gateway is searched for the event, and only an event with the same title that ends on the same day
 * counts as the same bet. No match, no link: the page then keeps the direct polymarket.com bet link.
 */
import type { OddsDeps } from './odds.js'

const GATEWAY = 'https://gateway.polymarket.us'
const TTL_MS = 6 * 3600_000
const PARALLEL = 5

export interface UsBet { url: string; title: string; ends: string | null }
/** Answers by event title and end date. A miss is kept too, so a bet the US site lacks is not asked about again for hours. */
export type UsCache = Map<string, { at: number; link: string | null }>
const shared: UsCache = new Map()

/** A title with case, punctuation and spacing removed, so "Fed Decision in March?" equals "Fed Decision in March". */
export function normTitle(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

const dayGap = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000

/** The US event page for this bet among the gateway's search results, or null. */
export function matchUsEvent(bet: UsBet, data: unknown): string | null {
  const events = (data as { events?: unknown } | null)?.events
  if (!bet.ends || !Array.isArray(events)) return null
  const want = normTitle(bet.title)
  for (const e of events as Record<string, unknown>[]) {
    if (!e || typeof e !== 'object') continue
    const { slug, title, endDate } = e
    if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(slug) || typeof title !== 'string' || typeof endDate !== 'string') continue
    if (normTitle(title) !== want) continue
    if (!(dayGap(endDate, bet.ends) <= 1)) continue
    return `https://polymarket.us/event/${slug}`
  }
  return null
}

/** polymarket.com bet address -> polymarket.us page, for the bets the US site has. */
export async function loadUsLinks(deps: Pick<OddsDeps, 'fetchText'>, bets: UsBet[], cache: UsCache = shared, now: number = Date.now()): Promise<Record<string, string>> {
  const keyOf = (b: UsBet) => `${normTitle(b.title)}|${b.ends ?? ''}`
  const todo = new Map<string, UsBet>()
  for (const b of bets) {
    const hit = cache.get(keyOf(b))
    if (!hit || now - hit.at > TTL_MS) todo.set(keyOf(b), b)
  }
  const queue = [...todo.entries()]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, b] = next
      try {
        const body = JSON.parse(await deps.fetchText(`${GATEWAY}/v1/search?query=${encodeURIComponent(b.title)}&limit=10`)) as unknown
        cache.set(key, { at: now, link: matchUsEvent(b, body) })
      } catch {
        // A failed lookup is not remembered: the next visit tries again, and this bet keeps its direct .com link meanwhile.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker))
  const out: Record<string, string> = {}
  for (const b of bets) {
    const link = cache.get(keyOf(b))?.link
    if (link) out[b.url] = link
  }
  return out
}
