import { describe, expect, it } from 'vitest'
import type { HistoryPoint } from '../../../services/nightly'
import { formatFact, gaugeAngle, ladderLayout, nightPoint, previousDate, resolveFact, seesawTilt, sparkPath, splitProse } from './layout'

const pt = (date: string, price: number, extra: Partial<HistoryPoint> = {}): HistoryPoint => ({ date, profile: 'p', price, label: 'Wait', decision: 'HOLD', confidence: 0.62, ...extra })
const history = [pt('2026-12-01', 80), pt('2026-12-02', 100, { trigger_price: 108, walk_away: 90, atr: 2.5 }), pt('2026-12-03', 500)]

describe('resolveFact', () => {
  it('reads the night shown, ignoring later nights', () => {
    const at = (k: Parameters<typeof resolveFact>[0]) => resolveFact(k, history, '2026-12-02')
    expect(at('price')).toBe(100)
    expect(at('atr')).toBe(2.5)
    expect(at('atr_pct')).toBeCloseTo(2.5)
    expect(at('downside_pct')).toBeCloseTo(-10)
    expect(at('trigger_gap_pct')).toBeCloseTo(8)
    expect(at('price_change_pct')).toBeCloseTo(25)
    expect(at('nights_tracked')).toBe(2)
    expect(at('ma50')).toBeNull()
  })
  it('has no change on the first night and nothing before it', () => {
    expect(resolveFact('price_change_pct', history, '2026-12-01')).toBeNull()
    expect(resolveFact('price', history, '2026-11-01')).toBeNull()
    expect(resolveFact('atr_pct', history, '2026-12-03')).toBeNull()
    expect(previousDate(history, '2026-12-02')).toBe('2026-12-01')
    expect(previousDate(history, '2026-12-01')).toBeNull()
  })
})

describe('formatFact', () => {
  it('formats money, percentages and nights', () => {
    expect(formatFact('price', 12.5)).toBe('$12.50')
    expect(formatFact('confidence', 0.62)).toBe('62%')
    expect(formatFact('downside_pct', -10)).toBe('−10.0%')
    expect(formatFact('atr_pct', 2.5)).toBe('+2.5%')
    expect(formatFact('nights_tracked', 1)).toBe('1 night')
    expect(formatFact('nights_tracked', 14)).toBe('14 nights')
  })
})

describe('splitProse', () => {
  it('finds the inline {fact_key} slots and keeps the words around them', () => {
    expect(splitProse('The trigger sits {trigger_gap_pct} from today’s price.')).toEqual([
      { kind: 'text', text: 'The trigger sits ' },
      { kind: 'slot', key: 'trigger_gap_pct' },
      { kind: 'text', text: ' from today’s price.' },
    ])
    expect(splitProse('no slots here')).toEqual([{ kind: 'text', text: 'no slots here' }])
    expect(splitProse('{price}')).toEqual([{ kind: 'slot', key: 'price' }])
    expect(splitProse('a {made_up_key} slot')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'text', text: '{made_up_key}' },
      { kind: 'text', text: ' slot' },
    ])
    expect(splitProse('')).toEqual([])
  })
})

describe('ladderLayout', () => {
  it('puts the highest price on top and keeps rungs apart and inside', () => {
    const rungs = ladderLayout([{ key: 'price', value: 100 }, { key: 'ma50', value: 100.01 }, { key: 'walk_away', value: 99.99 }, { key: 'trigger_price', value: 130 }], 200)
    expect(rungs.map((r) => r.key)).toEqual(['trigger_price', 'ma50', 'price', 'walk_away'])
    for (let i = 1; i < rungs.length; i++) expect(rungs[i].y - rungs[i - 1].y).toBeGreaterThanOrEqual(18)
    expect(rungs[0].y).toBeGreaterThanOrEqual(0)
    expect(rungs[3].y).toBeLessThanOrEqual(200)
  })
  it('handles none and one', () => {
    expect(ladderLayout([], 200)).toEqual([])
    expect(ladderLayout([{ key: 'price', value: 5 }], 200)[0].y).toBe(100)
  })
})

describe('gauge, seesaw and spark', () => {
  it('keeps the needle inside the level', () => {
    expect(gaugeAngle('conservative', 5)).toBe(-36)
    expect(gaugeAngle('moderate', 1)).toBe(0)
    expect(gaugeAngle('aggressive', 5)).toBe(72)
    expect(seesawTilt('fair_price')).toBe(0)
    expect(seesawTilt('cheap_can_get_cheaper')).toBeGreaterThan(0)
  })
  it('scales the line and its reference levels together', () => {
    const s = sparkPath([10, 20], 100, 50, { walk_away: 0, ma50: null })
    expect(s.path).toBe('M0.0 25.0 L100.0 0.0')
    expect(s.refs).toEqual({ walk_away: 50 })
    expect(sparkPath([], 10, 10).path).toBe('')
  })
})

describe('splitProse spacing', () => {
  it('drops the space the saved text puts between a slot and punctuation', () => {
    expect(splitProse('Price is {price} .')).toEqual([{ kind: 'text', text: 'Price is ' }, { kind: 'slot', key: 'price' }, { kind: 'text', text: '.' }])
    expect(splitProse('At {price} , then up')).toEqual([{ kind: 'text', text: 'At ' }, { kind: 'slot', key: 'price' }, { kind: 'text', text: ', then up' }])
    expect(splitProse('{price} and more')).toEqual([{ kind: 'slot', key: 'price' }, { kind: 'text', text: ' and more' }])
  })
})

describe('nightPoint', () => {
  it('turns one night of the Today list into the history the slide text is filled from', () => {
    const row = { date: '2026-12-21', profile: 'p', price: 50, label: 'Wait', decision: 'HOLD', confidence: 0.6, trigger_price: 55, walk_away: null, ma50: 52, atr: 1.5, ticker: 'AAA' }
    const history = [nightPoint(row)]
    expect(resolveFact('price', history, row.date)).toBe(50)
    expect(resolveFact('ma50', history, row.date)).toBe(52)
    expect(resolveFact('ma200', history, row.date)).toBeNull()
    expect(resolveFact('walk_away', history, row.date)).toBeNull()
    expect(resolveFact('trigger_gap_pct', history, row.date)).toBeCloseTo(10, 6)
  })
})
