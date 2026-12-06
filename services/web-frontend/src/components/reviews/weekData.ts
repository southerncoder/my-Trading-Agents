import { useEffect, useMemo, useState } from 'react'
import { fetchHistory, type HistoryRow } from '../../services/nightly'
import { fetchPerformance, fetchPortfolios, type Performance } from '../../services/portfolio'
import type { InsightLink } from '../insight/links'
import { latestResult, weekRange } from './week'

export interface WeekData {
  loading: boolean
  from: string
  to: string
  rows: HistoryRow[]
  results: { r: HistoryRow; res: { h: number; v: number } }[]
  upTo: { id: number; name: string; points: Performance['series'] }[]
  /** True when the portfolio chart has the two days it needs to draw a line. */
  lines: boolean
}

/** Loads the ledger and portfolios once for a week, so the written review and the charts share one set of numbers. */
export function useWeekData(weekEnding: string | undefined): WeekData {
  const [hist, setHist] = useState<HistoryRow[] | null>(null)
  const [perf, setPerf] = useState<{ id: number; name: string; points: Performance['series'] }[]>([])
  useEffect(() => {
    fetchHistory().then((h) => setHist(h.rows), () => setHist([]))
    fetchPortfolios()
      .then((ps) => Promise.allSettled(ps.map((p) => fetchPerformance(p.id).then((r) => ({ id: p.id, name: p.name, points: r.series })))))
      .then((rs) => setPerf(rs.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))))
      .catch(() => undefined)
  }, [])
  const { from, to } = weekRange(weekEnding ?? '1970-01-07')
  return useMemo(() => {
    const rows = weekEnding ? (hist ?? []).filter((r) => r.date >= from && r.date <= to) : []
    const results = rows.map((r) => ({ r, res: latestResult(r) })).filter((e): e is WeekData['results'][number] => e.res !== null)
    const upTo = perf.map((p) => ({ ...p, points: p.points.filter((x) => x.date <= to) })).filter((p) => p.points.length > 0)
    const lines = new Set(upTo.flatMap((p) => p.points.map((x) => x.date))).size >= 2
    return { loading: hist === null, from, to, rows, results, upTo, lines }
  }, [hist, perf, from, to, weekEnding])
}

/** What the written review's words should link to: the calls it names, SPY, the portfolios, the nights. */
export function weekLinkTargets(rows: HistoryRow[], hasLines: boolean): InsightLink[] {
  if (!rows.length) return []
  const out: InsightLink[] = []
  const scored = new Set(rows.filter((r) => latestResult(r)).map((r) => r.ticker))
  for (const t of new Set(rows.map((r) => r.ticker))) {
    if (t === 'SPY') continue
    out.push({ match: t, href: scored.has(t) ? '#wk-results' : `/stock/${t}`, exact: true })
  }
  if (hasLines) {
    out.push({ match: 'SPY', href: '#wk-portfolios', exact: true }, { match: 'portfolios', href: '#wk-portfolios' })
  } else if (scored.size) {
    out.push({ match: 'SPY', href: '#wk-results', exact: true })
  }
  out.push({ match: 'each night', href: '#wk-nights' })
  return out
}
