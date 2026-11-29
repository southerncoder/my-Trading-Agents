import type { Order } from '../../services/portfolio'

export interface OrderRow {
  order: Order
  /** Percent from the last close to the trigger (positive: the price must rise). Null when there is no last close. */
  pct: number | null
  /** The same distance in typical days (ATR). Null when the call's ATR was not saved. */
  days: number | null
}
export interface OrderGroup {
  key: 'open' | 'breakout' | 'pullback'
  title: string
  help: string
  /** Glossary id for the group's word. */
  term: string
  rows: OrderRow[]
}

const META: Record<OrderGroup['key'], Omit<OrderGroup, 'rows' | 'key'>> = {
  open: { title: 'At the next open', help: 'Fill at whatever the price is when trading starts.', term: 'market-order' },
  breakout: { title: 'Waiting for a rise', help: 'Fill only if the price climbs to the trigger (a breakout).', term: 'breakout' },
  pullback: { title: 'Waiting for a dip', help: 'Fill only if the price falls to the trigger (a pullback).', term: 'pullback' },
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d

/**
 * Groups waiting orders by what they wait for, nearest to filling first. Every order is kept: one without a last
 * close or ATR is still listed, after the ones that have a distance. Empty groups are left out.
 */
export function groupOrders(orders: Order[], fallbackClose?: (ticker: string) => number | undefined): OrderGroup[] {
  const rows: Record<OrderGroup['key'], OrderRow[]> = { open: [], breakout: [], pullback: [] }
  for (const o of orders) {
    const waits = o.intent !== 'close' && o.trigger_price !== null && o.trigger_price !== undefined
    const key: OrderGroup['key'] = !waits ? 'open' : o.trigger_when === 'below' ? 'pullback' : 'breakout'
    const last = o.last_close ?? fallbackClose?.(o.ticker) ?? null
    const trig = waits ? (o.trigger_price as number) : null
    const pct = trig !== null && last ? round(((trig - last) / last) * 100, 2) : null
    const days = trig !== null && last && o.atr ? round(Math.abs(trig - last) / o.atr) : null
    rows[key].push({ order: o, pct, days })
  }
  const dist = (r: OrderRow) => (r.pct === null ? Infinity : Math.abs(r.pct))
  return (Object.keys(META) as OrderGroup['key'][])
    .map((key) => ({ key, ...META[key], rows: rows[key].sort((a, b) => dist(a) - dist(b) || a.order.id - b.order.id) }))
    .filter((g) => g.rows.length)
}
