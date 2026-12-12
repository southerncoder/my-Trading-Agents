/**
 * The words the slides teach with, in one pure module so a cloner edits them in one place and the logic is tested.
 * They mirror the code-drawn pictures' text in tools/art-profiles.json (locker_text, figure_text, plan_text,
 * trend_text): keep the two in step if you change either. Everything here is computed from the night's real numbers.
 */
import type { HistoryPoint } from '../../../services/nightly'

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const positive = (n: unknown): number | null => (finite(n) && n > 0 ? n : null)
const money = (n: number) => `$${n.toFixed(2)}`

/** The night shown: the last history point on or before `date`. */
export function nightAt(history: HistoryPoint[], date: string): HistoryPoint | undefined {
  const upTo = history.filter((h) => h.date <= date)
  return upTo[upTo.length - 1]
}

// ---- lockers --------------------------------------------------------------------------------------------------

export const LOCKER_IDS = ['conservative', 'moderate', 'aggressive', 'none'] as const
export type LockerId = (typeof LOCKER_IDS)[number]

export const LOCKER_TEXT: Record<LockerId, { label: string; holds: string[] }> = {
  conservative: { label: 'Careful', holds: ['slow, steady money', 'for goals years off'] },
  moderate: { label: 'Steady', holds: ['money for goals', 'five or more years off'] },
  aggressive: { label: 'Bold', holds: ['spare money you can', 'leave alone for years'] },
  none: { label: 'None yet', holds: ['not ready: wait', 'or skip this one'] },
}

/** The money that belongs in no locker: the portfolio slide's hard rule, on the page. */
export const LOCKER_RULE = { title: 'Never in any locker', what: 'tuition, rent, emergency money' }

// ---- the figures slide ------------------------------------------------------------------------------------------

export const FIGURE_TEXT = {
  up: 'Above both averages: the recent trend is up.',
  down: 'Below both averages: the recent trend is down.',
  mixed: 'Between the averages: the trend is mixed.',
  none: 'Averages smooth out daily noise; the daily move shows how bumpy the ride is.',
  move: 'A typical day moves about {atr}, so swings of that size are normal.',
}

/** What the averages say about the trend, in one sentence, plus what a typical day moves when the night has it. */
export function figureRead(point: HistoryPoint | undefined): { read: 'up' | 'down' | 'mixed' | 'none'; text: string } {
  const price = positive(point?.price)
  const ma50 = positive(point?.ma50)
  const ma200 = positive(point?.ma200)
  const read = price && ma50 && ma200 ? (price >= ma50 && price >= ma200 ? 'up' : price < ma50 && price < ma200 ? 'down' : 'mixed') : 'none'
  const atr = positive(point?.atr)
  const text = atr ? `${FIGURE_TEXT[read]} ${FIGURE_TEXT.move.replace('{atr}', money(atr))}` : FIGURE_TEXT[read]
  return { read, text }
}

// ---- the plan in three steps -------------------------------------------------------------------------------------

export const PLAN_TEXT = {
  now_buy: 'Buy today at {price}.',
  now_exit: 'Get out today.',
  now_wait: 'Do nothing yet. The price is {price}.',
  watch_breakout: 'Act only if the price rises to {trigger}.',
  watch_pullback: 'Act only if the price falls to {trigger}.',
  watch_event: 'Wait for news, not a price.',
  watch_none: 'No price level yet. Keep watching.',
  watch_buy: 'Check that the price keeps rising.',
  watch_exit: 'Look for a change in the facts.',
  leave_floor: 'If the price falls to {floor}, drop the idea.',
  leave_none: 'If the reason to own it breaks, drop the idea.',
}

export interface PlanStep {
  n: number
  title: string
  text: string
}

/** Now / watch for / leave if, as plain sentences with the night's real prices filled in. */
export function planSteps(point: HistoryPoint | undefined): PlanStep[] | null {
  const price = positive(point?.price)
  if (!point || !price) return null
  const label = point.label.toLowerCase()
  const action = label.startsWith('exit') || label.startsWith('sell') ? 'exit' : label.startsWith('buy now') ? 'buy' : 'wait'
  const trigger = action === 'wait' ? positive(point.trigger_price) : null
  const floor = positive(point.walk_away)
  const stated = point.trigger_type?.toLowerCase()
  const kind = stated === 'event' ? 'event' : trigger ? (trigger >= price ? 'breakout' : 'pullback') : null
  const watch = action === 'exit' ? PLAN_TEXT.watch_exit : action === 'buy' ? PLAN_TEXT.watch_buy
    : kind === 'breakout' ? PLAN_TEXT.watch_breakout : kind === 'pullback' ? PLAN_TEXT.watch_pullback
      : kind === 'event' ? PLAN_TEXT.watch_event : PLAN_TEXT.watch_none
  const fill = (s: string) => s.replace('{price}', money(price)).replace('{trigger}', trigger ? money(trigger) : '').replace('{floor}', floor ? money(floor) : '')
  return [
    { n: 1, title: 'Now', text: fill(action === 'exit' ? PLAN_TEXT.now_exit : action === 'buy' ? PLAN_TEXT.now_buy : PLAN_TEXT.now_wait) },
    { n: 2, title: 'Watch for', text: fill(watch) },
    { n: 3, title: 'Leave if', text: fill(floor ? PLAN_TEXT.leave_floor : PLAN_TEXT.leave_none) },
  ]
}

// ---- the trend slide ---------------------------------------------------------------------------------------------

export const FORECAST_MEANING: Record<string, string> = {
  sunny: 'the signals agree and point up',
  partly_cloudy: 'the signals mostly agree, with one doubt',
  cloudy: 'mixed signals, no clear direction',
  stormy: 'the signals clash; expect a bumpy ride',
  foggy: 'too little evidence to call it',
}

export type NightKind = 'buy' | 'watch' | 'exit' | 'hold'
export const NIGHT_LEGEND: Record<NightKind, string> = { buy: 'bought', watch: 'waiting for a signal', exit: 'exit', hold: 'held' }

/** What a night's call was, from the ledger label: bought, waiting for a signal, exit, or held. */
export function nightKind(label: string): NightKind {
  const s = label.toLowerCase()
  if (s.startsWith('exit') || s.startsWith('sell') || s.startsWith('short')) return 'exit'
  if (s.startsWith('buy now')) return 'buy'
  if (s.includes('trigger') || s.includes('wait')) return 'watch'
  return 'hold'
}
