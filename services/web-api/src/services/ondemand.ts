import { readdir, readFile } from 'fs/promises'
import { dirname, join } from 'path'
import { normalizeRow } from './ledger-reader.js'
import { STAGE_KEYS, cleanStageText } from './stock-detail.js'
import type { LedgerRow } from './nightly-derive.js'

/**
 * Ad-hoc analyses (a pick asked for by hand, or a random draw) are archived to history.jsonl and runs/, but never
 * to decisions.jsonl, which is the nightly "latest call" view. The stock page falls back to them so a stock that
 * was just analysed does not answer "No history".
 */

/** The ticker's rows from history.jsonl (any kind of run) that have a price. Empty when the file is absent. */
export async function ondemandRows(ledgerFile: string, ticker: string): Promise<LedgerRow[]> {
  let text: string
  try {
    text = (await readFile(join(dirname(ledgerFile), 'history.jsonl'), 'utf8')).replace(/^\uFEFF/, '')
  } catch {
    return []
  }
  const out: LedgerRow[] = []
  for (const line of text.split(/\r?\n/)) {
    // Cheap pre-filter: history.jsonl is large and only this ticker's lines are worth parsing.
    if (!line.includes(`"${ticker}"`)) continue
    try {
      const raw = JSON.parse(line) as { ticker?: unknown }
      const r = raw.ticker === ticker ? normalizeRow(raw) : null
      if (r) out.push(r)
    } catch {
      /* a half-written line is skipped */
    }
  }
  return out
}

/** A copy of the nightly ledger plus ad-hoc nights it lacks. A night the ledger already has for that ticker is never replaced. */
export function withOndemand(byDate: Map<string, LedgerRow[]>, extra: LedgerRow[]): Map<string, LedgerRow[]> {
  const merged = new Map([...byDate].map(([d, rows]) => [d, [...rows]] as [string, LedgerRow[]]))
  for (const r of extra) {
    if (byDate.get(r.date)?.some((x) => x.ticker === r.ticker)) continue
    // Several ad-hoc runs on one day: the last one in the file wins, as in the nightly ledger.
    merged.set(r.date, [...(merged.get(r.date) ?? []).filter((x) => x.ticker !== r.ticker), r])
  }
  return merged
}

/** The analyst write-ups of the day's latest archived run that analysed the ticker, or null. */
export async function loadOndemandStages(ledgerFile: string, date: string, ticker: string): Promise<Record<string, string> | null> {
  const dayDir = join(dirname(ledgerFile), 'runs', date)
  let runs: string[]
  try {
    runs = (await readdir(dayDir)).sort()
  } catch {
    return null
  }
  for (const run of runs.reverse()) {
    try {
      const doc = JSON.parse((await readFile(join(dayDir, run, `${ticker}.json`), 'utf8')).replace(/^\uFEFF/, '')) as { layers?: Record<string, unknown> }
      const stages: Record<string, string> = {}
      for (const k of STAGE_KEYS) {
        const v = doc.layers?.[k]
        if (typeof v === 'string') stages[k] = cleanStageText(v)
      }
      if (Object.keys(stages).length) return stages
    } catch {
      /* this run did not analyse the ticker */
    }
  }
  return null
}
