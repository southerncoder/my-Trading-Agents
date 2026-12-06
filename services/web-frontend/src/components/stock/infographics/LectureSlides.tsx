import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { PROFESSOR_SECTIONS, titleOf } from '../professorSections'
import { card, muted } from '../../today/format'
import { InfographicSlide } from './InfographicSlide'
import { slideAfterKey } from './lecture'
import { accent, line } from './theme'
import type { SlideData } from './parts'
import type { Specs } from './spec'

const button = 'flex items-center gap-1 rounded-lg px-3 py-2 text-sm disabled:opacity-40'

/** The slides one at a time. A native modal dialog keeps focus inside and closes on Esc. */
export function LectureSlides({ slides, ticker, data, label, onClose }: { slides: Partial<Specs>; ticker: string; data: SlideData; label?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const parts = PROFESSOR_SECTIONS.filter((s) => slides[s.id])
  const part = parts[index]

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDown={(e) => {
        const next = slideAfterKey(index, e.key, parts.length)
        if (next === index) return
        e.preventDefault()
        setIndex(next)
      }}
      aria-label={`The Professor's lecture on ${ticker}`}
      className="m-auto max-h-[92vh] w-[min(52rem,96vw)] overflow-y-auto rounded-2xl p-5 backdrop:bg-black/60"
      // Some themes have a see-through card surface; a dialog floats over the page, so it needs a solid base.
      style={{ ...card, background: 'linear-gradient(var(--color-surface, #fff), var(--color-surface, #fff)), var(--color-background, #fff)' }}
    >
      <div className="mb-3 flex items-center gap-3">
        <span className="flex-1 text-sm font-semibold uppercase tracking-wide" style={{ color: accent }}>{titleOf(part.title, label)}</span>
        <span className="text-sm" style={muted} aria-live="polite">slide {index + 1} of {parts.length}</span>
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close the lecture" className="rounded-lg p-2">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <InfographicSlide key={part.id} id={part.id} spec={slides[part.id]!} ticker={ticker} data={data} />
      <div className="mt-4 flex items-center justify-between gap-2">
        <button type="button" className={button} style={{ border: `1px solid ${line}` }} disabled={index === 0} onClick={() => setIndex(index - 1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back
        </button>
        <div className="flex gap-1.5">
          {parts.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: i === index ? accent : line }}
            />
          ))}
        </div>
        <button type="button" className={button} style={{ border: `1px solid ${line}` }} disabled={index === parts.length - 1} onClick={() => setIndex(index + 1)}>
          Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </dialog>
  )
}
