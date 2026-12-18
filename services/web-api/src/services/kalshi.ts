/**
 * Kalshi odds, read-only, from the exchange's public market-data API (no key, no account). Kalshi is a US regulated
 * prediction market; its macro bets (Fed, CPI, recession, jobs) and per-company bets (EPS, revenue, earnings-call words)
 * are read into the same OddsMarket shape as Polymarket's, marked venue 'kalshi'.
 *
 * Every Kalshi market is a yes/no contract, so the side shown is always Yes. Ids and tokens carry a `kalshi:` prefix,
 * so they share the saved-odds tables with Polymarket's numeric ones without colliding.
 */
import { searchName, type OddsMarket } from './odds.js'

export const KALSHI_BASE = 'https://api.elections.kalshi.com/trade-api/v2'

export interface KalshiDeps { fetchText: (url: string) => Promise<string>; base?: string; now?: Date }

/**
 * Series read per topic, checked on 2026-12-18 for open events and real volume. Kalshi renames series now and then:
 * one with no open events simply yields nothing.
 */
export const KALSHI_SERIES: Record<string, string[]> = {
  fed: ['KXFEDDECISION', 'KXFED'], // the next meetings' decision ($4M on January), and the rate level after them
  recession: ['KXRECSSNBER'], // NBER-dated recession this year and next
  inflation: ['KXCPIYOY', 'KXCPICOREYOY', 'KXCPI'], // the next CPI print: headline and core year-on-year, month-on-month
  crypto: ['KXBTCMAXY'], // Bitcoin's high this year
  stocks: ['KXINXY'], // where the S&P 500 closes the year
  yields: ['KX10YRDIRHM', 'KX10Y2Y'], // how high the 10-year goes this month; the 10Y-2Y spread (both thin)
  jobs: ['KXPAYROLLS', 'KXU3', 'KXGDP'], // the next payrolls and unemployment prints; GDP growth
}

const THIN_BELOW = 10_000
const PER_EVENT = 3
const EVENTS_PER_SERIES = 2
const MIN_DAYS_LEFT = 2
export const KALSHI_PER_TOPIC = 9
const KALSHI_PER_COMPANY = 6
const MAX_COMPANY_SERIES = 4

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const host = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null
  try {
    return new URL(v).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

export const isKalshiId = (s: string) => /^kalshi:[A-Z0-9][A-Z0-9._-]{0,99}$/.test(s)
export const isKalshiToken = (s: string) => /^kalshi:[A-Z0-9][A-Z0-9._-]{0,59}:[A-Z0-9][A-Z0-9._-]{0,99}$/.test(s)
/** kalshi:SERIES:MARKET -> its parts; the series is kept so the price history needs no extra lookup. */
export function splitToken(token: string): { series: string; ticker: string } | null {
  if (!isKalshiToken(token)) return null
  const [, series, ticker] = token.split(':')
  return { series, ticker }
}

type Raw = Record<string, unknown>

/**
 * The probability the Yes side trades at: the middle of the best bid and ask when the gap is at most 10 cents,
 * otherwise the last trade (a wide gap says little about where the crowd stands). A last price of 0 means it has never
 * traded (the lowest trade is a cent), so without quotes such a market has no price at all, not a 0% one.
 */
export function yesProbability(m: Raw): number | null {
  const bid = num(m.yes_bid_dollars), ask = num(m.yes_ask_dollars), last = num(m.last_price_dollars)
  if (bid !== null && ask !== null && ask > 0 && ask - bid <= 0.1) return (bid + ask) / 2
  return last !== null && last > 0 ? last : null
}

/** The kalshi.com page of a series, with the event as its anchor so each event keeps its own address (and identity). */
export const kalshiUrl = (series: string, event: string) => `https://kalshi.com/markets/${series.toLowerCase()}#${event.toLowerCase()}`

function readMarket(m: Raw, ev: Raw, eventVolume: number, eventOi: number): OddsMarket | null {
  if (m.status !== 'active' || typeof m.title !== 'string' || typeof m.ticker !== 'string') return null
  const p = yesProbability(m)
  if (p === null || p < 0 || p > 1) return null
  const series = String(ev.series_ticker ?? '')
  const last = num(m.last_price_dollars), prev = num(m.previous_price_dollars)
  const bid = num(m.yes_bid_dollars), ask = num(m.yes_ask_dollars)
  const oi = num(m.open_interest_fp) ?? 0
  const end = typeof m.close_time === 'string' ? m.close_time.slice(0, 10) : null
  const sources = Array.isArray(ev.settlement_sources) ? (ev.settlement_sources as Raw[]) : []
  const label = typeof m.yes_sub_title === 'string' && m.yes_sub_title.trim() ? m.yes_sub_title.trim() : null
  return {
    venue: 'kalshi',
    question: m.title.trim(),
    leading: 'Yes',
    probability: p,
    change1d: last !== null && prev !== null && prev > 0 ? last - prev : null,
    change1w: null,
    volume: num(m.volume_fp) ?? 0,
    volume24h: num(m.volume_24h_fp),
    // Kalshi publishes no liquidity figure; open interest (the money still at stake) stands in for it.
    liquidity: oi,
    ends: end && /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : null,
    url: kalshiUrl(series, String(ev.event_ticker ?? m.event_ticker ?? '')),
    thin: oi < THIN_BELOW,
    eventTitle: typeof ev.title === 'string' ? ev.title : m.title,
    eventVolume,
    openInterest: eventOi,
    contested: null,
    exclusive: ev.mutually_exclusive === true,
    label,
    change1m: null,
    spread: bid !== null && ask !== null && ask > 0 ? Math.max(ask - bid, 0) : null,
    source: host(sources[0]?.url),
    id: `kalshi:${m.ticker}`,
    token: series ? `kalshi:${series}:${m.ticker}` : null,
  }
}

/**
 * One event's markets worth showing. Outcomes that exclude each other (a Fed decision, a price bucket): the likeliest
 * few, which carry most of the 100%. A ladder of thresholds ("above 0.2%", "above 0.3%"...): the few nearest a coin
 * flip, where the crowd is split and the line says the most, busiest first on a tie, shown in the ladder's order.
 */
export function readEvent(ev: unknown, perEvent = PER_EVENT): OddsMarket[] {
  const e = ev as Raw | null
  if (!e || !Array.isArray(e.markets)) return []
  const raw = e.markets as Raw[]
  const eventVolume = raw.reduce((a, m) => a + (num(m.volume_fp) ?? 0), 0)
  const eventOi = raw.reduce((a, m) => a + (num(m.open_interest_fp) ?? 0), 0)
  // Some events give every market the same title ("What will Apple say during their next earnings call?") and put the
  // outcome only in its label; the label then joins the question, which is a bet's identity (with its address).
  const titles = new Map<string, number>()
  for (const m of raw) if (typeof m.title === 'string') titles.set(m.title.trim(), (titles.get(m.title.trim()) ?? 0) + 1)
  const read = raw.map((m) => readMarket(m, e, eventVolume, eventOi)).filter((m): m is OddsMarket => m !== null)
    .map((m) => ((titles.get(m.question) ?? 0) > 1 && m.label ? { ...m, question: `${m.question} (${m.label})` } : m))
  // Still the same words (no label, or a repeated one): the market's own code tells them apart, or only one would be saved.
  const asked = new Map<string, number>()
  for (const m of read) asked.set(m.question, (asked.get(m.question) ?? 0) + 1)
  for (const m of read) if ((asked.get(m.question) ?? 0) > 1) m.question = `${m.question} (${(m.id ?? '').split('-').pop()})`
  if (e.mutually_exclusive === true) return [...read].sort((a, b) => b.probability - a.probability).slice(0, perEvent)
  const keep = new Set([...read].sort((a, b) => Math.abs(a.probability - 0.5) - Math.abs(b.probability - 0.5) || b.volume - a.volume).slice(0, perEvent))
  return read.filter((m) => keep.has(m))
}

/** The events of a series worth showing: open ones that close soonest, but not within two days (they settle before anyone reads the page). */
export function pickEvents(data: unknown, now: Date, n = EVENTS_PER_SERIES): unknown[] {
  const events = (data as { events?: unknown } | null)?.events
  if (!Array.isArray(events)) return []
  const cutoff = now.getTime() + MIN_DAYS_LEFT * 86_400_000
  const closes = (e: Raw) => {
    const ts = (Array.isArray(e.markets) ? (e.markets as Raw[]) : [])
      .filter((m) => m.status === 'active' && typeof m.close_time === 'string')
      .map((m) => Date.parse(m.close_time as string))
      .filter((t) => Number.isFinite(t) && t >= cutoff)
    return ts.length ? Math.min(...ts) : null
  }
  return (events as Raw[])
    .map((e) => ({ e, at: e && typeof e === 'object' ? closes(e) : null }))
    .filter((x): x is { e: Raw; at: number } => x.at !== null)
    .sort((a, b) => a.at - b.at)
    .slice(0, n)
    .map((x) => x.e)
}

const eventsUrl = (base: string, series: string) =>
  `${base}/events?series_ticker=${encodeURIComponent(series)}&status=open&with_nested_markets=true&limit=50`

/** A topic's Kalshi markets, series by series in the order given. A series that fails fails the whole call, so the topic can say Kalshi was down. */
export async function loadKalshiTopic(deps: KalshiDeps, series: string[], cap = KALSHI_PER_TOPIC): Promise<OddsMarket[]> {
  const base = deps.base ?? KALSHI_BASE
  const now = deps.now ?? new Date()
  const out: OddsMarket[] = []
  for (const s of series) {
    const data = JSON.parse(await deps.fetchText(eventsUrl(base, s))) as unknown
    for (const e of pickEvents(data, now)) out.push(...readEvent(e))
  }
  return out.slice(0, cap)
}

export interface KalshiSeries { ticker: string; title: string; frequency?: string }

/** Kalshi's company and finance series (about 3,600, a few MB): fetched once a day by the caller and kept. */
export async function loadKalshiSeries(deps: KalshiDeps): Promise<KalshiSeries[]> {
  const base = deps.base ?? KALSHI_BASE
  const seen = new Map<string, KalshiSeries>()
  for (const c of ['Companies', 'Financials']) {
    const body = JSON.parse(await deps.fetchText(`${base}/series?category=${c}`)) as { series?: unknown }
    for (const s of Array.isArray(body.series) ? (body.series as Raw[]) : []) {
      if (typeof s.ticker === 'string' && typeof s.title === 'string') {
        seen.set(s.ticker, { ticker: s.ticker, title: s.title, frequency: typeof s.frequency === 'string' ? s.frequency : undefined })
      }
    }
  }
  return [...seen.values()]
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The series about one company, most useful first: EPS, revenue, revenue guidance, earnings-call words, a CEO change,
 * then the company's quarterly KPI series and one-off bets whose title names it (written with a capital, as for Polymarket).
 * The plain KX<ticker> series counts only when its title names the company, so a ticker that is also a word does not match.
 */
export function companySeries(all: KalshiSeries[], ticker: string, name: string): string[] {
  const t = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!t) return []
  const by = new Map(all.map((s) => [s.ticker, s]))
  const n = searchName(name)
  const re = n.length >= 3 ? new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(n)})($|[^\\p{L}\\p{N}])`, 'iu') : null
  const names = (title: string) => { const hit = re?.exec(title)?.[2]; return hit !== undefined && /^\p{Lu}/u.test(hit) }
  const out: string[] = []
  for (const s of [`KX${t}EPS`, `KX${t}REV`, `KX${t}GUIDREV`, `KXEARNINGSMENTION${t}`, `KX${t}CEOCHANGE`]) if (by.has(s)) out.push(s)
  const kpi = by.get(`KX${t}`)
  if (kpi && names(kpi.title)) out.push(kpi.ticker)
  for (const s of all) {
    if (s.ticker.startsWith('KX') && !out.includes(s.ticker) && (s.frequency === 'custom' || s.frequency === 'one_off') && names(s.title)) out.push(s.ticker)
  }
  // Each series is one throttled call, and the nightly run asks for every ticker: four is enough to find what is open.
  return out.slice(0, MAX_COMPANY_SERIES)
}

/** Open Kalshi bets about one company (often none). A series that fails is skipped, the others still stand, and `failed` says so. */
export async function loadKalshiCompany(deps: KalshiDeps, all: KalshiSeries[], ticker: string, name: string): Promise<{ markets: OddsMarket[]; failed: string[] }> {
  const base = deps.base ?? KALSHI_BASE
  const now = deps.now ?? new Date()
  const out: OddsMarket[] = []
  const failed: string[] = []
  for (const s of companySeries(all, ticker, name)) {
    if (out.length >= KALSHI_PER_COMPANY) break
    try {
      const data = JSON.parse(await deps.fetchText(eventsUrl(base, s))) as unknown
      for (const e of pickEvents(data, now, 1)) out.push(...readEvent(e, 2))
    } catch {
      failed.push(s)
    }
  }
  return { markets: out.slice(0, KALSHI_PER_COMPANY), failed }
}

/** Loads once and keeps the answer for ttlMs. Callers that arrive while it loads share that load; a failure is not kept. */
export function shared<T>(load: () => Promise<T>, ttlMs: number, now: () => number = Date.now): () => Promise<T> {
  let kept: { at: number; value: Promise<T> } | null = null
  return () => {
    if (kept && now() - kept.at <= ttlMs) return kept.value
    const mine = { at: now(), value: load() }
    kept = mine
    mine.value.catch(() => { if (kept === mine) kept = null })
    return mine.value
  }
}

/**
 * fetchText for Kalshi, one request at a time and spaced out: its unauthenticated limit is unpublished and refused
 * us at about two requests a second. A refusal (429, which carries no Retry-After) is retried after a growing wait.
 */
export function throttled(
  fetchText: (url: string) => Promise<string>,
  o: { gapMs?: number; retryMs?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): (url: string) => Promise<string> {
  const gap = o.gapMs ?? 700
  const waits = o.retryMs ?? [2_000, 5_000, 10_000]
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let chain: Promise<unknown> = Promise.resolve()
  let lastAt = 0
  const once = async (url: string): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
      const wait = lastAt + gap - Date.now()
      if (wait > 0) await sleep(wait)
      lastAt = Date.now()
      try {
        return await fetchText(url)
      } catch (e) {
        const refused = e instanceof Error && /\banswered 429$/.test(e.message)
        if (!refused || attempt >= waits.length) throw e
        await sleep(waits[attempt])
      }
    }
  }
  return (url: string) => {
    const run = chain.then(() => once(url))
    chain = run.catch(() => undefined)
    return run
  }
}
