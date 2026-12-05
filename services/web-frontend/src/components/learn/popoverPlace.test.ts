import { describe, expect, it } from 'vitest'
import { placePopover } from './popoverPlace'

const vp = { width: 390, height: 800 }
const pop = { width: 280, height: 120 }

describe('placePopover', () => {
  it('sits just below the word, left edges lined up', () => {
    const p = placePopover({ left: 40, right: 90, top: 200, bottom: 220 }, vp, pop)
    expect(p).toEqual({ left: 40, top: 228, above: false })
  })

  it('slides left so it never runs off the right edge', () => {
    const p = placePopover({ left: 340, right: 380, top: 200, bottom: 220 }, vp, pop)
    expect(p.left).toBe(390 - 280 - 8)
  })

  it('keeps a margin from the left edge', () => {
    expect(placePopover({ left: -20, right: 20, top: 200, bottom: 220 }, vp, pop).left).toBe(8)
  })

  it('flips above the word when there is no room below', () => {
    const p = placePopover({ left: 40, right: 90, top: 740, bottom: 760 }, vp, pop)
    expect(p).toEqual({ left: 40, top: 740 - 8 - 120, above: true })
  })

  it('stays below when it fits on neither side', () => {
    const tiny = { width: 390, height: 150 }
    expect(placePopover({ left: 40, right: 90, top: 60, bottom: 80 }, tiny, pop).above).toBe(false)
  })
})
