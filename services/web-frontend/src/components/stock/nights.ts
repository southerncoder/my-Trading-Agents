/** The night in a `?date=` value, or undefined when it is missing or not a real YYYY-MM-DD. */
export function validDate(raw: string | null | undefined): string | undefined {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined
  const d = new Date(`${raw}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? undefined : raw
}

/** The night before (-1) or after (+1) `current` among the nights on record; undefined at either end or for an unknown night. */
export function stepNight(nights: string[], current: string, dir: -1 | 1): string | undefined {
  const sorted = [...nights].sort()
  const i = sorted.indexOf(current)
  return i < 0 ? undefined : sorted[i + dir]
}
