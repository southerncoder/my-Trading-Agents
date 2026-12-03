import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Bar } from '../domain/types.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { runNightly } from './nightly.js'

const b = (date: string, open: number, close: number): Bar => ({ date, open, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1, close })
const days = ['2026-11-20', '2026-11-23', '2026-11-24']
const BARS: Record<string, Bar[]> = {
  SPY: days.map((d, i) => b(d, 600 + i, 601 + i)),
  AAA: days.map((d, i) => b(d, 100 + i, 101 + i)),
  BBB: days.map((d, i) => b(d, 50 + i, 51 + i)),
  CCC: days.map((d, i) => b(d, 20 + i, 21 + i)),
  WWW: days.map((d, i) => b(d, 10 + i, 11 + i)),
}
const market: Market = {
  async bars(t, from, to) {
    return (BARS[t] ?? []).filter((x) => x.date >= from && x.date <= to)
  },
  async quotes() {
    return []
  },
  async profile(t) {
    return { name: t, sector: 'Tech' }
  },
}

describe('nightly job: random control portfolio', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  const ledgerPath = join(mkdtempSync(join(tmpdir(), 'random-')), 'none.jsonl')
  const deps = () => ({ pool: db.pool, market, ledgerPath, universe: () => ['AAA', 'BBB', 'CCC', 'WWW'], watchlist: () => ['WWW'], randomPerNight: 2, randomHoldDays: 1 })
  const run = (date: string) => runNightly(deps(), date)
  const pid = async () => (await db.pool.query<{ id: number }>(`SELECT id FROM portfolios WHERE kind = 'random'`)).rows[0]?.id
  const orders = async (created: string) =>
    (await db.pool.query(`SELECT ticker, intent, kind, amount, status, source, fill_price FROM orders WHERE portfolio_id = $1 AND created_on = $2 ORDER BY ticker`, [await pid(), created])).rows

  beforeAll(async () => {
    db = await testDb()
  })
  afterAll(async () => db.drop())

  it('first night: draws two stocks from the universe and watchlist, $2,000 each as market orders', async () => {
    expect((await run('2026-11-20')).status).toBe('ok')
    const rows = await orders('2026-11-20')
    expect(rows).toHaveLength(2)
    for (const r of rows) {
      expect(['AAA', 'BBB', 'CCC', 'WWW']).toContain(r.ticker)
      expect(r).toMatchObject({ intent: 'open', kind: 'market', amount: 2000, status: 'pending', source: 'random' })
    }
    expect((await db.pool.query(`SELECT rules FROM portfolios WHERE kind = 'random'`)).rows[0].rules).toMatchObject({ position_size: 2000, max_hold_days: 1 })
  })

  it('re-running the same night places no second set of orders', async () => {
    const before = await orders('2026-11-20')
    await run('2026-11-20')
    expect(await orders('2026-11-20')).toEqual(before)
  })

  it('next night: the orders fill at the open; the new draw skips stocks already held', async () => {
    const first = (await orders('2026-11-20')).map((r) => r.ticker)
    await run('2026-11-23')
    const held = (await db.pool.query(`SELECT ticker, quantity, avg_cost FROM positions WHERE portfolio_id = $1 AND status = 'open' ORDER BY ticker`, [await pid()])).rows
    expect(held.map((r) => r.ticker)).toEqual([...first].sort())
    for (const r of held) expect(r.quantity * r.avg_cost).toBeLessThanOrEqual(2000.01)
    const fresh = await orders('2026-11-23')
    // Four stocks in the pool (three universe + one watchlist), two held: the two left are drawn, never a held one.
    expect(fresh).toHaveLength(2)
    for (const r of fresh) expect(first).not.toContain(r.ticker)
  })

  it('after the hold period the positions are sold by the rule alone, with no alerts', async () => {
    await run('2026-11-24')
    const open = (await db.pool.query(`SELECT ticker FROM positions WHERE portfolio_id = $1 AND status = 'open'`, [await pid()])).rows
    const closed = (await db.pool.query(`SELECT ticker FROM positions WHERE portfolio_id = $1 AND status = 'closed' ORDER BY ticker`, [await pid()])).rows
    expect(closed.length).toBeGreaterThanOrEqual(2)
    expect(open.map((r) => r.ticker)).not.toEqual(expect.arrayContaining(closed.map((r) => r.ticker)))
    expect((await db.pool.query(`SELECT count(*)::int n FROM alerts WHERE portfolio_id = $1`, [await pid()])).rows[0].n).toBe(0)
  })

  it('without a universe there is no random portfolio', async () => {
    const other = await testDb()
    try {
      await runNightly({ pool: other.pool, market, ledgerPath }, '2026-11-20')
      expect((await other.pool.query(`SELECT count(*)::int n FROM portfolios WHERE kind = 'random'`)).rows[0].n).toBe(0)
    } finally {
      await other.drop()
    }
  })
})

describe('nightly job: the random control draws from the same pool as the system', () => {
  let db: Awaited<ReturnType<typeof testDb>>
  const ledgerPath = join(mkdtempSync(join(tmpdir(), 'random-pool-')), 'none.jsonl')
  beforeAll(async () => {
    db = await testDb()
  })
  afterAll(async () => db.drop())

  it('a watchlist stock can be drawn (the system analyses those stocks, so the control must be able to hold them)', async () => {
    const deps = { pool: db.pool, market, ledgerPath, universe: () => ['AAA'], watchlist: () => ['WWW'], randomPerNight: 5, randomHoldDays: 1 }
    expect((await runNightly(deps, '2026-11-20')).status).toBe('ok')
    const rows = (await db.pool.query<{ ticker: string }>("SELECT o.ticker FROM orders o JOIN portfolios p ON p.id = o.portfolio_id WHERE p.kind = 'random' ORDER BY o.ticker")).rows
    expect(rows.map((r) => r.ticker)).toEqual(['AAA', 'WWW'])
  })
})