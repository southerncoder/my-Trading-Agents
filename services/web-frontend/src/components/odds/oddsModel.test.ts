import { describe, expect, it } from 'vitest'
import { trendKey, fmtMoney, fmtOddsPct, fmtPoints, trendIndex, trendSummary, pointsMove, groupMarkets, summarizeOdds, filterTopics, matchesQuery, topMovers, calibrate, marketLine, nightParam, browseUrl, usLinkRequests, venueOf, onVenue, moneyLabels, fmtCount, calibrateByVenue, type OddsMarketLike, type OddsTopicLike } from './oddsModel'

describe('odds formatting', () => {
  it('shows a probability as a whole percent, with the rare ends not rounded to certainty', () => {
    expect(fmtOddsPct(0.935)).toBe('94%')
    expect(fmtOddsPct(0.004)).toBe('<1%')
    expect(fmtOddsPct(0.996)).toBe('>99%')
  })

  it('shows a change as percentage points with a sign, and a dash when unknown', () => {
    expect(fmtPoints(-0.02)).toBe('-2 pts')
    expect(fmtPoints(0.104)).toBe('+10 pts')
    expect(fmtPoints(0)).toBe('0 pts')
    expect(fmtPoints(null)).toBe('–')
  })

  it('shortens money the way people say it', () => {
    expect(fmtMoney(18403484.6)).toBe('$18.4M')
    expect(fmtMoney(722510)).toBe('$723K')
    expect(fmtMoney(958)).toBe('$958')
  })
})
describe('trends', () => {
  const trends = [
    { url: 'u', question: 'Q1', points: [{ night: '2026-12-03', probability: 0.8 }, { night: '2026-12-04', probability: 0.7 }] },
    { url: 'u', question: 'Q2', points: [{ night: '2026-12-04', probability: 0.3 }] },
  ]

  it('finds a market\'s nights by its link and question together', () => {
    const idx = trendIndex(trends)
    expect(idx.get('u\u0000Q1')).toHaveLength(2)
    expect(idx.get('u\u0000nope')).toBeUndefined()
  })

  it('summarises two or more nights as a line and the change since the first', () => {
    const s = trendSummary(trends[0].points)
    expect(s?.values).toEqual([0.8, 0.7])
    expect(s?.since).toBe('2026-12-03')
    expect(s?.change).toBeCloseTo(-0.1, 10)
  })

  it('has no trend to draw from a single night or none', () => {
    expect(trendSummary(trends[1].points)).toBeNull()
    expect(trendSummary(undefined)).toBeNull()
  })
})

describe('pointsMove', () => {
  it('only counts a change as a move when it shows as at least one point', () => {
    expect(pointsMove(0.004)).toBeNull()
    expect(pointsMove(-0.004)).toBeNull()
    expect(pointsMove(null)).toBeNull()
    expect(pointsMove(0.02)).toBe(0.02)
  })
})

const mk = (o: Partial<OddsMarketLike>): OddsMarketLike => ({ question: 'Q?', leading: 'Yes', probability: 0.5, volume: 100_000, ends: null, url: 'https://polymarket.com/event/a', thin: false, ...o })

describe('grouping markets into events', () => {
  it('stacks mutually exclusive outcomes of one event into a ladder, biggest first, and leaves others single', () => {
    const rows = [
      mk({ question: 'Fed hike?', url: 'u1', exclusive: true, eventTitle: 'Fed decision', label: '25 bps hike', probability: 0.1 }),
      mk({ question: 'Fed hold?', url: 'u1', exclusive: true, eventTitle: 'Fed decision', label: 'No change', probability: 0.85 }),
      mk({ question: 'Recession?', url: 'u2' }),
    ]
    const got = groupMarkets(rows)
    expect(got).toHaveLength(2)
    expect(got[0]).toMatchObject({ kind: 'ladder', title: 'Fed decision', url: 'u1' })
    expect(got[0].kind === 'ladder' && got[0].items.map((m) => m.label)).toEqual(['No change', '25 bps hike'])
    expect(got[1]).toMatchObject({ kind: 'single' })
  })

  it('does not stack a lone market, or markets that are not mutually exclusive', () => {
    expect(groupMarkets([mk({ url: 'u1', exclusive: true })])[0].kind).toBe('single')
    expect(groupMarkets([mk({ url: 'u1', exclusive: false }), mk({ url: 'u1', exclusive: false, question: 'Other?' })]).map((g) => g.kind)).toEqual(['single', 'single'])
  })
})

describe('summary cards', () => {
  const topics: OddsTopicLike[] = [
    { id: 'a', title: 'A', markets: [mk({ question: 'Big', volume: 5_000_000, probability: 0.9 }), mk({ question: 'Toss', volume: 200_000, probability: 0.52, ends: '2026-12-20' })] },
    { id: 'b', title: 'B', markets: [mk({ question: 'Thin coin', volume: 900, probability: 0.5, thin: true, ends: '2026-12-06' }), mk({ question: 'Past', probability: 0.95, ends: '2026-11-01' })] },
  ]
  it('finds the most traded, the closest to a toss-up among solid markets, the next to settle, and the thin count', () => {
    const s = summarizeOdds(topics, '2026-12-04')
    expect(s.mostTraded?.question).toBe('Big')
    expect(s.tossUp?.question).toBe('Toss')
    expect(s.settlesNext?.question).toBe('Thin coin')
    expect(s.thinCount).toBe(1)
    expect(s.total).toBe(4)
  })
  it('copes with nothing to summarise', () => {
    expect(summarizeOdds([], '2026-12-04')).toMatchObject({ mostTraded: null, tossUp: null, settlesNext: null, thinCount: 0, total: 0 })
  })
})

describe('filters', () => {
  const topics: OddsTopicLike[] = [
    { id: 'a', title: 'A', markets: [mk({ question: 'Solid' }), mk({ question: 'Thin', thin: true })] },
    { id: 'b', title: 'B', markets: [mk({ question: 'Other' })] },
  ]
  it('keeps one topic, or all', () => {
    expect(filterTopics(topics, { topic: 'b', hideThin: false }).map((t) => t.id)).toEqual(['b'])
    expect(filterTopics(topics, { topic: 'all', hideThin: false })).toHaveLength(2)
  })
  it('hides thin markets when asked, without dropping the topic', () => {
    const got = filterTopics(topics, { topic: 'all', hideThin: true })
    expect(got[0].markets.map((m) => m.question)).toEqual(['Solid'])
  })
})

describe('search', () => {
  const fed = mk({ question: 'Will the Fed increase rates by 25 bps?', eventTitle: 'Fed Decision in December?', label: '25 bps increase', source: 'federalreserve.gov' })
  it('matches every word, in any order, against the question, outcome, event title and source', () => {
    expect(matchesQuery(fed, 'fed 25')).toBe(true)
    expect(matchesQuery(fed, 'DECEMBER decision')).toBe(true)
    expect(matchesQuery(fed, 'federalreserve')).toBe(true)
    expect(matchesQuery(fed, 'fed oil')).toBe(false)
  })
  it('matches everything on an empty or blank search, and can match an extra label such as a ticker', () => {
    expect(matchesQuery(fed, '')).toBe(true)
    expect(matchesQuery(fed, '   ')).toBe(true)
    expect(matchesQuery(mk({ question: 'Will it hit $200?' }), 'nvda', 'NVDA')).toBe(true)
  })
  it('filters topics by the search and drops topics left empty', () => {
    const topics: OddsTopicLike[] = [
      { id: 'a', title: 'Rates', markets: [fed, mk({ question: 'Recession?' })] },
      { id: 'b', title: 'Oil', markets: [mk({ question: 'Crude above $90?' })] },
    ]
    const got = filterTopics(topics, { topic: 'all', hideThin: false, query: 'fed' })
    expect(got.map((t) => t.id)).toEqual(['a'])
    expect(got[0].markets).toHaveLength(1)
    expect(filterTopics(topics, { topic: 'all', hideThin: false, query: '' })).toHaveLength(2)
  })
})

describe('biggest movers', () => {
  const rows = [
    mk({ question: 'Up big', change1d: 0.2 }), mk({ question: 'Down bigger', change1d: -0.3 }), mk({ question: 'Flat', change1d: 0.001 }),
    mk({ question: 'Thin spike', change1d: 0.9, thin: true }), mk({ question: 'Unknown', change1d: null }), mk({ question: 'Week only', change1d: 0, change1w: 0.15 }),
  ]
  it('ranks by the size of the move in either direction, leaving out thin and unknown ones', () => {
    expect(topMovers(rows, 'day', 5).map((m) => m.question)).toEqual(['Down bigger', 'Up big'])
  })
  it('uses the window asked for, and the count', () => {
    expect(topMovers(rows, 'week', 5).map((m) => m.question)).toEqual(['Week only'])
    expect(topMovers(rows, 'day', 1)).toHaveLength(1)
  })
  it('ignores a move that rounds to nothing', () => {
    expect(topMovers([mk({ change1d: 0.004 })], 'day', 5)).toEqual([])
  })
})

describe('calibration', () => {
  it('compares how sure the crowd was with how often it was right, in 10-point bins, and scores it', () => {
    const got = calibrate([
      { probability: 0.95, won: true }, { probability: 0.92, won: true }, { probability: 0.91, won: false },
      { probability: 0.55, won: true }, { probability: 0.05, won: false },
    ])
    expect(got.n).toBe(5)
    const top = got.bins.find((b) => b.lo === 0.9)
    expect(top).toMatchObject({ n: 3 })
    expect(top?.hitRate).toBeCloseTo(2 / 3, 5)
    expect(top?.avgProb).toBeCloseTo((0.95 + 0.92 + 0.91) / 3, 5)
    expect(got.bins.map((b) => b.lo)).toEqual([0, 0.5, 0.9]) // empty bins left out
    const brier = ((0.05) ** 2 + (0.08) ** 2 + (0.91) ** 2 + (0.45) ** 2 + (0.05) ** 2) / 5
    expect(got.brier).toBeCloseTo(brier, 5)
  })
  it('puts a 100% call in the top bin and copes with nothing settled', () => {
    expect(calibrate([{ probability: 1, won: true }]).bins[0].lo).toBe(0.9)
    expect(calibrate([])).toEqual({ n: 0, brier: null, bins: [] })
  })
})

describe('which trend line a market gets', () => {
  const trends = new Map([[trendKey('u', 'Q?'), [{ night: '2026-12-03', probability: 0.4 }, { night: '2026-12-04', probability: 0.5 }]]])
  const prices = new Map([['tok', [{ day: '2026-11-20', p: 0.1 }, { day: '2026-12-01', p: 0.2 }, { day: '2026-12-04', p: 0.3 }]]])
  it('prefers the month of daily prices when there is one', () => {
    const got = marketLine({ token: 'tok', url: 'u', question: 'Q?' }, prices, trends)
    expect(got?.values).toEqual([0.1, 0.2, 0.3])
    expect(got?.since).toBe('2026-11-20')
  })
  it('falls back to the nights we saved, or nothing', () => {
    expect(marketLine({ token: 'none', url: 'u', question: 'Q?' }, prices, trends)?.values).toEqual([0.4, 0.5])
    expect(marketLine({ token: null, url: 'x', question: 'Z?' }, prices, trends)).toBeNull()
  })
})

describe('which night the page was asked for', () => {
  it('accepts a real YYYY-MM-DD date and nothing else, so a bad link shows the live odds', () => {
    expect(nightParam('2026-12-03')).toBe('2026-12-03')
    expect(nightParam(null)).toBeUndefined()
    expect(nightParam('')).toBeUndefined()
    expect(nightParam('yesterday')).toBeUndefined()
    expect(nightParam('2026-13-45')).toBeUndefined()
    expect(nightParam('2026-02-30')).toBeUndefined()
  })
})

describe('where a bet link opens', () => {
  const com = 'https://polymarket.com/event/fed-decision-in-march-2027'
  it('opens the polymarket.us page when the US site has that bet', () => {
    expect(browseUrl({ url: com }, { [com]: 'https://polymarket.us/event/usfed-fomc-2027-03-17' })).toBe('https://polymarket.us/event/usfed-fomc-2027-03-17')
  })
  it('otherwise opens the direct bet page, never a search', () => {
    expect(browseUrl({ url: com }, {})).toBe(com)
    expect(browseUrl({ url: com })).toBe(com)
  })
})

describe('which bets are looked up on the US site', () => {
  const m = (o: Partial<OddsMarketLike>) => mk({ url: 'https://polymarket.com/event/a', eventTitle: 'Event A', ends: '2027-03-17', ...o })
  it('asks once per event, naming the event and the date it ends', () => {
    const r = usLinkRequests([m({ question: 'Q1?' }), m({ question: 'Q2?' }), m({ url: 'https://polymarket.com/event/b', eventTitle: 'Event B', ends: null })])
    expect(r).toEqual([
      { url: 'https://polymarket.com/event/a', title: 'Event A', ends: '2027-03-17' },
      { url: 'https://polymarket.com/event/b', title: 'Event B', ends: null },
    ])
  })
  it('uses the question when a saved night has no event title, and skips links already on the US site', () => {
    const r = usLinkRequests([m({ eventTitle: null, question: 'Will it?' }), m({ url: 'https://polymarket.us/event/x' })])
    expect(r).toEqual([{ url: 'https://polymarket.com/event/a', title: 'Will it', ends: '2027-03-17' }])
  })
  it('sends only the words of a title: the server compares titles without punctuation', () => {
    const r = usLinkRequests([m({ eventTitle: 'Example price all time high by...?' }), m({ url: 'https://polymarket.com/event/c', eventTitle: 'Example Corp below low ($50.25) by...?' })])
    expect(r.map((x) => x.title)).toEqual(['Example price all time high by', 'Example Corp below low 50 25 by'])
    expect(JSON.stringify(r)).not.toContain('..')
  })
})

describe('two venues', () => {
  const bet = (o: Partial<OddsMarketLike>): OddsMarketLike => ({ question: 'Q?', leading: 'Yes', probability: 0.5, volume: 100_000, ends: null, url: 'https://polymarket.com/event/a', thin: false, ...o })
  const k = bet({ venue: 'kalshi', question: 'K?', url: 'https://kalshi.com/markets/kxfed#kxfed-27jan' })
  const p = bet({ venue: 'polymarket', question: 'P?' })
  const old = bet({ question: 'Old?' })

  it('reads a bet with no venue as Polymarket, the only venue before Kalshi', () => {
    expect([venueOf(k), venueOf(p), venueOf(old)]).toEqual(['kalshi', 'polymarket', 'polymarket'])
  })

  it('filters topics by venue and drops a topic left empty', () => {
    const topics: OddsTopicLike[] = [{ id: 'fed', title: 'Rates', markets: [p, k, old] }, { id: 'tariffs', title: 'Tariffs', markets: [p] }]
    expect(filterTopics(topics, { topic: 'all', hideThin: false, venue: 'kalshi' }).map((t) => [t.id, t.markets.map((m) => m.question)])).toEqual([['fed', ['K?']]])
    expect(filterTopics(topics, { topic: 'all', hideThin: false, venue: 'polymarket' })[0].markets.map((m) => m.question)).toEqual(['P?', 'Old?'])
    expect(filterTopics(topics, { topic: 'all', hideThin: false, venue: 'all' })).toHaveLength(2)
    expect([onVenue(k, 'all'), onVenue(k, 'polymarket'), onVenue(old, 'polymarket')]).toEqual([true, false, true])
  })

  it('labels the money in each venue\'s own terms: dollars and liquidity on Polymarket, contracts and open interest on Kalshi', () => {
    expect(moneyLabels({ venue: 'polymarket', volume: 5_600_000 })).toMatchObject({ traded: '$5.6M', backingLabel: 'Backing it' })
    expect(moneyLabels({ venue: 'kalshi', volume: 4_100_000 })).toMatchObject({ traded: '4.1M contracts', backingLabel: 'Open interest' })
    expect(moneyLabels({ volume: 950 }).traded).toBe('$950')
    expect(fmtCount(4_095)).toBe('4K')
  })

  it('opens a Kalshi bet on kalshi.com and never looks it up on the Polymarket US site', () => {
    expect(browseUrl(k, { [k.url]: 'https://polymarket.us/event/x' })).toBe(k.url)
    expect(usLinkRequests([k, p]).map((r) => r.url)).toEqual([p.url])
  })

  it('ranks the most traded bet in dollars, so Kalshi contracts are not counted as a dollar each', () => {
    const cheap = bet({ venue: 'kalshi', question: 'Cheap?', volume: 3_000_000, probability: 0.1 })
    const dear = bet({ venue: 'polymarket', question: 'Dear?', volume: 2_000_000 })
    const best = (markets: OddsMarketLike[]) => summarizeOdds([{ id: 'x', title: 'X', markets }], '2026-12-18').mostTraded?.question
    expect(best([cheap, dear])).toBe('Dear?')
    expect(best([{ ...cheap, probability: 0.9 }, dear])).toBe('Cheap?')
  })

  it('grades each venue on its own', () => {
    const rows = [
      { probability: 0.9, won: true, venue: 'kalshi' as const },
      { probability: 0.8, won: false },
      { probability: 0.7, won: true, venue: 'polymarket' as const },
    ]
    const by = calibrateByVenue(rows)
    expect(by.kalshi.n).toBe(1)
    expect(by.polymarket.n).toBe(2)
    expect(by.kalshi.brier).toBeCloseTo(0.01)
  })
})