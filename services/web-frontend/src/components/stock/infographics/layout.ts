/** Pure maths behind the slides: which number a fact key means, and where things sit. */
import type { HistoryPoint } from '../../../services/nightly'
import { FACT_KEYS, type FactKey, type Specs } from './spec'

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const positive = (n: unknown) => (finite(n) && n > 0 ? n : null)

export const FACT_LABEL: Record<FactKey, string> = {
  price: 'Price', trigger_price: 'Trigger', walk_away: 'Walk-away', ma50: '50-day average', ma200: '200-day average',
  atr: 'Typical daily move', atr_pct: 'Typical daily move', confidence: 'Confidence', downside_pct: 'Drop to walk-away',
  trigger_gap_pct: 'Gap to trigger', price_change_pct: 'Change since first night', nights_tracked: 'Nights tracked',
}

/** The value of a fact on the night shown, or null (then it is simply not drawn). */
export function resolveFact(key: FactKey, history: HistoryPoint[], date: string): number | null {
  const upTo = history.filter((h) => h.date <= date)
  const now = upTo[upTo.length - 1]
  if (!now) return null
  const price = positive(now.price)
  const gap = (to: number | null) => (price && to ? (to / price - 1) * 100 : null)
  switch (key) {
    case 'confidence':
      return finite(now.confidence) ? now.confidence : null
    case 'atr':
      return positive(now.atr)
    case 'atr_pct': {
      const atr = positive(now.atr)
      return atr && price ? (atr / price) * 100 : null
    }
    case 'downside_pct':
      return gap(positive(now.walk_away))
    case 'trigger_gap_pct':
      return gap(positive(now.trigger_price))
    case 'price_change_pct':
      return price && upTo.length > 1 && positive(upTo[0].price) ? (price / upTo[0].price - 1) * 100 : null
    case 'nights_tracked':
      return upTo.length
    default:
      return positive(now[key])
  }
}

/** One night of the Today list as a history point, so the slide text shown there is filled from that night's numbers. */
export function nightPoint(row: Pick<HistoryPoint, 'date' | 'profile' | 'price' | 'label' | 'decision' | 'confidence'> & Partial<Pick<HistoryPoint, 'trigger_price' | 'trigger_type' | 'walk_away' | 'ma50' | 'ma200' | 'atr'>>): HistoryPoint {
  const { date, profile, price, label, decision, confidence, trigger_price, trigger_type, walk_away, ma50, ma200, atr } = row
  return { date, profile, price, label, decision, confidence, trigger_price, trigger_type, walk_away, ma50, ma200, atr }
}

export function formatFact(key: FactKey, v: number): string {
  if (key === 'confidence') return `${Math.round(v * 100)}%`
  if (key === 'nights_tracked') return `${v} night${v === 1 ? '' : 's'}`
  if (key.endsWith('_pct')) return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
  return `$${v.toFixed(2)}`
}

/** The night before the one shown, for the faint "last night" marker. */
export function previousDate(history: HistoryPoint[], date: string): string | null {
  const upTo = history.filter((h) => h.date < date)
  return upTo.length ? upTo[upTo.length - 1].date : null
}

export interface Rung {
  key: FactKey
  value: number
  y: number
}

/** Rungs by price, highest on top, never closer than `gap` pixels and never outside the ladder. */
export function ladderLayout(levels: { key: FactKey; value: number }[], height: number, gap = 18, pad = 16): Rung[] {
  if (!levels.length) return []
  const sorted = [...levels].sort((a, b) => b.value - a.value)
  const max = sorted[0].value
  const span = max - sorted[sorted.length - 1].value
  const ys = sorted.map((l) => (span ? pad + ((max - l.value) / span) * (height - 2 * pad) : height / 2))
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap)
  ys[ys.length - 1] = Math.min(ys[ys.length - 1], height - pad)
  for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - gap)
  return sorted.map((l, i) => ({ ...l, y: ys[i] }))
}

const BAND = { conservative: [1, 2], moderate: [3, 3], aggressive: [4, 5] } as const

/** Needle angle in degrees from straight up: -72 (calmest) to 72 (wildest), kept inside the level's band. */
export function gaugeAngle(level: Specs['risk']['level'], score: number): number {
  const [lo, hi] = BAND[level]
  return (Math.min(hi, Math.max(lo, Math.round(score))) - 3) * 36
}

/** Seesaw tilt in degrees; positive means the "reality" end sits lower (carries the weight). */
export function seesawTilt(verdict: Specs['buy_low']['verdict']): number {
  return { cheap_can_get_cheaper: 12, wait_for_proof: 8, strength_can_continue: 10, take_profits: 6, fair_price: 0 }[verdict]
}

/** A price line over the nights, with the y of each reference level on the same scale and the x, y of every night. */
export function sparkPath(points: number[], width: number, height: number, refs: Partial<Record<FactKey, number | null>> = {}) {
  const values = [...points, ...Object.values(refs).filter(finite)]
  if (!values.length) return { path: '', refs: {} as Partial<Record<FactKey, number>>, dots: [] as { x: number; y: number }[] }
  const min = Math.min(...values)
  const span = Math.max(...values) - min
  const y = (v: number) => (span ? height - ((v - min) / span) * height : height / 2)
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * width : width / 2)
  const path = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const placed = Object.fromEntries(Object.entries(refs).filter(([, v]) => finite(v)).map(([k, v]) => [k, y(v as number)]))
  const dots = points.map((v, i) => ({ x: x(i), y: y(v) }))
  return { path, refs: placed as Partial<Record<FactKey, number>>, dots }
}

export type ProsePart = { kind: 'text'; text: string } | { kind: 'slot'; key: FactKey }

/** Splits a sentence on its inline {fact_key} slots, so the app can fill the real numbers where {fact_key} stands. */
export function splitProse(text: string): ProsePart[] {
  const out: ProsePart[] = []
  let last = 0
  for (const m of text.matchAll(/\{([a-z0-9_]+)\}/g)) {
    const key = FACT_KEYS.find((k) => k === m[1])
    if (m.index! > last) out.push({ kind: 'text', text: text.slice(last, m.index) })
    out.push(key ? { kind: 'slot', key } : { kind: 'text', text: text.slice(m.index!, m.index! + m[0].length) })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  // The saved text has a space on each side of a slot ("is {price} ."): none belongs before punctuation.
  return out.map((p, i) => (p.kind === 'text' && out[i - 1]?.kind === 'slot' ? { ...p, text: p.text.replace(/^\s+(?=[.,;:!?)])/, '') } : p)).filter((p) => p.kind === 'slot' || p.text)
}
