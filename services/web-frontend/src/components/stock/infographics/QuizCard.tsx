import { useState } from 'react'
import { quizResult } from './lecture'
import { Prose, type SlideData } from './parts'
import { accent, bad, good, line, tint } from './theme'
import type { Quiz } from './spec'

/** One question that checks the slide's one idea. */
export function QuizCard({ quiz, label = 'Pop quiz', data, onAnswer }: { quiz: Quiz; label?: string; data?: SlideData; onAnswer?: () => void }) {
  const [picked, setPicked] = useState<number | null>(null)
  const result = quizResult(quiz, picked)
  const prose = (text: string) => (data ? <Prose text={text} data={data} /> : text)
  return (
    <div className="rounded-xl p-3" style={{ border: `1px dashed ${line}` }}>
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>{label}</div>
      <p className="mt-1 font-medium">{prose(quiz.question)}</p>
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
              {prose(choice)}
            </button>
          )
        })}
      </div>
      <p role="status" className="mt-2 text-sm">{result && prose(result)}</p>
    </div>
  )
}
