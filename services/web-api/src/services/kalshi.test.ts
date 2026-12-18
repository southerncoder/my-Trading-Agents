import { describe, expect, it } from 'vitest'
import { companySeries, isKalshiId, isKalshiToken, kalshiUrl, loadKalshiCompany, loadKalshiSeries, loadKalshiTopic, pickEvents, readEvent, shared, splitToken, throttled, yesProbability } from './kalshi.js'
import { loadOdds, mergeVenues, TOPICS, type OddsMarket } from './odds.js'

const NOW = new Date('2026-12-18T12:00:00Z')

const mk = (o: Record<string, unknown> = {}) => ({
  ticker: 'KXFEDDECISION-27JAN-H25', event_ticker: 'KXFEDDECISION-27JAN', status: 'active',
  title: 'Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?', yes_sub_title: 'Hike 25bps',
  last_price_dollars: '0.8100', previous_price_dollars: '0.8300', yes_bid_dollars: '0.8100', yes_ask_dollars: '0.8200',
  volume_fp: '2000000.00', volume_24h_fp: '30391.92', open_interest_fp: '1200000.00', close_time: '2027-01-27T18:59:00Z',
  ...o,
})
const ev = (o: Record<string, unknown> = {}, markets: unknown[] = [mk()]) => ({
  event_ticker: 'KXFEDDECISION-27JAN', series_ticker: 'KXFEDDECISION', title: 'Fed decision in Jan 2027?', mutually_exclusive: true,
  settlement_sources: [{ name: 'Federal Reserve', url: 'https://www.federalreserve.gov/' }], markets, ...o,
})

describe('yesProbability', () => {
  it('takes the middle of a tight bid and ask', () => {
    expect(yesProbability(mk())).toBeCloseTo(0.815)
  })
  it('falls back to the last trade when the gap is wide or there is no ask', () => {
    expect(yesProbability(mk({ yes_bid_dollars: '0.10', yes_ask_dollars: '0.40', last_price_dollars: '0.30' }))).toBe(0.3)
    expect(yesProbability(mk({ yes_ask_dollars: '0.0000', last_price_dollars: '0.05' }))).toBe(0.05)
  })
  it('gives nothing when no figure is readable', () => {
    expect(yesProbability(mk({ yes_bid_dollars: null, yes_ask_dollars: null, last_price_dollars: 'x' }))).toBeNull()
  })
})

describe('a market nobody has traded', () => {
  it('has no price without quotes, instead of a 0% one', () => {
    const untraded = { yes_bid_dollars: '0.0000', yes_ask_dollars: '0.0000', last_price_dollars: '0.0000', volume_fp: '0.00' }
    expect(yesProbability(mk(untraded))).toBeNull()
    expect(yesProbability(mk({ ...untraded, yes_bid_dollars: '0.01', yes_ask_dollars: '0.99' }))).toBeNull()
    expect(readEvent(ev({}, [mk(untraded)]))).toEqual([])
  })
})

describe('shared', () => {
  it('gives callers that arrive together one load, keeps it, and loads again once it is old', async () => {
    let n = 0, t = 0
    const get = shared(async () => ++n, 100, () => t)
    expect(await Promise.all([get(), get(), get()])).toEqual([1, 1, 1])
    t = 100
    expect(await get()).toBe(1)
    t = 101
    expect(await get()).toBe(2)
  })
  it('does not keep a failure', async () => {
    let n = 0
    const get = shared(async () => { if (++n === 1) throw new Error('down'); return n }, 100, () => 0)
    await expect(get()).rejects.toThrow('down')
    expect(await get()).toBe(2)
  })
})

describe('readEvent', () => {
  it('maps a Kalshi market into the shared odds shape, venue kalshi, side Yes', () => {
    const [m] = readEvent(ev())
    expect(m).toMatchObject({
      venue: 'kalshi', question: 'Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?', leading: 'Yes',
      label: 'Hike 25bps', volume: 2_000_000, volume24h: 30391.92, liquidity: 1_200_000, thin: false, ends: '2027-01-27',
      url: 'https://kalshi.com/markets/kxfeddecision#kxfeddecision-27jan', eventTitle: 'Fed decision in Jan 2027?', exclusive: true,
      source: 'federalreserve.gov', id: 'kalshi:KXFEDDECISION-27JAN-H25', token: 'kalshi:KXFEDDECISION:KXFEDDECISION-27JAN-H25',
      change1w: null, change1m: null, contested: null, eventVolume: 2_000_000, openInterest: 1_200_000,
    })
    expect(m.probability).toBeCloseTo(0.815)
    expect(m.change1d).toBeCloseTo(-0.02)
    expect(m.spread).toBeCloseTo(0.01)
  })

  it('flags a market with little money at stake as thin', () => {
    expect(readEvent(ev({}, [mk({ open_interest_fp: '3396.00' })]))[0].thin).toBe(true)
  })

  it('keeps the likeliest few outcomes of an event whose outcomes exclude each other', () => {
    const ps = [0.01, 0.16, 0.82, 0.02, 0.005]
    const got = readEvent(ev({}, ps.map((p, i) => mk({ ticker: `T-${i}`, title: `Q${i}`, yes_bid_dollars: String(p), yes_ask_dollars: String(p) }))))
    expect(got.map((m) => m.question)).toEqual(['Q2', 'Q1', 'Q3'])
  })

  it('keeps the thresholds nearest a coin flip from a ladder, in the ladder\'s order', () => {
    const ps = [0.95, 0.8, 0.6, 0.45, 0.2, 0.05]
    const got = readEvent(ev({ mutually_exclusive: false }, ps.map((p, i) => mk({ ticker: `T-${i}`, title: `Above ${i}`, yes_bid_dollars: String(p), yes_ask_dollars: String(p) }))))
    expect(got.map((m) => m.question)).toEqual(['Above 2', 'Above 3', 'Above 4'])
  })

  it('skips closed markets and unreadable prices', () => {
    const got = readEvent(ev({}, [mk({ ticker: 'A', status: 'closed' }), mk({ ticker: 'B', yes_bid_dollars: null, yes_ask_dollars: null, last_price_dollars: null }), mk({ ticker: 'C' })]))
    expect(got.map((m) => m.id)).toEqual(['kalshi:C'])
  })

  it('adds the outcome to the question when the event gives every market the same title, so each bet stays distinct', () => {
    const q = 'What will Apple say during their next earnings call?'
    const got = readEvent(ev({ mutually_exclusive: false }, [
      mk({ ticker: 'A', title: q, yes_sub_title: 'iPhone', yes_bid_dollars: '0.5', yes_ask_dollars: '0.5' }),
      mk({ ticker: 'B', title: q, yes_sub_title: 'Tariff', yes_bid_dollars: '0.4', yes_ask_dollars: '0.4' }),
    ]))
    expect(got.map((m) => m.question)).toEqual([`${q} (iPhone)`, `${q} (Tariff)`])
    expect(readEvent(ev())[0].question).toBe('Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?')
  })

  it('tells same-titled markets apart by their code when there is no label, or the labels repeat too', () => {
    const got = readEvent(ev({ mutually_exclusive: false }, [
      mk({ ticker: 'E-A', title: 'Will X happen?', yes_sub_title: '' }), mk({ ticker: 'E-B', title: 'Will X happen?', yes_sub_title: '' }),
      mk({ ticker: 'E-C', title: 'Will Y happen?', yes_sub_title: 'Yes' }),
    ]))
    expect(got.map((m) => m.question)).toEqual(['Will X happen? (A)', 'Will X happen? (B)', 'Will Y happen?'])
  })

  it('returns nothing for something that is not an event', () => {
    expect(readEvent(null)).toEqual([])
    expect(readEvent({ markets: 'no' })).toEqual([])
  })
})

describe('pickEvents', () => {
  const at = (ticker: string, close: string, status = 'active') => ev({ event_ticker: ticker }, [mk({ close_time: close, status })])
  it('takes the open events that close soonest, but not within two days', () => {
    const data = { events: [at('MAR', '2027-03-17T18:00:00Z'), at('TOMORROW', '2026-12-19T18:00:00Z'), at('JAN', '2027-01-27T18:00:00Z'), at('APR', '2027-04-28T18:00:00Z')] }
    expect(pickEvents(data, NOW).map((e) => (e as { event_ticker: string }).event_ticker)).toEqual(['JAN', 'MAR'])
  })
  it('ignores markets that closed early inside an open event', () => {
    expect(pickEvents({ events: [at('DONE', '2027-01-01T00:00:00Z', 'closed')] }, NOW)).toEqual([])
  })
  it('returns nothing for an answer with no events', () => {
    expect(pickEvents({}, NOW)).toEqual([])
  })
})

describe('loadKalshiTopic', () => {
  it('reads each series and caps the topic', async () => {
    const seen: string[] = []
    const fetchText = async (url: string) => {
      seen.push(url)
      return JSON.stringify({ events: [ev()] })
    }
    const got = await loadKalshiTopic({ fetchText, base: 'https://k.test', now: NOW }, ['KXFEDDECISION', 'KXFED'], 1)
    expect(got).toHaveLength(1)
    expect(seen).toEqual([
      'https://k.test/events?series_ticker=KXFEDDECISION&status=open&with_nested_markets=true&limit=50',
      'https://k.test/events?series_ticker=KXFED&status=open&with_nested_markets=true&limit=50',
    ])
  })
  it('fails when a series fails, so the topic can say Kalshi was down', async () => {
    await expect(loadKalshiTopic({ fetchText: async () => { throw new Error('answered 503') }, now: NOW }, ['X'])).rejects.toThrow('503')
  })
})

describe('ids and tokens', () => {
  it('recognises the kalshi: forms and splits a token into series and market', () => {
    expect(isKalshiId('kalshi:KXFED-27JAN-T3.75')).toBe(true)
    expect(isKalshiId('123')).toBe(false)
    expect(isKalshiToken('kalshi:KXFED:KXFED-27JAN-T3.75')).toBe(true)
    expect(isKalshiToken('kalshi:kxfed:x')).toBe(false)
    expect(isKalshiToken('kalshi:A:B/../C')).toBe(false)
    expect(splitToken('kalshi:KXFED:KXFED-27JAN-T3.75')).toEqual({ series: 'KXFED', ticker: 'KXFED-27JAN-T3.75' })
    expect(splitToken('123')).toBeNull()
  })
  it('gives each event its own address on the series page', () => {
    expect(kalshiUrl('KXCPI', 'KXCPI-26DEC')).toBe('https://kalshi.com/markets/kxcpi#kxcpi-26dec')
  })
})

describe('company series', () => {
  const all = [
    { ticker: 'KXNVDAREV', title: 'Nvidia total revenue', frequency: 'quarterly' },
    { ticker: 'KXNVDAEPS', title: 'NVIDIA GAAP diluted EPS', frequency: 'quarterly' },
    { ticker: 'KXEARNINGSMENTIONNVDA', title: 'What will NVIDIA say', frequency: 'custom' },
    { ticker: 'KXNVDA', title: 'NVIDIA quarterly KPI', frequency: 'quarterly' },
    { ticker: 'KXNVDAWORD', title: 'nvidia lower case mention', frequency: 'custom' },
    { ticker: 'KXGS', title: 'Gas stations', frequency: 'monthly' },
    { ticker: 'KXGSEPS', title: 'Goldman Sachs GAAP diluted EPS', frequency: 'quarterly' },
  ]
  it('finds the families by exact name, most useful first, then the KPI series when it names the company', () => {
    expect(companySeries(all, 'NVDA', 'NVIDIA Corporation')).toEqual(['KXNVDAEPS', 'KXNVDAREV', 'KXEARNINGSMENTIONNVDA', 'KXNVDA'])
  })
  it('does not take a KX<ticker> series about something else', () => {
    expect(companySeries(all, 'GS', 'The Goldman Sachs Group, Inc.')).toEqual(['KXGSEPS'])
  })
  it('finds nothing for a ticker with no series', () => {
    expect(companySeries(all, 'KO', 'The Coca-Cola Company')).toEqual([])
  })
  it('reads the series list from both categories, once per ticker', async () => {
    const fetchText = async (url: string) => JSON.stringify({ series: url.includes('Companies') ? [all[0], all[1]] : [all[1], { ticker: 7 }] })
    expect((await loadKalshiSeries({ fetchText })).map((s) => s.ticker)).toEqual(['KXNVDAREV', 'KXNVDAEPS'])
  })
  it('loads the open bets of the company series; one series failing costs only that series', async () => {
    const fetchText = async (url: string) => {
      if (url.includes('KXNVDAEPS')) throw new Error('answered 500')
      return JSON.stringify({ events: [ev({ series_ticker: 'KXNVDAREV', event_ticker: 'KXNVDAREV-27Q4', mutually_exclusive: false }, [mk({ ticker: 'KXNVDAREV-27Q4-T126.5', title: 'Will Nvidia revenue be above $126.5 billion?' })])] })
    }
    const got = await loadKalshiCompany({ fetchText, now: NOW }, all, 'NVDA', 'NVIDIA Corporation')
    expect(got.failed).toEqual(['KXNVDAEPS'])
    expect(got.markets.map((m) => m.id)).toEqual(['kalshi:KXNVDAREV-27Q4-T126.5', 'kalshi:KXNVDAREV-27Q4-T126.5', 'kalshi:KXNVDAREV-27Q4-T126.5'])
    expect(got.markets.every((m) => m.venue === 'kalshi')).toBe(true)
  })
})

describe('throttled', () => {
  it('sends one request at a time and retries a refusal (429) after waiting', async () => {
    const waits: number[] = []
    let calls = 0
    let inFlight = 0, most = 0
    const fetchText = async (url: string) => {
      calls++
      inFlight++
      most = Math.max(most, inFlight)
      await Promise.resolve()
      inFlight--
      if (url === 'a' && calls === 1) throw new Error('a answered 429')
      return url
    }
    const f = throttled(fetchText, { gapMs: 0, retryMs: [5, 10], sleep: async (ms) => { waits.push(ms) } })
    expect(await Promise.all([f('a'), f('b'), f('c')])).toEqual(['a', 'b', 'c'])
    expect(most).toBe(1)
    expect(waits).toContain(5)
  })
  it('gives up after the retries and does not retry other errors', async () => {
    let n = 0
    const f = throttled(async () => { n++; throw new Error('x answered 429') }, { gapMs: 0, retryMs: [1], sleep: async () => {} })
    await expect(f('x')).rejects.toThrow('429')
    expect(n).toBe(2)
    let m = 0
    const g = throttled(async () => { m++; throw new Error('x answered 500') }, { gapMs: 0, sleep: async () => {} })
    await expect(g('x')).rejects.toThrow('500')
    expect(m).toBe(1)
  })
  it('reads the status, not a 429 that is part of the address', async () => {
    let n = 0
    const f = throttled(async () => { n++; throw new Error('https://k.test/markets/KX-429 answered 404') }, { gapMs: 0, sleep: async () => {} })
    await expect(f('x')).rejects.toThrow('404')
    expect(n).toBe(1)
  })
  it('keeps going after a failed request', async () => {
    const f = throttled(async (u) => { if (u === 'bad') throw new Error('answered 500'); return u }, { gapMs: 0, sleep: async () => {} })
    await expect(f('bad')).rejects.toThrow()
    expect(await f('good')).toBe('good')
  })
})

describe('both venues in loadOdds', () => {
  const poly = JSON.stringify({ events: [{ title: 'Fed', slug: 'fed', volume: 1, markets: [{ question: 'Hike?', outcomes: '["Yes","No"]', outcomePrices: '["0.8","0.2"]', volume: '100000', liquidity: '50000' }] }] })
  it('adds Kalshi bets after Polymarket\'s, and a Kalshi-only topic reads only Kalshi', async () => {
    // Each series answers with its own event, so the bets do not repeat across topics.
    const bySeries = async (url: string) => {
      const s = /series_ticker=([A-Z0-9]+)/.exec(url)?.[1] ?? 'X'
      return JSON.stringify({ events: [ev({ series_ticker: s, event_ticker: `${s}-1` }, [mk({ ticker: `${s}-1-A`, title: `${s} question?` })])] })
    }
    const got = await loadOdds({ fetchText: async () => poly, kalshi: { fetchText: bySeries, now: NOW } })
    const fed = got.topics.find((t) => t.id === 'fed')
    expect(fed?.markets.map((m) => m.venue)).toEqual(['polymarket', 'kalshi', 'kalshi'])
    expect(got.topics.find((t) => t.id === 'jobs')?.markets.every((m) => m.venue === 'kalshi')).toBe(true)
    expect(got.topics.find((t) => t.id === 'tariffs')?.markets.every((m) => m.venue === 'polymarket')).toBe(true)
  })
  it('keeps Polymarket\'s bets with a warning when Kalshi is down, and errors a Kalshi-only topic', async () => {
    const got = await loadOdds({ fetchText: async () => poly, kalshi: { fetchText: async () => { throw new Error('answered 429') } } })
    const fed = got.topics.find((t) => t.id === 'fed')
    expect(fed).toMatchObject({ markets: [expect.objectContaining({ venue: 'polymarket' })], warnings: [expect.stringMatching(/^kalshi: .*429/)] })
    expect(fed?.error).toBeUndefined()
    expect(got.topics.find((t) => t.id === 'yields')).toMatchObject({ markets: [], error: expect.stringMatching(/^kalshi: /) })
  })
  it('reads only Polymarket when no Kalshi access is given', async () => {
    const got = await loadOdds({ fetchText: async () => poly })
    expect(got.topics.flatMap((t) => t.markets).every((m) => m.venue === 'polymarket')).toBe(true)
    expect(got.topics).toHaveLength(TOPICS.length)
  })
})

describe('mergeVenues', () => {
  const m = (venue: 'polymarket' | 'kalshi', i: number) => ({ venue, question: `${venue}${i}` }) as OddsMarket
  it('keeps both lists whole when they fit', () => {
    expect(mergeVenues([m('polymarket', 1)], [m('kalshi', 1)]).map((x) => x.question)).toEqual(['polymarket1', 'kalshi1'])
  })
  it('takes turns when they do not, so neither crowds the other out', () => {
    const p = [1, 2, 3, 4, 5, 6].map((i) => m('polymarket', i)), k = [1, 2, 3].map((i) => m('kalshi', i))
    expect(mergeVenues(p, k, 5).map((x) => x.question)).toEqual(['polymarket1', 'kalshi1', 'polymarket2', 'kalshi2', 'polymarket3'])
  })
})
