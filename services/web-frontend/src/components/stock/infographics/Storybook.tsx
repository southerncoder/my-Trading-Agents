import { useState } from 'react'
import { Fact, Prose, type SlideData } from './parts'
import { QuizCard } from './QuizCard'
import { WhatIfBoard } from './WhatIfBoard'
import { afterAnswer, afterNext, storyView, type StoryStep } from './storyFlow'
import { accent, bad, good, line, tint } from './theme'
import type { SectionId } from '../professorSections'
import type { Story } from './spec'

const CAST = {
  ivy: { name: 'Impatient Ivy', color: bad, face: '🦉' },
  cal: { name: 'Cautious Cal', color: good, face: '🦉' },
  professor: { name: 'The Professor', color: accent, face: '🎓' },
} as const

/**
 * One comic panel: the picture (whose alt text is the panel's scene) with the character's speech bubble over it.
 * Without a picture the bubble stands alone.
 */
function Panel({ src, who, bubble, number, alt, data }: { src: string; who: keyof typeof CAST; bubble: string; number: number; alt: string; data: SlideData }) {
  const [failed, setFailed] = useState(false)
  const cast = CAST[who]
  return (
    <figure className="relative min-w-0 overflow-hidden rounded-2xl" style={{ border: `2px solid ${line}`, background: tint(cast.color, 10) }}>
      {!failed && <img src={src} alt={alt} width={640} height={384} loading="lazy" onError={() => setFailed(true)} className="aspect-[5/3] w-full object-cover" />}
      <figcaption className={failed ? 'p-3' : 'absolute inset-x-2 bottom-2'}>
        <span className="mb-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ background: cast.color }}>
          {number}. {cast.face} {cast.name}
        </span>
        <q className="block rounded-xl px-3 py-2 text-sm font-medium leading-snug" style={{ background: 'rgba(255,255,255,0.94)', color: '#0f172a', quotes: 'none' }}>
          <Prose text={bubble} data={data} />
        </q>
      </figcaption>
    </figure>
  )
}

/**
 * A short comic that acts out the slide's point. Panel two ends in a "what happens next?" question; answering it
 * brings the Professor's panel, which lands on a real number from the night's data.
 */
export function Storybook({ story, ticker, id, data }: { story: Story; ticker: string; id: SectionId; data: SlideData }) {
  const [step, setStep] = useState<StoryStep>(0)
  const view = storyView(step)
  const art = (n: number) => `/api/nightly/stock/${encodeURIComponent(ticker)}/art/${id}-${n}?date=${encodeURIComponent(data.date)}`
  const last = story.panels[2]!
  return (
    <section aria-label="The story" className="space-y-3 rounded-2xl p-3" style={{ border: `1px dashed ${line}` }}>
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>The story</div>
      <ol className="grid gap-3 @2xl:grid-cols-3">
        {story.panels.map((p, i) => (
          <li key={i} className={`min-w-0 ${i < view.panels ? '' : 'hidden @2xl:block'}`}>
            {i < view.panels ? (
              <Panel src={art(i + 1)} who={p.who} bubble={p.bubble} number={i + 1} alt={p.scene} data={data} />
            ) : (
              <div aria-hidden="true" className="flex aspect-[5/3] items-center justify-center rounded-2xl text-5xl font-bold" style={{ border: `2px dashed ${line}`, color: line }}>?</div>
            )}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <button type="button" onClick={() => setStep(afterNext(step))} className="rounded-full px-4 py-1.5 text-sm font-semibold text-white" style={{ background: accent }}>
          What happens next?
        </button>
      )}
      {step >= 1 && <QuizCard quiz={story.predict} label="Predict the next panel" data={data} onAnswer={() => setStep(afterAnswer(step))} />}
      {view.proven && last.proof && (
        <div className="proof-beat rounded-xl p-3" style={{ background: tint(accent, 10) }}>
          <Fact k={last.proof} data={data} />
        </div>
      )}
      {view.proven && id === 'timing' && <WhatIfBoard data={data} />}
    </section>
  )
}
