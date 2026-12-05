import { describe, expect, it } from 'vitest'
import { httpSnapshotStore, partFor, type Snapshot, type SnapshotStore } from './snapshots.js'

function memoryStore(rows: Record<string, Snapshot> = {}): SnapshotStore {
  return {
    async read(date, ticker) {
      return rows[`${date}|${ticker}`] ?? null
    },
    async save(date, ticker, parts, now = new Date()) {
      rows[`${date}|${ticker}`] = { savedAt: now.toISOString(), ...parts }
    },
  }
}

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

describe('httpSnapshotStore', () => {
  it('asks the portfolio service for the night and ticker, and returns what it holds', async () => {
    const seen: string[] = []
    const f = (async (url: string) => {
      seen.push(url)
      return reply(200, { success: true, data: { savedAt: '2026-12-04T01:00:00.000Z', media: { articles: [1] } } })
    }) as unknown as typeof fetch
    const s = await httpSnapshotStore('http://p/api/portfolio/', f).read('2026-12-03', 'NKE')
    expect(seen).toEqual(['http://p/api/portfolio/snapshots/2026-12-03/NKE'])
    expect(s).toEqual({ savedAt: '2026-12-04T01:00:00.000Z', media: { articles: [1] } })
  })

  it('is null when nothing is saved, the service is down, or the answer is not a snapshot', async () => {
    const mk = (r: () => Promise<Response>) => httpSnapshotStore('http://p', (async () => r()) as unknown as typeof fetch)
    expect(await mk(async () => reply(404, { success: false })).read('2026-12-03', 'NKE')).toBeNull()
    expect(await mk(async () => { throw new Error('ECONNREFUSED') }).read('2026-12-03', 'NKE')).toBeNull()
    expect(await mk(async () => reply(200, { success: true, data: { nope: 1 } })).read('2026-12-03', 'NKE')).toBeNull()
  })

  it('never calls out for a ticker or date that could change the path', async () => {
    let calls = 0
    const s = httpSnapshotStore('http://p', (async () => { calls++; return reply(200, {}) }) as unknown as typeof fetch)
    expect(await s.read('2026-12-03', '../x')).toBeNull()
    expect(await s.read('../2026', 'NKE')).toBeNull()
    await expect(s.save('2026-12-03', '../x', { media: {} })).rejects.toThrow(/ticker/i)
    await expect(s.save('../2026', 'NKE', { media: {} })).rejects.toThrow(/date/i)
    expect(calls).toBe(0)
  })

  it('saves with PUT, the time it was saved, and only the parts it has; a refusal is an error', async () => {
    const sent: { url: string; init: RequestInit }[] = []
    const ok = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return reply(200, { success: true }) }) as unknown as typeof fetch
    await httpSnapshotStore('http://p', ok).save('2026-12-03', 'NKE', { media: { a: 1 } }, new Date('2026-12-04T01:00:00Z'))
    expect(sent[0].url).toBe('http://p/snapshots/2026-12-03/NKE')
    expect(sent[0].init.method).toBe('PUT')
    expect(JSON.parse(String(sent[0].init.body))).toEqual({ savedAt: '2026-12-04T01:00:00.000Z', media: { a: 1 } })
    const bad = (async () => reply(400, { success: false, error: 'no' })) as unknown as typeof fetch
    await expect(httpSnapshotStore('http://p', bad).save('2026-12-03', 'NKE', { media: {} })).rejects.toThrow(/400/)
  })
})

describe('partFor', () => {
  const live = async () => ({ articles: ['today'] })

  it('goes live when no night is asked for', async () => {
    const store = memoryStore({ '2026-12-03|NKE': { savedAt: 'x', media: { articles: ['then'] } } })
    expect(await partFor('media', store, undefined, 'NKE', live)).toEqual({ articles: ['today'] })
  })

  it('serves the saved copy for an asked-for night, and says when it was saved', async () => {
    const store = memoryStore()
    await store.save('2026-12-03', 'NKE', { media: { articles: ['then'] } }, new Date('2026-12-04T01:00:00Z'))
    expect(await partFor('media', store, '2026-12-03', 'NKE', live)).toEqual({ articles: ['then'], snapshotAt: '2026-12-04T01:00:00.000Z' })
  })

  it('says when that part was captured, not when the night was last saved', async () => {
    const store = memoryStore({ '2026-12-03|NKE': { savedAt: '2026-12-04T02:00:00.000Z', media: { articles: ['then'] }, extras: { alerts: null }, mediaAt: '2026-12-04T01:00:00.000Z', extrasAt: '2026-12-04T02:00:00.000Z' } })
    expect((await partFor('media', store, '2026-12-03', 'NKE', live)).snapshotAt).toBe('2026-12-04T01:00:00.000Z')
    expect((await partFor('extras', store, '2026-12-03', 'NKE', live)).snapshotAt).toBe('2026-12-04T02:00:00.000Z')
  })

  it('falls back to live when that night has no saved copy of that part', async () => {
    const store = memoryStore()
    await store.save('2026-12-03', 'NKE', { extras: { alerts: null } })
    expect(await partFor('media', store, '2026-12-03', 'NKE', live)).toEqual({ articles: ['today'] })
    expect(await partFor('media', store, '2026-12-02', 'NKE', live)).toEqual({ articles: ['today'] })
  })
})