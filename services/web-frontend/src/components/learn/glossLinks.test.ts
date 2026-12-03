import { describe, expect, it } from 'vitest'
import { ENTRY } from './glossary'
import { createGlosser, glossSegments, PHRASES } from './glossLinks'

describe('glossSegments', () => {
  it('links a known word and leaves the rest as plain text', () => {
    const seg = glossSegments('The RSI is at 52 today.')
    expect(seg.map((s) => s.text).join('')).toBe('The RSI is at 52 today.')
    expect(seg.find((s) => s.id)).toMatchObject({ text: 'RSI', id: 'rsi' })
  })

  it('matches whole words only, ignoring case', () => {
    expect(glossSegments('The dividends were cut.').some((s) => s.id)).toBe(false)
    expect(glossSegments('A Dividend was declared.').find((s) => s.id)?.id).toBe('dividend')
    expect(glossSegments('Pesticide maker').some((s) => s.id)).toBe(false)
  })

  it('links each word once per pass, using a shared seen set across calls', () => {
    const seen = new Set<string>()
    const a = glossSegments('RSI rose. RSI fell.', seen)
    expect(a.filter((s) => s.id)).toHaveLength(1)
    expect(a.map((s) => s.text).join('')).toBe('RSI rose. RSI fell.')
    const b = glossSegments('RSI again.', seen)
    expect(b.some((s) => s.id)).toBe(false)
  })

  it('prefers the longer phrase', () => {
    const seg = glossSegments('A dead cat bounce is not a reversal.')
    expect(seg.find((s) => s.id === 'dead-cat-bounce')?.text).toBe('dead cat bounce')
    expect(seg.find((s) => s.id === 'reversal')?.text).toBe('reversal')
  })

  it('a glosser gives the same answer when React renders the same text twice', () => {
    const gloss = createGlosser()
    const first = gloss('The RSI is up.')
    const again = gloss('The RSI is up.')
    expect(again).toEqual(first)
    expect(again.some((s) => s.id === 'rsi')).toBe(true)
    // A different passage later in the write-up no longer links the same word.
    expect(gloss('RSI fell.').some((s) => s.id)).toBe(false)
  })

  it('only uses phrases that point at real glossary entries', () => {
    for (const id of Object.keys(PHRASES)) expect(ENTRY[id], id).toBeDefined()
  })

  it('returns the text untouched when nothing matches or the text is empty', () => {
    expect(glossSegments('')).toEqual([])
    expect(glossSegments('Nothing here.')).toEqual([{ text: 'Nothing here.' }])
  })
})
