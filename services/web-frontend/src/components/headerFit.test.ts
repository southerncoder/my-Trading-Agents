import { describe, expect, it } from 'vitest'
import { chooseHeaderLevel } from './headerFit'

describe('chooseHeaderLevel: how much of the header can stay on the bar', () => {
  it('keeps everything on the bar when the full header fits', () => {
    expect(chooseHeaderLevel({ available: 1200, full: 900, compact: 600 })).toBe(0)
  })

  it('moves the switch and Layouts into one menu when only the compact header fits', () => {
    expect(chooseHeaderLevel({ available: 800, full: 900, compact: 600 })).toBe(1)
  })

  it('moves the page links into the menu as well when even the compact header does not fit', () => {
    expect(chooseHeaderLevel({ available: 500, full: 900, compact: 600 })).toBe(2)
  })

  it('a header exactly as wide as the room still fits (no needless collapsing)', () => {
    expect(chooseHeaderLevel({ available: 900, full: 900, compact: 600 })).toBe(0)
    expect(chooseHeaderLevel({ available: 600, full: 900, compact: 600 })).toBe(1)
  })

  it('does not flip on a one-pixel rounding difference', () => {
    expect(chooseHeaderLevel({ available: 899.6, full: 900, compact: 600 })).toBe(0)
  })

  it('before anything has been measured it keeps the full header rather than flashing a menu', () => {
    expect(chooseHeaderLevel({ available: 0, full: 0, compact: 0 })).toBe(0)
    expect(chooseHeaderLevel({ available: 1200, full: 0, compact: 0 })).toBe(0)
  })
})
