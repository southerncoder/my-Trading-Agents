import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { serve } from '../test/http.js'
import { buildRouters } from './index.js'

const market: Market = { async bars() { return [] }, async quotes() { return [] }, async profile() { return { name: null, sector: null } } }

const m = (question: string, probability: number, extra: Record<string, unknown> = {}) => ({
  question, leading: 'Yes', probability, change1d: 0.01, change1w: null, volume: 1000, volume24h: null, liquidity: 500,
  ends: '2026-12-09', url: 'https://polymarket.com/event/fed', thin: true,
  eventTitle: 'Fed decision', eventVolume: 105502037, openInterest: 16981809, contested: 0.82, exclusive: true,
  label: '25 bps hike', change1m: -0.02, spread: 0.001, source: 'federalreserve.gov', ...extra,
})
const night = (fetchedAt: string, p: number) => ({
  fetchedAt,
  topics: [
    { id: 'fed', title: 'Interest rates', blurb: 'Fed.', markets: [m('Will the Fed hike?', p), m('Will the Fed hold?', 1 - p)] },
    { id: 'oil', title: 'Oil', blurb: 'Energy.', markets: [], error: 'boom' },
  ],
})

describe('odds in Postgres', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  let api: Awaited<ReturnType<typeof serve>>
  beforeAll(async () => {
    db = await testDb()
    api = await serve(createApp({ pool: db.pool, routers: buildRouters({ pool: db.pool, market, ledgerPath: 'none' }) }))
  })
  afterAll(async () => {
    await api.close()
    await db.drop()
  })

  it('stores a night and returns it in the shape the Odds page reads, empty topics and errors included', async () => {
    const r = await api.post('/odds/snapshot', { night: '2026-12-03', ...night('2026-12-04T01:00:00.000Z', 0.9) })
    expect(r.status).toBe(200)
    const got = (await api.get('/odds?date=2026-12-03')).data as { fetchedAt: string; snapshotAt: string; topics: { id: string; markets: { question: string; probability: number; thin: boolean; ends: string | null }[]; error?: string }[] }
    expect(got.fetchedAt).toBe('2026-12-04T01:00:00.000Z')
    expect(got.snapshotAt).toBe('2026-12-04T01:00:00.000Z')
    expect(got.topics.map((t) => t.id)).toEqual(['fed', 'oil'])
    expect(got.topics[0].markets.map((x) => x.question)).toEqual(['Will the Fed hike?', 'Will the Fed hold?'])
    expect(got.topics[0].markets[0]).toMatchObject({ probability: 0.9, thin: true, ends: '2026-12-09' })
    expect(got.topics[0].markets[0]).toMatchObject({
      eventTitle: 'Fed decision', eventVolume: 105502037, openInterest: 16981809, contested: 0.82, exclusive: true,
      label: '25 bps hike', change1m: -0.02, spread: 0.001, source: 'federalreserve.gov',
    })
    expect(got.topics[1]).toMatchObject({ markets: [], error: 'boom' })
  })

  it('saving the same night again replaces it instead of piling up rows', async () => {
    await api.post('/odds/snapshot', { night: '2026-12-03', ...night('2026-12-04T02:00:00.000Z', 0.8) })
    const got = (await api.get('/odds?date=2026-12-03')).data as { fetchedAt: string; topics: { markets: { probability: number }[] }[] }
    expect(got.fetchedAt).toBe('2026-12-04T02:00:00.000Z')
    expect(got.topics[0].markets).toHaveLength(2)
    expect(got.topics[0].markets[0].probability).toBe(0.8)
    expect((await db.pool.query('SELECT count(*)::int AS n FROM odds_markets')).rows[0].n).toBe(2)
  })

  it('gives one market\'s probability night by night, oldest first', async () => {
    await api.post('/odds/snapshot', { night: '2026-12-04', ...night('2026-12-05T01:00:00.000Z', 0.7) })
    const q = encodeURIComponent('Will the Fed hike?')
    const r = await api.get(`/odds/history?url=${encodeURIComponent('https://polymarket.com/event/fed')}&question=${q}`)
    expect(r.data).toEqual([{ night: '2026-12-03', probability: 0.8 }, { night: '2026-12-04', probability: 0.7 }])
  })

  it('gives every market\'s recent probabilities in one call, for the trend lines', async () => {
    const r = await api.get('/odds/trends?days=30')
    const rows = (r.data as { url: string; question: string; points: { night: string; probability: number }[] }[]).sort((a, b) => a.question.localeCompare(b.question))
    expect(rows.map((x) => x.question)).toEqual(['Will the Fed hike?', 'Will the Fed hold?'])
    expect(rows[0]).toEqual({ url: 'https://polymarket.com/event/fed', question: 'Will the Fed hike?', points: [{ night: '2026-12-03', probability: 0.8 }, { night: '2026-12-04', probability: 0.7 }] })
    const oneDay = (await api.get('/odds/trends?days=1')).data as { points: unknown[] }[]
    expect(oneDay.every((x) => x.points.length === 1)).toBe(true)
    expect((await api.get('/odds/trends?days=0')).status).toBe(400)
  })

  it('still takes a night saved before these fields existed, and returns them empty', async () => {
    const plain = { question: 'Old?', leading: 'Yes', probability: 0.5, change1d: null, change1w: null, volume: 1, volume24h: null, liquidity: 1, ends: null, url: 'https://polymarket.com/event/old', thin: true }
    const r = await api.post('/odds/snapshot', { night: '2026-12-02', fetchedAt: '2026-12-03T01:00:00.000Z', topics: [{ id: 'old', title: 'Old', blurb: '', markets: [plain] }] })
    expect(r.status).toBe(200)
    const got = (await api.get('/odds?date=2026-12-02')).data as { topics: { markets: Record<string, unknown>[] }[] }
    expect(got.topics[0].markets[0]).toMatchObject({ eventTitle: null, exclusive: false, label: null, change1m: null, spread: null, source: null })
    await db.pool.query("DELETE FROM odds_nights WHERE night = '2026-12-02'")
  })

  it('saves bets that name a company with the night and returns them by ticker, newest night by default', async () => {
    const co = { question: 'Will NVDA close above $200?', leading: 'Yes', probability: 0.4, change1d: null, change1w: 0.03, volume: 50000, volume24h: null, liquidity: 9000, ends: '2026-12-31', url: 'https://polymarket.com/event/nvda', thin: false }
    const r = await api.post('/odds/snapshot', { night: '2026-12-10', ...night('2026-12-11T01:00:00.000Z', 0.7), companies: [{ ticker: 'NVDA', markets: [co] }, { ticker: 'AAPL', markets: [] }] })
    expect(r.status).toBe(200)
    const got = (await api.get('/odds/companies')).data as { night: string; companies: { ticker: string; markets: { question: string; probability: number }[] }[] }
    expect(got.night).toBe('2026-12-10')
    expect(got.companies).toHaveLength(1)
    expect(got.companies[0]).toMatchObject({ ticker: 'NVDA' })
    expect(got.companies[0].markets[0]).toMatchObject({ question: 'Will NVDA close above $200?', probability: 0.4 })
    // company rows must not leak into the macro topics of that night
    const macro = (await api.get('/odds?date=2026-12-10')).data as { topics: { id: string }[] }
    expect(macro.topics.map((t) => t.id)).toEqual(['fed', 'oil'])
    await db.pool.query("DELETE FROM odds_nights WHERE night = '2026-12-10'")
  })

  it('answers 404 for company bets on a night that is not saved', async () => {
    expect((await api.get('/odds/companies?date=2099-01-01')).status).toBe(404)
  })

  it('lists the nights it has, newest first, and says so plainly when a night is missing', async () => {
    expect((await api.get('/odds/nights')).data).toEqual(['2026-12-04', '2026-12-03'])
    const r = await api.get('/odds?date=2026-01-01')
    expect(r.status).toBe(404)
    expect(r.error).toMatch(/no odds/i)
  })

  it('refuses a night or a body it cannot read', async () => {
    expect((await api.post('/odds/snapshot', { night: 'yesterday', ...night('2026-12-04T01:00:00.000Z', 0.5) })).status).toBe(400)
    expect((await api.post('/odds/snapshot', { night: '2026-12-03', topics: 'nope' })).status).toBe(400)
  })
})