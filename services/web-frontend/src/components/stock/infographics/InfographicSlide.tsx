import { createElement, useState, type ReactNode } from 'react'
import { PROFESSOR_SECTIONS, type SectionId } from '../professorSections'
import { useViewMode } from '../../learn/viewModeContext'
import { Prose, Terms, type SlideData } from './parts'
import { QuizCard } from './QuizCard'
import { Storybook } from './Storybook'
import { TEMPLATES } from './templates'
import { accent, tint } from './theme'
import type { Specs } from './spec'

/**
 * The slide's title above its picture. The picture is a diagram drawn from the night's real numbers, so it is shown
 * whole (never cropped, nothing printed over it). While it loads the frame shows a dark base; a night with no picture
 * gets a plain heading.
 */
export function SlideBanner({ ticker, id, date, alt, title }: { ticker: string; id: SectionId; date: string; alt: string; title: string }) {
  const src = `/api/nightly/stock/${encodeURIComponent(ticker)}/art/${id}?date=${encodeURIComponent(date)}`
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === src) return <h3 className="text-lg font-bold">{title}</h3>
  return (
    <figure className="m-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 dark:border-slate-700">
      <figcaption className="px-4 py-3">
        <h3 className="text-xl font-bold leading-tight text-white @md:text-2xl" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}>{title}</h3>
      </figcaption>
      <img src={src} alt={alt} width={1280} height={768} onError={() => setFailed(src)} className="aspect-[5/3] w-full" />
    </figure>
  )
}

/**
 * One slide: the headline over its art, the drawing, the one thing to remember, and the Professor's own words folded away.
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
      <SlideBanner ticker={ticker} id={id} date={data.date} alt={spec.alt} title={spec.headline} />
      {detailed && text}
      {createElement(TEMPLATES[template], { spec: spec as never, data })}
      {spec.story && <Storybook key={`story-${data.date}`} story={spec.story} ticker={ticker} id={id} data={data} />}
      <p className="rounded-xl p-3 font-medium" style={{ background: tint(accent) }}>
        If you remember one thing: <Prose text={spec.takeaway} data={data} />
      </p>
      <Terms terms={spec.terms} />
      <QuizCard key={data.date} quiz={spec.quiz} data={data} />
      {!detailed && text}
    </div>
  )
}
