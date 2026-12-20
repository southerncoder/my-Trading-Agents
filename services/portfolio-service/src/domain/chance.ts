/**
 * The measured chance that a stock beats SPY over the next 5 sessions. It starts at 50% and moves only with how calls of
 * the same kind turned out. No model is asked. Only results already known on the night are used, so a chance worked out
 * for an old night is the one that night could have had.
 *
 * How often stocks in the same price setup beat SPY is worked out beside it (priceChance) but does not move the chance:
 * tested week by week on three years of prices it did slightly worse than always saying 50%. It is saved and graded each
 * night, so a signal has to beat the coin flip on new nights before it gets a say.
 */
export interface DayClose {
  date: string
  close: number
}

export type CallGroup = 'buy_now' | 'not_now' | 'sell'
export type Move = 'ahead' | 'level' | 'behind'

export interface Setup {
  /** Last 5 sessions against SPY: more than 2 points ahead or behind, or level. */
  move: Move
  aboveLongAverage: boolean
  /** Points against SPY over the last 5 sessions. */
  movedPct: number
}

export interface PastCall {
  date: string
  ticker: string
  group: CallGroup
}

export interface Chance {
  chance: number
  priceChance: number
  group: CallGroup
  setup: Setup
  pastCalls: number
  pastWins: number
  pastNights: number
}

export const HORIZON = 5
const LONG_AVERAGE = 200
const LEVEL_PCT = 2
/** Price setups: this many separate 5-session windows count for as much as the overall rate. */
const SETUP_PRIOR_WINDOWS = 50
/** Calls: this many scored calls count for as much as the 50% start, so 20 calls barely move the chance. */
const CALL_PRIOR = 200
const START = 0.5
/** Fewer scored nights than this (about 12 separate weeks) is too early to read much into the call record. */
export const ENOUGH_NIGHTS = 60

export function callGroup(decision: string, actionNow: string | null): CallGroup {
  if (decision === 'SELL') return 'sell'
  return decision === 'BUY' && actionNow === 'enter_now' ? 'buy_now' : 'not_now'
}

interface Outcome {
  date: string
  /** The day the 5-session result was known. */
  known: string
  key: string
  won: boolean
}

const keyOf = (s: Setup) => `${s.move}|${s.aboveLongAverage}`

export interface ChanceModel {
  /** Null when the stock has too little history (200 sessions) or no price near the night. */
  chanceFor(ticker: string, date: string, group: CallGroup): Chance | null
  /** Points against SPY over the 5 sessions after the night; null until they have passed. */
  resultOf(ticker: string, date: string): number | null
}

/** `asOf` is the night whose knowledge is used: later results are left out. */
export function buildChanceModel(prices: ReadonlyMap<string, readonly DayClose[]>, spy: readonly DayClose[], calls: readonly PastCall[], asOf: string): ChanceModel {
  const spyOn = new Map(spy.map((b) => [b.date, b.close]))
  // Only days SPY also has, so "5 sessions" means the same days for both.
  const series = new Map([...prices].filter(([t]) => t !== 'SPY').map(([t, bars]) => [t, bars.filter((b) => spyOn.has(b.date))]))

  const against = (bars: readonly DayClose[], from: number, to: number): number =>
    (bars[to].close / bars[from].close - spyOn.get(bars[to].date)! / spyOn.get(bars[from].date)!) * 100

  const averages = new Map([...series].map(([t, bars]) => {
    const out: (number | null)[] = []
    let sum = 0
    bars.forEach((b, i) => {
      sum += b.close - (i >= LONG_AVERAGE ? bars[i - LONG_AVERAGE].close : 0)
      out.push(i >= LONG_AVERAGE - 1 ? sum / LONG_AVERAGE : null)
    })
    return [t, out]
  }))
  const setupAt = (ticker: string, i: number): Setup | null => {
    const bars = series.get(ticker)!
    const average = averages.get(ticker)![i]
    if (average === null || average === undefined) return null
    const movedPct = against(bars, i - HORIZON, i)
    return { move: movedPct > LEVEL_PCT ? 'ahead' : movedPct < -LEVEL_PCT ? 'behind' : 'level', aboveLongAverage: bars[i].close > average, movedPct }
  }
  /** The last session on or before the night, unless the prices stop more than a long weekend earlier. */
  const indexOn = (ticker: string, date: string): number => {
    const bars = series.get(ticker) ?? []
    let i = bars.length - 1
    while (i >= 0 && bars[i].date > date) i--
    return i >= 0 && (Date.parse(date) - Date.parse(bars[i].date)) / 86_400_000 <= 5 ? i : -1
  }

  const outcomes: Outcome[] = []
  for (const [t, bars] of series) {
    for (let i = LONG_AVERAGE - 1; i + HORIZON < bars.length && bars[i + HORIZON].date <= asOf; i++) {
      outcomes.push({ date: bars[i].date, known: bars[i + HORIZON].date, key: keyOf(setupAt(t, i)!), won: against(bars, i, i + HORIZON) > 0 })
    }
  }
  const share = (xs: readonly { won: boolean }[]) => (xs.length ? xs.filter((x) => x.won).length / xs.length : 0.5)
  const overall = share(outcomes)
  const byKey = new Map<string, Outcome[]>()
  for (const o of outcomes) {
    const list = byKey.get(o.key)
    if (list) list.push(o)
    else byKey.set(o.key, [o])
  }
  const rates = new Map([...byKey].map(([k, xs]) => {
    // Stocks move together and 5-session windows overlap, so days are counted in separate windows, not stock-days.
    const windows = new Set(xs.map((x) => x.date)).size / HORIZON
    return [k, overall + (share(xs) - overall) * (windows / (windows + SETUP_PRIOR_WINDOWS))]
  }))
  const priceChance = (s: Setup) => rates.get(keyOf(s)) ?? overall

  const record = new Map<CallGroup, { n: number; wins: number; nights: Set<string> }>()
  for (const c of calls) {
    const i = indexOn(c.ticker, c.date)
    const bars = series.get(c.ticker)
    if (i < 0 || !bars || i + HORIZON >= bars.length || bars[i + HORIZON].date > asOf || c.date >= asOf) continue
    const r = record.get(c.group) ?? { n: 0, wins: 0, nights: new Set<string>() }
    r.n++
    if (against(bars, i, i + HORIZON) > 0) r.wins++
    r.nights.add(c.date)
    record.set(c.group, r)
  }

  return {
    chanceFor(ticker, date, group) {
      const i = indexOn(ticker, date)
      const setup = i < 0 ? null : setupAt(ticker, i)
      if (!setup) return null
      const r = record.get(group)
      return {
        chance: ((r?.wins ?? 0) + START * CALL_PRIOR) / ((r?.n ?? 0) + CALL_PRIOR), priceChance: priceChance(setup), group, setup,
        pastCalls: r?.n ?? 0, pastWins: r?.wins ?? 0, pastNights: r?.nights.size ?? 0,
      }
    },
    resultOf(ticker, date) {
      const i = indexOn(ticker, date)
      const bars = series.get(ticker)
      return i < 0 || !bars || i + HORIZON >= bars.length ? null : against(bars, i, i + HORIZON)
    },
  }
}

export interface Grade {
  calls: number
  nights: number
  /** Average squared miss (Brier score): lower is better; always saying 50% scores 0.25. */
  score: number
  priceOnlyScore: number
  coinFlipScore: number
}

export function gradeChances(rows: readonly { date: string; chance: number; priceChance: number; won: boolean }[]): Grade | null {
  if (!rows.length) return null
  const miss = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + (f(r) - Number(r.won)) ** 2, 0) / rows.length
  return { calls: rows.length, nights: new Set(rows.map((r) => r.date)).size, score: miss((r) => r.chance), priceOnlyScore: miss((r) => r.priceChance), coinFlipScore: 0.25 }
}
