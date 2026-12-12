import { describe, expect, it } from 'vitest'
import type { HistoryPoint } from '../../../services/nightly'
import { FORECAST_MEANING, LOCKER_IDS, LOCKER_RULE, LOCKER_TEXT, NIGHT_LEGEND, figureRead, nightAt, nightKind, planSteps } from './teaching'

const pt = (date: string, price: number, extra: Partial<HistoryPoint> = {}): HistoryPoint =>
  ({ date, profile: 'p', price, label: 'Buy if price reaches trigger', decision: 'HOLD', confidence: 0.5, ...extra }) as HistoryPoint

describe('nightAt', () => {
  it('is the last night on or before the date shown', () => {
    const h = [pt('2026-12-01', 1), pt('2026-12-02', 2), pt('2026-12-03', 3)]
    expect(nightAt(h, '2026-12-02')?.price).toBe(2)
    expect(nightAt(h, '2026-11-01')).toBeUndefined()
  })
})

describe('lockers', () => {
  it('say what money belongs in each of the four, and what belongs in none', () => {
    for (const id of LOCKER_IDS) expect(LOCKER_TEXT[id].holds.length, id).toBeGreaterThan(0)
    expect(LOCKER_RULE.what).toMatch(/tuition/)
    expect(LOCKER_RULE.what).toMatch(/rent/)
  })
})

describe('figureRead', () => {
  it('reads the trend off the two averages', () => {
    expect(figureRead(pt('d', 100, { ma50: 90, ma200: 80 })).read).toBe('up')
    expect(figureRead(pt('d', 70, { ma50: 90, ma200: 80 })).read).toBe('down')
    expect(figureRead(pt('d', 85, { ma50: 90, ma200: 80 })).read).toBe('mixed')
    expect(figureRead(pt('d', 85)).read).toBe('none')
    expect(figureRead(undefined).read).toBe('none')
  })
  it('adds what a typical day moves when the night has it', () => {
    expect(figureRead(pt('d', 100, { ma50: 90, ma200: 80, atr: 7.52 })).text).toMatch(/\$7\.52/)
    expect(figureRead(pt('d', 100, { ma50: 90, ma200: 80 })).text).not.toMatch(/typical day/)
  })
})

describe('planSteps', () => {
  it('waits for a breakout with the real prices filled in', () => {
    const steps = planSteps(pt('d', 97.52, { trigger_price: 98.5, walk_away: 90 }))!
    expect(steps.map((s) => s.title)).toEqual(['Now', 'Watch for', 'Leave if'])
    expect(steps[0]!.text).toBe('Do nothing yet. The price is $97.52.')
    expect(steps[1]!.text).toBe('Act only if the price rises to $98.50.')
    expect(steps[2]!.text).toBe('If the price falls to $90.00, drop the idea.')
  })
  it('waits for a pullback when the trigger is below the price', () => {
    expect(planSteps(pt('d', 100, { trigger_price: 90 }))![1]!.text).toBe('Act only if the price falls to $90.00.')
  })
  it('waits for news when the call says so, and for nothing when there is no level', () => {
    expect(planSteps(pt('d', 100, { trigger_type: 'event' }))![1]!.text).toBe('Wait for news, not a price.')
    expect(planSteps(pt('d', 100))![1]!.text).toBe('No price level yet. Keep watching.')
  })
  it('buys now and exits', () => {
    const buy = planSteps(pt('d', 101.12, { label: 'Buy now', walk_away: 85.12 }))!
    expect(buy[0]!.text).toBe('Buy today at $101.12.')
    expect(buy[1]!.text).toBe('Check that the price keeps rising.')
    const out = planSteps(pt('d', 265, { label: 'Exit' }))!
    expect([out[0]!.text, out[1]!.text, out[2]!.text]).toEqual(['Get out today.', 'Look for a change in the facts.', 'If the reason to own it breaks, drop the idea.'])
  })
  it('has no plan without a price', () => {
    expect(planSteps(undefined)).toBeNull()
    expect(planSteps(pt('d', 0))).toBeNull()
  })
})

describe('the trend words', () => {
  it('classify a night by its label', () => {
    expect(nightKind('Exit')).toBe('exit')
    expect(nightKind('Buy now')).toBe('buy')
    expect(nightKind('Buy if price reaches trigger')).toBe('watch')
    expect(nightKind('Keep')).toBe('hold')
    expect(nightKind('')).toBe('hold')
  })
  it('say what every forecast and every kind of night means', () => {
    for (const forecast of ['sunny', 'partly_cloudy', 'cloudy', 'stormy', 'foggy']) expect(FORECAST_MEANING[forecast], forecast).toBeTruthy()
    for (const kind of ['buy', 'watch', 'exit', 'hold'] as const) expect(NIGHT_LEGEND[kind], kind).toBeTruthy()
  })
})
