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
