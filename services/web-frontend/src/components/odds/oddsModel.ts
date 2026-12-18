/** Probability as a whole percent; the very ends are not rounded up to certainty. */
export function fmtOddsPct(p: number): string {
  if (p > 0 && p < 0.01) return '<1%'
  if (p < 1 && p > 0.99) return '>99%'
  return `${Math.round(p * 100)}%`
}

/** A change in probability, in percentage points. */
export function fmtPoints(change: number | null | undefined): string {
  if (change === null || change === undefined || !Number.isFinite(change)) return '–'
  const pts = Math.round(change * 100)
  if (pts === 0) return '0 pts'
  return `${pts > 0 ? '+' : '-'}${Math.abs(pts)} pts`
}

export function fmtMoney(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`
  return `$${Math.round(n)}`
}
export interface TrendPoint { night: string; probability: number }
export interface Trend { url: string; question: string; points: TrendPoint[] }

export const trendKey = (url: string, question: string) => `${url}\u0000${question}`

/** Trends by market, found with trendKey(url, question). */
export function trendIndex(trends: Trend[]): Map<string, TrendPoint[]> {
  return new Map(trends.map((t) => [trendKey(t.url, t.question), t.points]))
}

/** A line to draw and the change since the first night saved, or null when there is not yet a second night. */
export function trendSummary(points: TrendPoint[] | undefined): { values: number[]; since: string; change: number } | null {
  if (!points || points.length < 2) return null
  return { values: points.map((p) => p.probability), since: points[0].night, change: points[points.length - 1].probability - points[0].probability }
}
/** The change when it shows as at least one point, else null, so a non-move is not coloured like a move. */
export const pointsMove = (change: number | null | undefined): number | null => (change === null || change === undefined || Math.round(change * 100) === 0 ? null : change)

export type Venue = 'polymarket' | 'kalshi'
export type VenueFilter = 'all' | Venue
export const VENUE_NAME: Record<Venue, string> = { polymarket: 'Polymarket', kalshi: 'Kalshi' }
/** Colour per exchange, besides its name (the name carries the meaning; the colour only helps the eye). */
export const VENUE_COLOR: Record<Venue, string> = { polymarket: 'var(--viz-1, #2a78d6)', kalshi: 'var(--viz-2, #e0702c)' }

/** The exchange a bet is on. Nights saved before Kalshi was added carry no venue: they were all Polymarket. */
export const venueOf = (m: { venue?: Venue | null }): Venue => (m.venue === 'kalshi' ? 'kalshi' : 'polymarket')

export const fmtCount = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : `${Math.round(n)}`)

/**
 * How a bet's money reads on its venue. Polymarket reports dollars traded and the liquidity on the book; Kalshi counts
 * contracts traded ($1 each at settlement) and publishes open interest instead of liquidity. Never summed across venues.
 */
export function moneyLabels(m: { venue?: Venue | null; volume: number }): { traded: string; backingLabel: string; backingTip: string } {
  return venueOf(m) === 'kalshi'
    ? { traded: `${fmtCount(m.volume)} contracts`, backingLabel: 'Open interest', backingTip: 'Money still at stake in open contracts. Kalshi publishes no liquidity figure.' }
    : { traded: fmtMoney(m.volume), backingLabel: 'Backing it', backingTip: 'Money on the order book, ready to trade.' }
}

export interface OddsMarketLike {
  venue?: Venue | null
  question: string; leading: string; probability: number; volume: number; ends: string | null; url: string; thin: boolean
  eventTitle?: string | null; exclusive?: boolean | null; label?: string | null; source?: string | null
  change1d?: number | null; change1w?: number | null; change1m?: number | null
}
export interface OddsTopicLike<M extends OddsMarketLike = OddsMarketLike> { id: string; title: string; markets: M[] }

export type MarketGroup<M extends OddsMarketLike = OddsMarketLike> =
  | { kind: 'ladder'; title: string; url: string; items: M[] }
  | { kind: 'single'; market: M }

/** Outcomes of one event that exclude each other (their chances add to about 100%) become a ladder, biggest first; the rest stay single. */
export function groupMarkets<M extends OddsMarketLike>(markets: M[]): MarketGroup<M>[] {
  const byUrl = new Map<string, M[]>()
  for (const m of markets) if (m.exclusive) byUrl.set(m.url, [...(byUrl.get(m.url) ?? []), m])
  const out: MarketGroup<M>[] = []
  const done = new Set<string>()
  for (const m of markets) {
    const peers = m.exclusive ? byUrl.get(m.url) : undefined
    if (peers && peers.length >= 2) {
      if (done.has(m.url)) continue
      done.add(m.url)
      out.push({ kind: 'ladder', title: m.eventTitle || m.question, url: m.url, items: [...peers].sort((a, b) => b.probability - a.probability) })
    } else out.push({ kind: 'single', market: m })
  }
  return out
}

/** Rough dollars traded, only to rank bets across venues: a Kalshi contract costs its price, not the $1 it can pay. */
const tradedDollars = (m: OddsMarketLike) => (venueOf(m) === 'kalshi' ? m.volume * m.probability : m.volume)

/** Headline figures for the cards above the topics. today is YYYY-MM-DD, passed in so this stays pure. */
export function summarizeOdds<M extends OddsMarketLike>(topics: OddsTopicLike<M>[], today: string) {
  const all = topics.flatMap((t) => t.markets)
  const solid = all.filter((m) => !m.thin)
  const best = <T,>(rows: T[], score: (m: T) => number): T | null => rows.reduce<T | null>((a, m) => (a === null || score(m) < score(a) ? m : a), null)
  return {
    total: all.length,
    thinCount: all.filter((m) => m.thin).length,
    mostTraded: best(all, (m) => -tradedDollars(m)),
    tossUp: best(solid, (m) => Math.abs(m.probability - 0.5)),
    settlesNext: best(all.filter((m) => m.ends !== null && m.ends >= today), (m) => Date.parse(m.ends as string)),
  }
}

/** True when every word of the search appears somewhere in the market's text (question, outcome, event, source, plus any extra such as a ticker). */
export function matchesQuery(m: OddsMarketLike, query: string, extra = ''): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = [m.question, m.label, m.eventTitle, m.source, extra].filter(Boolean).join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}

/** True when the bet is on the venue picked ('all' takes both). */
export const onVenue = (m: { venue?: Venue | null }, venue: VenueFilter = 'all'): boolean => venue === 'all' || venueOf(m) === venue

export function filterTopics<M extends OddsMarketLike>(topics: OddsTopicLike<M>[], o: { topic: string; hideThin: boolean; query?: string; venue?: VenueFilter }): OddsTopicLike<M>[] {
  const narrowed = (o.query ?? '').trim() !== '' || (o.venue ?? 'all') !== 'all'
  return topics
    .filter((t) => o.topic === 'all' || t.id === o.topic)
    .map((t) => ({ ...t, markets: t.markets.filter((m) => (!o.hideThin || !m.thin) && onVenue(m, o.venue) && matchesQuery(m, o.query ?? '', t.title)) }))
    // With a search or a venue on, a topic with no hits is dropped rather than shown as an empty heading.
    .filter((t) => !narrowed || t.markets.length > 0)
}

export type MoveWindow = 'day' | 'week' | 'month'
const MOVE_FIELD = { day: 'change1d', week: 'change1w', month: 'change1m' } as const

/** The bets that moved most over a window, either way, leaving out thin markets and moves that round to nothing. */
export function topMovers<M extends OddsMarketLike>(markets: M[], window: MoveWindow, n: number): M[] {
  const field = MOVE_FIELD[window]
  return markets
    .filter((m) => !m.thin && pointsMove(m[field]) !== null)
    .sort((a, b) => Math.abs(b[field] ?? 0) - Math.abs(a[field] ?? 0))
    .slice(0, n)
}

export interface CalibrationBin { lo: number; n: number; avgProb: number; hitRate: number }
export interface Calibration { n: number; brier: number | null; bins: CalibrationBin[] }

/** How sure the crowd was against how often it was right, in 10-point bins (empty ones left out), with the Brier score (lower is better). */
export function calibrate(rows: { probability: number; won: boolean }[]): Calibration {
  if (rows.length === 0) return { n: 0, brier: null, bins: [] }
  const buckets = new Map<number, { probs: number[]; wins: number }>()
  let sq = 0
  for (const r of rows) {
    const idx = Math.min(Math.floor(r.probability * 10), 9)
    const b = buckets.get(idx) ?? { probs: [], wins: 0 }
    b.probs.push(r.probability)
    if (r.won) b.wins += 1
    buckets.set(idx, b)
    sq += (r.probability - (r.won ? 1 : 0)) ** 2
  }
  const bins = [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([idx, b]) => ({ lo: idx / 10, n: b.probs.length, avgProb: b.probs.reduce((x, y) => x + y, 0) / b.probs.length, hitRate: b.wins / b.probs.length }))
  return { n: rows.length, brier: sq / rows.length, bins }
}

/** The same grading for each venue on its own, so one exchange's record is not hidden inside the other's. */
export function calibrateByVenue(rows: { probability: number; won: boolean; venue?: Venue | null }[]): Record<Venue, Calibration> {
  return {
    polymarket: calibrate(rows.filter((r) => venueOf(r) === 'polymarket')),
    kalshi: calibrate(rows.filter((r) => venueOf(r) === 'kalshi')),
  }
}

export interface PricePointLike { day: string; p: number }

/** The line for a market: a month of daily prices when we have them, else the nights we saved, else nothing. */
export function marketLine(
  m: { token?: string | null; url: string; question: string },
  prices: Map<string, PricePointLike[]>,
  trends: Map<string, TrendPoint[]>,
): { values: number[]; since: string; change: number } | null {
  const history = m.token ? prices.get(m.token) : undefined
  if (history && history.length >= 2) {
    return { values: history.map((p) => p.p), since: history[0].day, change: history[history.length - 1].p - history[0].p }
  }
  return trendSummary(trends.get(trendKey(m.url, m.question)))
}

/** The night asked for in the address (?date=YYYY-MM-DD): a real date, or undefined so a bad link shows the live odds. */
export function nightParam(v: string | null | undefined): string | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined
  const d = new Date(v + 'T00:00:00Z')
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v
}

/** Bets to look up on the US site: one per event (its address, title and the day it ends), leaving out links already on polymarket.us. */
export function usLinkRequests(markets: Array<Pick<OddsMarketLike, 'url' | 'question' | 'ends' | 'eventTitle' | 'venue'>>): Array<{ url: string; title: string; ends: string | null }> {
  const out = new Map<string, { url: string; title: string; ends: string | null }>()
  for (const m of markets) {
    // Only polymarket.com bets have a US twin to look up; Kalshi is a US exchange already.
    if (venueOf(m) !== 'polymarket' || out.has(m.url) || /^https?:\/\/(www\.)?polymarket\.us\//.test(m.url)) continue
    // Words only: the server matches titles without punctuation, so nothing else needs to travel.
    out.set(m.url, { url: m.url, title: (m.eventTitle || m.question).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), ends: m.ends })
  }
  return [...out.values()]
}

/**
 * Where a bet's link opens: its polymarket.us page when the US site has the bet (readers are in the US), otherwise the
 * direct polymarket.com page. Always the bet itself, never a search. The stored .com address stays as the bet's identity.
 */
export function browseUrl(m: { url: string; venue?: Venue | null }, us?: Record<string, string>): string {
  return venueOf(m) === 'kalshi' ? m.url : (us?.[m.url] ?? m.url)
}
