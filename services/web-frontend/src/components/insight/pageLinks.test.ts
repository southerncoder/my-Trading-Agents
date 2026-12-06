import { describe, expect, it } from 'vitest'
import { rowLinkTargets, stockAnchorTab, stockLinkTargets } from './pageLinks'

describe('stockLinkTargets', () => {
  it('sends trigger and walk-away words to the levels, confidence to the night-by-night chart', () => {
    const t = stockLinkTargets()
    for (const w of ['trigger', 'walk away', 'walk-away']) expect(t.find((l) => l.match === w)?.href).toBe('#levels-heading')
    expect(t.find((l) => l.match === 'confidence')?.href).toBe('#timeline-heading')
  })
})

describe('rowLinkTargets', () => {
  it('namespaces anchors by prefix so two open rows never collide', () => {
    const a = rowLinkTargets('rd-a', true)
    const b = rowLinkTargets('rd-b', true)
    expect(a.find((l) => l.match === 'trigger')?.href).toBe('#rd-a-levels')
    expect(b.find((l) => l.match === 'trigger')?.href).toBe('#rd-b-levels')
  })
  it('links "risks" only when the row has a risks block to land on', () => {
    expect(rowLinkTargets('p', true).find((l) => l.match === 'risks')?.href).toBe('#p-risks')
    expect(rowLinkTargets('p', false).find((l) => l.match === 'risks')).toBeUndefined()
  })
})

describe('stockAnchorTab', () => {
  it('names the tab each stock-page anchor lives on, so a link from another tab can switch first', () => {
    for (const id of ['call-heading', 'price-heading', 'levels-heading', 'timeline-heading', 'trail-heading', 'history-heading']) expect(stockAnchorTab(id)).toBe('overview')
    expect(stockAnchorTab('nope')).toBeUndefined()
  })
})
