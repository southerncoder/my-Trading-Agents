import { useEffect, useMemo, useState } from 'react'
import { Percent } from 'lucide-react'
import { fetchOdds, type Odds } from '../services/nightly'
import { Link } from 'react-router-dom'
import { fetchOddsCompanies, fetchOddsTrends } from '../services/portfolio'
import {
  filterTopics, fmtMoney, fmtOddsPct, fmtPoints, groupMarkets, pointsMove, summarizeOdds, trendIndex, trendKey, trendSummary, type TrendPoint,
} from '../components/odds/oddsModel'
import { card, moveColor, muted } from '../components/today/format'
import { Card, PageHeader, SectionTitle, Sparkline } from '../components/viz'

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: Odds }
type Market = Odds['topics'][number]['markets'][number]

const SEGMENTS = ['var(--viz-1, #2a78d6)', 'var(--viz-2, #e0702c)', 'var(--viz-3, #2f9e6e)', 'var(--viz-4, #8a5cd0)', 'var(--viz-5, #c9a227)', 'var(--viz-6, #d0457a)']
const divider = { borderTop: '1px solid var(--color-border, #e2e8f0)' }

function Ring({ p, label }: { p: number; label: string }) {
  const r = 18
  const c = 2 * Math.PI * r
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" role="img" aria-label={label} className="shrink-0">
      <circle cx="24" cy="24" r={r} fill="none" stroke="var(--color-border, #e2e8f0)" strokeWidth="5" />
      <circle cx="24" cy="24" r={r} fill="none" stroke="var(--viz-1, #2a78d6)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={c + ' ' + c} strokeDashoffset={c * (1 - Math.min(Math.max(p, 0), 1))} transform="rotate(-90 24 24)" />
      <text x="24" y="28" textAnchor="middle" fontSize="12" fontWeight="600" fill="currentColor">{Math.round(p * 100)}</text>
    </svg>
  )
}

function Moves({ m, trend }: { m: Market; trend: ReturnType<typeof trendSummary> }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={muted}>
      <span>Day <b style={{ color: moveColor(pointsMove(m.change1d)) }}>{fmtPoints(m.change1d)}</b></span>
      <span>Week <b style={{ color: moveColor(pointsMove(m.change1w)) }}>{fmtPoints(m.change1w)}</b></span>
      {m.change1m != null && <span>Month <b style={{ color: moveColor(pointsMove(m.change1m)) }}>{fmtPoints(m.change1m)}</b></span>}
      {trend && <span>Since {trend.since} <b style={{ color: moveColor(pointsMove(trend.change)) }}>{fmtPoints(trend.change)}</b></span>}
    </p>
  )
}

function Facts({ m }: { m: Market }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={muted}>
      <span>Traded {fmtMoney(m.volume)}</span>
      {m.volume24h != null && <span>Last 24h {fmtMoney(m.volume24h)}</span>}
      <span>Backing it {fmtMoney(m.liquidity)}</span>
      {m.spread != null && <span title="Gap between the best buy and sell price. Small means easy to trade.">Spread {(m.spread * 100).toFixed(1)}&cent;</span>}
      {m.contested != null && <span title="How evenly the crowd is split, 0 to 100. High means a live argument.">Contested {Math.round(m.contested * 100)}</span>}
      {m.ends && <span>Settles {m.ends}</span>}
      {m.source && <span>Settled by {m.source}</span>}
      {m.thin && <span className="rounded px-1" style={{ border: '1px solid currentColor' }}>Thin: few dollars behind it, easy to move</span>}
    </p>
  )
}

function Single({ m, points }: { m: Market; points?: TrendPoint[] }) {
  const trend = trendSummary(points)
  const said = (m.leading !== 'Yes' ? m.leading + ' ' : '') + fmtOddsPct(m.probability)
  return (
    <li className="flex gap-3 py-3" style={divider}>
      <Ring p={m.probability} label={m.question + ': ' + said} />
      <div className="min-w-0 flex-1 space-y-1">
        <a href={m.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">{m.question}</a>
        {m.leading !== 'Yes' && <p className="text-xs" style={muted}>Crowd leans: {m.leading}</p>}
        <Moves m={m} trend={trend} />
        {trend && (
          <div className="flex items-center gap-2 text-xs" style={muted}>
            <Sparkline values={trend.values.map((v) => v * 100)} width={96} height={24} label={m.question + ': ' + fmtOddsPct(trend.values[0]) + ' on ' + trend.since + ', ' + fmtOddsPct(m.probability) + ' now'} />
            <span>{trend.values.length} nights saved</span>
          </div>
        )}
        <Facts m={m} />
      </div>
    </li>
  )
}

function Ladder({ title, url, items, trends }: { title: string; url: string; items: Market[]; trends: Map<string, TrendPoint[]> }) {
  const total = items.reduce((a, m) => a + m.probability, 0) || 1
  const head = items[0]
  return (
    <li className="space-y-2 py-3" style={divider}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">{title}</a>
        <span className="text-xs" style={muted}>
          {head.eventVolume != null && <>Event traded {fmtMoney(head.eventVolume)}</>}
          {head.openInterest != null && <> &middot; Open bets {fmtMoney(head.openInterest)}</>}
        </span>
      </div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={title + ': ' + items.map((m) => (m.label || m.question) + ' ' + fmtOddsPct(m.probability)).join(', ')}>
        {items.map((m, i) => <div key={m.question} style={{ width: (m.probability / total) * 100 + '%', background: SEGMENTS[i % SEGMENTS.length] }} />)}
      </div>
      <ul className="space-y-1">
        {items.map((m, i) => {
          const t = trendSummary(trends.get(trendKey(m.url, m.question)))
          return (
            <li key={m.question} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: SEGMENTS[i % SEGMENTS.length] }} aria-hidden="true" />
              <span className="min-w-0 flex-1">{m.label || m.question}</span>
              <b className="tabular-nums">{fmtOddsPct(m.probability)}</b>
              <span className="text-xs" style={{ color: moveColor(pointsMove(m.change1d)) }}>{fmtPoints(m.change1d)} day</span>
              {t && <Sparkline values={t.values.map((v) => v * 100)} width={64} height={18} label={(m.label || m.question) + ' over ' + t.values.length + ' nights'} />}
            </li>
          )
        })}
      </ul>
      <Facts m={head} />
    </li>
  )
}

function Stat({ title, m, value }: { title: string; m: Market | null; value: string }) {
  return (
    <div className="rounded-lg p-3" style={card}>
      <p className="text-xs uppercase tracking-wide" style={muted}>{title}</p>
      {m ? (
        <>
          <p className="line-clamp-2 text-sm font-medium" title={m.question}>{m.question}</p>
          <p className="text-lg font-semibold tabular-nums">{value}</p>
        </>
      ) : <p className="text-sm" style={muted}>None</p>}
    </div>
  )
}

export function Odds() {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [trends, setTrends] = useState<Map<string, TrendPoint[]>>(new Map())
  const [companies, setCompanies] = useState<{ ticker: string; markets: Market[] }[]>([])
  const [topic, setTopic] = useState('all')
  const [hideThin, setHideThin] = useState(false)
  useEffect(() => {
    let live = true
    fetchOdds()
      .then((data) => live && setState({ kind: 'ready', data }))
      .catch((e: unknown) => live && setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load odds' }))
    // Trend lines are a bonus: when the portfolio service has no history yet the cards simply show none.
    fetchOddsTrends().then((t) => live && setTrends(trendIndex(t))).catch(() => undefined)
    // Company bets are saved by the nightly run; until a night is saved there are none to show.
    fetchOddsCompanies().then((c) => live && setCompanies(c.companies)).catch(() => undefined)
    return () => { live = false }
  }, [])

  const data = state.kind === 'ready' ? state.data : null
  const summary = useMemo(() => (data ? summarizeOdds(data.topics, data.fetchedAt.slice(0, 10)) : null), [data])
  const shown = useMemo(() => (data ? filterTopics(data.topics, { topic, hideThin }) : []), [data, topic, hideThin])

  return (
    <div className="app-page mx-auto max-w-4xl space-y-6 p-3 sm:p-4 md:p-8">
      <PageHeader icon={Percent} title="Odds" sub="What people betting real money on Polymarket think will happen, on the topics that move markets. A second way to read the world, apart from stock prices." />
      <Card>
        <ol className="grid gap-3 text-sm sm:grid-cols-3" style={muted}>
          <li><b style={{ color: 'inherit' }}>1. Read the ring.</b> 70 means the crowd puts about a 70% chance on it.</li>
          <li><b style={{ color: 'inherit' }}>2. Check the money.</b> &quot;Traded&quot; and &quot;backing it&quot; say how much to trust it. Thin markets are noise.</li>
          <li><b style={{ color: 'inherit' }}>3. Watch the moves.</b> A big change in a busy market is the news; the level alone is not.</li>
        </ol>
      </Card>
      {state.kind === 'loading' && <p style={muted}>Loading odds&hellip;</p>}
      {state.kind === 'error' && <p role="alert">{state.message}</p>}
      {data && summary && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat title="Most traded" m={summary.mostTraded} value={summary.mostTraded ? fmtMoney(summary.mostTraded.volume) : ''} />
            <Stat title="Closest to a toss-up" m={summary.tossUp} value={summary.tossUp ? fmtOddsPct(summary.tossUp.probability) : ''} />
            <Stat title="Settles next" m={summary.settlesNext} value={summary.settlesNext?.ends ?? ''} />
            <div className="rounded-lg p-3" style={card}>
              <p className="text-xs uppercase tracking-wide" style={muted}>Thin markets</p>
              <p className="text-lg font-semibold tabular-nums">{summary.thinCount} of {summary.total}</p>
              <p className="text-xs" style={muted}>few dollars behind them</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter topics">
            {[{ id: 'all', title: 'All topics' }, ...data.topics].map((t) => (
              <button key={t.id} type="button" aria-pressed={topic === t.id} onClick={() => setTopic(t.id)}
                className="rounded-full px-3 py-1 text-sm"
                style={{ border: '1px solid var(--color-border, #e2e8f0)', fontWeight: topic === t.id ? 700 : 400, background: topic === t.id ? 'var(--color-border, #e2e8f0)' : 'transparent' }}>
                {t.title}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-2 text-sm">
              <input type="checkbox" checked={hideThin} onChange={(e) => setHideThin(e.target.checked)} /> Hide thin markets
            </label>
          </div>
          <p className="text-xs" style={muted}>
            {data.snapshotAt ? 'Saved copy from that night, ' : 'Fetched '}
            {new Date(data.fetchedAt).toLocaleString()}. Source: Polymarket (public, no account needed).
          </p>
          {shown.map((t) => (
            <section key={t.id} aria-labelledby={'odds-' + t.id} className="rounded-lg" style={card}>
              <SectionTitle id={'odds-' + t.id} title={t.title} sub={data.topics.find((x) => x.id === t.id)?.blurb} />
              {data.topics.find((x) => x.id === t.id)?.error ? (
                <p className="pt-2 text-sm" style={muted}>Could not reach Polymarket for this topic ({data.topics.find((x) => x.id === t.id)?.error}).</p>
              ) : t.markets.length === 0 ? (
                <p className="pt-2 text-sm" style={muted}>No open markets found.</p>
              ) : (
                <ul className="pt-2">
                  {groupMarkets(t.markets).map((g) => g.kind === 'ladder'
                    ? <Ladder key={g.url} title={g.title} url={g.url} items={g.items} trends={trends} />
                    : <Single key={g.market.url + g.market.question} m={g.market} points={trends.get(trendKey(g.market.url, g.market.question))} />)}
                </ul>
              )}
            </section>
          ))}
          {topic === 'all' && companies.length > 0 && (
            <section aria-labelledby="odds-companies" className="rounded-lg" style={card}>
              <SectionTitle id="odds-companies" title="Bets that name a company" sub="Questions on Polymarket that mention a company we cover, from the last nightly run." />
              {companies.map((c) => {
                const rows = hideThin ? c.markets.filter((m) => !m.thin) : c.markets
                if (rows.length === 0) return null
                return (
                  <div key={c.ticker} className="pt-3">
                    <Link to={'/stock/' + c.ticker} className="text-sm font-semibold underline-offset-2 hover:underline">{c.ticker}</Link>
                    <ul>{rows.map((m) => <Single key={m.url + m.question} m={m} points={trends.get(trendKey(m.url, m.question))} />)}</ul>
                  </div>
                )
              })}
            </section>
          )}
        </>
      )}
    </div>
  )
}
