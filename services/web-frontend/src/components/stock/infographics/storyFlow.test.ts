import { describe, expect, it } from 'vitest'
import { afterAnswer, afterNext, storyView } from './storyFlow'

describe('story flow', () => {
  it('shows one panel, then two with a question, then the proof', () => {
    expect(storyView(0)).toEqual({ panels: 1, asking: false, proven: false })
    expect(storyView(1)).toEqual({ panels: 2, asking: true, proven: false })
    expect(storyView(2)).toEqual({ panels: 3, asking: false, proven: true })
  })
  it('only an answer unlocks the last panel', () => {
    expect(afterNext(0)).toBe(1)
    expect(afterNext(1)).toBe(1)
    expect(afterAnswer(0)).toBe(0)
    expect(afterAnswer(1)).toBe(2)
    expect(afterAnswer(2)).toBe(2)
  })
})
