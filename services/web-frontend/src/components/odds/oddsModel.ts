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