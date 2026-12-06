/**
 * "Ivy vs Cal": what the two student owls would have done on paper over the nights tracked so far.
 * Ivy buys the first night's price and holds. Cal waits for the first trigger price the plan set and buys only
 * when the price reaches it. Past nights only, a tiny sample: a teaching replay, never a forecast or advice.
 */
import type { HistoryPoint } from '../../../services/nightly'

export interface WhatIf {
  nights: number
  from: string
  to: string
  ivy: { price: number; changePct: number }
  /** Cal's fill, or null when the price never reached the trigger. */
  cal: { price: number; date: string; changePct: number } | null
  trigger: number
  /** Which way the price had to move to reach the trigger. */
  direction: 'rise' | 'fall'
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

export function whatIf(history: HistoryPoint[], date: string): WhatIf | null {
  const nights = history.filter((h) => h.date <= date && positive(h.price)).sort((a, b) => a.date.localeCompare(b.date))
  if (nights.length < 2) return null
  const start = nights.findIndex((n) => positive(n.trigger_price))
  if (start < 0 || start === nights.length - 1) return null
  const setOn = nights[start]!
  const trigger = setOn.trigger_price as number
  const direction = trigger >= setOn.price ? 'rise' : 'fall'
  const last = nights[nights.length - 1]!
  const hit = nights.slice(start + 1).find((n) => (direction === 'rise' ? n.price >= trigger : n.price <= trigger))
  const pct = (from: number) => (last.price / from - 1) * 100
  return {
    nights: nights.length - start,
    from: setOn.date,
    to: last.date,
    ivy: { price: setOn.price, changePct: pct(setOn.price) },
    cal: hit ? { price: hit.price, date: hit.date, changePct: pct(hit.price) } : null,
    trigger,
    direction,
  }
}
