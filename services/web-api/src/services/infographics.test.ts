import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pickInfographics, stockHistory, stockRow } from './stock-detail.js'
import { normalizeRow } from './ledger-reader.js'

const sample = JSON.parse(readFileSync(new URL('../../../trading-agents/tests/fixtures/professor-infographics.sample.json', import.meta.url), 'utf8'))

describe('infographics on a ledger row', () => {
  it('survive the ledger reader and keep every slide', () => {
    const row = normalizeRow({ date: '2026-12-01', ticker: 'KO', price: 70, atr: 1.5, label: 'Wait', decision: 'HOLD', educational_infographics: sample })!
    const byDate = new Map([['2026-12-01', [row]]])
    expect(pickInfographics(stockRow(byDate, 'KO', '2026-12-01')?.educational_infographics)).toEqual(sample)
    expect(stockHistory(byDate, 'KO')[0].atr).toBe(1.5)
  })
  it('are dropped when missing or of another shape', () => {
    for (const v of [undefined, null, 'x', [], {}, { schema_version: 2, sections: {} }, { schema_version: 1, sections: 'x' }]) {
      expect(pickInfographics(v)).toBeNull()
    }
  })
})
