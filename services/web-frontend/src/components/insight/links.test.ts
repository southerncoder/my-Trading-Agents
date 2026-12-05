import { describe, expect, it } from 'vitest'
import { linkSegments } from './links'

const join = (segs: { text: string }[]) => segs.map((s) => s.text).join('')

describe('linkSegments firstOnly', () => {
  it('links only the first mention of each target, and still keeps every character', () => {
    const text = 'SPY up, SPY down, and KO beat SPY; KO again.'
    const segs = linkSegments(text, [{ match: 'SPY', href: '#a', exact: true }, { match: 'KO', href: '#b', exact: true }], { firstOnly: true })
    expect(segs.filter((s) => s.href).map((s) => s.href)).toEqual(['#a', '#b'])
    expect(join(segs)).toBe(text)
  })
})

describe('linkSegments', () => {
  it('links a whole-word, case-sensitive match and leaves look-alikes alone', () => {
    const segs = linkSegments('AMD rose, AMDX did not, amd is lower case.', [{ match: 'AMD', href: '#wk-AMD', exact: true }])
    expect(segs.filter((s) => s.href)).toEqual([{ text: 'AMD', href: '#wk-AMD' }])
  })

  it('matches a phrase without regard to case when it is not exact', () => {
    const segs = linkSegments('Calls that Beat SPY did better.', [{ match: 'beat SPY', href: '#wk-results' }])
    expect(segs.filter((s) => s.href)).toEqual([{ text: 'Beat SPY', href: '#wk-results' }])
  })

  it('prefers the longest match where two overlap', () => {
    const segs = linkSegments('Three calls beat SPY.', [
      { match: 'SPY', href: '#a', exact: true },
      { match: 'beat SPY', href: '#b' },
    ])
    expect(segs.filter((s) => s.href)).toEqual([{ text: 'beat SPY', href: '#b' }])
  })

  it('never loses or reorders text', () => {
    const text = 'KO and PEP held; KO fell. (KO), PEP!'
    const segs = linkSegments(text, [{ match: 'KO', href: '#k', exact: true }, { match: 'PEP', href: '#p', exact: true }])
    expect(join(segs)).toBe(text)
    expect(segs.filter((s) => s.href).map((s) => s.text)).toEqual(['KO', 'PEP', 'KO', 'KO', 'PEP'])
  })

  it('returns the text untouched when there is nothing to link', () => {
    expect(linkSegments('Nothing here.', [])).toEqual([{ text: 'Nothing here.' }])
    expect(linkSegments('', [{ match: 'KO', href: '#k', exact: true }])).toEqual([])
  })

  it('treats regex characters in a match as plain text', () => {
    const segs = linkSegments('Use P/E (trailing) carefully.', [{ match: 'P/E (trailing)', href: '#pe' }])
    expect(segs.filter((s) => s.href)).toEqual([{ text: 'P/E (trailing)', href: '#pe' }])
  })
})
