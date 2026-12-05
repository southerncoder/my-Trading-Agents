import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { loadOndemandStages, ondemandRows, withOndemand } from './ondemand.js'
import type { LedgerRow } from './nightly-derive.js'

const line = (o: Record<string, unknown>) => JSON.stringify(o) + '\n'

/** A ledger folder as the pipeline leaves it: decisions.jsonl (nightly view) beside history.jsonl and runs/. */
function ledgerDir(history: Record<string, unknown>[], runs: Record<string, Record<string, unknown>> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  writeFileSync(join(dir, 'decisions.jsonl'), '')
  writeFileSync(join(dir, 'history.jsonl'), history.map(line).join(''))
  for (const [rel, body] of Object.entries(runs)) {
    const full = join(dir, 'runs', rel)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, JSON.stringify(body))
  }
  return join(dir, 'decisions.jsonl')
}

const row = (ticker: string, date: string, extra: Record<string, unknown> = {}) => ({
  date, ticker, group: 'on_demand', profile: 'container', decision: 'HOLD', confidence: 0.6, label: 'Buy if price reaches trigger', price: 100, pm: {}, ...extra,
})

describe('ondemandRows', () => {
  it('returns the ticker\'s ad-hoc analyses from history.jsonl, ignoring other tickers and rows with no price', async () => {
    const file = ledgerDir([row('WST', '2026-12-05'), row('KO', '2026-12-05'), { date: '2026-12-01', ticker: 'WST', kind: 'backfill' }])
    const rows = await ondemandRows(file, 'WST')
    expect(rows.map((r) => `${r.ticker}@${r.date}`)).toEqual(['WST@2026-12-05'])
  })
  it('is empty, not an error, when there is no history file', async () => {
    expect(await ondemandRows(join(tmpdir(), 'nowhere', 'decisions.jsonl'), 'WST')).toEqual([])
  })
})

describe('withOndemand', () => {
  const nightly = (d: string, t: string): LedgerRow => ({ date: d, ticker: t, group: 'core', profile: 'p', label: 'Buy now', action_now: 'a', decision: 'BUY', confidence: 0.5, price: 1, stance: {}, pm: { key_risks: [] } }) as LedgerRow
  it('adds ad-hoc nights the nightly ledger lacks', () => {
    const merged = withOndemand(new Map(), [nightly('2026-12-05', 'WST')])
    expect(merged.get('2026-12-05')?.map((r) => r.ticker)).toEqual(['WST'])
  })
  it('never replaces a night the nightly ledger already has for that ticker', () => {
    const base = new Map([['2026-12-05', [nightly('2026-12-05', 'WST')]]])
    const adhoc = { ...nightly('2026-12-05', 'WST'), label: 'ad hoc' }
    expect(withOndemand(base, [adhoc]).get('2026-12-05')?.[0].label).toBe('Buy now')
  })
  it('does not change the map it was given', () => {
    const base = new Map<string, LedgerRow[]>()
    withOndemand(base, [nightly('2026-12-05', 'WST')])
    expect(base.size).toBe(0)
  })
})

describe('loadOndemandStages', () => {
  it('reads the analyst write-ups from the latest run folder holding the ticker', async () => {
    const file = ledgerDir([], {
      '2026-12-05/20261205-100000-ondemand/WST.json': { ticker: 'WST', layers: { market: 'old', pm: 'old pm' } },
      '2026-12-05/20261205-172554-ondemand/WST.json': { ticker: 'WST', layers: { market: 'MARKET TEXT', pm: 'PM TEXT', pm_json: 'ignored' } },
    })
    const stages = await loadOndemandStages(file, '2026-12-05', 'WST')
    expect(stages).toEqual({ market: 'MARKET TEXT', pm: 'PM TEXT' })
  })
  it('is null when no run that day analysed the ticker', async () => {
    const file = ledgerDir([], { '2026-12-05/20261205-172554-ondemand/KO.json': { ticker: 'KO', layers: { market: 'x' } } })
    expect(await loadOndemandStages(file, '2026-12-05', 'WST')).toBeNull()
    expect(await loadOndemandStages(file, '2026-12-04', 'WST')).toBeNull()
  })
})
