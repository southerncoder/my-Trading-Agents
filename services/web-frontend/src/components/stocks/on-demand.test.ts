import { describe, expect, it } from 'vitest'
import type { Pick } from '../../services/portfolio'
import { onDemandStocks } from './on-demand'

const pick = (over: Partial<Pick>): Pick => ({
  id: 1, run_date: '2026-11-26', ticker: 'DG', source: 'on_demand', decision: 'BUY', confidence: 0.55, action_now: null, label: 'Buy now',
  price: 101.5, trigger_price: null, trigger_type: null, walk_away: null, rationale: null, key_risks: [], tradeable: true, direction: 'long', kind: 'market',
  ...over,
})

describe('onDemandStocks: saved analyses of stocks you asked for, shaped like watchlist stocks', () => {
  it('carries the call, date, price and confidence so the stock board can draw it', () => {
    const [s] = onDemandStocks([pick({ trigger_price: 95 })], [], [])
    expect(s).toMatchObject({ ticker: 'DG', list: 'core', latest: { date: '2026-11-26', price: 101.5, label: 'Buy now', decision: 'BUY', confidence: 0.55, trigger_price: 95 } })
  })

  it('leaves out a stock that is already on the watchlist, in any letter case', () => {
    const out = onDemandStocks([pick({ ticker: 'DG' }), pick({ id: 2, ticker: 'ATO' })], ['dg'], [])
    expect(out.map((s) => s.ticker)).toEqual(['ATO'])
  })

  it('leaves out a stock whose add is waiting for the next nightly run, so it cannot be added twice', () => {
    const out = onDemandStocks([pick({ ticker: 'DG' }), pick({ id: 2, ticker: 'ATO' })], [], [{ id: 'a', at: 't', action: 'add', ticker: 'ATO', list: 'core', cadence: 'nightly' }])
    expect(out.map((s) => s.ticker)).toEqual(['DG'])
  })

  it('a schedule change waiting for a stock does not hide it (only an add does)', () => {
    const out = onDemandStocks([pick({ ticker: 'DG' })], [], [{ id: 'a', at: 't', action: 'set_cadence', ticker: 'DG', list: null, cadence: 'weekly' }])
    expect(out).toHaveLength(1)
  })

  it('keeps the order it was given (newest first from the server)', () => {
    const out = onDemandStocks([pick({ ticker: 'AAA' }), pick({ id: 2, ticker: 'BBB' })], [], [])
    expect(out.map((s) => s.ticker)).toEqual(['AAA', 'BBB'])
  })

  it('says it came from a Surprise me draw when it did', () => {
    const [s] = onDemandStocks([pick({ source: 'random_draw' })], [], [])
    expect(s.lesson).toBe('Surprise me')
  })
})
