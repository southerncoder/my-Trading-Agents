import type { ReactNode } from 'react'
import type { HistoryPoint } from '../../../services/nightly'
import { muted } from '../../today/format'
import { FACT_LABEL, formatFact, resolveFact, splitProse } from './layout'
import { accent, good, ink, line, tint, warn } from './theme'
import type { FactKey } from './spec'

export interface SlideData {
  history: HistoryPoint[]
  date: string
  /** The trend notes computed from the history, in order (trend slide only). */
  notes: string[]
}

export function Badge({ children, color = accent }: { children: ReactNode; color?: string }) {
  return (
    <span className="inline-block rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: tint(color, 14), color }}>
      {children}
    </span>
  )
}

/** A number resolved from the night's data; nothing at all when the night has no value for it. */
export function Fact({ k, data }: { k: FactKey | null; data: SlideData }) {
  const v = k ? resolveFact(k, data.history, data.date) : null
  if (!k || v === null) return null
  return (
    <div className="mt-2">
      <div className="text-2xl font-bold tabular-nums">{formatFact(k, v)}</div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs" style={muted}>
        {FACT_LABEL[k]} <Badge color={good}>from the data</Badge>
      </div>
    </div>
  )
}

/**
 * The model's prose with its inline {fact_key} slots filled from the night's data: each slot becomes a small chip
 * with the real number (or the level's plain name when the night has no value for it). Also where the slide's
 * glossary terms strip hangs off.
 */
export function Prose({ text, data, className = 'leading-snug' }: { text: string; data: SlideData; className?: string }) {
  const parts = splitProse(text)
  if (!parts.length) return null
  return (
    <span className={className}>
      {parts.map((p, i) => {
        if (p.kind === 'text') return <span key={i}>{p.text}</span>
        const v = resolveFact(p.key, data.history, data.date)
        if (v === null) return <span key={i}>{FACT_LABEL[p.key].toLowerCase()}</span>
        return (
          <span key={i} title={`${FACT_LABEL[p.key]} — from the night's data`} className="mx-px inline-block rounded-md px-1.5 font-semibold tabular-nums" style={{ background: tint(good, 14) }}>
            {formatFact(p.key, v)}
          </span>
        )
      })}
    </span>
  )
}

/** The finance words a slide uses, each with its plain meaning. */
export function Terms({ terms }: { terms?: { term: string; plain: string }[] | undefined }) {
  if (!terms?.length) return null
  return (
    <ul className="flex flex-wrap gap-1.5">
      {terms.map((t) => (
        <li key={t.term} className="rounded-lg px-2 py-0.5 text-xs" style={{ background: tint(line, 10), color: ink }}>
          <strong>{t.term}</strong> — {t.plain}
        </li>
      ))}
    </ul>
  )
}

export function Analogy({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl p-3" style={{ background: tint(warn, 10) }}>
      <Badge color={warn}>Professor&apos;s analogy</Badge>
      <p className="mt-1 leading-snug">{children}</p>
    </div>
  )
}

export function Box({ title, children, color }: { title?: ReactNode; children: ReactNode; color?: string }) {
  return (
    <div className="min-w-0 rounded-xl p-3" style={{ border: `1px solid ${line}`, ...(color && { borderTop: `4px solid ${color}` }) }}>
      {title && <div className="text-xs font-semibold uppercase tracking-wide" style={color ? { color } : muted}>{title}</div>}
      {children}
    </div>
  )
}
