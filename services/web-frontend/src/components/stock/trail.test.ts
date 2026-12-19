import { describe, expect, it } from 'vitest'
import { citations, marketFigures, sentimentScore, tokenize } from './trail'

describe('citations', () => {
  it('counts each report tag', () => {
    expect(citations('50.25 [market] and 20% ROE [fundamentals], probe [news] [Market]')).toEqual({ market: 2, fundamentals: 1, news: 1, social: 0 })
  })
})

describe('marketFigures', () => {
  it('reads RSI, ATR and volume against the average', () => {
    const report =
      'last close 50.25; ATR(14) 1.50 (3.0% of price) = one day.\n- **RSI(14):** 48.5 (Neutral)\n- **Volume and Momentum:** Trading volume on 2026-11-23 was **12,345,678**, well above the 3-month average of 9,876,543.'
    expect(marketFigures(report)).toEqual({ rsi: 48.5, atr: 1.5, atrPct: 3, volume: 12345678, avgVolume: 9876543 })
    expect(marketFigures('Current volume (5.50M) is above the 3-month average (4.25M)')).toMatchObject({ volume: 5.5e6, avgVolume: 4.25e6 })
    expect(marketFigures('nothing here')).toEqual({})
  })
})

describe('sentimentScore', () => {
  it('reads the stated score', () => {
    expect(sentimentScore('Overall Sentiment Score: -12.34 (Bearish)')).toBe(-12.34)
    expect(sentimentScore('no score')).toBeUndefined()
  })
})

describe('tokenize', () => {
  it('marks money, percentages and citations', () => {
    expect(tokenize('Cash $1.5B [fundamentals] covers a 10% fine').map((t) => t.kind)).toEqual(['text', 'money', 'text', 'cite', 'text', 'pct', 'text'])
  })
})
