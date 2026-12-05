import { describe, expect, it } from 'vitest'
import { alertsSchema, badgeLabel, badgeHint, groupFlags, isAllClear, panelState, parseAlertBadges, parseUnavailable, sourceLinkLabel, type AlertFlag } from './alertModel'

const flag = (level: AlertFlag['level'], title: string): AlertFlag => ({ level, source: 'SEC 8-K', title, detail: 'd', why: `why ${title}` })

describe('badgeLabel', () => {
  it('says the level in words, with the count when there is more than one', () => {
    expect(badgeLabel({ level: 'alert', count: 1 })).toBe('Alert')
    expect(badgeLabel({ level: 'alert', count: 3 })).toBe('Alert Ã—3')
    expect(badgeLabel({ level: 'watch', count: 2 })).toBe('Watch Ã—2')
  })
})

describe('badgeHint', () => {
  it('explains why the badge is there, not just that it is', () => {
    expect(badgeHint({ level: 'alert', count: 1 })).toMatch(/1 serious item.*open the stock page/i)
    expect(badgeHint({ level: 'watch', count: 2 })).toMatch(/2 items.*worth a look/i)
  })
})

describe('groupFlags', () => {
  it('puts alerts first, then watch, then info, keeping order within a level', () => {
    const g = groupFlags([flag('info', 'a'), flag('watch', 'b'), flag('alert', 'c'), flag('watch', 'd')])
    expect(g.map((x) => x.level)).toEqual(['alert', 'watch', 'info'])
    expect(g[1].flags.map((f) => f.title)).toEqual(['b', 'd'])
  })
  it('leaves out levels with nothing in them', () => {
    expect(groupFlags([flag('info', 'a')]).map((x) => x.level)).toEqual(['info'])
    expect(groupFlags([])).toEqual([])
  })
})

describe('parseAlertBadges', () => {
  it('keeps well-formed badges and drops malformed ones', () => {
    const out = parseAlertBadges({ AAPL: { level: 'watch', count: 2 }, BAD: { level: 'nope', count: 1 }, ZERO: { level: 'alert', count: 0 } })
    expect(out).toEqual({ AAPL: { level: 'watch', count: 2 } })
  })
  it('returns nothing for a non-object', () => {
    expect(parseAlertBadges(null)).toEqual({})
  })
})

describe('alertsSchema', () => {
  it('accepts the web-api shape and defaults missing notes', () => {
    const a = alertsSchema.parse({ level: 'watch', flags: [flag('watch', 'x')] })
    expect(a.notes).toEqual([])
  })
})

describe('panelState and isAllClear', () => {
  const a = (level: 'alert' | 'watch' | 'none', notes: string[] = []) => alertsSchema.parse({ level, flags: [], notes })
  it('shows an explicit unavailable state when no report came back, not nothing', () => {
    expect(panelState(null, false)).toBe('unavailable')
    expect(panelState(undefined, false)).toBe('unavailable')
    expect(panelState(undefined, true)).toBe('loading')
    expect(panelState(a('none'), false)).toBe('ok')
  })
  it('only a complete, empty report is an all-clear', () => {
    expect(isAllClear(a('none'))).toBe(true)
    expect(isAllClear(a('none', ['insiders unavailable']))).toBe(false)
    expect(isAllClear(a('watch'))).toBe(false)
  })
})

describe('parseUnavailable', () => {
  it('keeps only ticker strings', () => {
    expect(parseUnavailable(['AAPL', 3, null, 'MSFT'])).toEqual(['AAPL', 'MSFT'])
    expect(parseUnavailable(undefined)).toEqual([])
  })
})

describe('flag links', () => {
  it('keeps the address a flag points to, and does not require one', () => {
    const base = { level: 'watch', source: 'sec-8k', title: 't', detail: '', why: 'w' }
    const out = alertsSchema.parse({ level: 'watch', flags: [{ ...base, url: 'https://www.sec.gov/Archives/edgar/data/1/2/x.htm' }, base], notes: [] })
    expect(out.flags[0].url).toBe('https://www.sec.gov/Archives/edgar/data/1/2/x.htm')
    expect(out.flags[1].url).toBeUndefined()
  })
  it('says in words where each kind of flag leads', () => {
    expect(sourceLinkLabel('sec-8k')).toBe('Read the filing at the SEC')
    expect(sourceLinkLabel('sec-form4')).toBe('See the insider filings at the SEC')
    expect(sourceLinkLabel('fda-device')).toBe('Look it up at the FDA')
    expect(sourceLinkLabel('cfpb')).toBe('Look it up at the CFPB')
    expect(sourceLinkLabel('nhtsa')).toBe('Look it up at NHTSA')
    expect(sourceLinkLabel('something-new')).toBe('Open the source')
  })
  it('names the record behind the finding when the link goes into an agency data service', () => {
    expect(sourceLinkLabel('nhtsa', 'https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=26V1')).toBe('See the recall record at NHTSA')
    expect(sourceLinkLabel('fda-drug', 'https://api.fda.gov/drug/enforcement.json?search=x')).toBe('See the FDA records behind this')
    expect(sourceLinkLabel('cfpb', 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/?company=X')).toBe('See the CFPB complaints behind this')
    expect(sourceLinkLabel('cfpb', 'https://www.consumerfinance.gov/data-research/consumer-complaints/')).toBe('Look it up at the CFPB')
  })
})
