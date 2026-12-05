import { describe, expect, it } from 'vitest'
import { historyThrough, snapshotNotice } from './snapshotView'

const day = (iso: string) => iso.slice(0, 10)

describe('snapshotNotice', () => {
  it('says nothing when everything loaded is live, or nothing has loaded', () => {
    expect(snapshotNotice({ ready: true }, { ready: true }, day)).toBeNull()
    expect(snapshotNotice({ ready: false }, { ready: false }, day)).toBeNull()
  })
  it('names one saved date when both parts are the saved copy', () => {
    expect(snapshotNotice({ ready: true, at: '2026-12-04T01:00:00Z' }, { ready: true, at: '2026-12-04T02:00:00Z' }, day))
      .toBe("News, social, short-volume and regulator data below are the copy saved on 2026-12-04, as that night stood, not today's.")
  })
  it('does not call a live part historical: media saved, extras fetched live', () => {
    const s = snapshotNotice({ ready: true, at: '2026-12-04T01:00:00Z' }, { ready: true }, day)
    expect(s).toContain('News and social are the copy saved on 2026-12-04')
    expect(s).toContain('Short-volume and regulator data are live')
  })
  it('gives each part its own date when they were captured on different nights', () => {
    const s = snapshotNotice({ ready: true, at: '2026-12-04T01:00:00Z' }, { ready: true, at: '2026-12-05T01:00:00Z' }, day)
    expect(s).toContain('News and social saved on 2026-12-04')
    expect(s).toContain('short-volume and regulator data saved on 2026-12-05')
  })
  it('says nothing about a part that has not loaded yet, so a stale timestamp is never reused', () => {
    expect(snapshotNotice({ ready: true, at: '2026-12-04T01:00:00Z' }, { ready: false }, day)).not.toMatch(/short-volume/i)
    expect(snapshotNotice({ ready: false }, { ready: true, at: '2026-12-04T01:00:00Z' }, day)).not.toMatch(/news/i)
  })
})

describe('historyThrough', () => {
  const h = [{ date: '2026-12-01' }, { date: '2026-12-03' }, { date: '2026-12-04' }]
  it('drops calls made after the night shown, keeping that night', () => {
    expect(historyThrough(h, '2026-12-03').map((p) => p.date)).toEqual(['2026-12-01', '2026-12-03'])
  })
})