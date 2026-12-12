import { describe, expect, it } from 'vitest'
import { whatIf } from './whatIf'
import type { HistoryPoint } from '../../../services/nightly'

const night = (date: string, price: number, extra: Partial<HistoryPoint> = {}): HistoryPoint =>
  ({ date, profile: 'p', price, label: 'Wait', decision: 'HOLD', confidence: 0.5, ...extra }) as HistoryPoint

describe('whatIf', () => {
  it('is null without a trigger, or with a single night', () => {
    expect(whatIf([night('2026-12-01', 100), night('2026-12-02', 101)], '2026-12-02')).toBeNull()
    expect(whatIf([night('2026-12-01', 100, { trigger_price: 105 })], '2026-12-01')).toBeNull()
  })
  it('has Ivy buy the first trigger night and Cal buy when the price rises to the trigger', () => {
    const h = [night('2026-12-01', 100, { trigger_price: 105 }), night('2026-12-02', 102), night('2026-12-03', 106), night('2026-12-04', 110)]
    const r = whatIf(h, '2026-12-04')!
    expect(r.direction).toBe('rise')
    expect(r.ivy.changePct).toBeCloseTo(10)
    expect(r.cal).toMatchObject({ price: 106, date: '2026-12-03' })
    expect(r.cal!.changePct).toBeCloseTo((110 / 106 - 1) * 100)
    expect(r.nights).toBe(4)
  })
  it('leaves Cal waiting when the trigger was never reached, and ignores nights after the one shown', () => {
    const h = [night('2026-12-01', 100, { trigger_price: 105 }), night('2026-12-02', 98), night('2026-12-03', 120)]
    expect(whatIf(h, '2026-12-02')!.cal).toBeNull()
    expect(whatIf(h, '2026-12-02')!.to).toBe('2026-12-02')
  })
  it('waits for a fall when the trigger sits below the price', () => {
    const h = [night('2026-12-01', 100, { trigger_price: 95 }), night('2026-12-02', 97), night('2026-12-03', 94), night('2026-12-04', 99)]
    const r = whatIf(h, '2026-12-04')!
    expect(r.direction).toBe('fall')
    expect(r.cal).toMatchObject({ price: 94, date: '2026-12-03' })
  })
})
