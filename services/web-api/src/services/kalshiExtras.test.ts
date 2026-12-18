import { describe, expect, it } from 'vitest'
import { loadKalshiBook, loadKalshiHistory, loadKalshiOutcomes, readCandles, readKalshiBook, readKalshiOutcome } from './kalshiExtras.js'

// 1797224400 is 2026-12-14T05:00:00Z: midnight in New York, the end of 13 December's candle.
const candle = (end: number, o: Record<string, unknown> = {}) => ({
  end_period_ts: end, volume_fp: '22841.58',
  price: { close_dollars: '0.7500' }, yes_bid: { close_dollars: '0.7400' }, yes_ask: { close_dollars: '0.7500' }, ...o,
})

describe('readCandles', () => {
  it('reads one price a day, dated the day the candle covers', () => {
    expect(readCandles({ candlesticks: [candle(1797224400), candle(1797310800, { price: { close_dollars: '0.78' } })] })).toEqual([
      { day: '2026-12-13', p: 0.75 },
      { day: '2026-12-14', p: 0.78 },
    ])
  })
  it('uses the middle of the closing bid and ask on a day with no trades', () => {
    expect(readCandles({ candlesticks: [candle(1797224400, { volume_fp: '0.00', price: { previous_dollars: '0.7' } })] })).toEqual([{ day: '2026-12-13', p: 0.745 }])
  })
  it('accepts milliseconds too, and drops unreadable candles', () => {
    expect(readCandles({ candlesticks: [candle(1797224400000), { end_period_ts: 'x' }, candle(1797310800, { volume_fp: '0', yes_ask: { close_dollars: '0' } })] })).toEqual([{ day: '2026-12-13', p: 0.75 }])
  })
  it('returns nothing for an answer without candles', () => {
    expect(readCandles({})).toEqual([])
    expect(readCandles(null)).toEqual([])
  })
})

describe('loadKalshiHistory', () => {
  it('asks for a month of daily candles on the market of the token', async () => {
    const seen: string[] = []
    await loadKalshiHistory({ fetchText: async (u) => { seen.push(u); return '{"candlesticks":[]}' }, base: 'https://k.test', now: new Date('2026-12-18T00:00:00Z') }, 'kalshi:KXFED:KXFED-27JAN-T3.75')
    const end = Date.parse('2026-12-18T00:00:00Z') / 1000
    expect(seen[0]).toBe(`https://k.test/series/KXFED/markets/KXFED-27JAN-T3.75/candlesticks?start_ts=${end - 31 * 86400}&end_ts=${end}&period_interval=1440`)
  })
  it('refuses a token that is not a Kalshi one', async () => {
    await expect(loadKalshiHistory({ fetchText: async () => '' }, '123')).rejects.toThrow('Bad token')
  })
})

describe('outcomes', () => {
  it('reads yes and no on a settled market, and nothing else', () => {
    expect(readKalshiOutcome({ market: { status: 'finalized', result: 'yes' } })).toEqual({ settled: true, won: true })
    expect(readKalshiOutcome({ market: { status: 'settled', result: 'no' } })).toEqual({ settled: true, won: false })
    expect(readKalshiOutcome({ market: { status: 'active', result: '' } })).toEqual({ settled: false })
    expect(readKalshiOutcome({ market: { status: 'finalized', result: 'void' } })).toEqual({ settled: false })
    expect(readKalshiOutcome(null)).toEqual({ settled: false })
  })
  it('looks each up, keeps the settled ones and skips failures and bad ids', async () => {
    const fetchText = async (url: string) => {
      if (url.endsWith('/BROKEN')) throw new Error('answered 500')
      if (url.endsWith('/OPEN')) return JSON.stringify({ market: { status: 'active' } })
      return JSON.stringify({ market: { status: 'finalized', result: 'no' } })
    }
    const got = await loadKalshiOutcomes({ fetchText }, ['kalshi:DONE', 'kalshi:OPEN', 'kalshi:BROKEN', '123', 'kalshi:bad/..'])
    expect(got).toEqual({ outcomes: [{ id: 'kalshi:DONE', won: false }], unchecked: 1 })
  })
  it('stops at its time budget, keeps what it found and counts the rest', async () => {
    let t = 0
    const fetchText = async () => { t += 60; return JSON.stringify({ market: { status: 'finalized', result: 'yes' } }) }
    const got = await loadKalshiOutcomes({ fetchText }, ['kalshi:A', 'kalshi:B', 'kalshi:C', 'kalshi:D'], 100, () => t)
    expect(got).toEqual({ outcomes: [{ id: 'kalshi:A', won: true }, { id: 'kalshi:B', won: true }], unchecked: 2 })
  })
  it('does not count a market Kalshi no longer has', async () => {
    const gone = async () => { throw new Error('https://k.test/markets/A answered 404') }
    expect(await loadKalshiOutcomes({ fetchText: gone }, ['kalshi:A'])).toEqual({ outcomes: [], unchecked: 0 })
  })
})

describe('order book', () => {
  it('turns No bids into Yes asks at one dollar minus their price', () => {
    const b = readKalshiBook({ orderbook_fp: { yes_dollars: [['0.7800', '100'], ['0.8100', '1000'], ['0.70', '5']], no_dollars: [['0.1500', '200'], ['0.1800', '400']] } })
    expect(b.bestBid).toBe(0.81)
    expect(b.bestAsk).toBe(0.82)
    expect(b.bidDepth).toBeCloseTo(0.81 * 1000 + 0.78 * 100)
    expect(b.askDepth).toBeCloseTo(0.82 * 400 + 0.85 * 200)
  })
  it('is empty when the book is', () => {
    expect(readKalshiBook({ orderbook_fp: {} })).toEqual({ bestBid: null, bestAsk: null, bidDepth: 0, askDepth: 0 })
  })
  it('asks for the market of the token', async () => {
    const seen: string[] = []
    await loadKalshiBook({ fetchText: async (u) => { seen.push(u); return '{}' }, base: 'https://k.test' }, 'kalshi:KXFED:KXFED-27JAN-T3.75')
    expect(seen[0]).toBe('https://k.test/markets/KXFED-27JAN-T3.75/orderbook?depth=50')
  })
})
