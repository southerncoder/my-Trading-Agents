import type { Results } from '../../services/portfolio'

type Pos = Results['positions'][number]

/** A shadow position's return minus SPY's over the same days, rounded to 2 places; null when SPY has no price yet. */
export const excessOf = (p: Pos) => (p.spyReturnPct === null ? null : Math.round((p.returnPct - p.spyReturnPct) * 100) / 100)
