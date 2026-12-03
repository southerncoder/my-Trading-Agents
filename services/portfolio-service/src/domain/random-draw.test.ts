import { describe, expect, it } from 'vitest'
import { drawRandom, parseUniverse, randomCount } from './random-draw.js'

const universe = Array.from({ length: 50 }, (_, i) => `T${String(i).padStart(2, '0')}`)

describe('drawRandom', () => {
  it('draws the asked number of distinct tickers from the universe', () => {
    const got = drawRandom(universe, 5, '2026-11-24')
    expect(got).toHaveLength(5)
    expect(new Set(got).size).toBe(5)
    for (const t of got) expect(universe).toContain(t)
  })

  it('gives the same draw for the same seed, so a re-run of the night picks the same stocks', () => {
    expect(drawRandom(universe, 5, '2026-11-24')).toEqual(drawRandom(universe, 5, '2026-11-24'))
  })

  it('gives a different draw on a different seed', () => {
    const seen = new Set(['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'].map((d) => drawRandom(universe, 5, d).join()))
    expect(seen.size).toBeGreaterThan(1)
  })

  it('never returns an excluded ticker, and the exclusion does not shrink the draw', () => {
    const exclude = new Set(universe.slice(0, 40))
    const got = drawRandom(universe, 5, 'x', exclude)
    expect(got).toHaveLength(5)
    for (const t of got) expect(exclude.has(t)).toBe(false)
  })

  it('returns fewer when too few remain, and nothing for an empty universe or a count of zero', () => {
    expect(drawRandom(['A', 'B'], 5, 's')).toHaveLength(2)
    expect(drawRandom([], 5, 's')).toEqual([])
    expect(drawRandom(universe, 0, 's')).toEqual([])
  })

  it('picks every stock about equally often over many seeds', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 2000; i++) for (const t of drawRandom(universe.slice(0, 10), 1, `seed-${i}`)) counts.set(t, (counts.get(t) ?? 0) + 1)
    expect(counts.size).toBe(10)
    for (const n of counts.values()) expect(n).toBeGreaterThan(120)
  })
})

describe('parseUniverse', () => {
  it('reads tickers from the universe file shape, upper-cased and deduplicated', () => {
    expect(parseUniverse({ stocks: [{ ticker: 'ko' }, { ticker: 'KO' }, { ticker: 'BRK-B' }, { ticker: '' }, { nope: 1 }] })).toEqual(['KO', 'BRK-B'])
  })
  it('gives an empty list for anything else', () => {
    expect(parseUniverse(null)).toEqual([])
    expect(parseUniverse({ stocks: 'x' })).toEqual([])
  })
})

describe('randomCount (the control draws as many stocks as the system picked)', () => {
  it('matches tonight\'s system picks when there are more than the floor, otherwise uses the floor', () => {
    expect(randomCount(undefined, 12, 5)).toBe(12)
    expect(randomCount(undefined, 2, 5)).toBe(5)
    expect(randomCount(undefined, 0, 5)).toBe(5)
  })
  it('an explicit setting wins', () => {
    expect(randomCount(3, 12, 5)).toBe(3)
  })
})