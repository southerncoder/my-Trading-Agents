import { describe, expect, it } from 'vitest'
import { tipPlacement } from './cursorTip'

describe('tipPlacement', () => {
  it('sits just below and to the right of the pointer when there is room', () => {
    expect(tipPlacement(100, 50, 1000, 400)).toEqual({ left: 114, top: 64, flipX: false, flipY: false })
  })

  it('flips to the left of the pointer near the right edge', () => {
    expect(tipPlacement(900, 50, 1000, 400)).toEqual({ left: 886, top: 64, flipX: true, flipY: false })
  })

  it('flips above the pointer near the bottom edge', () => {
    expect(tipPlacement(100, 350, 1000, 400)).toEqual({ left: 114, top: 336, flipX: false, flipY: true })
  })

  it('flips both ways in the bottom-right corner', () => {
    expect(tipPlacement(990, 395, 1000, 400)).toEqual({ left: 976, top: 381, flipX: true, flipY: true })
  })

  it('does not flip exactly at the 60% threshold', () => {
    expect(tipPlacement(600, 240, 1000, 400)).toEqual({ left: 614, top: 254, flipX: false, flipY: false })
  })
})
