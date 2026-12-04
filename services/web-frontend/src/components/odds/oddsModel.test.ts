import { describe, expect, it } from 'vitest'
import { fmtMoney, fmtOddsPct, fmtPoints } from './oddsModel'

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