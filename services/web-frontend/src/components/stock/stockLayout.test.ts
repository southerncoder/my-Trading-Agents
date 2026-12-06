import { describe, expect, it } from 'vitest'
import { STOCK_TABS, defaultLayout, nextTab, readLayout, resolveLayout, revealOffset, tabFromParam, writeLayout } from './stockLayout'
import type { KeyValueStore } from '../learn/introSeen'

const memory = (): KeyValueStore => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

describe('stock page tabs', () => {
  it('has the six tabs in reading order, each with a unique id', () => {
    expect(STOCK_TABS.map((t) => t.id)).toEqual(['overview', 'reasoning', 'notices', 'street', 'company', 'financials'])
    expect(new Set(STOCK_TABS.map((t) => t.id)).size).toBe(STOCK_TABS.length)
  })
  it('opens on Overview unless the link names a real tab', () => {
    expect(tabFromParam(null)).toBe('overview')
    expect(tabFromParam('street')).toBe('street')
    expect(tabFromParam('nope')).toBe('overview')
    expect(tabFromParam('')).toBe('overview')
    // The Nights tab was folded into Overview; old links still land somewhere sensible.
    expect(tabFromParam('nights')).toBe('overview')
  })
  it('moves between tabs with the arrow keys and wraps at both ends', () => {
    expect(nextTab('overview', 'ArrowRight')).toBe('reasoning')
    expect(nextTab('financials', 'ArrowRight')).toBe('overview')
    expect(nextTab('overview', 'ArrowLeft')).toBe('financials')
    expect(nextTab('street', 'Home')).toBe('overview')
    expect(nextTab('street', 'End')).toBe('financials')
    expect(nextTab('street', 'Enter')).toBeNull()
  })
})

describe('stock page layout', () => {
  it('Learning starts on tabs and Detailed on the full scroll', () => {
    expect(defaultLayout('learning')).toBe('tabs')
    expect(defaultLayout('detailed')).toBe('scroll')
  })
  it('a saved choice beats the mode default, and a missing or odd one does not', () => {
    const s = memory()
    expect(readLayout(s)).toBeNull()
    expect(resolveLayout('learning', readLayout(s))).toBe('tabs')
    writeLayout(s, 'scroll')
    expect(readLayout(s)).toBe('scroll')
    expect(resolveLayout('learning', readLayout(s))).toBe('scroll')
    s.setItem('stock-layout', 'sideways')
    expect(readLayout(s)).toBeNull()
  })
  it('choosing the mode default again clears the saved choice', () => {
    const s = memory()
    writeLayout(s, 'scroll')
    writeLayout(s, null)
    expect(readLayout(s)).toBeNull()
  })
  it('survives blocked storage', () => {
    const blocked: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readLayout(blocked)).toBeNull()
    expect(() => writeLayout(blocked, 'tabs')).not.toThrow()
    expect(readLayout(null)).toBeNull()
  })
})

describe('revealOffset', () => {
  const bar = { scrollLeft: 0, width: 320 }
  it('leaves the bar alone when the tab is already fully visible', () => {
    expect(revealOffset(bar, { left: 20, width: 90 })).toBe(0)
  })
  it('scrolls right just enough to show a tab past the right edge, with a little room', () => {
    expect(revealOffset(bar, { left: 564, width: 70 })).toBe(564 + 70 - 320 + 16)
  })
  it('scrolls left to show a tab hidden on the left', () => {
    expect(revealOffset({ scrollLeft: 300, width: 320 }, { left: 120, width: 90 })).toBe(120 - 16)
  })
  it('never asks for a negative scroll', () => {
    expect(revealOffset({ scrollLeft: 40, width: 320 }, { left: 4, width: 90 })).toBe(0)
  })
})
