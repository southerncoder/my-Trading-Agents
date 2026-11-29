import { describe, expect, it } from 'vitest'
import { FUNCTION_KEYS, parseCommand } from './commands'

describe('parseCommand', () => {
  it('goes to a stock page for a ticker, any case', () => {
    expect(parseCommand('spgi')).toEqual({ kind: 'go', path: '/stock/SPGI' })
    expect(parseCommand('  BRK.B ')).toEqual({ kind: 'go', path: '/stock/BRK.B' })
  })
  it('goes to a page by name or alias', () => {
    expect(parseCommand('today')).toEqual({ kind: 'go', path: '/' })
    expect(parseCommand('Portfolios')).toEqual({ kind: 'go', path: '/portfolios' })
    expect(parseCommand('results')).toEqual({ kind: 'go', path: '/results' })
    expect(parseCommand('weekly review')).toEqual({ kind: 'go', path: '/reviews' })
  })
  it('lets a page name win over a ticker that spells the same', () => {
    expect(parseCommand('picks')).toEqual({ kind: 'go', path: '/picks' })
  })
  it('accepts "stock AAPL" and "go picks" forms', () => {
    expect(parseCommand('stock aapl')).toEqual({ kind: 'go', path: '/stock/AAPL' })
    expect(parseCommand('go picks')).toEqual({ kind: 'go', path: '/picks' })
  })
  it('returns help, empty and unknown', () => {
    expect(parseCommand('help')).toEqual({ kind: 'help' })
    expect(parseCommand('?')).toEqual({ kind: 'help' })
    expect(parseCommand('   ')).toEqual({ kind: 'empty' })
    expect(parseCommand('what is this!!')).toEqual({ kind: 'unknown', text: 'what is this!!' })
  })
})

describe('FUNCTION_KEYS', () => {
  it('never uses keys the browser needs (refresh, address bar, fullscreen, devtools, menu)', () => {
    for (const k of FUNCTION_KEYS) expect(['F5', 'F6', 'F10', 'F11', 'F12']).not.toContain(k.key)
  })
  it('has unique keys that point at real pages', () => {
    expect(new Set(FUNCTION_KEYS.map((k) => k.key)).size).toBe(FUNCTION_KEYS.length)
    for (const k of FUNCTION_KEYS) expect(k.href.startsWith('/')).toBe(true)
  })
})
