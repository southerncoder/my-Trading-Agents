import { describe, expect, it } from 'vitest'
import { STOCK_TABS, defaultLayout, nextTab, readLayout, resolveLayout, tabFromParam, writeLayout } from './stockLayout'
import type { KeyValueStore } from '../learn/introSeen'

const memory = (): KeyValueStore => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

describe('stock page tabs', () => {
  it('has the seven tabs in reading order, each with a unique id', () => {
    expect(STOCK_TABS.map((t) => t.id)).toEqual(['overview', 'reasoning', 'notices', 'street', 'company', 'financials', 'nights'])
    expect(new Set(STOCK_TABS.map((t) => t.id)).size).toBe(STOCK_TABS.length)
  })
  it('opens on Overview unless the link names a real tab', () => {
    expect(tabFromParam(null)).toBe('overview')
    expect(tabFromParam('street')).toBe('street')
    expect(tabFromParam('nope')).toBe('overview')
    expect(tabFromParam('')).toBe('overview')
  })
  it('moves between tabs with the arrow keys and wraps at both ends', () => {
    expect(nextTab('overview', 'ArrowRight')).toBe('reasoning')
    expect(nextTab('nights', 'ArrowRight')).toBe('overview')
    expect(nextTab('overview', 'ArrowLeft')).toBe('nights')
    expect(nextTab('street', 'Home')).toBe('overview')
    expect(nextTab('street', 'End')).toBe('nights')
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
