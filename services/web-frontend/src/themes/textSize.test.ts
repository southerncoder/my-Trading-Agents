import { describe, expect, it } from 'vitest'
// The web-frontend tsconfig has no Node types, but vitest runs under Node, so read the stylesheet from disk.
// @ts-expect-error TS2591: Node types are not installed for this package
import { readFileSync } from 'node:fs'

describe('smallest text size', () => {
  it('keeps Tailwind\'s "text-xs" at 13px or larger so descriptive text stays readable', () => {
    const css: string = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const m = css.match(/--text-xs:\s*([\d.]+)rem/)
    expect(m, '--text-xs must be set in the @theme block').not.toBeNull()
    expect(Number(m![1]) * 16).toBeGreaterThanOrEqual(13)
  })
})
