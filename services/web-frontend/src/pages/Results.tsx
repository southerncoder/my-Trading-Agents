import { useEffect, useState } from 'react'
import { ChartGuide } from '../components/learn/Learn'
import { Link, useNavigate } from 'react-router-dom'
import { Condition, PortfolioLines, SourceDots } from '../components/results/charts'
import { excessOf } from '../components/results/excess'
import { Briefcase, CircleDot, FlaskConical, LineChart, ListOrdered, Trophy, Users } from 'lucide-react'
import { chanceVerdict, kindInfo, SOURCE_LABEL } from '../components/portfolio/helpers'
import { useLoad } from '../components/portfolio/ui'
import { fmtPct, moveColor } from '../components/today/format'
import { fetchPerformance, fetchPositions, fetchResults, type Performance, type PortfolioSummary } from '../services/portfolio'
import { Card, HBars, PageHeader, SectionTitle, SegmentBar, StatTile, muted } from '../components/viz'

type Closed = { shadow: number; random: number }

function Chance({ portfolios }: { portfolios: PortfolioSummary[] }) {
  const shadow = portfolios.find((p) => p.kind === 'shadow')
  const random = portfolios.find((p) => p.kind === 'random')
  const baseline = portfolios.find((p) => p.kind === 'baseline')
  const [closed, setClosed] = useState<Closed | null>(null)
  const shadowId = shadow?.id
  const randomId = random?.id
  useEffect(() => {
    if (shadowId === undefined || randomId === undefined) return
    let live = true
    Promise.all([fetchPositions(shadowId, 'closed'), fetchPositions(randomId, 'closed')])
      .then(([a, b]) => live && setClosed({ shadow: a.length, random: b.length }))
      .catch(() => live && setClosed({ shadow: 0, random: 0 }))
    return () => {
      live = false
    }
  }, [shadowId, randomId])
  if (!shadow || !random) return null
  const v = chanceVerdict({ returnPct: shadow.returnPct, closed: closed?.shadow ?? 0 }, { returnPct: random.returnPct, closed: closed?.random ?? 0 })
  const tiles: { label: string; p: PortfolioSummary | undefined }[] = [
    { label: 'System picks (shadow)', p: shadow },
    { label: 'Follows every call (baseline)', p: baseline },
    { label: 'Random picks (control)', p: random },
  ]
  return (
    <Card className="space-y-4">
      <SectionTitle id="chance" icon={FlaskConical} title="Do the picks beat chance?" sub="A control portfolio draws as many random stocks a night as the system picked (at least 5), from the same S&P 500 and MidCap 400 list plus the watchlist, and holds each 10 trading days, with no analysis at all. If the system cannot beat it, the analysis adds nothing beyond luck." />
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:grid-cols-[repeat(4,minmax(0,1fr))]">
        {tiles.filter((t) => t.p).map((t) => (
          <StatTile key={t.label} icon={Briefcase} label={t.label} value={fmtPct(t.p!.returnPct, 2)} hint={`SPY ${t.p!.spyReturnPct === null ? 'n/a' : fmtPct(t.p!.spyReturnPct, 2)}`} />
        ))}
      </div>
      <p role="status" className="text-base" style={{ fontWeight: 500 }}>{closed ? v.text : 'Counting finished trades...'}</p>
      <ChartGuide shows={"Each portfolio's return since it started, next to SPY over the same days."} good={"System picks ahead of random by a clear margin once each has 20 or more finished trades."} careful={"Early gaps are mostly luck: five random stocks can beat a careful analysis for weeks."} terms={["random-control", "shadow", "sample"]} />
    </Card>
  )
}

export function Results({ embedded = false }: { embedded?: boolean } = {}) {
  const { data, error } = useLoad(fetchResults, 'r')
  const navigate = useNavigate()
  const ft = data?.forwardTest
  const src = data?.bySource ?? []
  const closed = src.reduce((a, s) => a + s.closed, 0)
  const positions = src.reduce((a, s) => a + s.positions, 0)
  const [perf, setPerf] = useState<{ id: number; name: string; points: Performance['series'] }[]>([])
  const ids = (data?.portfolios ?? []).map((p) => p.id).join(',')
  useEffect(() => {
    if (!data) return
    let live = true
    Promise.allSettled(data.portfolios.map((p) => fetchPerformance(p.id).then((r) => ({ id: p.id, name: p.name, points: r.series })))).then((rs) => {
      if (live) setPerf(rs.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])
  const shadow = data?.portfolios.find((p) => p.kind === 'shadow')
  const ranked = (data?.positions ?? []).map((p) => ({ p, v: excessOf(p) })).filter((e): e is { p: (typeof e)['p']; v: number } => e.v !== null).sort((a, b) => b.v - a.v)
  const best = [...src].filter((s) => s.avgExcessPct !== null).sort((a, b) => (b.avgExcessPct ?? 0) - (a.avgExcessPct ?? 0))[0]

  return (
    <div className={embedded ? 'space-y-8' : 'app-page mx-auto max-w-[1700px] space-y-8 p-3 sm:p-4 md:p-8'}>
      {embedded ? (
        <p className="text-sm" style={muted}>Measured on the shadow portfolio, which takes every pick at the same size and exits by the rules, so your own choices do not bias the comparison. Every return sits next to SPY over the same days.</p>
      ) : (
        <PageHeader
          icon={Trophy}
          title="Results by source"
          sub="Measured on the shadow portfolio, which takes every pick at the same size and exits by the rules, so your own choices do not bias the comparison. Every return sits next to SPY over the same days."
        />
      )}
      {error && <p role="alert" style={{ color: 'var(--tone-bad, #D4501A)' }}>Could not load results: {error}</p>}
      {!data && !error && <p role="status" className="text-lg" style={muted}>Loading...</p>}

      {data && (
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:grid-cols-[repeat(4,minmax(0,1fr))]">
          <StatTile icon={Users} label="Pick sources" value={src.length} />
          <StatTile icon={Briefcase} label="Shadow positions" value={positions} hint={`${closed} closed`} />
          <StatTile icon={Trophy} label="Best against SPY" value={best ? SOURCE_LABEL[best.source] ?? best.source : '—'} hint={best ? fmtPct(best.avgExcessPct, 2) : 'no data yet'} />
          <StatTile icon={FlaskConical} label="Forward test" value={ft?.status ?? '—'} hint={ft ? `${ft.elapsed} of ${ft.tradingDays} days` : undefined} />
        </div>
      )}

      {data && (
        <Card className="space-y-4">
          <SectionTitle id="by-source" icon={Users} title="Which source picks better" sub="Average return minus SPY over the same days, per source. Faded bars have fewer than 20 closed positions." />
          {src.length === 0 ? (
            <p style={muted}>No shadow positions yet. They start after the first nightly run with picks.</p>
          ) : (
            <>
              <HBars
                labelWidth={180}
                format={(v) => fmtPct(v, 2)}
                onRow={() => navigate('/picks')}
                rows={src
                  .filter((s) => s.avgExcessPct !== null)
                  .sort((a, b) => (b.avgExcessPct ?? 0) - (a.avgExcessPct ?? 0))
                  .map((s) => ({
                    key: s.source,
                    label: SOURCE_LABEL[s.source] ?? s.source,
                    value: s.avgExcessPct ?? 0,
                    faint: s.closed < 20,
                    note: `${s.positions} positions · ${s.winRatePct}% made money`,
                  }))}
              />
              <details>
                <summary className="cursor-pointer text-sm underline">Show as a table</summary>
                <div className="overflow-x-auto pt-2">
                  <table className="data-table w-full text-sm">
                    <thead><tr className="text-left" style={muted}><th>Source</th><th className="text-right">Positions</th><th className="text-right">Closed</th><th className="text-right">Made money</th><th className="text-right">Average return</th><th className="text-right">Average vs SPY</th></tr></thead>
                    <tbody>
                      {src.map((s) => (
                        <tr key={s.source} style={{ borderTop: '1px solid var(--color-border, #e2e8f0)' }}>
                          <td className="py-1.5"><Link to="/picks" className="underline">{SOURCE_LABEL[s.source] ?? s.source}</Link></td>
                          <td className="text-right">{s.positions}</td>
                          <td className="text-right">{s.closed}</td>
                          <td className="text-right">{s.winRatePct}%</td>
                          <td className="text-right" style={{ color: moveColor(s.avgReturnPct) }}>{fmtPct(s.avgReturnPct, 2)}</td>
                          <td className="text-right" style={{ color: moveColor(s.avgExcessPct) }}>{s.avgExcessPct === null ? 'n/a' : fmtPct(s.avgExcessPct, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
          <p className="text-xs" style={muted}>Open positions count at their latest nightly close.</p>
          <ChartGuide shows={"For each pick source, the shadow portfolio's average return minus SPY's over the same days."} good={"A source consistently above zero once it has 20 or more closed positions."} careful={"Faded bars have fewer than 20 closed positions; open ones are valued at the last close and can still change."} terms={["shadow", "vs-spy", "sample"]} />
        </Card>
      )}

      {data && <Chance portfolios={data.portfolios} />}

      {data && data.positions.length > 0 && (
        <Card className="space-y-4">
          <SectionTitle icon={CircleDot} title="Every shadow position" sub="Each dot is one position: its return minus SPY's over the same days. Rows are the sources. Hover for the stock, click to open it." />
          <SourceDots positions={data.positions} />
          <ChartGuide shows={"Every shadow position as a dot, by source, placed by how far it beat or lagged SPY."} good={"Dots spread to the right with few far to the left."} careful={"Rings are still open. One far-left dot (a stop hit) can outweigh several small winners."} terms={["shadow", "vs-spy", "stop"]} />
        </Card>
      )}

      {perf.length > 0 && (
        <Card className="space-y-4">
          <SectionTitle icon={LineChart} title="Portfolios against SPY" sub={`Each portfolio's value set to 100 on its own first day; SPY set to 100 on ${perf.map((p) => p.points[0]?.date ?? '').filter(Boolean).sort()[0] ?? 'the first day'}, when the first portfolio started.`} />
          <PortfolioLines series={perf} />
          <ChartGuide shows={"Each portfolio's value and SPY, both set to 100 at the start."} good={"Portfolio lines above the dashed SPY line."} careful={"Early on most of the money is still cash waiting for triggers, so the portfolios move far less than SPY in either direction."} terms={["shadow", "baseline"]} />
        </Card>
      )}

      {ranked.length > 0 && (
        <Card className="space-y-4">
          <SectionTitle icon={ListOrdered} title="Best and worst positions" sub="Return minus SPY over each position's own days, best first. Faded: still open. Click for the stock." />
          <HBars
            labelWidth={150}
            format={(v) => fmtPct(v, 2)}
            onRow={(k) => navigate(`/stock/${k.split('|')[0]}`)}
            rows={ranked.map(({ p, v }, i) => ({ key: `${p.ticker}|${i}`, label: p.ticker, ticker: p.ticker, value: v, faint: !p.closed, note: `${SOURCE_LABEL[p.source] ?? p.source} · ${fmtPct(p.returnPct)} vs SPY ${fmtPct(p.spyReturnPct)}` }))}
          />
          <ChartGuide shows={"Every shadow position ranked by its result against SPY."} good={"The top is not just one lucky stock."} careful={"Faded bars are open positions; short holding periods are mostly noise."} terms={["shadow", "vs-spy"]} />
        </Card>
      )}

      {data && data.portfolios.length > 0 && (
        <Card className="space-y-4">
          <SectionTitle id="yours" icon={Briefcase} title="Your choices against the system's" sub="Each portfolio's return minus SPY's since it started. Click a bar to open the portfolio." />
          <HBars
            labelWidth={200}
            format={(v) => fmtPct(v, 2)}
            onRow={(id) => navigate(`/portfolios/${id}`)}
            rows={data.portfolios
              .filter((p) => p.spyReturnPct !== null)
              .map((p) => ({
                key: String(p.id),
                label: ((tag) => `${p.name}${tag && !p.name.toLowerCase().includes(tag.toLowerCase()) ? ` (${tag})` : ''}`)(kindInfo(p.kind).tag),
                value: Math.round((p.returnPct - (p.spyReturnPct ?? 0)) * 100) / 100,
                note: `return ${fmtPct(p.returnPct, 2)} · worst drop ${p.maxDrawdownPct ? `−${p.maxDrawdownPct}%` : '0%'}`,
              }))
              .sort((a, b) => b.value - a.value)}
          />
          <ChartGuide shows={"Each of your portfolios' return minus SPY's since it started."} good={"Your portfolio above the shadow: your choices added something to the system's picks."} careful={"Portfolios that started on different days faced different markets; compare the shape, not just the end."} terms={["shadow", "baseline", "drawdown"]} />
        </Card>
      )}

      {ft && (
        <Card className="space-y-4">
          <SectionTitle
            id="forward"
            icon={FlaskConical}
            title={`Forward paper test: ${ft.status}`}
            sub={ft.rule}
          />
          <div className="space-y-1">
            <div className="flex justify-between text-sm" style={muted}><span>Started {ft.start}</span><span>Ends {ft.end}</span></div>
            <div className="h-4 overflow-hidden rounded-full" style={{ background: 'var(--color-border, #e2e8f0)' }} role="img" aria-label={`${ft.elapsed} of ${ft.tradingDays} trading days done`}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, (ft.elapsed / Math.max(1, ft.tradingDays)) * 100)}%`, background: 'var(--viz-1, #2a78d6)' }} />
            </div>
            <div className="text-sm">{ft.elapsed} of {ft.tradingDays} trading days</div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Condition
              title="Shadow return at least SPY's"
              value={shadow && shadow.spyReturnPct !== null ? Math.round((shadow.returnPct - shadow.spyReturnPct) * 100) / 100 : null}
              target={0}
              unit=" pts"
              met={shadow && shadow.spyReturnPct !== null ? shadow.returnPct >= shadow.spyReturnPct : null}
              done={ft.status !== 'in progress'}
              detail={shadow ? `Shadow ${fmtPct(shadow.returnPct, 2)} against SPY ${fmtPct(shadow.spyReturnPct, 2)} since it started.` : 'No shadow portfolio yet.'}
            />
            <Condition
              title="At least half of closed positions beat SPY"
              value={ft.closedPositions ? (ft.beatSpy / ft.closedPositions) * 100 : null}
              target={50}
              unit="%"
              met={ft.closedPositions ? ft.beatSpy * 2 >= ft.closedPositions : null}
              done={ft.status !== 'in progress'}
              detail={`${ft.beatSpy} of ${ft.closedPositions} closed positions beat SPY over their own holding days.`}
            />
          </div>
          <SegmentBar unit=" positions" parts={[{ label: 'Beat SPY', value: ft.beatSpy, color: 'var(--tone-good, #0A8F80)' }, { label: 'Did not', value: Math.max(0, ft.closedPositions - ft.beatSpy), color: 'var(--tone-bad, #D4501A)' }]} />
          <p className="text-xs" style={muted}>The bar was written down before any results existed, so it cannot be bent to fit them.</p>
          <ChartGuide shows={"The forward test written down before any results: the shadow portfolio must match SPY and at least half its closed positions must beat SPY over 40 trading days."} good={"Both conditions passing when the 40 days are up."} careful={"'So far' readings swing a lot in the first weeks. The bar cannot be moved to fit the results."} terms={["shadow", "vs-spy"]} />
        </Card>
      )}
    </div>
  )
}
