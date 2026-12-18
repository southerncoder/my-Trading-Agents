import { describe, expect, it } from 'vitest'
import type { OddsMarketLike, Venue } from './oddsModel'
import { pairVerdict, venuePairs } from './venuePairs'

type Extra = Partial<OddsMarketLike>
const bet = (venue: Venue, question: string, probability: number, o: Extra = {}): OddsMarketLike => ({
  venue, question, probability, leading: 'Yes', volume: 1e6, ends: venue === 'kalshi' ? '2027-01-27' : '2027-01-28', url: 'https://example.com/' + venue, thin: false, ...o,
})
const pHike = (p: number, o: Extra = {}) => bet('polymarket', 'Will the Fed increase interest rates by 25 bps after the January 2027 meeting?', p, o)
const pHold = (p: number) => bet('polymarket', 'Will there be no change in Fed interest rates after the January 2027 meeting?', p)
const kHike = (p: number, o: Extra = {}) => bet('kalshi', 'Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?', p, o)
const kHold = (p: number) => bet('kalshi', 'Will the Federal Reserve Hike rates by 0bps at their January 2027 meeting?', p)
const pRec = (y: number, p: number) => bet('polymarket', `US recession by end of ${y}?`, p, { ends: `${y}-12-31` })
const kRec = (y: number, p: number) => bet('kalshi', `Will there be a recession in ${y}?`, p, { ends: `${y + 1}-01-31` })

describe('the same bet on both venues', () => {
  it('pairs a Fed meeting outcome by outcome, hikes first, with the gap in points', () => {
    const got = venuePairs([pHold(0.155), pHike(0.825), kHold(0.155), kHike(0.815)])
    expect(got.map((p) => [p.title, p.rulesNote, p.rows.map((r) => [r.label, r.gap])])).toEqual([
      ['Fed meeting, January 2027', null, [['Hike 25 bps', 1], ['No change', 0]]],
    ])
  })

  it("treats Polymarket's 50+ and Kalshi's >25 as the same outcome", () => {
    const got = venuePairs([
      bet('polymarket', 'Will the Fed decrease interest rates by 50+ bps after the January 2027 meeting?', 0.02),
      bet('kalshi', 'Will the Federal Reserve Cut rates by >25bps at their January 2027 meeting?', 0.01),
    ])
    expect(got[0].rows.map((r) => r.label)).toEqual(['Cut more than 25 bps'])
  })

  it('leaves out an outcome only one venue shows, and a bet with no twin', () => {
    expect(venuePairs([pHike(0.8), pHold(0.2), kHike(0.8)])[0].rows).toHaveLength(1)
    expect(venuePairs([pHike(0.8), pHold(0.2)])).toEqual([])
    expect(venuePairs([pHike(0.8), kHold(0.2)])).toEqual([])
  })

  it('does not pair different meetings, dates more than a day apart, or a missing date', () => {
    const march = 'Will the Federal Reserve Hike rates by 25bps at their March 2027 meeting?'
    expect(venuePairs([pHike(0.8), bet('kalshi', march, 0.6)])).toEqual([])
    expect(venuePairs([pHike(0.8, { ends: '2027-01-30' }), kHike(0.8)])).toEqual([])
    expect(venuePairs([pHike(0.8, { ends: null }), kHike(0.8)])).toEqual([])
  })

  it('keeps the order the topic lists the bets in', () => {
    const meeting = (m: string, ends: string) => [
      bet('polymarket', `Will the Fed increase interest rates by 25 bps after the ${m} meeting?`, 0.6, { ends }),
      bet('kalshi', `Will the Federal Reserve Hike rates by 25bps at their ${m} meeting?`, 0.6, { ends }),
    ]
    expect(venuePairs([...meeting('March 2027', '2027-03-17'), pHike(0.8), kHike(0.8)]).map((p) => p.key)).toEqual(['fed March 2027', 'fed January 2027'])
  })

  it('compares the chance of Yes even when a card shows the No side', () => {
    const row = venuePairs([pHike(0.9, { leading: 'No' }), kHike(0.1)])[0].rows[0]
    expect(row.chance.polymarket).toBeCloseTo(0.1)
    expect(row.gap).toBe(0)
  })

  it('pairs US recession bets of the same year, says the rules differ, and leaves look-alikes alone', () => {
    const got = venuePairs([
      pRec(2026, 0.013), pRec(2027, 0.325), kRec(2027, 0.275),
      bet('polymarket', 'UK Recession in 2026?', 0.03),
      bet('polymarket', 'Will the Democrats sweep the House and Senate and the US enter a recession by the end of 2027?', 0.3),
    ])
    expect(got.map((p) => p.title)).toEqual(['US recession by end of 2027'])
    expect(got[0].rulesNote).toContain('NBER')
  })

  it('does not pair a recession year whose rules nobody has read', () => {
    expect(venuePairs([pRec(2028, 0.4), kRec(2028, 0.4)])).toEqual([])
  })
})

describe('what a gap means', () => {
  const verdict = (...m: OddsMarketLike[]) => pairVerdict(venuePairs(m)[0])

  it('says the venues agree under 5 points and disagree from 5', () => {
    expect(verdict(pHike(0.82), kHike(0.78))).toEqual({ disagree: false, text: 'Venues agree (largest gap 4 pts)' })
    expect(verdict(pHike(0.82), kHike(0.81)).text).toBe('Venues agree (largest gap 1 pt)')
    expect(verdict(pHike(0.6), kHike(0.55))).toEqual({ disagree: true, text: 'Venues disagree: 5 pts' })
  })

  it('does not call a wide gap a disagreement when one side is thin or the rules differ', () => {
    expect(verdict(pHike(0.7), kHike(0.5, { thin: true }))).toEqual({ disagree: false, text: '20 pts apart, but one side is thin' })
    expect(verdict(pRec(2027, 0.4), kRec(2027, 0.2))).toEqual({ disagree: false, text: '20 pts apart, but the rules differ' })
  })
})
