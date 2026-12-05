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

export interface OddsMarketLike {
  question: string; leading: string; probability: number; volume: number; ends: string | null; url: string; thin: boolean
  eventTitle?: string | null; exclusive?: boolean | null; label?: string | null; source?: string | null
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

/** Headline figures for the cards above the topics. today is YYYY-MM-DD, passed in so this stays pure. */
export function summarizeOdds<M extends OddsMarketLike>(topics: OddsTopicLike<M>[], today: string) {
  const all = topics.flatMap((t) => t.markets)
  const solid = all.filter((m) => !m.thin)
  const best = <T,>(rows: T[], score: (m: T) => number): T | null => rows.reduce<T | null>((a, m) => (a === null || score(m) < score(a) ? m : a), null)
  return {
    total: all.length,
    thinCount: all.filter((m) => m.thin).length,
    mostTraded: best(all, (m) => -m.volume),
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

export function filterTopics<M extends OddsMarketLike>(topics: OddsTopicLike<M>[], o: { topic: string; hideThin: boolean; query?: string }): OddsTopicLike<M>[] {
  const searching = (o.query ?? '').trim() !== ''
  return topics
    .filter((t) => o.topic === 'all' || t.id === o.topic)
    .map((t) => ({ ...t, markets: t.markets.filter((m) => (!o.hideThin || !m.thin) && matchesQuery(m, o.query ?? '', t.title)) }))
    // With a search on, a topic with no hits is dropped rather than shown as an empty heading.
    .filter((t) => !searching || t.markets.length > 0)
}
