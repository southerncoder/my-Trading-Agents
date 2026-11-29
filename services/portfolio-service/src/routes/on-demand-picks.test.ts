import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { serve } from '../test/http.js'
import { buildRouters } from './index.js'
import type { ServiceDeps } from './deps.js'

const market: Market = {
  async bars() { return [] },
  async quotes() { return [] },
  async profile() { return { name: null, sector: null } },
}

describe('GET /picks/on-demand: stocks analysed on request that are not on the watchlist', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  let api: Awaited<ReturnType<typeof serve>>
  let universe: string[] = []
  beforeAll(async () => {
    db = await testDb()
    const deps: ServiceDeps = { pool: db.pool, market, ledgerPath: 'none', watchlist: () => ['KO'], universe: () => universe }
    api = await serve(createApp({ pool: db.pool, routers: buildRouters(deps) }))
  })
  afterAll(async () => {
    await api.close()
    await db.drop()
  })

  /** The same path the host worker takes: ask, claim, hand back the analysis. */
  async function analyse(ticker: string, date: string, decision: string, label: string, how: 'ask' | 'random' = 'ask') {
    if (how === 'random') await api.post('/analysis-requests/random')
    else await api.post('/analysis-requests', { ticker })
    const claimed = (await api.post('/analysis-requests/claim')).data as { id: number }
    const done = await api.post(`/analysis-requests/${claimed.id}/complete`, { analysis: { date, ticker, decision, label, price: 50, confidence: 0.55 } })
    expect(done.status).toBe(200)
  }

  it('is empty before anything has been analysed on request', async () => {
    expect(await api.get('/picks/on-demand')).toMatchObject({ status: 200, data: [] })
  })

  it('lists the latest analysis per stock, newest first, from both asked-for and Surprise me runs', async () => {
    await analyse('DG', '2026-11-26', 'BUY', 'Buy now')
    universe = ['ATO']
    await analyse('ATO', '2026-11-28', 'HOLD', 'Wait', 'random')
    await analyse('DG', '2026-11-29', 'HOLD', 'Wait')
    const r = await api.get('/picks/on-demand')
    expect(r.status).toBe(200)
    const rows = r.data as Record<string, unknown>[]
    expect(rows.map((x) => [x.ticker, x.run_date, x.source, x.label])).toEqual([
      ['DG', '2026-11-29', 'on_demand', 'Wait'],
      ['ATO', '2026-11-28', 'random_draw', 'Wait'],
    ])
    expect(rows[0]).toMatchObject({ id: expect.any(Number), decision: 'HOLD', confidence: 0.55, price: 50, tradeable: expect.any(Boolean), has_full_analysis: expect.any(Boolean) })
  })

  it('leaves out stocks that are already on the watchlist', async () => {
    await analyse('KO', '2026-11-29', 'BUY', 'Buy now')
    const tickers = ((await api.get('/picks/on-demand')).data as { ticker: string }[]).map((x) => x.ticker)
    expect(tickers).toEqual(['DG', 'ATO'])
  })
})
