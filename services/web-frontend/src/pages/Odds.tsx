import { useContext, useEffect, useMemo, useState } from 'react'
import { Percent } from 'lucide-react'
import { fetchOdds, fetchOddsBook, type Odds, type OddsBook } from '../services/nightly'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchOddsCalibration, fetchOddsCompanies, fetchOddsNight, fetchOddsPrices, fetchOddsTrends } from '../services/portfolio'
import {
  calibrateByVenue, filterTopics, fmtMoney, matchesQuery, fmtOddsPct, fmtPoints, groupMarkets, marketLine, moneyLabels, nightParam, onVenue, pointsMove, summarizeOdds, topMovers, trendIndex, trendKey, browseUrl, venueOf,
  VENUE_COLOR, VENUE_NAME, type Calibration, type MoveWindow, type TrendPoint, type Venue, type VenueFilter,
} from '../components/odds/oddsModel'
import { UsLinks, useUsLinks } from '../components/odds/useUsLinks'
import { VenueBadge } from '../components/odds/VenueBadge'
import { VenueComparison } from '../components/odds/VenueComparison'
import { venuePairs } from '../components/odds/venuePairs'
import { card, moveColor, muted } from '../components/today/format'
import { Card, PageHeader, SectionTitle, Sparkline } from '../components/viz'

// `night` says which night the data is for, so a change of ?date= never shows the previous night's data as the new one's.
type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: Odds; night: string | undefined }
const NO_COMPANIES: { ticker: string; markets: Market[] }[] = []
type Market = Odds['topics'][number]['markets'][number]
type Line = NonNullable<ReturnType<typeof marketLine>>
type Lines = Map<string, Line>

const SEGMENTS = ['var(--viz-1, #2a78d6)', 'var(--viz-2, #e0702c)', 'var(--viz-3, #2f9e6e)', 'var(--viz-4, #8a5cd0)', 'var(--viz-5, #c9a227)', 'var(--viz-6, #d0457a)']
const COMPANIES = 'companies' // chip id for the bets that name a company; not one of the macro topics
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

function Facts({ m }: { m: Market }) {
  const money = moneyLabels(m)
  const kalshi = venueOf(m) === 'kalshi'
  return (
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs leading-5" style={muted}>
      <span>Traded {money.traded}</span>
      {m.volume24h != null && <span>Last 24h {kalshi ? moneyLabels({ venue: 'kalshi', volume: m.volume24h }).traded : fmtMoney(m.volume24h)}</span>}
      <span title={money.backingTip}>{money.backingLabel} {fmtMoney(m.liquidity)}</span>
      {m.spread != null && <span title="Gap between the best buy and sell price. Small means easy to trade.">Spread {(m.spread * 100).toFixed(1)}&cent;</span>}
      {m.contested != null && <span title="How evenly the crowd is split, 0 to 100. High means a live argument.">Contested {Math.round(m.contested * 100)}</span>}
      {m.ends && <span>Settles {m.ends}</span>}
      {m.source && <span>Settled by {m.source}</span>}
      {m.thin && <span className="rounded px-1" style={{ border: '1px solid currentColor' }}>Thin: few dollars behind it, easy to move</span>}
    </p>
  )
}

const pill = { border: '1px solid var(--color-border, #e2e8f0)' }

function Chip({ label, change }: { label: string; change: number | null | undefined }) {
  return (
    <span className="rounded px-2 py-0.5 text-xs" style={pill}>
      {label} <b style={{ color: moveColor(pointsMove(change)) }}>{fmtPoints(change)}</b>
    </span>
  )
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <dt style={muted}>{k}</dt>
      <dd className="flex min-w-0 flex-1 items-center justify-end gap-2 tabular-nums">{children}</dd>
    </div>
  )
}

/** One market as a small card: where it sits, how it moved, and how much money stands behind it. */
function Depth({ token }: { token: string }) {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; book: OddsBook }>({ kind: 'idle' })
  const load = () => {
    setState({ kind: 'loading' })
    fetchOddsBook(token).then((book) => setState({ kind: 'ready', book })).catch(() => setState({ kind: 'error' }))
  }
  const cents = (p: number | null) => (p === null ? 'none' : (p * 100).toFixed(1) + '\u00a2')
  return (
    <div className="text-xs leading-5" style={muted}>
      {state.kind === 'ready' ? (
        <p>
          Buy at <b>{cents(state.book.bestAsk)}</b> with {fmtMoney(state.book.askDepth)} for sale within 5&cent;; sell at <b>{cents(state.book.bestBid)}</b> with {fmtMoney(state.book.bidDepth)} wanted within 5&cent;.
        </p>
      ) : (
        <button type="button" className="underline underline-offset-2" onClick={load} disabled={state.kind === 'loading'}>
          {state.kind === 'loading' ? 'Loading depth\u2026' : state.kind === 'error' ? 'Depth unavailable, try again' : 'Show depth'}
        </button>
      )}
    </div>
  )
}

function Single({ m, eyebrow, line }: { m: Market; eyebrow: string; line?: Line }) {
  const us = useContext(UsLinks)
  const trend = line ?? null
  const said = (m.leading !== 'Yes' ? m.leading + ' ' : '') + fmtOddsPct(m.probability)
  const backing = Math.max(Math.min(m.liquidity / Math.max(m.volume, 1), 1), 0.02)
  const money = moneyLabels(m)
  const kalshi = venueOf(m) === 'kalshi'
  return (
    <li className="flex flex-col gap-3 rounded-lg p-4" style={pill}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[10px] uppercase tracking-wider" style={muted}>{eyebrow}</p>
          <a href={browseUrl(m, us)} target="_blank" rel="noopener noreferrer" className="font-semibold leading-snug underline underline-offset-2">{m.question}</a>
          {m.leading !== 'Yes' && <p className="text-xs" style={muted}>Crowd leans: {m.leading}</p>}
        </div>
        <Ring p={m.probability} label={m.question + ': ' + said} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <VenueBadge m={m} />
        <Chip label="Day" change={m.change1d} />
        <Chip label="Week" change={m.change1w} />
        {m.thin && <span className="rounded px-2 py-0.5 text-xs" style={{ border: '1px solid currentColor' }} title="Few dollars behind it, so it is easy to move.">Thin</span>}
      </div>
      <dl className="space-y-2">
        <Row k="Traded"><b>{money.traded}</b></Row>
        <Row k={money.backingLabel}>
          <span className="h-1.5 max-w-32 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--color-border, #e2e8f0)' }} aria-hidden="true">
            <span className="block h-full rounded-full" style={{ width: backing * 100 + '%', background: 'var(--viz-1, #2a78d6)' }} />
          </span>
          <b>{fmtMoney(m.liquidity)}</b>
        </Row>
        {m.ends && <Row k="Settles"><b>{m.ends}</b></Row>}
      </dl>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5" style={muted}>
        {m.change1m != null && <span>Month <b style={{ color: moveColor(pointsMove(m.change1m)) }}>{fmtPoints(m.change1m)}</b></span>}
        {trend && <span>Since {trend.since.slice(5)} <b style={{ color: moveColor(pointsMove(trend.change)) }}>{fmtPoints(trend.change)}</b></span>}
        {m.volume24h != null && <span>Last 24h {kalshi ? moneyLabels({ venue: 'kalshi', volume: m.volume24h }).traded : fmtMoney(m.volume24h)}</span>}
        {m.spread != null && <span title="Gap between the best buy and sell price. Small means easy to trade.">Spread {(m.spread * 100).toFixed(1)}&cent;</span>}
        {m.contested != null && <span title="How evenly the crowd is split, 0 to 100. High means a live argument.">Contested {Math.round(m.contested * 100)}</span>}
        {m.source && <span>Settled by {m.source}</span>}
        {trend && (
          <span className="ml-auto flex items-center gap-2 px-1">
            <Sparkline values={trend.values.map((v) => v * 100)} width={72} height={20} label={m.question + ': ' + fmtOddsPct(trend.values[0]) + ' on ' + trend.since + ', ' + fmtOddsPct(m.probability) + ' now'} />
            {trend.values.length} days
          </span>
        )}
      </p>
      {m.token && <Depth token={m.token} />}
    </li>
  )
}

/** A topic's markets: bets on both venues side by side, then stacked events full width, then the single markets as a grid of small cards. */
function TopicBody({ eyebrow, markets, lines }: { eyebrow: string; markets: Market[]; lines: Lines }) {
  const groups = groupMarkets(markets)
  const ladders = groups.filter((g) => g.kind === 'ladder')
  const singles = groups.filter((g) => g.kind === 'single')
  const pairs = venuePairs(markets)
  return (
    <>
      {pairs.length > 0 && (
        <div className="grid gap-4 py-4 lg:grid-cols-2">{pairs.map((p) => <VenueComparison key={p.key} pair={p} />)}</div>
      )}
      {ladders.length > 0 && (
        <ul>{ladders.map((g) => <Ladder key={g.url} title={g.title} url={g.url} items={g.items} lines={lines} />)}</ul>
      )}
      {singles.length > 0 && (
        <ul className="grid gap-4 pt-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {singles.map((g) => <Single key={g.market.url + g.market.question} m={g.market} eyebrow={eyebrow} line={lines.get(trendKey(g.market.url, g.market.question))} />)}
        </ul>
      )}
    </>
  )
}

function Ladder({ title, url, items, lines }: { title: string; url: string; items: Market[]; lines: Lines }) {
  const us = useContext(UsLinks)
  const total = items.reduce((a, m) => a + m.probability, 0) || 1
  const head = items[0]
  return (
    <li className="space-y-3 py-5" style={divider}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="flex flex-wrap items-center gap-2">
          <a href={browseUrl({ url, venue: head.venue }, us)} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">{title}</a>
          <VenueBadge m={head} />
        </span>
        <span className="text-xs" style={muted}>
          {head.eventVolume != null && <>Event traded {moneyLabels({ venue: head.venue, volume: head.eventVolume }).traded}</>}
          {head.openInterest != null && <> &middot; Open bets {fmtMoney(head.openInterest)}</>}
        </span>
      </div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={title + ': ' + items.map((m) => (m.label || m.question) + ' ' + fmtOddsPct(m.probability)).join(', ')}>
        {items.map((m, i) => <div key={m.question} style={{ width: (m.probability / total) * 100 + '%', background: SEGMENTS[i % SEGMENTS.length] }} />)}
      </div>
      <ul className="space-y-2.5">
        {items.map((m, i) => {
          const t = lines.get(trendKey(m.url, m.question))
          return (
            <li key={m.question} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: SEGMENTS[i % SEGMENTS.length] }} aria-hidden="true" />
              <span className="min-w-0 flex-1 basis-40 leading-snug">{m.label || m.question}</span>
              <b className="w-12 text-right tabular-nums">{fmtOddsPct(m.probability)}</b>
              <span className="w-24 whitespace-nowrap text-xs" style={{ color: moveColor(pointsMove(m.change1d)) }}>{fmtPoints(m.change1d)} day</span>
              {t && <span className="shrink-0 px-1"><Sparkline values={t.values.map((v) => v * 100)} width={64} height={18} label={(m.label || m.question) + ' over ' + t.values.length + ' days'} /></span>}
            </li>
          )
        })}
      </ul>
      <Facts m={head} />
    </li>
  )
}

const WINDOWS: { id: MoveWindow; label: string }[] = [{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]

/** The bets whose odds moved most, either way, over a day, week or month. Thin markets are left out. */
function Movers({ markets }: { markets: Market[] }) {
  const us = useContext(UsLinks)
  const [win, setWin] = useState<MoveWindow>('day')
  const top = topMovers(markets, win, 5)
  const field = win === 'day' ? 'change1d' : win === 'week' ? 'change1w' : 'change1m'
  return (
    <section aria-labelledby="odds-movers" className="rounded-lg p-4 sm:p-6" style={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle id="odds-movers" title="Biggest movers" sub="Where the crowd changed its mind most. Thin markets left out." />
        <div className="flex gap-1.5" role="group" aria-label="Move window">
          {WINDOWS.map((w) => (
            <button key={w.id} type="button" aria-pressed={win === w.id} onClick={() => setWin(w.id)} className="rounded-full px-3 py-1 text-xs"
              style={{ border: '1px solid var(--color-border, #e2e8f0)', fontWeight: win === w.id ? 700 : 400, background: win === w.id ? 'var(--color-border, #e2e8f0)' : 'transparent' }}>{w.label}</button>
          ))}
        </div>
      </div>
      {top.length === 0 ? <p className="pt-3 text-sm" style={muted}>No big moves in this window.</p> : (
        <ol className="space-y-2 pt-3">
          {top.map((m) => (
            <li key={m.url + m.question} className="flex items-baseline gap-3 text-sm">
              <span className="w-24 shrink-0"><VenueBadge m={m} /></span>
              <a href={browseUrl(m, us)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 leading-snug underline underline-offset-2">{m.question}</a>
              <b className="tabular-nums" style={{ color: moveColor(pointsMove(m[field])) }}>{fmtPoints(m[field])}</b>
              <span className="w-12 text-right tabular-nums" style={muted}>{fmtOddsPct(m.probability)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** How often the crowd was right when it said, say, 90%: the saved odds just before each bet closed, against what happened. */
function CalibrationCard({ rows, venue }: { rows: { probability: number; won: boolean; venue?: Venue | null }[]; venue: VenueFilter }) {
  const byVenue = calibrateByVenue(rows)
  const venues = (['polymarket', 'kalshi'] as const).filter((v) => venue === 'all' || venue === v)
  return (
    <section aria-labelledby="odds-calibration" className="rounded-lg p-4 sm:p-6" style={card}>
      <SectionTitle id="odds-calibration" title="Was the crowd right?" sub="Odds we saved the night before each bet settled, graded against what happened. Each venue is scored on its own." />
      <div className="grid gap-6 pt-3 lg:grid-cols-2">
        {venues.map((v) => <VenueCalibration key={v} venue={v} cal={byVenue[v]} />)}
      </div>
    </section>
  )
}

function VenueCalibration({ venue, cal }: { venue: Venue; cal: Calibration }) {
  return (
    <div className="space-y-2">
      <VenueBadge m={{ venue }} />
      {cal.n < 5 ? (
        <p className="text-sm" style={muted}>Not enough settled {VENUE_NAME[venue]} bets yet ({cal.n} so far). This fills in as bets we have been saving reach their end date.</p>
      ) : (
        <>
          <p className="text-sm" style={muted}>{cal.n} settled bets. Brier score <b style={{ color: 'inherit' }}>{cal.brier?.toFixed(3)}</b> (0 is perfect, 0.25 is a coin flip).</p>
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-left text-xs" style={muted}><th className="py-1 font-normal">Crowd said</th><th className="font-normal">Bets</th><th className="font-normal">Happened</th></tr></thead>
            <tbody>
              {cal.bins.map((b) => (
                <tr key={b.lo} style={divider}>
                  <td className="py-1.5">{Math.round(b.lo * 100)}&ndash;{Math.round(b.lo * 100) + 10}% (avg {fmtOddsPct(b.avgProb)})</td>
                  <td>{b.n}</td>
                  <td><b>{fmtOddsPct(b.hitRate)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

function Stat({ title, m, value }: { title: string; m: Market | null; value: string }) {
  return (
    <div className="rounded-lg p-4" style={card}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-xs uppercase tracking-wide" style={muted}>{title}</p>
        {m && <VenueBadge m={m} />}
      </div>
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
  // ?date=YYYY-MM-DD reopens a saved night from Postgres instead of today's live odds.
  const [params] = useSearchParams()
  const night = nightParam(params.get('date'))
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [trends, setTrends] = useState<Map<string, TrendPoint[]>>(new Map())
  const [prices, setPrices] = useState<Map<string, { day: string; p: number }[]>>(new Map())
  const [graded, setGraded] = useState<{ probability: number; won: boolean; venue?: Venue | null }[]>([])
  const [companyState, setCompanyState] = useState<{ night: string | undefined; rows: { ticker: string; markets: Market[] }[] }>({ night: undefined, rows: NO_COMPANIES })
  const companies = companyState.night === night ? companyState.rows : NO_COMPANIES
  const [topic, setTopic] = useState('all')
  const [venue, setVenue] = useState<VenueFilter>('all')
  const [hideThin, setHideThin] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => {
    let live = true
    ;(night ? fetchOddsNight(night) : fetchOdds())
      .then((data) => live && setState({ kind: 'ready', data, night }))
      .catch((e: unknown) => live && setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load odds' }))
    // Trend lines are a bonus: when the portfolio service has no history yet the cards simply show none.
    fetchOddsTrends().then((t) => live && setTrends(trendIndex(t))).catch(() => undefined)
    // A month of daily prices per market, saved nightly; it backfills a new bet's line with its history.
    fetchOddsPrices().then((p) => live && setPrices(p)).catch(() => undefined)
    fetchOddsCalibration().then((rows) => live && setGraded(rows)).catch(() => undefined)
    // Company bets are saved by the nightly run; until a night is saved there are none to show.
    fetchOddsCompanies(night).then((c) => live && setCompanyState({ night, rows: c.companies })).catch(() => undefined)
    return () => { live = false }
  }, [night])

  const data = state.kind === 'ready' && state.night === night ? state.data : null
  // The tiles and totals follow the venue picked, like the lists below them.
  const inVenue = useMemo(() => (data ? filterTopics(data.topics, { topic: 'all', hideThin: false, venue }) : []), [data, venue])
  const summary = useMemo(() => (data ? summarizeOdds(inVenue, data.fetchedAt.slice(0, 10)) : null), [data, inVenue])
  const shown = useMemo(() => (data ? filterTopics(data.topics, { topic, hideThin, query, venue }) : []), [data, topic, hideThin, query, venue])
  // Company bets follow the same filters (they only appear under "All topics").
  const companiesShown = useMemo(
    () => (topic !== 'all' && topic !== COMPANIES ? [] : companies
      .map((c) => ({ ...c, markets: c.markets.filter((m) => (!hideThin || !m.thin) && onVenue(m, venue) && matchesQuery(m, query, c.ticker)) }))
      .filter((c) => c.markets.length > 0)),
    [companies, topic, hideThin, query, venue],
  )
  const lines = useMemo(() => {
    const out: Lines = new Map()
    for (const m of [...(data?.topics.flatMap((t) => t.markets) ?? []), ...companies.flatMap((c) => c.markets)]) {
      const l = marketLine(m, prices, trends)
      if (l) out.set(trendKey(m.url, m.question), l)
    }
    return out
  }, [data, companies, prices, trends])
  const everyMarket = useMemo(() => {
    const seen = new Set<string>()
    return [...(data?.topics.flatMap((t) => t.markets) ?? []), ...companies.flatMap((c) => c.markets)].filter((m) => {
      const k = trendKey(m.url, m.question)
      return seen.has(k) ? false : (seen.add(k), true)
    })
  }, [data, companies])
  const us = useUsLinks(everyMarket)
  const shownCount = shown.reduce((n, t) => n + t.markets.length, 0) + companiesShown.reduce((n, c) => n + c.markets.length, 0)
  const companyTotal = companies.reduce((n, c) => n + c.markets.filter((m) => onVenue(m, venue)).length, 0)
  const scopeTitle = topic === 'all' ? null : topic === COMPANIES ? 'Company-named' : (data?.topics.find((t) => t.id === topic)?.title ?? null)
  const totalCount = topic === 'all' ? (summary?.total ?? 0) + companyTotal : topic === COMPANIES ? companyTotal : (inVenue.find((t) => t.id === topic)?.markets.length ?? 0)
  const thinBy = (v: Venue) => (data?.topics.flatMap((t) => t.markets) ?? []).filter((m) => m.thin && venueOf(m) === v).length
  const venuesSeen = new Set(everyMarket.map(venueOf))

  return (
    <UsLinks.Provider value={us}>
    <div className="app-page mx-auto w-full max-w-none space-y-8 p-3 sm:p-4 md:p-8">
      <PageHeader icon={Percent} title="Odds" sub="What people betting real money on Polymarket and Kalshi think will happen, on the topics that move markets. A second way to read the world, apart from stock prices." />
      <Card>
        <ol className="grid gap-4 p-1 text-sm leading-relaxed sm:grid-cols-3" style={muted}>
          <li><b style={{ color: 'inherit' }}>1. Read the ring.</b> 70 means the crowd puts about a 70% chance on it.</li>
          <li><b style={{ color: 'inherit' }}>2. Check the money.</b> &quot;Traded&quot; and &quot;backing it&quot; say how much to trust it. Thin markets are noise.</li>
          <li><b style={{ color: 'inherit' }}>3. Watch the moves.</b> A big change in a busy market is the news; the level alone is not.</li>
        </ol>
      </Card>
      {!data && state.kind !== 'error' && <p style={muted}>Loading odds&hellip;</p>}
      {state.kind === 'error' && <p role="alert">{state.message}</p>}
      {data && summary && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat title="Most traded" m={summary.mostTraded} value={summary.mostTraded ? moneyLabels(summary.mostTraded).traded : ''} />
            <Stat title="Closest to a toss-up" m={summary.tossUp} value={summary.tossUp ? fmtOddsPct(summary.tossUp.probability) : ''} />
            <Stat title="Settles next" m={summary.settlesNext} value={summary.settlesNext?.ends ?? ''} />
            <div className="rounded-lg p-4" style={card}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide" style={muted}>Thin markets</p>
                <span className="flex gap-1">
                  {(['polymarket', 'kalshi'] as const).filter((v) => venuesSeen.has(v) && (venue === 'all' || venue === v)).map((v) => <VenueBadge key={v} m={{ venue: v }}>{' ' + thinBy(v)}</VenueBadge>)}
                </span>
              </div>
              <p className="text-lg font-semibold tabular-nums">{summary.thinCount} of {summary.total}</p>
              <p className="text-xs" style={muted}>few dollars behind them</p>
            </div>
          </div>
          <Movers markets={everyMarket.filter((m) => onVenue(m, venue))} />
          <div className="flex flex-wrap items-center gap-3">
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search bets: fed, nvidia, bitcoin, tariff…" aria-label="Search bets"
              className="min-w-0 flex-1 basis-64 rounded px-3 py-2 text-sm" style={{ border: '1px solid var(--color-border, #e2e8f0)', background: 'transparent', color: 'inherit' }} />
            <span className="text-xs" style={muted} aria-live="polite">{shownCount} of {totalCount} bets{scopeTitle ? ' in ' + scopeTitle : ''}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3" role="group" aria-label="Filter topics">
            {[{ id: 'all', title: 'All topics' }, ...data.topics, ...(companies.length > 0 ? [{ id: COMPANIES, title: 'Company-named' }] : [])].map((t) => (
              <button key={t.id} type="button" aria-pressed={topic === t.id} onClick={() => setTopic(t.id)}
                className="rounded-full px-4 py-1.5 text-sm"
                style={{ border: '1px solid var(--color-border, #e2e8f0)', fontWeight: topic === t.id ? 700 : 400, background: topic === t.id ? 'var(--color-border, #e2e8f0)' : 'transparent' }}>
                {t.title}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-2 text-sm">
              <input type="checkbox" checked={hideThin} onChange={(e) => setHideThin(e.target.checked)} /> Hide thin markets
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter venues">
            <span className="text-sm" style={muted}>Venue</span>
            {([['all', 'All'], ['polymarket', 'Polymarket'], ['kalshi', 'Kalshi']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={venue === id} onClick={() => setVenue(id)}
                className="flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm"
                style={{ border: '1px solid var(--color-border, #e2e8f0)', fontWeight: venue === id ? 700 : 400, background: venue === id ? 'var(--color-border, #e2e8f0)' : 'transparent' }}>
                {id !== 'all' && <span className="h-2 w-2 rounded-sm" style={{ background: VENUE_COLOR[id] }} aria-hidden="true" />}
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs" style={muted}>
            {data.snapshotAt ? 'Saved copy from that night, ' : 'Fetched '}
            {new Date(data.fetchedAt).toLocaleString()}. Sources: Polymarket and Kalshi (both public, no account needed).
            {night && <> <Link to="/odds" className="underline underline-offset-2">Show today&apos;s odds</Link></>}
          </p>
          {shown.map((t) => (
            <section key={t.id} aria-labelledby={'odds-' + t.id} className="rounded-lg p-4 sm:p-6" style={card}>
              <SectionTitle id={'odds-' + t.id} title={t.title} sub={data.topics.find((x) => x.id === t.id)?.blurb} />
              {data.topics.find((x) => x.id === t.id)?.error ? (
                <p className="pt-2 text-sm" style={muted}>Could not reach the venues for this topic ({data.topics.find((x) => x.id === t.id)?.error}).</p>
              ) : t.markets.length === 0 ? (
                <p className="pt-2 text-sm" style={muted}>No open markets found.</p>
              ) : (
                <>
                  {(data.topics.find((x) => x.id === t.id)?.warnings ?? []).map((w) => (
                    <p key={w} className="pt-2 text-xs" style={muted}>Showing one venue only: {w}.</p>
                  ))}
                  <TopicBody eyebrow={t.title} markets={t.markets} lines={lines} />
                </>
              )}
            </section>
          ))}
          {shownCount === 0 && query.trim() !== '' && (
            <p className="text-sm" style={muted}>
              No bets match &quot;{query.trim()}&quot;{scopeTitle ? ' in ' + scopeTitle : ''}.{' '}
              {scopeTitle && <button type="button" className="underline underline-offset-2" onClick={() => setTopic('all')}>Search all topics</button>}
            </p>
          )}
          {companiesShown.length > 0 && (
            <section aria-labelledby="odds-companies" className="rounded-lg p-4 sm:p-6" style={card}>
              <SectionTitle id="odds-companies" title="Bets that name a company" sub="Bets on Polymarket and Kalshi about a company we cover (Kalshi adds earnings, revenue and earnings-call bets), from the last nightly run." />
              {companiesShown.map((c) => {
                const rows = c.markets
                if (rows.length === 0) return null
                return (
                  <div key={c.ticker} className="pt-5">
                    <Link to={'/stock/' + c.ticker} className="text-sm font-semibold underline-offset-2 hover:underline">{c.ticker}</Link>
                    <ul className="grid gap-4 pt-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{rows.map((m) => <Single key={m.url + m.question} m={m} eyebrow={c.ticker} line={lines.get(trendKey(m.url, m.question))} />)}</ul>
                  </div>
                )
              })}
            </section>
          )}
          <CalibrationCard rows={graded} venue={venue} />
        </>
      )}
    </div>
    </UsLinks.Provider>
  )
}
