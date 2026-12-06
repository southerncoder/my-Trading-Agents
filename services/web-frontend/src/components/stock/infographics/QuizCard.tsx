import { useState } from 'react'
import { quizResult } from './lecture'
import { accent, bad, good, line, tint } from './theme'
import type { Quiz } from './spec'

/** One question that checks the slide's one idea. */
export function QuizCard({ quiz, label = 'Pop quiz', onAnswer }: { quiz: Quiz; label?: string; onAnswer?: () => void }) {
  const [picked, setPicked] = useState<number | null>(null)
  const result = quizResult(quiz, picked)
  return (
    <div className="rounded-xl p-3" style={{ border: `1px dashed ${line}` }}>
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>{label}</div>
      <p className="mt-1 font-medium">{quiz.question}</p>
      <div className="mt-2 flex flex-col gap-1.5">
        {quiz.choices.map((choice, i) => {
          const mark = picked === null ? null : i === quiz.answer_index ? good : i === picked ? bad : null
          return (
            <button
              key={choice}
              type="button"
              aria-pressed={picked === i}
              onClick={() => {
                setPicked(i)
                onAnswer?.()
              }}
              className="rounded-lg px-3 py-2 text-left text-sm"
              style={{ border: `1px solid ${mark ?? line}`, background: mark ? tint(mark) : 'transparent' }}
            >
              {choice}
            </button>
          )
        })}
      </div>
      <p role="status" className="mt-2 text-sm">{result}</p>
    </div>
  )
}
