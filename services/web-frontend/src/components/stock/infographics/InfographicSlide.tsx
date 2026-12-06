import { createElement, useState, type ReactNode } from 'react'
import { PROFESSOR_SECTIONS, type SectionId } from '../professorSections'
import { useViewMode } from '../../learn/viewModeContext'
import { QuizCard } from './QuizCard'
import { Storybook } from './Storybook'
import { TEMPLATES } from './templates'
import { type SlideData } from './parts'
import { accent, tint } from './theme'
import type { Specs } from './spec'

/**
 * The slide's title over its illustration. While the picture loads the banner shows a dark base so the title stays
 * readable; a night with no picture gets a plain heading instead.
 */
export function SlideBanner({ ticker, id, date, alt, title }: { ticker: string; id: SectionId; date: string; alt: string; title: string }) {
  const src = `/api/nightly/stock/${encodeURIComponent(ticker)}/art/${id}?date=${encodeURIComponent(date)}`
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === src) return <h3 className="text-lg font-bold">{title}</h3>
  return (
    <div className="relative aspect-[5/3] w-full overflow-hidden rounded-2xl @md:aspect-[5/2]" style={{ background: '#1e293b' }}>
      <img src={src} alt={alt} width={640} height={384} onError={() => setFailed(src)} className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" />
      <div className="absolute inset-x-0 bottom-0 px-4 pb-3 pt-16" style={{ background: 'linear-gradient(to top, rgba(15,23,42,0.88), rgba(15,23,42,0))' }}>
        <h3 className="text-xl font-bold leading-tight text-white @md:text-2xl" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}>{title}</h3>
      </div>
    </div>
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
        If you remember one thing: {spec.takeaway}
      </p>
      <QuizCard key={data.date} quiz={spec.quiz} />
      {!detailed && text}
    </div>
  )
}
