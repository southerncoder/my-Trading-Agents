import { useState } from 'react'
import { GraduationCap, TrendingUp } from 'lucide-react'
import type { EducationalReview } from '../../services/portfolio'
import type { HistoryPoint } from '../../services/nightly'
import { card, muted } from '../today/format'
import { trendNotes } from './trend'
import { BODY_SECTIONS, titleOf } from './professorSections'
import { InfographicSlide } from './infographics/InfographicSlide'
import { LectureSlides } from './infographics/LectureSlides'
import { parseInfographics } from './infographics/spec'
import { InsightText } from '../insight/InsightText'
import type { InsightLink } from '../insight/links'

const accent = 'var(--color-primary, #2563eb)'

/** The Professor's plain-English review of the night's call, plus notes on how the call has trended. */
export function ProfessorPanel({ review, history, date, label, links, beforeJump, infographics, ticker = '' }: { infographics?: unknown; ticker?: string; review?: EducationalReview | null; history: HistoryPoint[]; date: string; label?: string; links?: InsightLink[]; beforeJump?: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>('why_not_before_flag')
  const [lecture, setLecture] = useState(false)
  const notes = trendNotes(history, date)
  // Slides saved for this night; a night without them, or a slide missing from the set, keeps the plain text.
  const slides = parseInfographics(infographics)?.sections
  const data = { history, date, notes }
  const words = (text: string) => <p><InsightText text={text} links={links} beforeJump={beforeJump} /></p>
  const sections = BODY_SECTIONS.filter((s) => review?.[s.reviewKey]).map((s) => ({ id: s.id, key: s.reviewKey, icon: s.icon, title: titleOf(s.title, label) }))

  return (
    <section aria-labelledby="professor-heading" className="space-y-4 rounded-2xl p-5 md:p-6" style={{ ...card, borderLeft: `4px solid ${accent}` }}>
      <div className="flex items-center gap-2">
        <GraduationCap className="h-6 w-6" style={{ color: accent }} aria-hidden="true" />
        <h2 id="professor-heading" className="section-title text-2xl font-bold">Professor&apos;s take</h2>
        {slides && (
          <button type="button" onClick={() => setLecture(true)} className="ml-auto rounded-full px-4 py-1.5 text-sm font-semibold text-white" style={{ background: accent }}>
            Walk me through it
          </button>
        )}
      </div>

      {slides?.summary ? (
        <InfographicSlide key={`summary-${date}`} id="summary" spec={slides.summary} ticker={ticker} data={data} words={review?.summary ? words(review.summary) : undefined} />
      ) : review?.summary ? (
        <p className="text-lg leading-relaxed"><InsightText text={review.summary} links={links} beforeJump={beforeJump} /></p>
      ) : (
        <p className="text-sm" style={muted}>
          No Professor review was saved for this night (it is written for runs made after the Professor was added). The trend notes below
          still apply.
        </p>
      )}

      {sections.length > 0 && (
        <div className="space-y-1.5">
          {sections.map((s) => {
            const on = open === s.key
            return (
              <div key={s.key} className="rounded-xl" style={{ border: '1px solid var(--color-border, #e2e8f0)' }}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : s.key)}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left text-base font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--color-primary,#2563eb)_6%,transparent)]"
                >
                  <s.icon className="h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden="true" />
                  <span className="flex-1">{s.title}</span>
                  <span className="chevron text-xs" data-open={on} style={muted} aria-hidden="true">▼</span>
                </button>
                {on && (
                  <div className="px-4 pb-4 text-base leading-relaxed">
                    {slides?.[s.id] ? (
                      <InfographicSlide key={`${s.id}-${date}`} id={s.id} spec={slides[s.id]!} ticker={ticker} data={data} words={words(String(review?.[s.key] ?? ''))} />
                    ) : (
                      words(String(review?.[s.key] ?? ''))
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {notes.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide" style={muted}>
            <TrendingUp className="h-4 w-4" aria-hidden="true" /> What the trend says
          </div>
          {slides?.trend && <InfographicSlide key={`trend-${date}`} id="trend" spec={slides.trend} ticker={ticker} data={data} />}
          <div className="grid gap-3 md:grid-cols-2">
            {notes.map((n, i) => (
              <div key={n} className="flex gap-3 rounded-xl p-4 text-base leading-snug" style={{ border: '1px solid var(--color-border, #e2e8f0)' }}>
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                  style={{ background: 'color-mix(in srgb, var(--color-primary, #2563eb) 16%, transparent)', color: accent }}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <span>{n}</span>
              </div>
            ))}
          </div>
          <p className="text-xs" style={muted}>Worked out from <InsightText text="the history table" links={[{ match: 'the history table', href: '#history-heading' }]} beforeJump={beforeJump} />, up to the night shown.</p>
        </div>
      )}
      {lecture && slides && <LectureSlides slides={slides} ticker={ticker} data={data} label={label} onClose={() => setLecture(false)} />}
    </section>
  )
}
