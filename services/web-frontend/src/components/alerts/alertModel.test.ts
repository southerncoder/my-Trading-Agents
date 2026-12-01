import { describe, expect, it } from 'vitest'
import { alertsSchema, badgeLabel, badgeHint, groupFlags, parseAlertBadges, type AlertFlag } from './alertModel'

const flag = (level: AlertFlag['level'], title: string): AlertFlag => ({ level, source: 'SEC 8-K', title, detail: 'd', why: `why ${title}` })

describe('badgeLabel', () => {
  it('says the level in words, with the count when there is more than one', () => {
    expect(badgeLabel({ level: 'alert', count: 1 })).toBe('Alert')
    expect(badgeLabel({ level: 'alert', count: 3 })).toBe('Alert ×3')
    expect(badgeLabel({ level: 'watch', count: 2 })).toBe('Watch ×2')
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
