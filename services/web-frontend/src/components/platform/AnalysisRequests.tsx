import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Clock, Loader2, Timer, XCircle } from 'lucide-react'
import { fetchRequests, type AnalysisRequest } from '../../services/portfolio'
import { Card, HBars, SectionTitle, callColor, muted } from '../viz'

const STATUS = {
  queued: { icon: Clock, color: '#64748b', word: 'Waiting for the worker' },
  running: { icon: Loader2, color: 'var(--viz-1, #2a78d6)', word: 'Running' },
  done: { icon: CheckCircle2, color: 'var(--tone-good, #0A8F80)', word: 'Done' },
  failed: { icon: XCircle, color: '#b91c1c', word: 'Failed' },
} as const

const secs = (a?: string | null, b?: string | null) => (a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 1000) : null)
const dur = (s: number | null) => (s === null ? '-' : s < 90 ? `${Math.round(s)}s` : `${Math.round(s / 60)} min`)

/** Waiting (grey) then running (blue) as one bar, scaled to the longest request shown. */
function TimeBar({ r, max, now }: { r: AnalysisRequest; max: number; now: string }) {
  const wait = secs(r.requested_at, r.started_at ?? (r.status === 'queued' ? now : r.finished_at)) ?? 0
  const run = secs(r.started_at, r.finished_at ?? (r.status === 'running' ? now : null)) ?? 0
  const pct = (s: number) => `${Math.max(s > 0 ? 2 : 0, (s / max) * 100)}%`
  return (
    <div className="space-y-0.5">
      <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--color-border, #e2e8f0)' }} aria-hidden="true">
        <span style={{ width: pct(wait), background: '#94a3b8' }} />
        <span style={{ width: pct(run), background: 'var(--viz-1, #2a78d6)', marginLeft: 2 }} />
      </div>
      <div className="text-xs" style={muted}>waited {dur(wait)} &middot; ran {dur(run)}</div>
    </div>
  )
}

/** The on-demand analysis queue as system metadata: status and wait/run times per request, and a worker-off warning. */
export function AnalysisRequests() {
  const navigate = useNavigate()
  const [reqs, setReqs] = useState<AnalysisRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  // The time the queue was last read: running bars and the 'worker may be off' check measure up to it.
  const [now, setNow] = useState(() => new Date().toISOString())

  useEffect(() => {
    let live = true
    fetchRequests().then(
      (r) => {
        if (!live) return
        setReqs(r)
        setNow(new Date().toISOString())
      },
      (e: Error) => live && setError(e.message),
    )
    return () => {
      live = false
    }
  }, [tick])
  const active = (reqs ?? []).some((r) => r.status === 'queued' || r.status === 'running')
  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setTick((x) => x + 1), 10_000)
    return () => window.clearInterval(t)
  }, [active])

  const done = (reqs ?? []).filter((r) => r.status === 'done' && r.candidate_id)
  const max = Math.max(60, ...(reqs ?? []).map((r) => secs(r.requested_at, r.finished_at ?? now) ?? 0))
  const stale = (reqs ?? []).some((r) => r.status === 'queued' && Date.parse(now) - Date.parse(r.requested_at) > 20 * 60_000)

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-3">
        <SectionTitle icon={Timer} title="Analysis requests" sub={active ? 'Updating every 10 seconds while one is waiting or running.' : 'Stocks analysed on request instead of in the nightly run, newest first. Ask for one on Today, Picks, Portfolios or Stocks.'} />
        {error && <p role="alert" className="text-sm" style={{ color: '#b91c1c' }}>Could not load the analysis queue: {error}</p>}
        {stale && (
          <p className="flex gap-1.5 text-sm" style={{ color: '#b45309' }}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            A request has waited more than 20 minutes: the worker task on this computer may be off. It is the scheduled task &quot;Portfolio analysis worker&quot; (tools/portfolio-worker.ps1).
          </p>
        )}
        {reqs?.length === 0 && <p style={muted}>No requests yet.</p>}
        <ul className="space-y-2">
          {(reqs ?? []).slice(0, 12).map((r) => {
            const s = STATUS[r.status]
            const Icon = s.icon
            return (
              <li key={r.id} className="space-y-1.5 rounded-xl p-3" style={{ border: '1px solid var(--color-border, #e2e8f0)', borderLeft: `4px solid ${s.color}` }}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{r.ticker}</span>
                  <span className="flex items-center gap-1 text-sm" style={{ color: s.color }}>
                    <Icon className={`h-4 w-4 ${r.status === 'running' ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {s.word}
                  </span>
                  {r.label && <span className="ml-auto rounded-full px-2 py-0.5 text-xs font-semibold" style={{ border: `1.5px solid ${callColor(r.label)}` }}>{r.label}</span>}
                </div>
                <TimeBar r={r} max={max} now={now} />
                <div className="text-xs" style={muted}>
                  asked {r.requested_at.slice(0, 16).replace('T', ' ')} UTC{r.reason !== 'on_demand' ? ` · because of ${r.reason.replace('_', ' ')}` : ''}
                  {r.status === 'failed' && r.error ? ` · ${r.error.slice(0, 100)}` : ''}
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {done.length > 1 && (
        <Card className="space-y-3">
          <SectionTitle icon={Timer} title="How long each analysis ran" sub="From the worker picking it up to the result. Click for the stock." />
          <HBars
            labelWidth={130}
            format={(v) => dur(v)}
            onRow={(k) => navigate(`/stock/${k.split('|')[0]}`)}
            rows={done.slice(0, 12).map((r) => ({ key: `${r.ticker}|${r.id}`, label: r.ticker, ticker: r.ticker, value: secs(r.started_at, r.finished_at) ?? 0, note: r.label ?? '' }))}
          />
        </Card>
      )}
    </div>
  )
}
