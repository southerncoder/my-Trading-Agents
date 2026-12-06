import { describe, expect, it } from 'vitest'
import { loadUsLinks, matchUsEvent, normTitle } from './usLinks.js'

const ev = (o: Record<string, unknown> = {}) => ({ slug: 'usfed-fomc-2027-03-17', title: 'Fed Decision in March', endDate: '2027-03-17T18:00:00Z', ...o })
const bet = (o: Record<string, unknown> = {}) => ({ url: 'https://polymarket.com/event/fed-decision-in-march-2027', title: 'Fed Decision in March?', ends: '2027-03-17', ...o })
const reply = (...events: unknown[]) => JSON.stringify({ events })

describe('normTitle', () => {
  it('ignores case, punctuation and spacing so the same title written two ways compares equal', () => {
    expect(normTitle('Fed Decision in March?')).toBe(normTitle('  fed  decision in MARCH '))
    expect(normTitle('Dem sweep & US recession by end of 2027?')).toBe('dem sweep us recession by end of 2027')
  })
})

describe('matchUsEvent', () => {
  it('links the polymarket.us event page when the title and the end date both match', () => {
    expect(matchUsEvent(bet(), { events: [ev()] })).toBe('https://polymarket.us/event/usfed-fomc-2027-03-17')
  })
  it('takes the right event out of several', () => {
    const events = [ev({ slug: 'usfed-fomc-2027-04-28', title: 'Fed Decision in April', endDate: '2027-04-28T18:00:00Z' }), ev()]
    expect(matchUsEvent(bet(), { events })).toBe('https://polymarket.us/event/usfed-fomc-2027-03-17')
  })
  it('does not link an event with a different title', () => {
    expect(matchUsEvent(bet({ title: 'Fed Decision in June?' }), { events: [ev()] })).toBeNull()
  })
  it('does not link the same title in another year: the end date has to agree to within a day', () => {
    expect(matchUsEvent(bet({ ends: '2026-03-18' }), { events: [ev()] })).toBeNull()
    expect(matchUsEvent(bet({ ends: '2027-03-16' }), { events: [ev()] })).not.toBeNull()
    expect(matchUsEvent(bet({ ends: '2027-03-19' }), { events: [ev()] })).toBeNull()
  })
  it('does not guess when either side has no end date', () => {
    expect(matchUsEvent(bet({ ends: null }), { events: [ev()] })).toBeNull()
    expect(matchUsEvent(bet(), { events: [ev({ endDate: undefined })] })).toBeNull()
  })
  it('survives an unreadable reply', () => {
    expect(matchUsEvent(bet(), null)).toBeNull()
    expect(matchUsEvent(bet(), { events: 'nope' })).toBeNull()
    expect(matchUsEvent(bet(), { events: [null, 3, { title: 'Fed Decision in March' }] })).toBeNull()
  })
})

describe('loadUsLinks', () => {
  it('asks the US gateway once per event and maps each bet url to its US page, leaving unmatched bets out', async () => {
    const asked: string[] = []
    const fetchText = async (u: string) => {
      asked.push(u)
      return u.includes('March') ? reply(ev()) : reply()
    }
    const bets = [bet(), bet({ url: 'https://polymarket.com/event/other', title: 'Something else?' })]
    const links = await loadUsLinks({ fetchText }, bets, new Map())
    expect(links).toEqual({ 'https://polymarket.com/event/fed-decision-in-march-2027': 'https://polymarket.us/event/usfed-fomc-2027-03-17' })
    expect(asked).toHaveLength(2)
    expect(asked[0].startsWith('https://gateway.polymarket.us/v1/search?query=')).toBe(true)
  })
  it('keeps going when one lookup fails', async () => {
    const fetchText = async (u: string) => {
      if (u.includes('Broken')) throw new Error('down')
      return reply(ev())
    }
    const links = await loadUsLinks({ fetchText }, [bet({ url: 'https://polymarket.com/event/b', title: 'Broken' }), bet()], new Map())
    expect(Object.keys(links)).toEqual(['https://polymarket.com/event/fed-decision-in-march-2027'])
  })
  it('remembers answers, misses included, so a repeat visit makes no calls', async () => {
    let calls = 0
    const fetchText = async () => { calls++; return reply() }
    const cache = new Map()
    await loadUsLinks({ fetchText }, [bet()], cache)
    await loadUsLinks({ fetchText }, [bet()], cache)
    expect(calls).toBe(1)
  })
})
