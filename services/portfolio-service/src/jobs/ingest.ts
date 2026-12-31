import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type pg from 'pg'
import { analysisSchema, sourceForGroup, upsertCandidate, type Analysis } from '../store/candidates.js'

type Stages = Record<string, Record<string, string>>

/** Every stage's full text for one night, written beside the ledger as analysis/<date>.json ({ticker: {stage: text}}). */
function readAnalysis(ledgerPath: string, date: string): Stages {
  const f = join(dirname(ledgerPath), 'analysis', `${date}.json`)
  if (!existsSync(f)) return {}
  try {
    return JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) as Stages
  } catch {
    return {}
  }
}

/**
 * Fills in the full analysis of calls already in the journal, from the analysis files beside the ledger. Touches only
 * that column, so calls that orders or positions point at stay as they were. A full analysis already stored is kept.
 */
export async function backfillFullAnalysis(pool: pg.Pool, ledgerPath: string): Promise<number> {
  const dir = join(dirname(ledgerPath), 'analysis')
  if (!existsSync(dir)) return 0
  let filled = 0
  for (const f of readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))) {
    const date = f.slice(0, 10)
    for (const [ticker, stages] of Object.entries(readAnalysis(ledgerPath, date))) {
      const r = await pool.query(
        `UPDATE candidates SET full_analysis = $3 WHERE run_date = $1 AND ticker = $2 AND full_analysis IS NULL`,
        [date, ticker, JSON.stringify(stages)],
      )
      filled += r.rowCount ?? 0
    }
  }
  return filled
}

/** Every readable line of the decision ledger, in order; unreadable ones are counted. Null when there is no ledger. */
export function readLedger(path: string): { lines: Analysis[]; skippedLines: number } | null {
  if (!existsSync(path)) return null
  const lines: Analysis[] = []
  let skippedLines = 0
  for (const raw of readFileSync(path, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    try {
      const r = analysisSchema.safeParse(JSON.parse(raw))
      if (!r.success) throw new Error('shape')
      lines.push(r.data)
    } catch {
      skippedLines++
    }
  }
  return { lines, skippedLines }
}

/**
 * Copies one night's calls from the nightly decision ledger (data/ledger/decisions.jsonl) into the decision
 * journal. Unreadable lines are counted and skipped. When a ticker appears twice for the night (a re-run),
 * the later line wins, as it does in the ledger itself.
 */
export async function ingestLedger(pool: pg.Pool, path: string, date: string) {
  const ledger = readLedger(path)
  if (!ledger) return { stored: 0, skippedLines: 0, missing: true }
  const { skippedLines } = ledger
  const latest = new Map<string, Analysis>()
  for (const a of ledger.lines) if (a.date === date) latest.set(`${a.ticker}|${sourceForGroup(a.group)}`, a)
  const analysis = readAnalysis(path, date)
  let stored = 0
  for (const a of latest.values()) {
    if ((await upsertCandidate(pool, a, sourceForGroup(a.group), analysis[a.ticker] ?? null)) !== null) stored++
  }
  return { stored, skippedLines, missing: false }
}
