import { describe, expect, it } from 'vitest'
import type { Order } from '../../services/portfolio'
import { groupOrders } from './orderGroups'

const order = (o: Partial<Order>): Order =>
  ({ id: 1, ticker: 'KO', direction: 'long', intent: 'open', kind: 'trigger', trigger_price: 110, trigger_when: 'above', amount: 500, quantity: null, status: 'pending', created_on: '2026-11-20', expires_on: '2026-12-10', filled_on: null, fill_price: null, source: 'shadow', note: null, last_close: 100, atr: 5, ...o }) as Order

describe('groupOrders', () => {
  it('splits waiting orders into next-open, breakout and pullback, nearest first, with the distance in percent and typical days', () => {
    const g = groupOrders([
      order({ id: 1, ticker: 'FAR', trigger_price: 130 }),
      order({ id: 2, ticker: 'NEAR', trigger_price: 102 }),
      order({ id: 3, ticker: 'DIP', trigger_when: 'below', trigger_price: 95 }),
      order({ id: 4, ticker: 'NOW', kind: 'market', trigger_price: null, trigger_when: null }),
      order({ id: 5, ticker: 'SELL', intent: 'close', kind: 'market', trigger_price: null, trigger_when: null }),
    ])
    expect(g.map((x) => [x.key, x.rows.length])).toEqual([['open', 2], ['breakout', 2], ['pullback', 1]])
    const breakout = g.find((x) => x.key === 'breakout')!
    expect(breakout.rows.map((r) => r.order.ticker)).toEqual(['NEAR', 'FAR'])
    expect(breakout.rows[0]).toMatchObject({ pct: 2, days: 0.4 })
    expect(g.find((x) => x.key === 'pullback')!.rows[0]).toMatchObject({ pct: -5, days: 1 })
  })

  it('keeps every order: one with no last close or no ATR is listed with the missing numbers left empty, after the ones with a distance', () => {
    const g = groupOrders([order({ id: 1, ticker: 'NOCLOSE', last_close: null }), order({ id: 2, ticker: 'NOATR', atr: null }), order({ id: 3, ticker: 'OK', trigger_price: 120 })])
    const rows = g.find((x) => x.key === 'breakout')!.rows
    expect(rows.map((r) => r.order.ticker)).toEqual(['NOATR', 'OK', 'NOCLOSE'])
    expect(rows[0]).toMatchObject({ pct: 10, days: null })
    expect(rows[2]).toMatchObject({ pct: null, days: null })
  })

  it('falls back to a last close the page already has when the order has none, and leaves empty groups out', () => {
    const g = groupOrders([order({ last_close: null })], (t) => (t === 'KO' ? 105 : undefined))
    expect(g).toHaveLength(1)
    expect(g[0].rows[0].pct).toBeCloseTo(4.76, 1)
  })

  it('returns nothing when there are no orders', () => {
    expect(groupOrders([])).toEqual([])
  })
})
