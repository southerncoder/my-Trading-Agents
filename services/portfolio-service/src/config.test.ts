import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { watchlistFrom } from './config.js'

describe('config files', () => {
  it('reads the watchlist tickers (BOM tolerated, bad tickers dropped)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tools-'))
    writeFileSync(join(dir, 'watchlist.json'), '\uFEFF' + JSON.stringify({ stocks: [{ ticker: 'ko' }, { ticker: 'bad ticker' }, { ticker: 'BRK-B' }] }))
    expect(watchlistFrom(join(dir, 'watchlist.json'))).toEqual(['KO', 'BRK-B'])
  })
  it('a missing file gives an empty list', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tools-'))
    expect(watchlistFrom(join(dir, 'watchlist.json'))).toEqual([])
  })
})
