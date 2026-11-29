import { describe, expect, it } from 'vitest'
import { ENTRY, GLOSSARY } from './glossary'

describe('glossary', () => {
  it('has unique ids and every "see also" points at a real entry', () => {
    expect(new Set(GLOSSARY.map((e) => e.id)).size).toBe(GLOSSARY.length)
    for (const e of GLOSSARY) for (const id of e.seeAlso ?? []) expect(ENTRY[id], `${e.id} -> ${id}`).toBeDefined()
  })
})

describe('glossary sources', () => {
  it('every word links to a beginner source, or says plainly that it is this app\'s own word', () => {
    for (const e of GLOSSARY) {
      const ok = e.appWord === true || (e.sources ?? []).length > 0
      expect(ok, `${e.id} needs a source or appWord`).toBe(true)
      for (const s of e.sources ?? []) expect(s.url, e.id).toMatch(/^https:\/\//)
    }
  })
  it('covers the chart and company words a novice meets', () => {
    for (const id of ['market-order', 'risk-reward', 'breakout', 'pullback', 'support-resistance', 'moving-average', 'rsi', 'volume', 'pe', 'bull-bear', 'etf', 'paper-trading', 'hold'])
      expect(ENTRY[id], id).toBeDefined()
  })
})

describe('timingTitle', () => {
  it('asks the question that fits the call', async () => {
    const { timingTitle } = await import('./glossary')
    expect(timingTitle('Buy now')).toBe('Why act now?')
    expect(timingTitle('Buy if price reaches trigger')).toBe('Why wait for the trigger?')
    expect(timingTitle('Exit')).toBe('Why sell now?')
    expect(timingTitle('Trim')).toBe('Why sell now?')
    expect(timingTitle('Wait')).toBe('Why not act yet?')
  })
})
