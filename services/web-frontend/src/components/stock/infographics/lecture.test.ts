import { describe, expect, it } from 'vitest'
import { quizResult, slideAfterKey } from './lecture'

describe('slideAfterKey', () => {
  it('moves with the arrows and stops at both ends', () => {
    expect(slideAfterKey(0, 'ArrowRight', 7)).toBe(1)
    expect(slideAfterKey(6, 'ArrowRight', 7)).toBe(6)
    expect(slideAfterKey(3, 'ArrowLeft', 7)).toBe(2)
    expect(slideAfterKey(0, 'ArrowLeft', 7)).toBe(0)
    expect(slideAfterKey(3, 'Home', 7)).toBe(0)
    expect(slideAfterKey(3, 'End', 7)).toBe(6)
    expect(slideAfterKey(3, 'a', 7)).toBe(3)
  })
})

describe('quizResult', () => {
  const quiz = { question: 'q', choices: ['a', 'b', 'c'], answer_index: 1, why: 'because' }
  it('says nothing before an answer, then whether it was right and why', () => {
    expect(quizResult(quiz, null)).toBeNull()
    expect(quizResult(quiz, 1)).toBe('Correct. because')
    expect(quizResult(quiz, 0)).toBe('Not quite: the answer is "b". because')
  })
})
