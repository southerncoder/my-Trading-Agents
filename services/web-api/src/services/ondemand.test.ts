import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { candidateToRow, loadOndemandStages, ondemandRows, pickRows, pickStages, withOndemand } from './ondemand.js'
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
    const file = ledgerDir([row('BBB', '2026-12-05'), row('KO', '2026-12-05'), { date: '2026-12-01', ticker: 'BBB', kind: 'backfill' }])
    const rows = await ondemandRows(file, 'BBB')
    expect(rows.map((r) => `${r.ticker}@${r.date}`)).toEqual(['BBB@2026-12-05'])
  })
  it('is empty, not an error, when there is no history file', async () => {
    expect(await ondemandRows(join(tmpdir(), 'nowhere', 'decisions.jsonl'), 'BBB')).toEqual([])
  })
})

describe('withOndemand', () => {
  const nightly = (d: string, t: string): LedgerRow => ({ date: d, ticker: t, group: 'core', profile: 'p', label: 'Buy now', action_now: 'a', decision: 'BUY', confidence: 0.5, price: 1, stance: {}, pm: { key_risks: [] } }) as LedgerRow
  it('adds ad-hoc nights the nightly ledger lacks', () => {
    const merged = withOndemand(new Map(), [nightly('2026-12-05', 'BBB')])
    expect(merged.get('2026-12-05')?.map((r) => r.ticker)).toEqual(['BBB'])
  })
  it('never replaces a night the nightly ledger already has for that ticker', () => {
    const base = new Map([['2026-12-05', [nightly('2026-12-05', 'BBB')]]])
    const adhoc = { ...nightly('2026-12-05', 'BBB'), label: 'ad hoc' }
    expect(withOndemand(base, [adhoc]).get('2026-12-05')?.[0].label).toBe('Buy now')
  })
  it('does not change the map it was given', () => {
    const base = new Map<string, LedgerRow[]>()
    withOndemand(base, [nightly('2026-12-05', 'BBB')])
    expect(base.size).toBe(0)
  })
})

describe('loadOndemandStages', () => {
  it('reads the analyst write-ups from the latest run folder holding the ticker', async () => {
    const file = ledgerDir([], {
      '2026-12-05/20261205-100000-ondemand/BBB.json': { ticker: 'BBB', layers: { market: 'old', pm: 'old pm' } },
      '2026-12-05/20261205-120000-ondemand/BBB.json': { ticker: 'BBB', layers: { market: 'MARKET TEXT', pm: 'PM TEXT', pm_json: 'ignored' } },
    })
    const stages = await loadOndemandStages(file, '2026-12-05', 'BBB')
    expect(stages).toEqual({ market: 'MARKET TEXT', pm: 'PM TEXT' })
  })
  it('is null when no run that day analysed the ticker', async () => {
    const file = ledgerDir([], { '2026-12-05/20261205-120000-ondemand/KO.json': { ticker: 'KO', layers: { market: 'x' } } })
    expect(await loadOndemandStages(file, '2026-12-05', 'BBB')).toBeNull()
    expect(await loadOndemandStages(file, '2026-12-04', 'BBB')).toBeNull()
  })
})

// The decision journal (portfolio-service) holds every analysis ever saved, including older ad-hoc ones that never
// reached any ledger file. It is the last place the stock page looks.
const cand = (o: Record<string, unknown> = {}) => ({
  id: 1, run_date: '2026-11-28', ticker: 'AAA', source: 'random_draw', decision: 'HOLD', confidence: 0.55, action_now: 'wait_for_trigger',
  label: 'Buy if price reaches trigger', price: 101, trigger_price: 103, trigger_type: 'breakout', walk_away: 95,
  rationale: 'Made-up reason.', key_risks: ['Made-up risk'], pm: { what_would_change_my_mind: 'Made-up change.' },
  inputs: { ma50: 98, ma200: 102, atr: null, trigger_reason: 'Above the long average', stance: null }, educational_review: null, educational_infographics: null, ...o,
})

describe('candidateToRow', () => {
  it('turns a saved pick into the row the stock page reads', () => {
    const r = candidateToRow(cand())
    expect(r).toMatchObject({ date: '2026-11-28', ticker: 'AAA', group: 'random_draw', label: 'Buy if price reaches trigger', decision: 'HOLD', price: 101, trigger_price: 103, walk_away: 95, ma50: 98, trigger_reason: 'Above the long average' })
    expect(r?.pm).toEqual({ rationale: 'Made-up reason.', key_risks: ['Made-up risk'], what_would_change_my_mind: 'Made-up change.' })
  })
  it('is null for a pick saved without a price, which the page cannot chart', () => {
    expect(candidateToRow(cand({ price: null }))).toBeNull()
  })
})

describe('pickRows and pickStages', () => {
  const get = (map: Record<string, unknown>) => async (path: string) => {
    if (!(path in map)) throw new Error('404 ' + path)
    return map[path]
  }
  it('lists the ticker\'s picks as rows, skipping unusable ones', async () => {
    const rows = await pickRows(get({ '/picks/ticker/AAA': [cand(), cand({ id: 2, run_date: '2026-11-29', price: null })] }), 'AAA')
    expect(rows.map((r) => r.date)).toEqual(['2026-11-28'])
  })
  it('is empty, not an error, when the journal cannot be reached', async () => {
    expect(await pickRows(get({}), 'AAA')).toEqual([])
  })
  it('reads the stage write-ups from the day\'s latest pick that kept them', async () => {
    const g = get({
      '/picks/ticker/AAA': [cand({ id: 312, has_full_analysis: false }), cand({ id: 311, has_full_analysis: true }), cand({ id: 1, has_full_analysis: true })],
      '/picks/311': { full_analysis: { market: 'MARKET', pm: 'PM', junk: 'x' } },
    })
    expect(await pickStages(g, 'AAA', '2026-11-28')).toEqual({ market: 'MARKET', pm: 'PM' })
  })
  it('is null when no pick that day kept its write-ups', async () => {
    expect(await pickStages(get({ '/picks/ticker/AAA': [cand({ has_full_analysis: false })] }), 'AAA', '2026-11-28')).toBeNull()
    expect(await pickStages(get({ '/picks/ticker/AAA': [cand({ has_full_analysis: true })] }), 'AAA', '2026-11-30')).toBeNull()
  })
})
