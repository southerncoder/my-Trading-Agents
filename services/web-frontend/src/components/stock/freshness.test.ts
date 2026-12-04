import { describe, expect, it } from 'vitest'
import { ageLabel, newestLabel } from './freshness'

const now = '2026-12-04T18:00:00Z'

describe('ageLabel', () => {
  it('speaks in days, then weeks, then months', () => {
    expect(ageLabel('2026-12-04T01:00:00Z', now)).toBe('today')
    expect(ageLabel('2026-12-03', now)).toBe('yesterday')
    expect(ageLabel('2026-12-01', now)).toBe('3 days ago')
    expect(ageLabel('2026-11-13', now)).toBe('3 weeks ago')
    expect(ageLabel('2026-08-01', now)).toBe('4 months ago')
  })
  it('is empty for a date it cannot read, and never says "in the future"', () => {
    expect(ageLabel('not a date', now)).toBe('')
    expect(ageLabel('2026-12-09', now)).toBe('today')
  })
})

describe('newestLabel', () => {
  it('describes the newest of the dates given, skipping blanks', () => {
    expect(newestLabel(['2026-11-20', undefined, '2026-12-02', null, ''], now)).toBe('newest item 2 days ago')
  })
  it('is empty when there is nothing dated', () => {
    expect(newestLabel([], now)).toBe('')
    expect(newestLabel([undefined, null], now)).toBe('')
  })
})