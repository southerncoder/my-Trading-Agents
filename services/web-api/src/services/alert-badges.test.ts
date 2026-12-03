import { describe, expect, it } from 'vitest'
import { loadAlertBadges } from './alert-badges.js'

const report = (level: string, flags: Array<{ level: string }>) => JSON.stringify({ level, flags, notes: [] })

describe('loadAlertBadges', () => {
  it('gives one level and count of alert/watch flags per ticker, leaving out quiet ones', async () => {
    const answers: Record<string, string> = {
      NVDA: report('watch', [{ level: 'watch' }, { level: 'watch' }, { level: 'info' }]),
      PFE: report('alert', [{ level: 'alert' }]),
      KO: report('none', [{ level: 'info' }]),
    }
    const out = await loadAlertBadges({ governmentDataUrl: 'http://g', fetchText: async (u) => answers[/company\/(\w+)\//.exec(u)![1]!]! }, ['NVDA', 'PFE', 'KO'], '2026-11-30')
    expect(out.badges).toEqual({ NVDA: { level: 'watch', count: 2 }, PFE: { level: 'alert', count: 1 } })
    expect(out.unavailable).toEqual([])
  })

  it('skips a ticker whose lookup fails instead of failing them all', async () => {
    const out = await loadAlertBadges(
      { governmentDataUrl: 'http://g', fetchText: async (u) => (u.includes('/BAD/') ? Promise.reject(new Error('404')) : report('alert', [{ level: 'alert' }])) },
      ['BAD', 'PFE'],
      '2026-11-30',
    )
    expect(out.badges).toEqual({ PFE: { level: 'alert', count: 1 } })
    expect(out.unavailable).toEqual(['BAD'])
  })

  it('asks as of the date and never runs more than four lookups at once', async () => {
    let live = 0
    let peak = 0
    const urls: string[] = []
    const tickers = Array.from({ length: 12 }, (_, i) => `T${i}`)
    await loadAlertBadges(
      {
        governmentDataUrl: 'http://g',
        fetchText: async (u) => {
          urls.push(u)
          live++
          peak = Math.max(peak, live)
          await new Promise((r) => setTimeout(r, 5))
          live--
          return report('none', [])
        },
      },
      tickers,
      '2026-11-30',
    )
    expect(urls[0]).toBe('http://g/api/company/T0/regulatory?asOf=2026-11-30')
    expect(urls).toHaveLength(12)
    expect(peak).toBeLessThanOrEqual(4)
  })

  it('says "unavailable", not quiet, for a report with no flags that could not check every source', async () => {
    const answers: Record<string, string> = {
      AAA: JSON.stringify({ level: 'none', flags: [], notes: ['insiders unavailable'] }),
      BBB: JSON.stringify({ level: 'watch', flags: [{ level: 'watch' }], notes: ['fda-drug unavailable'] }),
      CCC: report('none', []),
    }
    const out = await loadAlertBadges({ governmentDataUrl: 'http://g', fetchText: async (u) => answers[/company\/(\w+)\//.exec(u)![1]!]! }, ['AAA', 'BBB', 'CCC'], '2026-11-30')
    expect(out.unavailable).toEqual(['AAA'])
    expect(out.badges).toEqual({ BBB: { level: 'watch', count: 1 } })
  })

  it('treats a company with no SEC filing history as quiet, since there is nothing to check', async () => {
    const out = await loadAlertBadges({ governmentDataUrl: 'http://g', fetchText: async (u) => Promise.reject(new Error(`${u} answered 404`)) }, ['SPY'], '2026-11-30')
    expect(out.unavailable).toEqual([])
  })
})