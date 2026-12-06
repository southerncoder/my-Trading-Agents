import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { HistoryPoint } from '../../services/nightly'
import { muted } from '../today/format'
import { stepNight } from './nights'

/** Which night's analysis the page shows. The choice lives in the URL (?date=), so a night can be linked and the Back button works. */
export function NightPicker({ history, date, onPick }: { history: HistoryPoint[]; date: string; onPick: (d: string | undefined) => void }) {
  const dates = history.map((h) => h.date)
  const latest = [...dates].sort().pop()
  const prev = stepNight(dates, date, -1)
  const next = stepNight(dates, date, 1)
  const btn = 'inline-flex h-9 w-9 items-center justify-center rounded-lg border disabled:opacity-40'
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Night shown">
      <span style={muted}>Night</span>
      <button type="button" className={btn} style={{ borderColor: 'var(--color-border, #cbd5e1)' }} disabled={!prev} onClick={() => prev && onPick(prev)} aria-label="Previous night">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <select
        value={date}
        onChange={(e) => onPick(e.target.value === latest ? undefined : e.target.value)}
        className="h-9 rounded-lg border bg-transparent px-2"
        style={{ borderColor: 'var(--color-border, #cbd5e1)' }}
        aria-label="Choose a night"
      >
        {[...history].reverse().map((h) => (
          <option key={h.date} value={h.date}>{h.date}: {h.label}</option>
        ))}
      </select>
      <button type="button" className={btn} style={{ borderColor: 'var(--color-border, #cbd5e1)' }} disabled={!next} onClick={() => next && onPick(next)} aria-label="Next night">
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
      {date !== latest && (
        <button type="button" className="underline" onClick={() => onPick(undefined)}>Latest night</button>
      )}
      <span style={muted}>{history.length} on record</span>
    </div>
  )
}
