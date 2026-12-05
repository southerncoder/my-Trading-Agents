import { describe, expect, it } from 'vitest'
import type { HistoryRow } from '../../services/nightly'
import { weekLinkTargets } from './weekData'

const row = (ticker: string, vs: Record<string, number> = {}): HistoryRow => ({ ticker, date: '2026-12-01', label: 'Buy now', vs_spy: vs }) as unknown as HistoryRow

describe('weekLinkTargets', () => {
  it('links a scored ticker to the results card and an unscored one to its stock page', () => {
    const t = weekLinkTargets([row('KO', { '1': 0.01 }), row('PEP')], false)
    expect(t.find((l) => l.match === 'KO')).toMatchObject({ href: '#wk-results', exact: true })
    expect(t.find((l) => l.match === 'PEP')).toMatchObject({ href: '/stock/PEP', exact: true })
  })
  it('points SPY and "portfolios" at the portfolio chart only when it is drawn', () => {
    const rows = [row('KO', { '1': 0.01 })]
    expect(weekLinkTargets(rows, true).find((l) => l.match === 'SPY')?.href).toBe('#wk-portfolios')
    expect(weekLinkTargets(rows, true).find((l) => l.match === 'portfolios')?.href).toBe('#wk-portfolios')
    expect(weekLinkTargets(rows, false).find((l) => l.match === 'portfolios')).toBeUndefined()
  })
  it('links nights to the nightly chart and has nothing for an empty week', () => {
    expect(weekLinkTargets([row('KO')], false).find((l) => l.match === 'each night')?.href).toBe('#wk-nights')
    expect(weekLinkTargets([], true)).toEqual([])
  })
})
