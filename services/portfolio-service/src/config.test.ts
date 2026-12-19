import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reviewModelFrom, watchlistFrom } from './config.js'

describe('config files', () => {
  it('reads the default profile decision model and the watchlist tickers (BOM tolerated, bad tickers dropped)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tools-'))
    writeFileSync(join(dir, 'model-profiles.json'), '\uFEFF' + JSON.stringify({ default: 'c', profiles: { c: { fast: 'f', decision: 'big:cloud' } } }))
    writeFileSync(join(dir, 'watchlist.json'), JSON.stringify({ stocks: [{ ticker: 'ko' }, { ticker: 'bad ticker' }, { ticker: 'BRK-B' }] }))
    expect(reviewModelFrom(dir)).toBe('big:cloud')
    expect(watchlistFrom(join(dir, 'watchlist.json'))).toEqual(['KO', 'BRK-B'])
  })
  it('local model choices win over the committed starter, profile by profile', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tools-'))
    writeFileSync(join(dir, 'model-profiles.json'), JSON.stringify({ default: 'a', profiles: { a: { decision: 'starter' } } }))
    writeFileSync(join(dir, 'model-profiles.local.json'), JSON.stringify({ profiles: { b: { decision: 'mine' } } }))
    expect(reviewModelFrom(dir)).toBe('starter')
    writeFileSync(join(dir, 'model-profiles.local.json'), JSON.stringify({ default: 'b', profiles: { b: { decision: 'mine' } } }))
    expect(reviewModelFrom(dir)).toBe('mine')
  })
  it('missing files give null and an empty list', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tools-'))
    expect(reviewModelFrom(dir)).toBeNull()
    expect(watchlistFrom(join(dir, 'watchlist.json'))).toEqual([])
  })
})
