import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, GraduationCap } from 'lucide-react'
import { PageHeader, muted } from '../components/viz'
import { Term } from '../components/learn/Learn'
import { timingTitle } from '../components/learn/glossary'
import { Markdown } from '../components/portfolio/Markdown'
import { groupStages, rewardRisk } from '../components/portfolio/analysisStages'
import { money, useLoad } from '../components/portfolio/ui'
import { card } from '../components/today/format'
import { TickerLink } from '../components/TickerLink'
import { useViewMode } from '../components/learn/viewModeContext'
import { fetchPick, type Pick } from '../services/portfolio'

function Plan({ p }: { p: Pick }) {
  const inputs = (p.inputs ?? {}) as { target?: number | null; atr?: number | null }
  const target = inputs.target ?? null
  const atr = inputs.atr ?? null
  const entry = p.trigger_price ?? p.price
  const days = p.trigger_price !== null && p.price !== null && atr ? Math.round((Math.abs(p.trigger_price - p.price) / atr) * 10) / 10 : null
  const rr = rewardRisk(entry, p.walk_away, target)
  const typeTerm = p.trigger_type === 'breakout' ? 'breakout' : p.trigger_type === 'pullback' ? 'pullback' : null
  return (
    <section id="plan" className="space-y-3 rounded-2xl p-5" style={card}>
      <h2 className="text-lg font-semibold">The plan</h2>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs" style={muted}>Call</dt>
          <dd className="font-medium"><Term id="call">{p.label}</Term>{p.confidence !== null && <span className="text-sm font-normal" style={muted}> &middot; <Term id="confidence" /> {p.confidence.toFixed(2)}</span>}</dd>
        </div>
        <div>
          <dt className="text-xs" style={muted}>Price when analysed</dt>
          <dd className="font-medium">{money(p.price)}</dd>
        </div>
        {p.trigger_price !== null && (
          <div>
            <dt className="text-xs" style={muted}><Term id="trigger" /></dt>
            <dd className="font-medium">
              {money(p.trigger_price)}{typeTerm && <span className="text-sm font-normal"> (<Term id={typeTerm}>{p.trigger_type}</Term>)</span>}
              {days !== null && <span className="block text-sm font-normal" style={muted}>about {days} <Term id="atr">typical days</Term> away</span>}
            </dd>
          </div>
        )}
        {p.walk_away !== null && (
          <div>
            <dt className="text-xs" style={muted}><Term id="walk-away" /></dt>
            <dd className="font-medium">{money(p.walk_away)}</dd>
          </div>
        )}
        {target !== null && (
          <div>
            <dt className="text-xs" style={muted}>Analyst target</dt>
            <dd className="font-medium">{money(target)}</dd>
          </div>
        )}
        {rr !== null && (
          <div>
            <dt className="text-xs" style={muted}><Term id="risk-reward" /></dt>
            <dd className="font-medium">${rr.toFixed(1)} possible for each $1 at risk</dd>
          </div>
        )}
      </dl>
      {p.rationale && <p className="leading-relaxed">{p.rationale}</p>}
      {p.key_risks.length > 0 && (
        <div>
          <div className="text-xs" style={muted}>Main risks</div>
          <ul className="list-disc pl-5 text-sm">{p.key_risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </section>
  )
}

function Review({ p }: { p: Pick }) {
  const r = p.educational_review
  if (!r) return null
  const rows: [string, string | undefined][] = [
    ['In short', r.summary],
    [timingTitle(p.label), r.why_not_before_flag],
    ['What the numbers mean', r.figures_explained],
    ['Buy low, sell high?', r.buy_low_sell_high],
    ['How much risk this takes', r.risk_temperament],
    ['Does it fit a portfolio?', r.portfolio_fit],
  ]
  return (
    <section id="review" className="space-y-3 rounded-2xl p-5" style={card}>
      <h2 className="flex items-center gap-2 text-lg font-semibold"><GraduationCap className="h-5 w-5" aria-hidden="true" /> The Professor&rsquo;s review</h2>
      {rows.filter(([, t]) => t).map(([h, t]) => (
        <div key={h}>
          <h3 className="font-medium">{h}</h3>
          <p className="leading-relaxed">{t}</p>
        </div>
      ))}
    </section>
  )
}

function FullAnalysis({ p }: { p: Pick }) {
  const groups = groupStages(p.full_analysis)
  const detailed = useViewMode().mode === 'detailed'
  // A report the reader opened or folded keeps that choice; the rest follow the view mode.
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const isOpen = (k: string) => open[k] ?? detailed
  const keys = groups.flatMap((g) => g.stages.map((s) => s.key))
  const allOpen = keys.length > 0 && keys.every(isOpen)
  return (
    <section id="analysis" className="space-y-4 rounded-2xl p-5" style={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">The full analysis ({keys.length} reports)</h2>
        {keys.length > 0 && (
          <button type="button" className="text-sm underline" onClick={() => setOpen(Object.fromEntries(keys.map((k) => [k, !allOpen])))}>
            {allOpen ? 'Fold everything' : 'Open everything'}
          </button>
        )}
      </div>
      {groups.length === 0 && <p style={muted}>The full reports were not saved for this call. Only the plan and the review above exist.</p>}
      {groups.map((g) => (
        <div key={g.title} className="space-y-2">
          <div>
            <h3 className="font-semibold">{g.title}</h3>
            <p className="text-sm" style={muted}>
              {g.help}
              {g.terms.length > 0 && <> Words: {g.terms.map((t, i) => <span key={t}>{i ? ', ' : ''}<Term id={t} /></span>)}.</>}
            </p>
          </div>
          {g.stages.map((s) => (
            <details key={s.key} open={isOpen(s.key)} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen((m) => (isOpen(s.key) === o && m[s.key] === undefined ? m : m[s.key] === o ? m : { ...m, [s.key]: o })) }} className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--color-border, #e2e8f0)' }}>
              <summary className="cursor-pointer font-medium">{s.title}{s.who && <span className="text-sm font-normal" style={muted}> &mdash; {s.who}</span>}</summary>
              <div className="mt-2"><Markdown text={s.text} /></div>
            </details>
          ))}
        </div>
      ))}
    </section>
  )
}

export function PickDetail() {
  const { id } = useParams()
  const n = Number(id)
  const { data: p, error } = useLoad(() => fetchPick(n), `pick-${n}`)
  return (
    <div className="app-page mx-auto max-w-4xl space-y-5 p-3 sm:p-4 md:p-8">
      <Link to="/picks" className="inline-flex items-center gap-1 text-sm underline"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> All picks</Link>
      {error && <p role="alert" style={{ color: '#D4501A' }}>{error}</p>}
      {!p && !error && <p style={muted}>Loading&hellip;</p>}
      {p && (
        <>
          <PageHeader title={p.ticker} sub={<>{p.company ? `${p.company} · ` : ''}analysed {p.run_date} · <TickerLink ticker={p.ticker} /> chart and news</>} />
          <nav aria-label="On this page" className="flex flex-wrap gap-3 text-sm">
            <a href="#plan" className="underline">Plan</a>
            {p.educational_review && <a href="#review" className="underline">Professor&rsquo;s review</a>}
            <a href="#analysis" className="underline">Full analysis</a>
          </nav>
          <Plan p={p} />
          <Review p={p} />
          <FullAnalysis p={p} />
        </>
      )}
    </div>
  )
}
