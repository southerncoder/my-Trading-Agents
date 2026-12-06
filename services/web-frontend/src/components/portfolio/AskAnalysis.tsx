import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TickerLink } from '../TickerLink'
import { card, muted } from '../today/format'
import { fetchRequests, requestAnalysis, surpriseMe, type AnalysisRequest } from '../../services/portfolio'
import { button, field, sectionTitle } from './ui'

const bad = { color: 'var(--tone-bad, #D4501A)' }
const good = { color: 'var(--tone-good, #0A8F80)' }

/**
 * Ask for a full analysis of any stock now instead of waiting for tonight's run, with the latest requests under it.
 * One box for every page that wants it; the finished call lands on the Picks page. `collapsed` tucks it into a summary line.
 */
export function AskAnalysis({ limit = 5, collapsed = false, onChange }: { limit?: number; collapsed?: boolean; onChange?: () => void }) {
  const [ticker, setTicker] = useState('')
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [reqs, setReqs] = useState<AnalysisRequest[] | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let live = true
    fetchRequests().then((r) => live && setReqs(r), () => undefined)
    return () => {
      live = false
    }
  }, [tick])
  const active = (reqs ?? []).some((r) => r.status === 'queued' || r.status === 'running')
  // Poll while something is waiting or running, so progress shows without a reload.
  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setTick((x) => x + 1), 10_000)
    return () => window.clearInterval(t)
  }, [active])

  async function ask(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    try {
      const r = await requestAnalysis(ticker)
      setMsg({ text: `${r.ticker} is ${r.status === 'queued' ? 'queued' : r.status}. It runs within about 10 minutes when the worker task is on, otherwise with tonight's run.`, ok: true })
      setTicker('')
      setTick((t) => t + 1)
      onChange?.()
    } catch (err) {
      setMsg({ text: (err as Error).message, ok: false })
    }
  }

  async function surprise() {
    setMsg(null)
    try {
      const r = await surpriseMe()
      setMsg({ text: `Random draw: ${r.ticker}. It is queued for a full analysis and will be labelled "Random draw", not a system pick.`, ok: true })
      setTick((t) => t + 1)
      onChange?.()
    } catch (err) {
      setMsg({ text: (err as Error).message, ok: false })
    }
  }

  const body = (
    <div className="space-y-2">
      <form onSubmit={ask} className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1">
          Ticker
          <input value={ticker} onChange={(e) => setTicker(e.target.value)} maxLength={10} placeholder="AAPL" autoCapitalize="characters" spellCheck={false} className={`${field} w-28 uppercase`} style={card} />
        </label>
        <button type="submit" disabled={!ticker.trim()} className={button} style={card}>Ask for an analysis</button>
        <button type="button" onClick={surprise} className={button} style={card} title="Draws one S&P 500 or MidCap 400 stock at random and runs the full analysis on it">Surprise me</button>
        <button type="button" className={button} style={card} onClick={() => { setTick((t) => t + 1); onChange?.() }}>Refresh</button>
      </form>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className="text-sm" style={msg.ok ? good : bad}>{msg.text}</p>}
      <ul className="space-y-1 text-sm">
        {reqs?.slice(0, limit).map((r) => (
          <li key={r.id} className="flex flex-wrap gap-x-2">
            <TickerLink ticker={r.ticker} />
            <span style={muted}>{r.reason === 'random_draw' ? 'random draw' : r.reason.replace('_', ' ')}</span>
            <span style={r.status === 'failed' ? bad : r.status === 'done' ? good : muted}>{r.status}</span>
            {r.status === 'done' && r.label && <span>{r.label} ({r.decision} {r.confidence?.toFixed(2)})</span>}
            {r.status === 'failed' && r.error && <span className="text-xs" style={muted}>{r.error.slice(0, 120)}</span>}
          </li>
        ))}
      </ul>
      {collapsed && <p className="text-xs" style={muted}>Finished calls appear on the <Link to="/picks" className="underline">Picks page</Link>; the queue and timings are on the Platform page.</p>}
    </div>
  )

  if (collapsed) {
    return (
      <details className="rounded-lg p-3" style={card}>
        <summary className="cursor-pointer text-sm font-semibold">Analyze a ticker now{active ? ' (one is running)' : ''}</summary>
        <div className="pt-2">{body}</div>
      </details>
    )
  }
  return (
    <section className="space-y-2 rounded-lg p-4" style={card} aria-labelledby="ask">
      <h2 id="ask" className={sectionTitle}>Analyze a ticker now</h2>
      {body}
    </section>
  )
}
