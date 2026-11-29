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

describe('Surprise me: races and lost runs', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  let api: Awaited<ReturnType<typeof serve>>
  beforeAll(async () => {
    db = await testDb()
    const deps: ServiceDeps = { pool: db.pool, market, ledgerPath: 'none', watchlist: () => [], universe: () => ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'] }
    api = await serve(createApp({ pool: db.pool, routers: buildRouters(deps) }))
  })
  afterAll(async () => {
    await api.close()
    await db.drop()
  })

  it('two clicks at the same moment queue exactly one random analysis, and both get that one back', async () => {
    const [a, b] = await Promise.all([api.post('/analysis-requests/random'), api.post('/analysis-requests/random')])
    expect([a.status, b.status].sort()).toEqual([200, 201])
    expect((a.data as { id: number }).id).toBe((b.data as { id: number }).id)
    const live = await db.pool.query(`SELECT count(*)::int AS n FROM analysis_requests WHERE reason = 'random_draw' AND status IN ('queued','running')`)
    expect(live.rows[0].n).toBe(1)
  })

  it('a run that has been going longer than 45 minutes is failed on the next claim, a recent one is left alone', async () => {
    await db.pool.query(`UPDATE analysis_requests SET status = 'failed', finished_at = now() WHERE status IN ('queued','running')`)
    await db.pool.query(
      `INSERT INTO analysis_requests (ticker, reason, status, started_at) VALUES ('OLD1','on_demand','running', now() - interval '46 minutes'), ('NEW1','on_demand','running', now() - interval '10 minutes')`,
    )
    expect((await api.post('/analysis-requests/claim')).data).toBeNull()
    const { rows } = await db.pool.query(`SELECT ticker, status, error FROM analysis_requests WHERE ticker IN ('OLD1','NEW1') ORDER BY ticker`)
    expect(rows).toEqual([
      { ticker: 'NEW1', status: 'running', error: null },
      { ticker: 'OLD1', status: 'failed', error: 'no result within 45 minutes' },
    ])
  })
})
