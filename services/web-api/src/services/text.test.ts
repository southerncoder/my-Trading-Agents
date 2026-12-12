import { describe, expect, it } from 'vitest'
import { cutText } from './text.js'

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

describe('cutText', () => {
  it('cuts plain text at the limit and leaves short text alone', () => {
    expect(cutText('abcdef', 3)).toBe('abc')
    expect(cutText('abc', 3)).toBe('abc')
    expect(cutText('abc', 10)).toBe('abc')
    expect(cutText('abc', 0)).toBe('')
  })

  it('never ends on the first half of an emoji: the whole emoji is left out instead', () => {
    const text = 'ab\u{1F4C8}cd' // the chart emoji is two UTF-16 units, at positions 2 and 3
    expect(cutText(text, 3)).toBe('ab')
    expect(cutText(text, 4)).toBe('ab\u{1F4C8}')
    for (let n = 0; n <= text.length + 1; n++) expect(LONE.test(cutText(text, n)), `cut at ${n}`).toBe(false)
  })

  it('what it returns survives JSON, so Postgres accepts it', () => {
    const cut = cutText('x'.repeat(399) + '\u{1F4C8}', 400)
    expect(JSON.stringify({ body: cut })).not.toMatch(/\\ud[89ab][0-9a-f]{2}/i)
  })
})
