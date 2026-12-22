import { useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { muted } from './format'
import { BODY_SECTIONS, titleOf } from '../stock/professorSections'
import { iconFor } from '../stock/infographics/icons'
import { parseInfographics } from '../stock/infographics/spec'
import { Prose, type SlideData } from '../stock/infographics/parts'

const accent = 'var(--color-primary, #2563eb)'
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * The Professor's review of one call, compact: the summary, then each part as a tab. Nothing when there is no review.
 * `data` is the night the call was made on: the {fact_key} slots in the slide captions are filled from it.
 */
export function ProfessorNote({ review, label, infographics, data }: { review?: Record<string, unknown> | null; label?: string; infographics?: unknown; data: SlideData }) {
  const strip = parseInfographics(infographics)?.sections.summary
  const parts = BODY_SECTIONS.filter((s) => text(review?.[s.reviewKey])).map((s) => ({ key: s.reviewKey, icon: s.icon, title: titleOf(s.title, label) }))
  const [open, setOpen] = useState<string | null>(parts[0]?.key ?? null)
  const summary = text(review?.summary)
  if (!summary && !parts.length) return null
  const shown = parts.find((p) => p.key === open)
  return (
    <div className="space-y-3 rounded-xl p-4" style={{ border: '1px solid var(--color-border, #e2e8f0)', borderLeft: `4px solid ${accent}` }}>
      <div className="flex items-center gap-2 font-semibold">
        <GraduationCap className="h-5 w-5" style={{ color: accent }} aria-hidden="true" />
        Professor&apos;s take
        <span className="text-xs font-normal" style={muted}>explains the call; not advice</span>
      </div>
      {strip && (
        <div className="space-y-2">
          <p className="font-medium">{strip.headline}</p>
          <ul className="flex flex-wrap gap-1.5">
            {strip.panels.map((panel) => {
              const Icon = iconFor(panel.icon)
              return (
                <li key={panel.stage} className="flex items-center gap-1.5 rounded-full px-3 py-1 text-sm" style={{ border: '1px solid var(--color-border, #e2e8f0)' }}>
                  <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} aria-hidden="true" />
                  <Prose text={panel.caption} data={data} />
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {summary && <p className="leading-relaxed">{summary}</p>}
      {parts.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Professor's review">
            {parts.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={open === p.key}
                onClick={() => setOpen(open === p.key ? null : p.key)}
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-sm"
                style={{ border: `1px solid ${open === p.key ? accent : 'var(--color-border, #e2e8f0)'}`, fontWeight: open === p.key ? 600 : 400 }}
              >
                <p.icon className="h-3.5 w-3.5" style={{ color: accent }} aria-hidden="true" />
                {p.title}
              </button>
            ))}
          </div>
          {shown && <p role="tabpanel" className="leading-relaxed">{text(review?.[shown.key])}</p>}
        </>
      )}
    </div>
  )
}
