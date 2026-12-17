import { describe, expect, it } from 'vitest'
import { loadBook, loadOutcomes, loadPriceHistory, readBook, readHistory, readOutcome } from './oddsExtras.js'

describe('price history', () => {
  it('turns the Data API v2 history into one probability per UTC day', () => {
    const got = readHistory({ data: [{ timestamp: 1793923243, price: 0.0065 }, { timestamp: 1794009643, price: '0.0085' }, { timestamp: 'x', price: 1 }, { timestamp: 1794096052, price: 'bad' }] })
    expect(got).toEqual([{ day: '2026-11-06', p: 0.0065 }, { day: '2026-11-07', p: 0.0085 }])
  })
  it('reads millisecond timestamps too (the SDK documents those)', () => {
    expect(readHistory({ data: [{ timestamp: 1793923243000, price: 0.5 }] })).toEqual([{ day: '2026-11-06', p: 0.5 }])
  })
  it('gives nothing for an answer without history', () => {
    expect(readHistory({})).toEqual([])
    expect(readHistory({ data: null })).toEqual([])
    expect(readHistory(null)).toEqual([])
  })
  it('asks the Data API v2 for daily points for a numeric token only', async () => {
    const seen: string[] = []
    const fetchText = async (u: string) => { seen.push(u); return JSON.stringify({ data: [{ timestamp: 1793923243, price: 0.5 }] }) }
    expect(await loadPriceHistory({ fetchText }, '12345')).toHaveLength(1)
    expect(seen[0]).toBe('https://data-api.polymarket.com/v2/prices-history?token_id=12345&interval=1m&bucket_seconds=86400')
    await expect(loadPriceHistory({ fetchText }, '../x')).rejects.toThrow()
  })
})

describe('order book depth', () => {
  const book = { bids: [{ price: '0.40', size: '100' }, { price: '0.39', size: '200' }, { price: '0.10', size: '1000' }], asks: [{ price: '0.45', size: '50' }, { price: '0.42', size: '100' }, { price: '0.90', size: '10' }] }
  it('finds the best prices wherever the API puts them, and the dollars standing within 5 cents', () => {
    const b = readBook(book)
    expect(b.bestBid).toBe(0.4)
    expect(b.bestAsk).toBe(0.42)
    expect(b.bidDepth).toBeCloseTo(0.4 * 100 + 0.39 * 200, 5)
    expect(b.askDepth).toBeCloseTo(0.42 * 100 + 0.45 * 50, 5)
  })
  it('copes with an empty side', () => {
    expect(readBook({ bids: [], asks: [{ price: '0.5', size: '10' }] })).toMatchObject({ bestBid: null, bidDepth: 0, bestAsk: 0.5 })
    expect(readBook(null)).toMatchObject({ bestBid: null, bestAsk: null })
  })
  it('loads by numeric token only', async () => {
    const fetchText = async () => JSON.stringify(book)
    expect((await loadBook({ fetchText }, '777')).bestBid).toBe(0.4)
    await expect(loadBook({ fetchText }, 'abc')).rejects.toThrow()
  })
})

describe('settlement', () => {
  const closed = (prices: string, status = 'resolved') => ({ closed: true, umaResolutionStatus: status, outcomes: '["Yes","No"]', outcomePrices: prices })
  it('says whether the side the crowd led with won', () => {
    expect(readOutcome(closed('["1","0"]'), 'Yes')).toEqual({ settled: true, won: true })
    expect(readOutcome(closed('["0","1"]'), 'Yes')).toEqual({ settled: true, won: false })
    expect(readOutcome(closed('["0","1"]'), 'No')).toEqual({ settled: true, won: true })
  })
  it('does not count a market that is open, unresolved or void', () => {
    expect(readOutcome({ closed: false, outcomes: '["Yes","No"]', outcomePrices: '["0.6","0.4"]' }, 'Yes')).toEqual({ settled: false })
    expect(readOutcome(closed('["1","0"]', 'proposed'), 'Yes')).toEqual({ settled: false })
    expect(readOutcome(closed('["0.5","0.5"]'), 'Yes')).toEqual({ settled: false })
    expect(readOutcome(closed('["1","0"]'), 'Maybe')).toEqual({ settled: false })
  })
  it('looks markets up by id, skips ones it cannot read, and returns only the settled', async () => {
    const fetchText = async (u: string) => {
      if (u.endsWith('/markets/1')) return JSON.stringify(closed('["1","0"]'))
      if (u.endsWith('/markets/2')) return JSON.stringify({ closed: false, outcomes: '["Yes","No"]', outcomePrices: '["0.5","0.5"]' })
      throw new Error('boom')
    }
    const got = await loadOutcomes({ fetchText }, [{ id: '1', leading: 'Yes' }, { id: '2', leading: 'Yes' }, { id: '3', leading: 'Yes' }, { id: 'x/../y', leading: 'Yes' }])
    expect(got).toEqual([{ id: '1', won: true }])
  })
})
