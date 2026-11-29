import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchRunStatus, fetchWatchlist } from '../../services/nightly'
import { fetchPortfolios } from '../../services/portfolio'
import { useSparks } from '../today/triggerViz'
import { FUNCTION_KEYS, parseCommand } from './commands'

const HELP =
  'Type a ticker (SPGI) or a page (today, picks, portfolios, stocks, results, reviews, glossary). Keys: / focuses this line, F1-F9 jump to pages, Esc leaves it.'

/** Top command line: type a ticker or a page name and press Enter. */
export function CommandBar() {
  const navigate = useNavigate()
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        ref.current?.focus()
        return
      }
      const fk = FUNCTION_KEYS.find((k) => k.key === e.key)
      if (fk && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        navigate(fk.href)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  const run = () => {
    const cmd = parseCommand(text)
    if (cmd.kind === 'go') {
      navigate(cmd.path)
      setText('')
      setNote('')
      ref.current?.blur()
    } else if (cmd.kind === 'help') {
      setNote(HELP)
      setText('')
    } else if (cmd.kind === 'unknown') {
      setNote(`Not a page or ticker: "${cmd.text}". Type help.`)
    }
  }

  return (
    <div className="term-cmd" role="search">
      <label htmlFor="term-cmd-input" className="term-cmd-prompt">
        CMD&gt;
      </label>
      <input
        id="term-cmd-input"
        ref={ref}
        value={text}
        spellCheck={false}
        autoComplete="off"
        placeholder="ticker or page, e.g. SPGI, picks, help   ( / to focus )"
        onChange={(e) => {
          setText(e.target.value)
          setNote('')
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') run()
          if (e.key === 'Escape') ref.current?.blur()
        }}
      />
      {note && (
        <span className="term-cmd-note" role="status">
          {note}
        </span>
      )}
    </div>
  )
}

const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`

/** Closing prices only. This is an end-of-day tape, not live quotes. */
export function TickerTape() {
  const [tickers, setTickers] = useState<string[]>([])
  useEffect(() => {
    let live = true
    fetchWatchlist()
      .then((w) => live && setTickers(w.stocks.map((s) => s.ticker).slice(0, 40)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  const sparks = useSparks(tickers)
  const items = useMemo(
    () =>
      tickers.flatMap((t) => {
        const c = sparks[t]
        if (!c || c.length === 0) return []
        const last = c[c.length - 1]
        const prev = c.length > 1 ? c[c.length - 2].close : null
        return [{ t, close: last.close, date: last.date, chg: prev ? ((last.close - prev) / prev) * 100 : null }]
      }),
    [tickers, sparks],
  )
  if (items.length === 0) return null
  const asOf = items[0].date
  const row = (suffix: string) =>
    items.map((i) => (
      <Link key={i.t + suffix} to={`/stock/${i.t}`} className="term-tape-item">
        <b>{i.t}</b> {i.close.toFixed(2)}{' '}
        {i.chg !== null && <span style={{ color: i.chg >= 0 ? 'var(--tone-good)' : 'var(--tone-bad)' }}>{pct(i.chg)}</span>}
      </Link>
    ))
  return (
    <div className="term-tape" aria-label={`Closing prices as of ${asOf}`}>
      <span className="term-tape-label">CLOSE {asOf}</span>
      <div className="term-tape-track">
        <div className="term-tape-move">
          {row('a')}
          <span aria-hidden="true">{row('b')}</span>
        </div>
      </div>
    </div>
  )
}

function useClock(): string {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Bottom bar: function keys, then status (clock, API, last run, owner portfolio vs SPY). */
export function StatusBar({ api }: { api: 'checking' | 'connected' | 'unreachable' }) {
  const clock = useClock()
  const [run, setRun] = useState<string | null>(null)
  const [ret, setRet] = useState<{ r: number; spy: number | null } | null>(null)
  useEffect(() => {
    let live = true
    fetchRunStatus()
      .then((s) => live && setRun(s.status?.date ?? s.models?.date ?? null))
      .catch(() => undefined)
    fetchPortfolios()
      .then((ps) => {
        const p = ps.find((x) => x.kind === 'owner' && !x.archived)
        if (live && p) setRet({ r: p.returnPct, spy: p.spyReturnPct })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="term-bottom">
      <nav className="term-keys" aria-label="Function keys">
        {FUNCTION_KEYS.map((k) => (
          <Link key={k.key} to={k.href}>
            <span className="term-key">{k.key}</span>
            {k.label}
          </Link>
        ))}
      </nav>
      <div className="term-status" role="status">
        <span>{clock}</span>
        <span>API {api === 'connected' ? 'OK' : api === 'checking' ? '...' : 'DOWN'}</span>
        {run && <span>RUN {run}</span>}
        {ret && (
          <span>
            PORT <b style={{ color: ret.r >= 0 ? 'var(--tone-good)' : 'var(--tone-bad)' }}>{pct(ret.r)}</b>
            {ret.spy !== null && <> vs SPY {pct(ret.spy)}</>}
          </span>
        )}
      </div>
    </div>
  )
}
