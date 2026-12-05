/**
 * Polymarket odds, read-only. Gamma's public-search needs no key. A few topics
 * that move markets are searched; each is reduced to a handful of readable
 * questions (probability, recent change, money behind it, link back).
 * Prices are crowd odds, not a forecast we vouch for.
 */

export interface Topic { id: string; title: string; query: string; blurb: string }

export const TOPICS: Topic[] = [
  { id: 'fed', title: 'Interest rates', query: 'Fed decision', blurb: 'What traders expect the Federal Reserve to do next.' },
  { id: 'recession', title: 'Recession', query: 'recession', blurb: 'Odds that the economy contracts.' },
  { id: 'inflation', title: 'Inflation', query: 'inflation CPI', blurb: 'Where traders think price growth lands.' },
  { id: 'tariffs', title: 'Tariffs and trade', query: 'tariffs', blurb: 'Trade policy that can move whole sectors.' },
  { id: 'oil', title: 'Oil and energy', query: 'crude oil price', blurb: 'Energy prices feed into costs everywhere.' },
  { id: 'crypto', title: 'Crypto', query: 'bitcoin price', blurb: 'A read on risk appetite beyond stocks.' },
  { id: 'politics', title: 'Elections and policy', query: 'election', blurb: 'Political outcomes that change rules and spending.' },
]

export interface OddsMarket {
  question: string
  leading: string
  probability: number
  change1d: number | null
  change1w: number | null
  volume: number
  volume24h: number | null
  liquidity: number
  ends: string | null
  url: string
  thin: boolean
  /** The event this market belongs to, with its totals. */
  eventTitle: string
  eventVolume: number | null
  openInterest: number | null
  /** 0 to 1: how evenly split the crowd is (Polymarket's own score). */
  contested: number | null
  /** True when the event's outcomes are mutually exclusive, so their probabilities add to 100%. */
  exclusive: boolean
  /** Short outcome name inside its event, such as "50+ bps decrease". */
  label: string | null
  change1m: number | null
  /** Gap between best buy and sell price, as a probability. Wide means thin trading. */
  spread: number | null
  /** Who decides the outcome (host name), when stated. */
  source: string | null
}

export interface OddsTopic { id: string; title: string; blurb: string; markets: OddsMarket[]; error?: string }
export interface OddsResult { fetchedAt: string; topics: OddsTopic[] }

const THIN_BELOW = 10_000
const PER_TOPIC = 8

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Gamma sends arrays as JSON text ("[\"Yes\", \"No\"]"); anything else is unreadable. */
const jsonArray = (v: unknown): unknown[] | null => {
  if (Array.isArray(v)) return v
  if (typeof v !== 'string') return null
  try {
    const p: unknown = JSON.parse(v)
    return Array.isArray(p) ? p : null
  } catch {
    return null
  }
}

const host = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null
  try {
    return new URL(v).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

/** Polymarket sometimes sends a question twice back to back; keep one copy. */
function singleQuestion(q: string): string {
  const t = q.trim()
  for (let k = Math.floor(t.length / 2) - 1; k <= Math.ceil(t.length / 2); k++) {
    const a = t.slice(0, k).trim()
    if (a.length >= 10 && a === t.slice(k).trim()) return a
  }
  return t
}

function readMarket(raw: Record<string, unknown>, ev: Record<string, unknown>): OddsMarket | null {
  const slug = ev.slug as string
  if (raw.closed === true || typeof raw.question !== 'string') return null
  const names = jsonArray(raw.outcomes)
  const prices = jsonArray(raw.outcomePrices)?.map(num)
  if (!names || !prices || names.length !== prices.length || prices.length < 2 || prices.some((p) => p === null)) return null
  const ps = prices as number[]
  const yesNo = names.length === 2 && String(names[0]).toLowerCase() === 'yes'
  const at = yesNo ? 0 : ps.indexOf(Math.max(...ps))
  const volume = num(raw.volume) ?? 0
  const liquidity = num(raw.liquidity)
  const end = typeof raw.endDate === 'string' ? raw.endDate.slice(0, 10) : null
  return {
    question: singleQuestion(raw.question),
    leading: String(names[at]),
    probability: ps[at],
    change1d: num(raw.oneDayPriceChange),
    change1w: num(raw.oneWeekPriceChange),
    volume,
    volume24h: num(raw.volume24hr),
    liquidity: liquidity ?? 0,
    ends: end && /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : null,
    url: `https://polymarket.com/event/${slug}`,
    thin: (liquidity ?? volume) < THIN_BELOW,
    eventTitle: typeof ev.title === 'string' ? ev.title : singleQuestion(raw.question),
    eventVolume: num(ev.volume),
    openInterest: num(ev.openInterest),
    contested: num(ev.competitive),
    exclusive: ev.negRisk === true,
    label: typeof raw.groupItemTitle === 'string' && raw.groupItemTitle ? raw.groupItemTitle : null,
    change1m: num(raw.oneMonthPriceChange),
    spread: num(raw.spread),
    source: host(raw.resolutionSource),
  }
}

/** Biggest events first, and inside each event its busiest few open markets. */
export function pickMarkets(data: unknown, opts: { perEvent?: number } = {}): OddsMarket[] {
  const perEvent = opts.perEvent ?? 3
  const events = (data as { events?: unknown } | null)?.events
  if (!Array.isArray(events)) return []
  const ranked = (events as Record<string, unknown>[])
    .filter((e) => e && typeof e.slug === 'string' && Array.isArray(e.markets))
    .sort((a, b) => (num(b.volume) ?? 0) - (num(a.volume) ?? 0))
  const out: OddsMarket[] = []
  for (const e of ranked) {
    const read = (e.markets as Record<string, unknown>[])
      .map((m) => readMarket(m, e))
      .filter((m): m is OddsMarket => m !== null)
      .sort((a, b) => b.volume - a.volume)
    out.push(...read.slice(0, perEvent))
  }
  return out
}

export interface OddsDeps { fetchText: (url: string) => Promise<string>; base?: string }

export async function loadOdds(deps: OddsDeps, now: Date = new Date()): Promise<OddsResult> {
  const base = deps.base ?? 'https://gamma-api.polymarket.com'
  const topics = await Promise.all(
    TOPICS.map(async (t): Promise<OddsTopic> => {
      const head = { id: t.id, title: t.title, blurb: t.blurb }
      try {
        const url = `${base}/public-search?q=${encodeURIComponent(t.query)}&events_status=active&limit_per_type=6`
        const markets = pickMarkets(JSON.parse(await deps.fetchText(url)) as unknown).slice(0, PER_TOPIC)
        return { ...head, markets }
      } catch (e) {
        return { ...head, markets: [], error: e instanceof Error ? e.message : String(e) }
      }
    }),
  )
  return { fetchedAt: now.toISOString(), topics }
}
const LEGAL = /\b(incorporated|inc|corporation|corp|company|co|holdings|group|ltd|limited|plc|llc|class [a-c]|the)\b\.?,?/gi

/** "Apple Inc." -> "Apple": what people actually write in a market question. */
export function searchName(legal: string): string {
  return legal.replace(LEGAL, ' ').replace(/[\s,.]+/g, ' ').trim()
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Open markets whose question names the company as a whole word. Short names match too much to trust. */
export function companyMarkets(data: unknown, name: string): OddsMarket[] {
  const n = searchName(name)
  if (n.length < 3) return []
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(n)})($|[^\\p{L}\\p{N}])`, 'iu')
  // The name must be written with a capital: "Snap" the company, not "a snap election".
  const named = (q: string) => { const hit = re.exec(q)?.[2]; return hit !== undefined && /^\p{Lu}/u.test(hit) }
  return pickMarkets(data, { perEvent: 4 }).filter((m) => named(m.question)).slice(0, 6)
}

export async function loadCompanyOdds(deps: OddsDeps, name: string): Promise<OddsMarket[]> {
  const n = searchName(name)
  if (n.length < 3) return []
  const base = deps.base ?? 'https://gamma-api.polymarket.com'
  const url = `${base}/public-search?q=${encodeURIComponent(n)}&events_status=active&limit_per_type=8`
  return companyMarkets(JSON.parse(await deps.fetchText(url)) as unknown, n)
}