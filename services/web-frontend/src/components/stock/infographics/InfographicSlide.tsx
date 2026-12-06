import { createElement, useState, type ReactNode } from 'react'
import { PROFESSOR_SECTIONS, type SectionId } from '../professorSections'
import { useViewMode } from '../../learn/viewModeContext'
import { QuizCard } from './QuizCard'
import { TEMPLATES } from './templates'
import { type SlideData } from './parts'
import { accent, tint } from './theme'
import type { Specs } from './spec'

/** The illustration drawn for a slide; hidden when that night has none. */
export function SlideArt({ ticker, id, date, alt }: { ticker: string; id: SectionId; date: string; alt: string }) {
  const src = `/api/nightly/stock/${encodeURIComponent(ticker)}/art/${id}?date=${encodeURIComponent(date)}`
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === src) return null
  return <img src={src} alt={alt} loading="lazy" width={768} height={432} onError={() => setFailed(src)} className="mx-auto h-auto w-full max-w-xl rounded-xl" />
}

/**
 * One slide: headline, drawing, art, the one thing to remember, and the Professor's own words folded away.
 * Learning mode leads with the drawing, Detailed mode with the words.
 */
export function InfographicSlide<K extends SectionId>({ id, spec, ticker, data, words, wordsLabel = "Read the Professor's words" }: {
  id: K
  spec: Specs[K]
  ticker: string
  data: SlideData
  words?: ReactNode
  wordsLabel?: string
}) {
  const detailed = useViewMode().mode === 'detailed'
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? detailed
  const template = PROFESSOR_SECTIONS.find((s) => s.id === id)!.template
  const text = words && (
    <div>
      <button type="button" className="text-sm underline" aria-expanded={open} onClick={() => setChoice(!open)}>
        {open ? "Hide the Professor's words" : wordsLabel}
      </button>
      {open && <div className="mt-2 leading-relaxed">{words}</div>}
    </div>
  )
  return (
    <div className="@container min-w-0 space-y-3">
      <h3 className="text-lg font-bold">{spec.headline}</h3>
      {detailed && text}
      {createElement(TEMPLATES[template], { spec: spec as never, data })}
      <SlideArt ticker={ticker} id={id} date={data.date} alt={spec.alt} />
      <p className="rounded-xl p-3 font-medium" style={{ background: tint(accent) }}>
        If you remember one thing: {spec.takeaway}
      </p>
      <QuizCard key={data.date} quiz={spec.quiz} />
      {!detailed && text}
    </div>
  )
}
