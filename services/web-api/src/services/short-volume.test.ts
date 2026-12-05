import { beforeEach, describe, expect, it } from 'vitest'
import { loadShortVolume, parseShortVolume, resetShortVolumeCache } from './short-volume.js'

const file = (date: string, rows: string[]) => ['Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market', ...rows.map((r) => `${date}|${r}`), ''].join('\r\n')

describe('parseShortVolume', () => {
  it('maps each symbol to its short and total volume', () => {
    const m = parseShortVolume(file('20261203', ['NVDA|42497174.5|425353|126061401.8|B,Q,N', 'KO|100|0|400|B,Q']))
    expect(m.get('NVDA')).toEqual([42497174.5, 126061401.8])
    expect(m.get('KO')).toEqual([100, 400])
  })
  it('skips the header, blank lines and rows that are not numbers', () => {
    const m = parseShortVolume(file('20261203', ['BAD|x|0|y|B', 'ZERO|0|0|0|B', 'OK|5|0|10|B']))
    expect([...m.keys()]).toEqual(['OK'])
  })
})

describe('loadShortVolume', () => {
  beforeEach(() => resetShortVolumeCache())
  // Thursday 2026-12-03, noon UTC
  const now = Date.UTC(2026, 11, 3, 12)
  const published = (dates: Record<string, string>, calls: string[] = []) => async (url: string) => {
    const d = /CNMSshvol(\d{8})\.txt$/.exec(url)![1]
    calls.push(d)
    if (!(d in dates)) throw new Error(`${url} answered 404`)
    return dates[d]
  }

  it('returns the newest days first-to-last with the share of volume sold short, skipping holidays', async () => {
    const dates = {
      '20261203': file('20261203', ['NVDA|40|0|100|B']),
      '20261202': file('20261202', ['NVDA|30|0|100|B']),
      // 20261201 is missing: a holiday or not published
      '20261130': file('20261130', ['NVDA|50|0|100|B']),
    }
    const out = (await loadShortVolume(published(dates), 'https://f', 'NVDA', 3, now))!
    expect(out.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-02', '2026-12-03'])
    expect(out.map((d) => d.pct)).toEqual([50, 30, 40])
  })

  it('never asks for weekend files', async () => {
    const calls: string[] = []
    await loadShortVolume(published({}, calls), 'https://f', 'NVDA', 3, now)
    expect(calls).not.toContain('20261128')
    expect(calls).not.toContain('20261129')
  })

  it('keeps a downloaded day for every later ticker, so a second ticker costs no downloads', async () => {
    const calls: string[] = []
    const dates = { '20261203': file('20261203', ['NVDA|40|0|100|B', 'KO|10|0|100|B']) }
    const get = published(dates, calls)
    await loadShortVolume(get, 'https://f', 'NVDA', 1, now)
    const before = calls.length
    const ko = (await loadShortVolume(get, 'https://f', 'KO', 1, now))!
    expect(calls.length).toBe(before)
    expect(ko[0].pct).toBe(10)
  })

  it('does not keep a failure that is not a 404, so a network blip is retried', async () => {
    let n = 0
    const flaky = async (url: string) => {
      n++
      if (n === 1) throw new Error('socket hang up')
      return file(/(\d{8})\.txt/.exec(url)![1], ['NVDA|1|0|10|B'])
    }
    expect(await loadShortVolume(flaky, 'https://f', 'NVDA', 1, now)).not.toBeNull()
  })

  it('is null when the ticker is in none of the files', async () => {
    const dates = { '20261203': file('20261203', ['KO|10|0|100|B']) }
    expect(await loadShortVolume(published(dates), 'https://f', 'NVDA', 1, now)).toBeNull()
  })
})