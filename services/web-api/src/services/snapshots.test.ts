import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { partFor, readSnapshot, saveSnapshot, snapshotFile } from './snapshots.js'

const dir = () => mkdtempSync(join(tmpdir(), 'snap-'))

describe('snapshots', () => {
  it('keeps one file per ticker per night under that night\'s folder', () => {
    expect(snapshotFile('/logs', '2026-12-03', 'NKE')).toBe(join('/logs', '2026-12-03', 'inputs', 'NKE.json'))
  })

  it('reads back what was saved, with when it was saved', async () => {
    const d = dir()
    await saveSnapshot(d, '2026-12-03', 'NKE', { media: { articles: [1] }, extras: { alerts: null } }, new Date('2026-12-04T01:00:00Z'))
    const s = await readSnapshot(d, '2026-12-03', 'NKE')
    expect(s).toEqual({ savedAt: '2026-12-04T01:00:00.000Z', media: { articles: [1] }, extras: { alerts: null } })
  })

  it('is null when nothing was saved for that night, or the file is damaged', async () => {
    const d = dir()
    expect(await readSnapshot(d, '2026-12-03', 'NKE')).toBeNull()
    mkdirSync(join(d, '2026-12-03', 'inputs'), { recursive: true })
    writeFileSync(join(d, '2026-12-03', 'inputs', 'NKE.json'), '{not json')
    expect(await readSnapshot(d, '2026-12-03', 'NKE')).toBeNull()
  })

  it('saving again replaces the night\'s file and leaves no temp files behind', async () => {
    const d = dir()
    await saveSnapshot(d, '2026-12-03', 'NKE', { media: 1 }, new Date('2026-12-04T01:00:00Z'))
    await saveSnapshot(d, '2026-12-03', 'NKE', { media: 2 }, new Date('2026-12-04T02:00:00Z'))
    expect((await readSnapshot(d, '2026-12-03', 'NKE'))?.media).toBe(2)
    expect(readdirSync(join(d, '2026-12-03', 'inputs'))).toEqual(['NKE.json'])
  })

  it('refuses a ticker or date that could escape the folder', async () => {
    const d = dir()
    await expect(saveSnapshot(d, '2026-12-03', '../x', {}, new Date())).rejects.toThrow(/ticker/i)
    await expect(saveSnapshot(d, '../2026', 'NKE', {}, new Date())).rejects.toThrow(/date/i)
    expect(await readSnapshot(d, '2026-12-03', '../x')).toBeNull()
  })
})

describe('partFor', () => {
  const live = async () => ({ articles: ['today'] })

  it('goes live when no night is asked for', async () => {
    const d = dir()
    await saveSnapshot(d, '2026-12-03', 'NKE', { media: { articles: ['then'] } })
    expect(await partFor('media', d, undefined, 'NKE', live)).toEqual({ articles: ['today'] })
  })

  it('serves the saved copy for an asked-for night, and says when it was saved', async () => {
    const d = dir()
    await saveSnapshot(d, '2026-12-03', 'NKE', { media: { articles: ['then'] } }, new Date('2026-12-04T01:00:00Z'))
    expect(await partFor('media', d, '2026-12-03', 'NKE', live)).toEqual({ articles: ['then'], snapshotAt: '2026-12-04T01:00:00.000Z' })
  })

  it('falls back to live when that night has no saved copy of that part', async () => {
    const d = dir()
    await saveSnapshot(d, '2026-12-03', 'NKE', { extras: { alerts: null } })
    expect(await partFor('media', d, '2026-12-03', 'NKE', live)).toEqual({ articles: ['today'] })
    expect(await partFor('media', d, '2026-12-02', 'NKE', live)).toEqual({ articles: ['today'] })
  })
})
