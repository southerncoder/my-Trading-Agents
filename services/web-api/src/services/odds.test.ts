import { describe, expect, it } from 'vitest'
import { companyMarkets, earningsMarkets, loadCompanyOdds, loadOdds, pickMarkets, searchName, TOPICS } from './odds.js'

const market = (o: Record<string, unknown> = {}) => ({
  question: 'Will the Fed cut rates in December?',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.935", "0.065"]',
  oneDayPriceChange: -0.02,
  oneWeekPriceChange: 0.1,
  volume: '18403484.6',
  volume24hr: 1946767,
  liquidity: '722510.6',
  endDate: '2026-12-09T23:59:00Z',
  ...o,
})
const event = (o: Record<string, unknown> = {}, markets = [market()]) => ({ title: 'Fed decision in December?', slug: 'fed-decision-in-december', volume: 18403484, markets, ...o })

describe('doubled questions', () => {
  it('collapses a question Polymarket sent twice in a row', () => {
    const q = "Will Morgan Stanley lead OpenAI's IPO?"
    const got = pickMarkets({ events: [event({}, [market({ question: q + q }), market({ question: q + ' ' + q, groupItemTitle: 'x' })])] })
    expect(got.map((m) => m.question)).toEqual([q, q])
  })
  it('leaves an ordinary question alone', () => {
    expect(pickMarkets({ events: [event({}, [market({ question: 'Will it rain? Will it snow?' })])] })[0].question).toBe('Will it rain? Will it snow?')
  })
})

describe('pickMarkets', () => {
  it('reads the yes probability out of the JSON-in-a-string prices and links to the event', () => {
    const [m] = pickMarkets({ events: [event()] })
    expect(m).toMatchObject({
      question: 'Will the Fed cut rates in December?',
      leading: 'Yes',
      probability: 0.935,
      change1d: -0.02,
      change1w: 0.1,
      volume: 18403484.6,
      liquidity: 722510.6,
      ends: '2026-12-09',
      url: 'https://polymarket.com/event/fed-decision-in-december',
      thin: false,
    })
  })

  it('keeps the event it belongs to and the fuller picture: label, month change, spread, resolution source', () => {
    const e = event({ title: 'Fed Decision in December?', volume: 105502037.4, openInterest: 16981809.9, competitive: 0.82, negRisk: true }, [
      market({ groupItemTitle: '50+ bps decrease', oneMonthPriceChange: -0.002, spread: 0.001, resolutionSource: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' }),
    ])
    const [m] = pickMarkets({ events: [e] })
    expect(m).toMatchObject({
      eventTitle: 'Fed Decision in December?', eventVolume: 105502037.4, openInterest: 16981809.9, contested: 0.82, exclusive: true,
      label: '50+ bps decrease', change1m: -0.002, spread: 0.001, source: 'federalreserve.gov',
    })
  })

  it('leaves the extras empty rather than inventing them when the API does not send them', () => {
    const [m] = pickMarkets({ events: [event()] })
    expect(m).toMatchObject({ eventTitle: 'Fed decision in December?', exclusive: false, label: null, change1m: null, spread: null, source: null, openInterest: null, contested: null })
  })

  it('leads with the likelier side when the market is not yes/no', () => {
    const [m] = pickMarkets({ events: [event({}, [market({ question: 'Raptors vs. Rockets', outcomes: '["Raptors", "Rockets"]', outcomePrices: '["0.2", "0.8"]' })])] })
    expect(m).toMatchObject({ leading: 'Rockets', probability: 0.8 })
  })

  it('flags a thin market (little money behind it) instead of hiding it', () => {
    const [m] = pickMarkets({ events: [event({}, [market({ liquidity: '958', volume: '4125' })])] })
    expect(m?.thin).toBe(true)
  })

  it('skips closed markets, unreadable prices, and keeps the biggest events first, a few markets each', () => {
    const big = event({ title: 'Big', slug: 'big', volume: 9e6 }, [market({ question: 'a', volume: '5' }), market({ question: 'b', volume: '50' }), market({ question: 'c', volume: '500' }), market({ question: 'd', volume: '5000' })])
    const small = event({ title: 'Small', slug: 'small', volume: 10 }, [market({ question: 's' })])
    const closed = event({ slug: 'closed' }, [market({ question: 'x', closed: true })])
    const broken = event({ slug: 'broken' }, [market({ question: 'y', outcomePrices: 'nope' })])
    const out = pickMarkets({ events: [small, closed, broken, big] }, { perEvent: 2 })
    expect(out.map((m) => m.question)).toEqual(['d', 'c', 's'])
  })

  it('returns nothing for an answer with no events', () => {
    expect(pickMarkets({})).toEqual([])
    expect(pickMarkets(null)).toEqual([])
  })
})

describe('loadOdds', () => {
  it('searches each topic, and one failing topic does not take the others down', async () => {
    const seen: string[] = []
    const fetchText = async (url: string) => {
      seen.push(decodeURIComponent(url))
      if (url.includes('q=' + encodeURIComponent(TOPICS[1].query))) throw new Error('boom')
      return JSON.stringify({ events: [event()] })
    }
    const r = await loadOdds({ fetchText, base: 'https://g.test' }, new Date('2026-12-04T18:00:00Z'))
    expect(r.fetchedAt).toBe('2026-12-04T18:00:00.000Z')
    expect(r.topics).toHaveLength(TOPICS.length)
    expect(r.topics[0].markets.length).toBeGreaterThan(0)
    expect(r.topics[1]).toMatchObject({ markets: [], error: expect.stringMatching(/boom/) })
    expect(seen[0]).toContain('https://g.test/public-search?q=')
    expect(seen[0]).toContain('events_status=active')
  })
})
describe('company markets', () => {
  it('searches by the everyday name, not the legal one', () => {
    expect(searchName('Apple Inc.')).toBe('Apple')
    expect(searchName('The Coca-Cola Company')).toBe('Coca-Cola')
    expect(searchName('NVIDIA Corporation')).toBe('NVIDIA')
    expect(searchName('Alphabet Inc. Class A')).toBe('Alphabet')
  })

  it('keeps only markets that actually name the company, as a whole word', () => {
    const e = event({ title: 'Tech' }, [
      market({ question: 'Will Apple release a foldable iPhone in 2027?' }),
      market({ question: 'Will pineapple prices rise?' }),
      market({ question: 'Will the Fed cut rates?' }),
    ])
    expect(companyMarkets({ events: [e] }, 'Apple').map((m) => m.question)).toEqual(['Will Apple release a foldable iPhone in 2027?'])
  })

  it('ignores the company name used as an ordinary word (Snap vs a snap election)', () => {
    const e = event({ title: 'Politics' }, [
      market({ question: 'Sweden snap election called in 2026?' }),
      market({ question: 'Will Snap report revenue above $1.5B?' }),
    ])
    expect(companyMarkets({ events: [e] }, 'Snap Inc.').map((m) => m.question)).toEqual(['Will Snap report revenue above $1.5B?'])
  })

  it('still finds a name written in capitals or mixed case', () => {
    const e = event({ title: 'Tech' }, [market({ question: 'Will Nvidia resume China shipments?' }), market({ question: 'Will NVIDIA hit $200?' })])
    expect(companyMarkets({ events: [e] }, 'NVIDIA Corporation')).toHaveLength(2)
  })

  it('finds nothing for a company too short or common to match safely', () => {
    expect(companyMarkets({ events: [event()] }, 'A')).toEqual([])
  })
})
describe('ids for history, books and settlement', () => {
  it('keeps the market id and the token of the side it leads with', () => {
    const m = market({ id: '3215005', clobTokenIds: '["111", "222"]' })
    expect(pickMarkets({ events: [event({}, [m])] })[0]).toMatchObject({ id: '3215005', token: '111' })
    const multi = market({ id: '9', outcomes: '["A","B","C"]', outcomePrices: '["0.2","0.5","0.3"]', clobTokenIds: '["t1","t2","t3"]' })
    expect(pickMarkets({ events: [event({}, [multi])] })[0]).toMatchObject({ leading: 'B', token: 't2' })
  })
  it('leaves them empty when the API does not send them', () => {
    expect(pickMarkets({ events: [event()] })[0]).toMatchObject({ id: null, token: null })
  })
})

describe('tag topics', () => {
  it('has tag-based topics beyond the hand-picked searches', () => {
    expect(TOPICS.filter((t) => t.tag).map((t) => t.tag)).toEqual(expect.arrayContaining(['earnings', 'stocks', 'geopolitics', 'ai']))
  })
  it('reads a tag topic from the events list and does not repeat a bet an earlier topic already shows', async () => {
    const fed = event({ title: 'Fed', slug: 'fed' }, [market({ question: 'Hike?' })])
    const only = event({ title: 'Earn', slug: 'earn', volume: 5 }, [market({ question: 'Will GameStop (GME) beat quarterly earnings?' })])
    const calls: string[] = []
    const fetchText = async (url: string) => {
      calls.push(url)
      if (url.includes('/events?tag_slug=')) return JSON.stringify([only, { ...fed, volume: 1 }])
      return JSON.stringify({ events: [fed] })
    }
    const got = await loadOdds({ fetchText })
    expect(calls.some((c) => c.includes('tag_slug=earnings'))).toBe(true)
    const earn = got.topics.find((t) => t.id === 'earnings')
    expect(earn?.markets.map((m) => m.question)).toEqual(['Will GameStop (GME) beat quarterly earnings?'])
  })
})

describe('earnings bets', () => {
  it('keeps markets that name the ticker in brackets, and no others', () => {
    const e = event({ title: 'Earn', slug: 'earn' }, [
      market({ question: 'Will GameStop (GME) beat quarterly earnings?' }),
      market({ question: 'Will Gamestop shares rise?' }),
    ])
    expect(earningsMarkets({ events: [e] }, 'GME').map((m) => m.question)).toEqual(['Will GameStop (GME) beat quarterly earnings?'])
    expect(earningsMarkets({ events: [e] }, 'G')).toEqual([])
  })
  it('adds earnings bets to the company bets, once each', async () => {
    const e = event({ title: 'Earn', slug: 'earn' }, [market({ question: 'Will GameStop (GME) beat quarterly earnings?' })])
    const fetchText = async () => JSON.stringify({ events: [e] })
    const got = await loadCompanyOdds({ fetchText }, 'GameStop Corp.', 'GME')
    expect(got.filter((m) => m.question.includes('beat quarterly earnings'))).toHaveLength(1)
  })
})
