import { useEffect, useState } from 'react'
import { fetchChances, type Chance } from '../../services/portfolio'

const KIND: Record<Chance['group'], string> = { buy_now: '"buy now" calls', not_now: 'calls that did not buy', sell: 'sell calls' }

/** The measured chance as shown beside a call: the number, and the record it rests on. */
export function chanceText(c: Chance | null | undefined): { value: string; hint: string } {
  if (c === undefined) return { value: '…', hint: 'loading' }
  if (c === null) return { value: '—', hint: 'not measured for this call' }
  const record = c.pastCalls === 0 ? `no finished ${KIND[c.group]} yet` : `${c.pastWins} of ${c.pastCalls} past ${KIND[c.group]} did`
  return { value: `${Math.round(c.chance * 100)}%`, hint: c.early && c.pastCalls > 0 ? `too early to tell: ${record}` : record }
}

// One request per night, shared by every card that shows that night.
const nights = new Map<string, Promise<Chance[]>>()
function load(date: string): Promise<Chance[]> {
  const held = nights.get(date)
  if (held) return held
  const p = fetchChances(date)
  nights.set(date, p)
  // An empty or failed night is asked for again next time: it may be saved by then.
  p.then((rows) => rows.length || nights.delete(date), () => nights.delete(date))
  return p
}

/** Undefined while loading, null when this call has none. */
export function useChance(ticker: string, date: string | undefined): Chance | null | undefined {
  const key = `${ticker}|${date ?? ''}`
  const [got, setGot] = useState<{ key: string; chance: Chance | null } | null>(null)
  useEffect(() => {
    if (!date) return
    let live = true
    const done = (chance: Chance | null) => live && setGot({ key, chance })
    load(date).then((rows) => done(rows.find((r) => r.ticker === ticker) ?? null), () => done(null))
    return () => {
      live = false
    }
  }, [ticker, date, key])
  return got?.key === key ? got.chance : undefined
}
