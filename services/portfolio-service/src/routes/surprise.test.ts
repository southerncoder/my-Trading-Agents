import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { serve } from '../test/http.js'
import { buildRouters } from './index.js'
import type { ServiceDeps } from './deps.js'

const market: Market = {
  async bars() {
    return []
  },
  async quotes() {
    return []
  },
  async profile() {
    return { name: null, sector: null }
  },
}

describe('Surprise me: an analysis of a randomly drawn stock', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  let api: Awaited<ReturnType<typeof serve>>
  let universe: string[] = ['AAA', 'BBB', 'CCC']
  beforeAll(async () => {
    db = await testDb()
    const deps: ServiceDeps = { pool: db.pool, market, ledgerPath: 'none', watchlist: () => ['AAA', 'CCC'], universe: () => universe }
    api = await serve(createApp({ pool: db.pool, routers: buildRouters(deps) }))
  })
  afterAll(async () => {
    await api.close()
    await db.drop()
  })

  it('queues an analysis of a stock from the list that is not on the watchlist', async () => {
    const r = await api.post('/analysis-requests/random')
    expect(r.status).toBe(201)
    expect(r.data).toMatchObject({ ticker: 'BBB', reason: 'random_draw', status: 'queued' })
  })

  it('asking again while it is queued returns the same request instead of spending another analysis', async () => {
    const first = (await api.get('/analysis-requests')).data as { id: number }[]
    const r = await api.post('/analysis-requests/random')
    expect(r.status).toBe(200)
    expect((r.data as { id: number }).id).toBe(first[0].id)
  })

  it('the finished analysis is stored as a random draw, not as a system pick or something you asked for', async () => {
    const claimed = (await api.post('/analysis-requests/claim')).data as { id: number }
    const done = await api.post(`/analysis-requests/${claimed.id}/complete`, { analysis: { date: '2026-11-27', ticker: 'BBB', decision: 'HOLD', label: 'Wait', price: 10 } })
    expect(done.status).toBe(200)
    expect((done.data as { candidate: { source: string } }).candidate.source).toBe('random_draw')
  })

  it('says so plainly when there is no stock list or nothing left to draw', async () => {
    universe = []
    expect(await api.post('/analysis-requests/random')).toMatchObject({ status: 409 })
    universe = ['AAA', 'CCC']
    expect(await api.post('/analysis-requests/random')).toMatchObject({ status: 409 })
  })
})
