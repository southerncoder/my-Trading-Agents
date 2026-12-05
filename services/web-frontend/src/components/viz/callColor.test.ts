import { describe, expect, it } from 'vitest'
import { callColor } from './index'

describe('callColor', () => {
  it('gives a call that could not be read its own muted look, not the amber of a real Hold', () => {
    const review = callColor('Needs review')
    expect(review).not.toBe(callColor('Wait'))
    expect(review).not.toBe(callColor('Keep'))
    expect(review).toMatch(/muted|#6B7280|gray/i)
  })
  it('leaves the real calls as they were', () => {
    expect(callColor('Buy now')).toMatch(/tone-good/)
    expect(callColor('Exit')).toMatch(/tone-bad/)
    expect(callColor('Wait')).toBe('#B7791F')
  })
})