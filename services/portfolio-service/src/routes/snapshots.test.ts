import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import type { Market } from '../market/yahoo.js'
import { testDb } from '../test/db.js'
import { serve } from '../test/http.js'
import { buildRouters } from './index.js'

const market: Market = { async bars() { return [] }, async quotes() { return [] }, async profile() { return { name: null, sector: null } } }

describe('input snapshots in Postgres', () => {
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

  it('saves what a stock page knew that night and reads it back whole, with when it was saved', async () => {
    const put = await api.put('/snapshots/2026-12-03/NKE', { savedAt: '2026-12-04T01:00:00.000Z', media: { articles: [{ title: 'Nike jumps' }] }, extras: { alerts: null } })
    expect(put.status).toBe(200)
    const got = await api.get('/snapshots/2026-12-03/NKE')
    expect(got.data).toEqual({ savedAt: '2026-12-04T01:00:00.000Z', media: { articles: [{ title: 'Nike jumps' }] }, extras: { alerts: null }, mediaAt: '2026-12-04T01:00:00.000Z', extrasAt: '2026-12-04T01:00:00.000Z' })
  })

  it('saving the same night and ticker again replaces what it sends and keeps what it does not, each part with its own time', async () => {
    await api.put('/snapshots/2026-12-03/NKE', { savedAt: '2026-12-04T02:00:00.000Z', media: { articles: [] } })
    const got = (await api.get('/snapshots/2026-12-03/NKE')).data as { savedAt: string; media: unknown; extras?: unknown; mediaAt: string; extrasAt: string }
    expect(got.savedAt).toBe('2026-12-04T02:00:00.000Z')
    expect(got.media).toEqual({ articles: [] })
    expect(got.mediaAt).toBe('2026-12-04T02:00:00.000Z')
    expect(got.extras).toEqual({ alerts: null }) // a retry that only got the media must not delete the extras saved earlier
    expect(got.extrasAt).toBe('2026-12-04T01:00:00.000Z')
    expect((await db.pool.query('SELECT count(*)::int AS n FROM input_snapshots')).rows[0].n).toBe(1)
  })

  it('a copy saved before parts had their own times reports the save time for each part it holds', async () => {
    await db.pool.query(`INSERT INTO input_snapshots (night, ticker, saved_at, media) VALUES ('2026-12-02', 'OLD', '2026-12-03T01:00:00Z', '{"articles":[]}')`)
    const got = (await api.get('/snapshots/2026-12-02/OLD')).data as Record<string, unknown>
    expect(got.mediaAt).toBe('2026-12-03T01:00:00.000Z')
    expect(got).not.toHaveProperty('extrasAt')
  })

  it('defaults savedAt to now, and says plainly when a night has nothing saved', async () => {
    await api.put('/snapshots/2026-12-03/KO', { media: { articles: [] } })
    const got = (await api.get('/snapshots/2026-12-03/KO')).data as { savedAt: string }
    expect(Number.isNaN(Date.parse(got.savedAt))).toBe(false)
    const none = await api.get('/snapshots/2026-01-01/KO')
    expect(none.status).toBe(404)
    expect(none.error).toMatch(/no snapshot/i)
  })

  it('refuses a ticker or night it cannot read, and a body that holds neither part', async () => {
    expect((await api.put('/snapshots/2026-12-03/..x', { media: {} })).status).toBe(400)
    expect((await api.put('/snapshots/yesterday/NKE', { media: {} })).status).toBe(400)
    expect((await api.put('/snapshots/2026-12-03/NKE', {})).status).toBe(400)
  })

  it('keeps the night when a text was cut in the middle of an emoji, showing the broken half as U+FFFD', async () => {
    // "\ud83d" alone is half of an emoji: Postgres rejects it in jsonb, which used to fail the whole save
    const cut = `Strong advance from the November low. ${'\ud83d'}…`
    const put = await api.put('/snapshots/2026-12-03/CUT', { savedAt: '2026-12-04T01:00:00.000Z', media: { traders: { posts: [{ id: 1, body: cut }] } }, extras: { note: `lone low half ${'\udcc8'} too` } })
    expect(put.status).toBe(200)
    const got = (await api.get('/snapshots/2026-12-03/CUT')).data as { media: { traders: { posts: { body: string }[] } }; extras: { note: string } }
    expect(got.media.traders.posts[0]!.body).toBe('Strong advance from the November low. �…')
    expect(got.extras.note).toBe('lone low half � too')
    // a whole emoji is untouched
    await api.put('/snapshots/2026-12-03/WHOLE', { media: { body: 'up \u{1F4C8} today' } })
    expect(((await api.get('/snapshots/2026-12-03/WHOLE')).data as { media: { body: string } }).media.body).toBe('up \u{1F4C8} today')
  })
})