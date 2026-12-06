import type { Quiz } from './spec'

export function slideAfterKey(index: number, key: string, count: number): number {
  const to = key === 'ArrowRight' ? index + 1 : key === 'ArrowLeft' ? index - 1 : key === 'Home' ? 0 : key === 'End' ? count - 1 : index
  return Math.min(count - 1, Math.max(0, to))
}

export function quizResult(quiz: Quiz, picked: number | null): string | null {
  if (picked === null) return null
  return picked === quiz.answer_index ? `Correct. ${quiz.why}` : `Not quite: the answer is "${quiz.choices[quiz.answer_index]}". ${quiz.why}`
}
