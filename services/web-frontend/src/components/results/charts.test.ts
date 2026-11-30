import { describe, expect, it } from 'vitest'
import { excessOf } from './excess'

describe('excessOf', () => {
  it('is the return minus SPY, or null without SPY', () => {
    expect(excessOf({ ticker: 'A', source: 's', returnPct: 2.06, spyReturnPct: -0.49, closed: true })).toBe(2.55)
    expect(excessOf({ ticker: 'A', source: 's', returnPct: 1, spyReturnPct: null, closed: false })).toBeNull()
  })
})
