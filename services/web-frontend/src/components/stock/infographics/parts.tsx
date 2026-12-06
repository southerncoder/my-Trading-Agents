import type { ReactNode } from 'react'
import type { HistoryPoint } from '../../../services/nightly'
import { muted } from '../../today/format'
import { FACT_LABEL, formatFact, resolveFact } from './layout'
import { accent, good, line, tint, warn } from './theme'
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
