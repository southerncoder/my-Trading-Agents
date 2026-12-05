const DAY = 86_400_000

/** Whole calendar days between two instants, by UTC date, so "yesterday" means the same thing all day. */
function daysBetween(thenMs: number, nowMs: number): number {
  return Math.floor(nowMs / DAY) - Math.floor(thenMs / DAY)
}

/** "today", "yesterday", "3 days ago", "3 weeks ago", "4 months ago"; empty when the date cannot be read. */
export function ageLabel(iso: string, now: string | number = Date.now()): string {
  const then = Date.parse(iso)
  const at = typeof now === 'number' ? now : Date.parse(now)
  if (Number.isNaN(then) || Number.isNaN(at)) return ''
  const d = Math.max(0, daysBetween(then, at))
  if (d === 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`
  return `${Math.floor(d / 30)} months ago`
}

/** How old the newest of a block's items is, for its heading; empty when none is dated. */
export function newestLabel(dates: Array<string | null | undefined>, now: string | number = Date.now()): string {
  const valid = dates.filter((d): d is string => !!d && !Number.isNaN(Date.parse(d)))
  if (!valid.length) return ''
  const newest = valid.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a))
  const age = ageLabel(newest, now)
  return age ? `newest item ${age}` : ''
}