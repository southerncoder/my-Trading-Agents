import { describe, expect, it } from 'vitest'
import { stepNight, validDate } from './nights'

describe('validDate', () => {
  it('accepts a real YYYY-MM-DD and nothing else', () => {
    expect(validDate('2026-12-05')).toBe('2026-12-05')
    for (const bad of ['2026-13-01', '2026-02-30', '12/05/2026', '', null, undefined]) expect(validDate(bad)).toBeUndefined()
  })
})

describe('stepNight', () => {
  const nights = ['2026-11-30', '2026-12-02', '2026-12-04']
  it('moves to the previous or next night on record, skipping days with no analysis', () => {
    expect(stepNight(nights, '2026-12-02', -1)).toBe('2026-11-30')
    expect(stepNight(nights, '2026-12-02', 1)).toBe('2026-12-04')
  })
  it('stops at either end instead of wrapping', () => {
    expect(stepNight(nights, '2026-11-30', -1)).toBeUndefined()
    expect(stepNight(nights, '2026-12-04', 1)).toBeUndefined()
  })
  it('works from unsorted input, and says nothing for a night it does not know', () => {
    expect(stepNight([...nights].reverse(), '2026-12-02', 1)).toBe('2026-12-04')
    expect(stepNight(nights, '2026-12-03', 1)).toBeUndefined()
  })
})
