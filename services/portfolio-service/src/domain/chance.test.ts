import { describe, expect, it } from 'vitest'
import { buildChanceModel, callGroup, gradeChances, type DayClose, type PastCall } from './chance.js'

const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
const series = (n: number, price: (i: number) => number): DayClose[] => Array.from({ length: n }, (_, i) => ({ date: day(i), close: price(i) }))
const spy = series(400, () => 100)

describe('callGroup', () => {
  it('separates buying today from waiting and selling', () => {
    expect(callGroup('BUY', 'enter_now')).toBe('buy_now')
    expect(callGroup('BUY', 'wait_for_trigger')).toBe('not_now')
    expect(callGroup('HOLD', null)).toBe('not_now')
    expect(callGroup('SELL', 'exit')).toBe('sell')
  })
})

describe('buildChanceModel', () => {
  const rising = series(400, (i) => 100 * 1.001 ** i)
  const falling = series(400, (i) => 100 * 0.999 ** i)
  const prices = new Map([['UP', rising], ['DOWN', falling]])

  it('works out how often each price setup won, pulled toward the overall rate, without moving the chance', () => {
    const m = buildChanceModel(prices, spy, [], day(399))
    const up = m.chanceFor('UP', day(399), 'not_now')!
    const down = m.chanceFor('DOWN', day(399), 'not_now')!
    expect(up.setup).toMatchObject({ move: 'level', aboveLongAverage: true })
    expect(up.priceChance).toBeGreaterThan(0.6)
    expect(up.priceChance).toBeLessThan(1)
    expect(down.priceChance).toBeCloseTo(1 - up.priceChance, 6)
    expect([up.chance, down.chance]).toEqual([0.5, 0.5])
  })

  it('moves slowly with the call record: 20 losing calls barely count, 180 count for a lot', () => {
    const calls = (n: number): PastCall[] => Array.from({ length: n }, (_, i) => ({ date: day(205 + i), ticker: 'DOWN', group: 'buy_now' }))
    const chance = (n: number) => buildChanceModel(prices, spy, calls(n), day(399)).chanceFor('UP', day(399), 'buy_now')!
    const none = chance(0)
    const few = chance(20)
    const many = chance(180)
    expect(few.pastCalls).toBe(20)
    expect(few.pastWins).toBe(0)
    expect(none.chance - few.chance).toBeLessThan(0.05)
    expect(none.chance - many.chance).toBeGreaterThan(3 * (none.chance - few.chance))
    expect(buildChanceModel(prices, spy, calls(180), day(399)).chanceFor('UP', day(399), 'not_now')!.chance).toBe(none.chance)
  })

  it('never uses a result that was not known on the night', () => {
    const night = day(300)
    const crash = new Map([['UP', rising.map((b, i) => (i > 300 ? { ...b, close: 1 } : b))], ['DOWN', falling]])
    const calls: PastCall[] = [{ date: day(297), ticker: 'UP', group: 'buy_now' }, { date: day(290), ticker: 'UP', group: 'buy_now' }]
    const a = buildChanceModel(prices, spy, calls, night).chanceFor('UP', night, 'buy_now')!
    expect(buildChanceModel(crash, spy, calls, night).chanceFor('UP', night, 'buy_now')).toEqual(a)
    expect(a.pastCalls).toBe(1) // the call 3 sessions earlier has no result yet
  })

  it('says nothing for a stock with under 200 sessions, an unknown one, or prices that stopped', () => {
    const m = buildChanceModel(new Map([...prices, ['NEW', rising.slice(250)], ['GONE', rising.slice(0, 380)]]), spy, [], day(399))
    for (const t of ['NEW', 'GONE', 'NONE']) expect(m.chanceFor(t, day(399), 'buy_now')).toBeNull()
  })

  it('reports the result once 5 sessions have passed', () => {
    const m = buildChanceModel(prices, spy, [], day(399))
    expect(m.resultOf('UP', day(390))).toBeCloseTo((1.001 ** 5 - 1) * 100, 6)
    expect(m.resultOf('UP', day(397))).toBeNull()
  })
})

describe('gradeChances', () => {
  it('compares the chance with always saying 50%', () => {
    expect(gradeChances([])).toBeNull()
    const g = gradeChances([{ date: day(1), chance: 0.8, priceChance: 0.5, won: true }, { date: day(1), chance: 0.2, priceChance: 0.5, won: false }])!
    expect(g).toMatchObject({ calls: 2, nights: 1, coinFlipScore: 0.25, priceOnlyScore: 0.25 })
    expect(g.score).toBeCloseTo(0.04)
  })
})
