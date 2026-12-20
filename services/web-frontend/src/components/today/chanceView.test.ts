import { describe, expect, it } from 'vitest'
import { chanceText } from './chanceView'

const c = { ticker: 'KO', chance: 0.468, priceChance: 0.5, group: 'buy_now' as const, pastCalls: 113, pastWins: 48, pastNights: 19, live: true, early: true }

describe('chanceText', () => {
  it('shows the chance with the record behind it, and says when that record is short', () => {
    expect(chanceText(c)).toEqual({ value: '47%', hint: 'too early to tell: 48 of 113 past "buy now" calls did' })
    expect(chanceText({ ...c, early: false }).hint).toBe('48 of 113 past "buy now" calls did')
    expect(chanceText({ ...c, pastCalls: 0, pastWins: 0 }).hint).toMatch(/^no finished/)
  })
  it('never invents a number when there is none', () => {
    expect(chanceText(null).value).toBe('—')
    expect(chanceText(undefined).value).toBe('…')
  })
})
