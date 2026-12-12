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

/** Reads one path of the decision journal (portfolio-service) and returns its data; throws when it cannot. */
export type JournalGet = (path: string) => Promise<unknown>

const asObj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})

/** A saved pick as the row the stock page reads, or null when it has no price (nothing to chart). */
export function candidateToRow(c: Record<string, unknown>): LedgerRow | null {
  const inputs = asObj(c.inputs)
  const pm = asObj(c.pm)
  return normalizeRow({
    date: c.run_date, ticker: c.ticker, group: c.source, profile: 'pick', label: c.label, action_now: c.action_now, decision: c.decision,
    confidence: c.confidence, price: c.price, trigger_price: c.trigger_price, trigger_type: c.trigger_type, trigger_reason: inputs.trigger_reason,
    walk_away: c.walk_away, atr: inputs.atr, ma50: inputs.ma50, ma200: inputs.ma200, educational_review: c.educational_review,
    educational_infographics: c.educational_infographics,
    stance: inputs.stance,
    pm: { ...pm, rationale: c.rationale ?? pm.rationale, key_risks: Array.isArray(c.key_risks) ? c.key_risks : pm.key_risks },
  })
}

async function journalFor(get: JournalGet, ticker: string): Promise<Record<string, unknown>[]> {
  try {
    const list = await get(`/picks/ticker/${encodeURIComponent(ticker)}`)
    return Array.isArray(list) ? list.map(asObj) : []
  } catch {
    return []
  }
}

/** Every saved pick for the ticker as rows, oldest first. Empty when the journal cannot be reached. */
export async function pickRows(get: JournalGet, ticker: string): Promise<LedgerRow[]> {
  const rows = (await journalFor(get, ticker)).map(candidateToRow).filter((r): r is LedgerRow => r !== null)
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}

/** The stage write-ups from the day's newest saved pick that kept them, or null. */
export async function pickStages(get: JournalGet, ticker: string, date: string): Promise<Record<string, string> | null> {
  const kept = (await journalFor(get, ticker))
    .filter((c) => c.run_date === date && c.has_full_analysis === true && typeof c.id === 'number')
    .sort((a, b) => (b.id as number) - (a.id as number))
  for (const c of kept) {
    try {
      const full = asObj(asObj(await get(`/picks/${c.id}`)).full_analysis)
      const stages: Record<string, string> = {}
      for (const k of STAGE_KEYS) if (typeof full[k] === 'string') stages[k] = cleanStageText(full[k] as string)
      if (Object.keys(stages).length) return stages
    } catch {
      /* try the next one */
    }
  }
  return null
}
