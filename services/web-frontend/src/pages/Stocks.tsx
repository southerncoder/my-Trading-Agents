import { AskAnalysis } from '../components/portfolio/AskAnalysis'
import { List as ListIcon } from 'lucide-react'
import { useNavigate as useNav } from 'react-router-dom'
import { Card, HBars, SectionTitle, SegmentBar, callColor } from '../components/viz'
import { useCallback, useEffect, useState } from 'react'
import { fetchOnDemandPicks, type Pick as SavedPick } from '../services/portfolio'
import { onDemandStocks } from '../components/stocks/on-demand'
import { ChartGuide } from '../components/learn/Learn'
import { fetchWatchlist, postWatchlistRequest, type WatchStock, type Watchlist, type WatchlistRequestInput } from '../services/nightly'
import { filterStocks, type CadenceFilter, type ListFilter } from '../components/stocks/filter'
import { buildAddRequest, CADENCE_HELP, describePending, pendingFor, shownCadence } from '../components/stocks/request-form'
import { card, fmtPct, fmtPrice, moveColor, muted } from '../components/today/format'
import { PriceSpark, useSparks } from '../components/today/triggerViz'
import { StockBoard, changeOver, rangePosition } from '../components/stocks/board'
import { TickerLink, TickerName } from '../components/TickerLink'

const CADENCES: { value: WatchlistRequestInput['cadence']; label: string }[] = [
  { value: 'nightly', label: 'Every night' },
  { value: 'weekly', label: 'Weekly (Mondays)' },
  { value: 'once', label: 'One time' },
  { value: 'paused', label: 'Paused' },
]

type Notice = { kind: 'ok' | 'error'; text: string }

const field = 'rounded border px-2 py-2 text-sm'
const rule = { borderTop: '1px solid var(--color-border, #e2e8f0)' }

type StockView = 'cards' | 'list' | 'table'
const VIEW_KEY = 'trading-agents-stocks-view'
function readView(): StockView {
  try {
    const v = localStorage.getItem(VIEW_KEY)
    return v === 'list' || v === 'table' ? v : 'cards'
  } catch {
    return 'cards'
  }
}

export function Stocks() {
  const navigate = useNav()
  const [data, setData] = useState<Watchlist | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setViewState] = useState<StockView>(readView)
  const setView = (v: StockView) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* storage unavailable: the choice just lasts until reload */
    }
  }
  const [list, setList] = useState<ListFilter>('all')
  const [cadence, setCadence] = useState<CadenceFilter>('all')

  const [ticker, setTicker] = useState('')
  const [newList, setNewList] = useState<'core' | 'brands'>('core')
  const [newCadence, setNewCadence] = useState<WatchlistRequestInput['cadence']>('nightly')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [onDemand, setOnDemand] = useState<SavedPick[]>([])
  const [promoList, setPromoList] = useState<'core' | 'brands'>('core')
  const [promoCadence, setPromoCadence] = useState<WatchlistRequestInput['cadence']>('nightly')
  const extras = onDemandStocks(onDemand, (data?.stocks ?? []).map((s) => s.ticker), data?.pending ?? [])
  const sparks = useSparks([...(data?.stocks ?? []), ...extras].map((s) => s.ticker))

  const load = useCallback(async () => {
    try {
      setData(await fetchWatchlist())
      setError(null)
      // Secondary: the page still works without the on-demand list, so a failure here is not an error for the page.
      setOnDemand(await fetchOnDemandPicks().catch(() => []))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not load the watchlist')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function send(request: WatchlistRequestInput, okText: string) {
    setBusy(true)
    setNotice(null)
    try {
      await postWatchlistRequest(request)
      setNotice({ kind: 'ok', text: okText })
      await load()
      return true
    } catch (e: unknown) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save the change.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  if (error && !data) {
    return (
      <div role="alert" className="p-6">
        <h1 className="text-xl font-semibold">Stocks</h1>
        <p className="pt-2">Could not load the watchlist: {error}.</p>
      </div>
    )
  }
  if (!data) return <p className="p-6" style={muted}>Loading the watchlist...</p>

  if (!data.available) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold">Stocks</h1>
        <p className="pt-2">The watchlist file could not be read.</p>
        <p className="text-sm" style={muted}>It lives in data/watchlist/watchlist.json. This page can only read it.</p>
      </div>
    )
  }

  const pending = data.pending
  const shown = filterStocks(data.stocks, list, cadence)
  const known = [...data.stocks.map((s) => s.ticker), ...pending.filter((p) => p.action === 'add').map((p) => p.ticker)]

  async function onAdd(e: React.FormEvent) {
    e.preventDefault()
    const built = buildAddRequest({ ticker, list: newList, cadence: newCadence, lesson: note }, known)
    if (!built.ok) {
      setNotice({ kind: 'error', text: built.error })
      return
    }
    const done = await send(
      built.request,
      `Saved. ${built.request.ticker} is not on the list yet. It will be added when the next nightly run starts.`,
    )
    if (done) {
      setTicker('')
      setNote('')
    }
  }

  async function promote(s: WatchStock) {
    const built = buildAddRequest({ ticker: s.ticker, list: promoList, cadence: promoCadence, lesson: s.lesson ?? '' }, known)
    if (!built.ok) {
      setNotice({ kind: 'error', text: built.error })
      return
    }
    await send(built.request, `Saved. ${s.ticker} will be added to the watchlist when the next nightly run starts.`)
  }

  const addButton = (s: WatchStock) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => void promote(s)}
      aria-label={`Add ${s.ticker} to the watchlist`}
      className="rounded border px-3 py-1 text-sm font-medium disabled:opacity-50"
      style={card}
    >
      Add to watchlist
    </button>
  )

  const scheduleControl = (s: WatchStock) => {
    const waiting = pendingFor(pending, s.ticker)
    return (
      <>
        <select
          aria-label={`Schedule for ${s.ticker}`}
          value={shownCadence(pending, s)}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value as WatchlistRequestInput['cadence']
            if (next === shownCadence(pending, s)) return
            void send(
              { action: 'set_cadence', ticker: s.ticker, cadence: next },
              `Saved. ${s.ticker} is ${s.cadence} now and will change to ${next} when the next nightly run starts.`,
            )
          }}
          className={`${field} w-full md:w-auto`}
          style={card}
        >
          {CADENCES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
        <span className="mt-1 block text-xs" style={muted}>
          {CADENCE_HELP[s.cadence]}
          {waiting ? ` (change to ${waiting.cadence} waiting for the next nightly run)` : ''}
        </span>
      </>
    )
  }

  const tickerCell = (s: WatchStock) =>
    s.latest ? <TickerLink ticker={s.ticker} /> : <span title="No call yet: it gets a page after its first nightly run"><TickerName ticker={s.ticker} /></span>

  const latestCell = (s: WatchStock) =>
    s.latest ? (
      <>
        {s.latest.label} <span style={muted}>({s.latest.date})</span>
      </>
    ) : (
      <span style={muted}>Not analysed yet</span>
    )

  return (
    <div className="app-page mx-auto max-w-[1700px] space-y-6 p-3 sm:p-4 md:p-8">
      <header className="space-y-2">
        <h1 className="flex items-center gap-3"><ListIcon className="h-9 w-9" style={{ color: 'var(--color-primary, #2563eb)' }} aria-hidden="true" />Stocks</h1>
        <p className="max-w-3xl text-lg" style={muted}>
          {data.stocks.length} on the watchlist &middot; {data.counts.nightly} nightly, {data.counts.weekly} weekly,{' '}
          {data.counts.once} one-time, {data.counts.paused} paused. Changes you make here take effect when the next
          nightly run starts, not right away.
        </p>
      </header>

      <AskAnalysis collapsed />

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <SectionTitle title="Latest call per stock" />
          <SegmentBar
            unit=" stocks"
            parts={Object.entries(
              data.stocks.reduce<Record<string, number>>((a, x) => {
                const k = x.latest?.label ?? 'Not analysed yet'
                return { ...a, [k]: (a[k] ?? 0) + 1 }
              }, {}),
            )
              .sort((a, b) => b[1] - a[1])
              .map(([label, n]) => ({ label, value: n, color: label === 'Not analysed yet' ? '#cbd5e1' : callColor(label) }))}
          />
        </Card>
        <Card className="space-y-3">
          <SectionTitle title="Most confident calls" sub="Click a bar for the stock." />
          <HBars
            labelWidth={70}
            max={100}
            format={(v) => `${Math.round(v)}%`}
            onRow={(t) => navigate(`/stock/${t}`)}
            rows={data.stocks
              .filter((x) => x.latest)
              .sort((a, b) => (b.latest?.confidence ?? 0) - (a.latest?.confidence ?? 0))
              .slice(0, 8)
              .map((x) => ({ key: x.ticker, label: x.ticker, ticker: x.ticker, value: (x.latest?.confidence ?? 0) * 100, note: x.latest?.label, color: callColor(x.latest?.label ?? '') }))}
          />
          <ChartGuide shows="The latest call's confidence for the eight stocks the analysis is surest about." good="A tall bar means the pipeline's last step felt strongly, and the confidence is worth reading together with the call it belongs to." careful="Confidence is the model's own rating, not a probability of being right. Check how past calls did on the Scorecard before leaning on it." terms={['call', 'confidence']} />
        </Card>
      </div>

      {Object.keys(sparks).length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <SectionTitle title="Last 30 trading days" sub="Price change of every stock on the list, best to worst. Click a bar for the stock." />
            <HBars
              labelWidth={80}
              format={(v) => fmtPct(v)}
              onRow={(t) => navigate(`/stock/${t}`)}
              rows={data.stocks
                .map((x) => ({ x, c: changeOver(sparks[x.ticker], 30) }))
                .filter((e): e is { x: WatchStock; c: number } => e.c !== null)
                .sort((a, b) => b.c - a.c)
                .map(({ x, c }) => ({ key: x.ticker, label: x.ticker, ticker: x.ticker, value: c, note: x.latest?.label ?? 'not analysed' }))}
            />
            <ChartGuide shows="How much each stock's price moved over the last 30 trading days, best to worst." good="Use it to see which stocks have run up or sold off before reading their latest call." careful="A big recent rise is not a reason to buy, and a big fall is not a bargain by itself. The call and its reasons matter more." terms={['pullback', 'breakout']} />
          </Card>
          <Card className="space-y-3">
            <SectionTitle title="Where each sits in its 90-day range" sub="0% = at the lowest close of the last 90 trading days, 100% = at the highest. Near the low can mean a bargain or a falling knife; read the call." />
            <HBars
              labelWidth={80}
              max={100}
              format={(v) => `${Math.round(v)}%`}
              onRow={(t) => navigate(`/stock/${t}`)}
              rows={data.stocks
                .map((x) => ({ x, r: rangePosition(sparks[x.ticker]) }))
                .filter((e): e is { x: WatchStock; r: number } => e.r !== null)
                .sort((a, b) => b.r - a.r)
                .map(({ x, r }) => ({ key: x.ticker, label: x.ticker, ticker: x.ticker, value: r, note: `${fmtPrice(sparks[x.ticker][sparks[x.ticker].length - 1].close)}` }))}
            />
            <ChartGuide shows="Where each stock's latest close sits between its lowest and highest close of the last 90 trading days." good="Near 0% can be a bargain, near 100% can be strength. Neither means much without the call." careful="A stock near its low may be a falling knife, and one near its high may be about to turn. Treat the position as context only." terms={['support-resistance']} />
          </Card>
        </div>
      )}

      {data.skipped > 0 && (
        <p className="text-xs" style={muted}>{data.skipped} watchlist entr{data.skipped === 1 ? 'y was' : 'ies were'} skipped as invalid.</p>
      )}

      <form onSubmit={onAdd} className="space-y-3 rounded-lg p-4" style={card} aria-labelledby="add-heading">
        <h2 id="add-heading" className="text-lg font-semibold">Add a stock</h2>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex min-w-0 basis-[calc(50%-0.375rem)] flex-col gap-1 sm:basis-auto">
            Ticker
            <input
              value={ticker}
              onChange={(e) => setTicker(e.target.value)}
              maxLength={12}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="KO"
              className={`${field} uppercase sm:w-28`}
              style={card}
            />
          </label>
          <label className="flex min-w-0 basis-[calc(50%-0.375rem)] flex-col gap-1 sm:basis-auto">
            List
            <select value={newList} onChange={(e) => setNewList(e.target.value as 'core' | 'brands')} className={field} style={card}>
              <option value="core">Core</option>
              <option value="brands">Brands</option>
            </select>
          </label>
          <label className="flex basis-full flex-col gap-1 sm:basis-auto">
            Schedule
            <select value={newCadence} onChange={(e) => setNewCadence(e.target.value as WatchlistRequestInput['cadence'])} className={field} style={card}>
              {CADENCES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="flex basis-full flex-col gap-1 sm:min-w-48 sm:flex-1 sm:basis-48">
            Note (optional, up to 200 characters)
            <input value={note} onChange={(e) => setNote(e.target.value)} className={field} style={card} />
          </label>
          <button type="submit" disabled={busy} className="basis-full rounded border px-4 py-2 font-medium disabled:opacity-50 sm:basis-auto" style={card}>
            {busy ? 'Saving...' : 'Add stock'}
          </button>
        </div>
        <p className="text-xs" style={muted}>
          The nightly run adds it to the list at the start of its next run (weekday evenings). There is no remove here:
          pause a stock instead.
        </p>
      </form>

      {error && (
        <p role="alert" className="text-sm" style={{ color: '#b91c1c' }}>
          Could not refresh the list ({error}). What you see may be out of date.
        </p>
      )}

      <div aria-live="polite">
        {notice && (
          <p role={notice.kind === 'error' ? 'alert' : 'status'} className="text-sm" style={notice.kind === 'error' ? { color: '#b91c1c' } : undefined}>
            {notice.text}
          </p>
        )}
      </div>

      {pending.length > 0 && (
        <section className="rounded-lg p-4" style={card} aria-labelledby="pending-heading">
          <h2 id="pending-heading" className="text-lg font-semibold">Waiting for the next nightly run</h2>
          <ul className="list-disc pl-5 pt-1 text-sm">
            {pending.map((p) => (
              <li key={p.id}>{describePending(p)}</li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-3 text-sm sm:gap-4">
        <label className="flex min-w-0 basis-[calc(50%-0.375rem)] flex-col gap-1 sm:basis-auto sm:flex-row sm:items-center sm:gap-2">
          List
          <select value={list} onChange={(e) => setList(e.target.value as ListFilter)} className={field} style={card}>
            <option value="all">All</option>
            <option value="core">Core</option>
            <option value="brands">Brands</option>
          </select>
        </label>
        <label className="flex min-w-0 basis-[calc(50%-0.375rem)] flex-col gap-1 sm:basis-auto sm:flex-row sm:items-center sm:gap-2">
          Schedule
          <select value={cadence} onChange={(e) => setCadence(e.target.value as CadenceFilter)} className={field} style={card}>
            <option value="all">All</option>
            <option value="nightly">Nightly</option>
            <option value="weekly">Weekly</option>
            <option value="once">One time</option>
            <option value="paused">Paused</option>
          </select>
        </label>
      </div>

      <div role="group" aria-label="How to show the stocks" className="flex gap-1 text-sm">
        {(['cards', 'list', 'table'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className="rounded border px-3 py-1 capitalize"
            style={view === v ? { ...card, fontWeight: 700, borderColor: 'var(--color-primary, #2563eb)', color: 'var(--color-primary, #2563eb)' } : card}
          >
            {v}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p style={muted}>No stocks match these filters.</p>
      ) : (
        <>
          {view === 'cards' && (
          <section className="space-y-2" aria-label="Stock board">
            <StockBoard stocks={shown} sparks={sparks} />
            <ChartGuide shows="One tile per stock: the last 30 trading days of closes, the change over those days, and the latest call with its confidence and date." good="A colored top edge shows the call at a glance, and the green dashes mark the trigger price of the latest call so you can see how far away it is." careful="Tiles are only as fresh as the last nightly run. A stock that has not been analysed yet shows its schedule instead of a call." terms={['call', 'trigger', 'confidence']} />
          </section>
          )}

          {view === 'list' && (
          <ul className="space-y-2" aria-label="Watchlist stocks">
            {shown.map((s, i) => (
              <li key={`${s.ticker}-${i}`} className="rounded-lg p-3" style={card}>
                <div className="flex items-baseline justify-between">
                  <span className="font-semibold">
                    {tickerCell(s)} <span className="ml-1 text-xs font-normal" style={muted}>{s.list}</span>
                  </span>
                  <span className="font-semibold">{s.latest ? fmtPrice(s.latest.price) : <span style={muted}>-</span>}</span>
                </div>
                <p className="mt-1 text-sm">{latestCell(s)}</p>
                <div className="mt-2">{scheduleControl(s)}</div>
              </li>
            ))}
          </ul>
          )}

          {view === 'table' && (
          <div className="overflow-x-auto rounded-lg" style={card}>
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Watchlist stocks with their schedule and latest call</caption>
              <thead style={muted}>
                <tr>
                  <th scope="col" className="p-3">Stock</th>
                  <th scope="col" className="p-3">List</th>
                  <th scope="col" className="p-3">Schedule</th>
                  <th scope="col" className="p-3">Last 90 days</th>
                  <th scope="col" className="p-3">Latest call</th>
                  <th scope="col" className="p-3 text-right">Price</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s, i) => (
                  <tr key={`${s.ticker}-${i}`} style={rule}>
                    <th scope="row" className="p-3 font-semibold">{tickerCell(s)}</th>
                    <td className="p-3">{s.list}</td>
                    <td className="p-3">{scheduleControl(s)}</td>
                    <td className="p-3">
                      <PriceSpark closes={sparks[s.ticker] ?? []} trigger={s.latest?.trigger_price ?? null} width={140} height={36} />
                      {changeOver(sparks[s.ticker], 30) !== null && (
                        <div className="text-xs tabular-nums" style={{ color: moveColor(changeOver(sparks[s.ticker], 30) as number) }}>{fmtPct(changeOver(sparks[s.ticker], 30))} in 30 days</div>
                      )}
                    </td>
                    <td className="p-3">{latestCell(s)}</td>
                    <td className="p-3 text-right">{s.latest ? fmtPrice(s.latest.price) : <span style={muted}>-</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      )}
      {extras.length > 0 && (
        <section className="space-y-3" aria-labelledby="ondemand-heading">
          <div>
            <h2 id="ondemand-heading" className="text-lg font-semibold">Analysed on demand</h2>
            <p className="max-w-3xl text-sm" style={muted}>
              {extras.length} stock{extras.length === 1 ? '' : 's'} you asked about (typed in or Surprise me) that
              {extras.length === 1 ? ' is' : ' are'} not on the watchlist. Each shows its latest saved analysis. Adding one
              queues it for the next nightly run, like the form above.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1">
              Add to list
              <select value={promoList} onChange={(e) => setPromoList(e.target.value as 'core' | 'brands')} className={field} style={card}>
                <option value="core">Core</option>
                <option value="brands">Brands</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Schedule
              <select value={promoCadence} onChange={(e) => setPromoCadence(e.target.value as WatchlistRequestInput['cadence'])} className={field} style={card}>
                {CADENCES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </label>
          </div>

          {view === 'cards' && (
            <>
              <StockBoard stocks={extras} sparks={sparks} />
              <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Add an analysed stock to the watchlist">
                {extras.map((s) => (
                  <button key={s.ticker} type="button" disabled={busy} onClick={() => void promote(s)} aria-label={`Add ${s.ticker} to the watchlist`} className="rounded border px-3 py-1 disabled:opacity-50" style={card}>
                    + {s.ticker}
                  </button>
                ))}
              </div>
            </>
          )}

          {view === 'list' && (
            <ul className="space-y-2" aria-label="Stocks analysed on demand">
              {extras.map((s) => (
                <li key={s.ticker} className="rounded-lg p-3" style={card}>
                  <div className="flex items-baseline justify-between">
                    <span className="font-semibold">
                      {tickerCell(s)} {s.lesson && <span className="ml-1 text-xs font-normal" style={muted}>{s.lesson}</span>}
                    </span>
                    <span className="font-semibold">{s.latest ? fmtPrice(s.latest.price) : <span style={muted}>-</span>}</span>
                  </div>
                  <p className="mt-1 text-sm">{latestCell(s)}</p>
                  <div className="mt-2">{addButton(s)}</div>
                </li>
              ))}
            </ul>
          )}

          {view === 'table' && (
            <div className="overflow-x-auto rounded-lg" style={card}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Stocks analysed on demand, with their latest call</caption>
                <thead style={muted}>
                  <tr>
                    <th scope="col" className="p-3">Stock</th>
                    <th scope="col" className="p-3">How</th>
                    <th scope="col" className="p-3">Last 90 days</th>
                    <th scope="col" className="p-3">Latest call</th>
                    <th scope="col" className="p-3 text-right">Price</th>
                    <th scope="col" className="p-3"><span className="sr-only">Add to the watchlist</span></th>
                  </tr>
                </thead>
                <tbody>
                  {extras.map((s) => (
                    <tr key={s.ticker} style={rule}>
                      <th scope="row" className="p-3 font-semibold">{tickerCell(s)}</th>
                      <td className="p-3">{s.lesson ?? 'Asked for'}</td>
                      <td className="p-3"><PriceSpark closes={sparks[s.ticker] ?? []} trigger={s.latest?.trigger_price ?? null} width={140} height={36} /></td>
                      <td className="p-3">{latestCell(s)}</td>
                      <td className="p-3 text-right">{s.latest ? fmtPrice(s.latest.price) : <span style={muted}>-</span>}</td>
                      <td className="p-3">{addButton(s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
