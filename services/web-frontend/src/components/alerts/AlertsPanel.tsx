import { AlertOctagon, ExternalLink, Eye, Info, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { card, muted } from '../today/format'
import { groupFlags, isAllClear, panelState, sourceLinkLabel, type Alerts, type AlertLevel } from './alertModel'

const META: Record<AlertLevel, { title: string; blurb: string; color: string; Icon: typeof Info }> = {
  alert: { title: 'Alert', blurb: 'Serious events that can change what the company is worth.', color: '#B91C1C', Icon: AlertOctagon },
  watch: { title: 'Watch', blurb: 'Worth a look; not necessarily bad.', color: '#B45309', Icon: Eye },
  info: { title: 'Context', blurb: 'Routine on its own; shown so nothing is hidden.', color: '#64748b', Icon: Info },
}

/** Everything an everyday investor could miss, each with the plain reason it matters. */
export function AlertsPanel({ alerts, loading }: { alerts?: Alerts | null; loading: boolean }) {
  const state = panelState(alerts, loading)
  if (state === 'loading') return <div className="h-24 animate-pulse rounded-2xl" style={card} />
  if (!alerts) {
    return (
      <section aria-labelledby="notice-heading" className="space-y-4">
        <h2 id="notice-heading" className="flex items-center gap-2 text-2xl font-bold">
          <ShieldQuestion className="h-6 w-6" style={{ color: '#64748b' }} aria-hidden="true" /> Things to notice
        </h2>
        <div className="rounded-2xl p-5 text-base" style={card}>
          The regulatory and insider check could not be completed this time, so this page cannot say whether anything needs noticing. That is not an all-clear; try again in a few minutes.
        </div>
      </section>
    )
  }
  const groups = groupFlags(alerts.flags)
  const clear = isAllClear(alerts)
  return (
    <section aria-labelledby="notice-heading" className="space-y-4">
      <h2 id="notice-heading" className="flex items-center gap-2 text-2xl font-bold">
        {clear ? <ShieldCheck className="h-6 w-6" style={{ color: '#0A8F80' }} aria-hidden="true" /> : <ShieldAlert className="h-6 w-6" style={{ color: '#B45309' }} aria-hidden="true" />} Things to notice
      </h2>
      {clear && <div className="rounded-2xl p-5 text-base" style={card}>Nothing in the last 90 days that an everyday investor would be likely to miss.</div>}
      {!clear && alerts.level === 'none' && groups.length === 0 && (
        <div className="rounded-2xl p-5 text-base" style={card}>Nothing was found, but not every source could be checked (see below), so this is not an all-clear.</div>
      )}      {groups.map((g) => {
        const m = META[g.level]
        return (
          <div key={g.level} className="space-y-2">
            <h3 className="flex items-center gap-2 text-lg font-semibold" style={{ color: m.color }}>
              <m.Icon className="h-5 w-5" aria-hidden="true" /> {m.title} <span className="text-sm font-normal" style={muted}>{m.blurb}</span>
            </h3>
            <ul className="space-y-3">
              {g.flags.map((f, i) => (
                <li key={`${f.source}-${f.title}-${i}`} className="rounded-2xl p-4" style={{ ...card, borderLeft: `4px solid ${m.color}` }}>
                  <div className="font-semibold">
                    {f.url ? (
                      <a href={f.url} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2">{f.title}</a>
                    ) : (
                      f.title
                    )}
                  </div>
                  <div className="text-sm" style={muted}>{f.source}{f.date ? ` · ${f.date}` : ''} · {f.detail}</div>
                  <p className="mt-2 text-base"><strong>Why it matters:</strong> {f.why}</p>
                  {f.url && (
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm underline" style={{ color: 'var(--color-primary, #2563eb)' }}>
                      {sourceLinkLabel(f.source, f.url)} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {alerts.notes.length > 0 && (
        <p className="text-sm" style={muted}>Could not check: {alerts.notes.join('; ')}. A missing source is not an all-clear.</p>
      )}
    </section>
  )
}
