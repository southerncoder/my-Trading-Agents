import { describe, expect, it } from 'vitest'
import { fmtMoney, fmtOddsPct, fmtPoints, trendIndex, trendSummary, pointsMove } from './oddsModel'

describe('odds formatting', () => {
  it('shows a probability as a whole percent, with the rare ends not rounded to certainty', () => {
    expect(fmtOddsPct(0.935)).toBe('94%')
    expect(fmtOddsPct(0.004)).toBe('<1%')
    expect(fmtOddsPct(0.996)).toBe('>99%')
  })

  it('shows a change as percentage points with a sign, and a dash when unknown', () => {
    expect(fmtPoints(-0.02)).toBe('-2 pts')
    expect(fmtPoints(0.104)).toBe('+10 pts')
    expect(fmtPoints(0)).toBe('0 pts')
    expect(fmtPoints(null)).toBe('–')
  })

  it('shortens money the way people say it', () => {
    expect(fmtMoney(18403484.6)).toBe('$18.4M')
    expect(fmtMoney(722510)).toBe('$723K')
    expect(fmtMoney(958)).toBe('$958')
  })
})
describe('trends', () => {
  const trends = [
    { url: 'u', question: 'Q1', points: [{ night: '2026-12-03', probability: 0.8 }, { night: '2026-12-04', probability: 0.7 }] },
    { url: 'u', question: 'Q2', points: [{ night: '2026-12-04', probability: 0.3 }] },
  ]

  it('finds a market\'s nights by its link and question together', () => {
    const idx = trendIndex(trends)
    expect(idx.get('u\u0000Q1')).toHaveLength(2)
    expect(idx.get('u\u0000nope')).toBeUndefined()
  })

  it('summarises two or more nights as a line and the change since the first', () => {
    const s = trendSummary(trends[0].points)
    expect(s?.values).toEqual([0.8, 0.7])
    expect(s?.since).toBe('2026-12-03')
    expect(s?.change).toBeCloseTo(-0.1, 10)
  })

  it('has no trend to draw from a single night or none', () => {
    expect(trendSummary(trends[1].points)).toBeNull()
    expect(trendSummary(undefined)).toBeNull()
  })
})

describe('pointsMove', () => {
  it('only counts a change as a move when it shows as at least one point', () => {
    expect(pointsMove(0.004)).toBeNull()
    expect(pointsMove(-0.004)).toBeNull()
    expect(pointsMove(null)).toBeNull()
    expect(pointsMove(0.02)).toBe(0.02)
  })
})
