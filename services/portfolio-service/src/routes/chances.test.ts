import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import { addTradingDays } from '../domain/calendar.js'
import type { Bar } from '../domain/types.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { serve } from '../test/http.js'
import { buildRouters } from './index.js'

const FIRST = '2026-01-02'
const days = Array.from({ length: 235 }, (_, i) => addTradingDays(FIRST, i))
const path = (growth: number, from = 0): Bar[] => days.slice(from).map((date, i) => {
  const close = 100 * growth ** i
  return { date, open: close, high: close, low: close, close, volume: 1000 }
})
let halved = false
const market: Market = {
  async bars(t, from, to) {
    if (t === 'BAD') throw new Error('boom')
    const all = t === 'SPY' ? path(1) : t === 'KO' ? path(1.001).map((b) => (halved ? { ...b, close: b.close / 2 } : b)) : t === 'NEW' ? path(1.001, 220) : path(0.999)
    return all.filter((b) => b.date >= from && b.date <= to)
  },
  async quotes() { return [] },
  async profile() { return { name: null, sector: null } },
}

describe('measured chances', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  let api: Awaited<ReturnType<typeof serve>>
  const old = days[215]
  const tonight = days[225]
  const dir = mkdtempSync(join(tmpdir(), 'chances-'))
  const ledgerPath = join(dir, 'decisions.jsonl')
  const call = (date: string, ticker: string, decision = 'BUY', action_now = 'enter_now') => JSON.stringify({ date, ticker, decision, action_now, label: 'x' })
  beforeAll(async () => {
    db = await testDb()
    api = await serve(createApp({ pool: db.pool, routers: buildRouters({ pool: db.pool, market, ledgerPath, watchlist: () => ['KO', 'PEP', 'BAD'] }) }))
    // KO was run twice on the old night: the later line counts.
    writeFileSync(ledgerPath, [call(old, 'KO', 'SELL', 'exit'), call(old, 'KO'), 'not json', call(tonight, 'KO'), call(tonight, 'PEP', 'HOLD', 'wait_for_trigger'), call(tonight, 'NEW')].join('\n'))
  })
  afterAll(async () => {
    await api.close()
    await db.drop()
    rmSync(dir, { recursive: true })
  })

  it('stores the price history, saves each chance once, and reports stocks it could not do', async () => {
    const r = await api.post('/jobs/chances', { date: tonight })
    expect(r.status).toBe(200)
    expect(r.data).toMatchObject({ saved: 3, noHistory: ['NEW'], prices: { stocks: 4, notes: ['BAD: boom'] } })
    expect((await db.pool.query(`SELECT count(*) AS n, max(volume) AS v FROM bars WHERE ticker = 'KO'`)).rows[0]).toEqual({ n: 226, v: 1000 })

    const got = (await api.get(`/chances?date=${tonight}`)).data as { ticker: string; chance: number; group: string; pastCalls: number; pastWins: number; live: boolean; early: boolean }[]
    expect(got.map((x) => x.ticker)).toEqual(['KO', 'PEP'])
    expect(got[0]).toMatchObject({ group: 'buy_now', pastCalls: 1, pastWins: 1, live: true, early: true })
    expect(got[1]).toMatchObject({ group: 'not_now', pastCalls: 0 })
    expect(got[0].chance).toBeGreaterThan(got[1].chance)
    expect(((await api.get(`/chances?date=${old}`)).data as { live: boolean }[])[0].live).toBe(false)

    const again = await api.post('/jobs/chances', { date: tonight })
    expect(again.data).toMatchObject({ saved: 0 })
  })

  it('takes over prices Yahoo rewrote after a split', async () => {
    halved = true
    await api.post('/jobs/chances', { date: tonight })
    expect((await db.pool.query(`SELECT close FROM bars WHERE ticker = 'KO' AND date = $1`, [FIRST])).rows[0].close).toBe(50)
  })

  it('grades live chances apart from filled-in ones', async () => {
    expect((await api.get('/chances/grade')).data).toMatchObject({ live: null, filledIn: { calls: 1, coinFlipScore: 0.25 } })
  })
})
