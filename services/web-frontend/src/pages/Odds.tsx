import { useEffect, useState } from 'react'
import { Percent } from 'lucide-react'
import { fetchOdds, type Odds } from '../services/nightly'
import { fetchOddsTrends } from '../services/portfolio'
import { fmtMoney, fmtOddsPct, fmtPoints, pointsMove, trendIndex, trendKey, trendSummary, type TrendPoint } from '../components/odds/oddsModel'
import { card, moveColor, muted } from '../components/today/format'
import { Card, PageHeader, SectionTitle, Sparkline } from '../components/viz'

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: Odds }
type Market = Odds['topics'][number]['markets'][number]

function MarketRow({ m, points }: { m: Market; points?: TrendPoint[] }) {
  const pct = Math.round(m.probability * 100)
  const trend = trendSummary(points)
  return (
    <li className="space-y-1 py-3" style={{ borderTop: '1px solid var(--color-border, #e2e8f0)' }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a href={m.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">{m.question}</a>
        <span className="text-lg font-semibold tabular-nums" aria-label={`${m.leading} ${fmtOddsPct(m.probability)}`}>
          {m.leading !== 'Yes' && <span className="mr-1 text-sm font-normal" style={muted}>{m.leading}</span>}
          {fmtOddsPct(m.probability)}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--color-border, #e2e8f0)' }} role="presentation">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--viz-1, #2a78d6)' }} />
      </div>
      {trend && (
        <div className="flex items-center gap-2 text-xs" style={muted}>
          <Sparkline values={trend.values.map((v) => v * 100)} width={96} height={24} label={`${m.question}: ${fmtOddsPct(trend.values[0])} on ${trend.since}, ${fmtOddsPct(m.probability)} now`} />
          <span>{trend.values.length} nights saved</span>
        </div>
      )}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={muted}>
        <span>Day <b style={{ color: moveColor(pointsMove(m.change1d)) }}>{fmtPoints(m.change1d)}</b></span>
        <span>Week <b style={{ color: moveColor(pointsMove(m.change1w)) }}>{fmtPoints(m.change1w)}</b></span>
        <span>Traded {fmtMoney(m.volume)}</span>
        <span>Backing it {fmtMoney(m.liquidity)}</span>
        {trend && <span>Since {trend.since} <b style={{ color: moveColor(pointsMove(trend.change)) }}>{fmtPoints(trend.change)}</b></span>}
        {m.ends && <span>Settles {m.ends}</span>}
        {m.thin && <span className="rounded px-1" style={{ border: '1px solid currentColor' }}>Thin: few dollars behind it, easy to move</span>}
      </p>
    </li>
  )
}

export function Odds() {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [trends, setTrends] = useState<Map<string, TrendPoint[]>>(new Map())
  useEffect(() => {
    let live = true
    fetchOdds()
      .then((data) => live && setState({ kind: 'ready', data }))
      .catch((e: unknown) => live && setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load odds' }))
    // Trend lines are a bonus: when the portfolio service has no history yet the cards simply show none.
    fetchOddsTrends().then((t) => live && setTrends(trendIndex(t))).catch(() => undefined)
    return () => { live = false }
  }, [])

  return (
    <div className="app-page mx-auto max-w-4xl space-y-6 p-3 sm:p-4 md:p-8">
      <PageHeader icon={Percent} title="Odds" sub="What people betting real money on Polymarket think will happen, on the topics that move markets. A second way to read the world, apart from stock prices." />
      <Card>
        <p className="text-sm" style={muted}>
          A price of 70 cents means the crowd puts about a 70% chance on it. These are bets, not forecasts we vouch for: busy markets are
          informative, thin ones are noise. Read the &quot;traded&quot; and &quot;backing it&quot; figures before the percentage.
        </p>
      </Card>
      {state.kind === 'loading' && <p style={muted}>Loading odds…</p>}
      {state.kind === 'error' && <p role="alert">{state.message}</p>}
      {state.kind === 'ready' && (
        <>
          <p className="text-xs" style={muted}>
            {state.data.snapshotAt ? 'Saved copy from that night, ' : 'Fetched '}
            {new Date(state.data.fetchedAt).toLocaleString()}. Source: Polymarket (public, no account needed).
          </p>
          {state.data.topics.map((t) => (
            <section key={t.id} aria-labelledby={`odds-${t.id}`} className="rounded-lg" style={card}>
              <SectionTitle id={`odds-${t.id}`} title={t.title} sub={t.blurb} />
              {t.error ? (
                <p className="pt-2 text-sm" style={muted}>Could not reach Polymarket for this topic ({t.error}).</p>
              ) : t.markets.length === 0 ? (
                <p className="pt-2 text-sm" style={muted}>No open markets found.</p>
              ) : (
                <ul className="pt-2">{t.markets.map((m) => <MarketRow key={m.url + m.question} m={m} points={trends.get(trendKey(m.url, m.question))} />)}</ul>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  )
}