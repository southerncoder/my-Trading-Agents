import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { themes } from './index'
import { contrastRatio } from './terminal'

// Small grey text is the hardest thing to read, so every step of text must reach 7:1 (WCAG AAA) on the page
// background and on a card, in every theme. Backgrounds that are gradients or translucent are tested at their
// worst (lightest, for a dark theme) flat colour.
const FLAT: Record<string, { page: string; card: string }> = {
  southerncoding: { page: '#1e293b', card: '#1e293b' },
  paper: { page: '#f6f1e7', card: '#fffdf9' },
  material: { page: '#fafafa', card: '#ffffff' },
}

describe('theme text is readable at small sizes', () => {
  for (const [name, bg] of Object.entries(FLAT)) {
    const t = themes[name as keyof typeof themes].colors
    for (const [where, color] of Object.entries(bg)) {
      it(`${name}: secondary, muted and neutral text reach 7:1 on the ${where}`, () => {
        expect(contrastRatio(t.text.primary, color), 'primary').toBeGreaterThanOrEqual(7)
        expect(contrastRatio(t.text.secondary, color), 'secondary').toBeGreaterThanOrEqual(7)
        expect(contrastRatio(t.text.muted, color), 'muted').toBeGreaterThanOrEqual(7)
        expect(contrastRatio(t.neutral, color), 'neutral').toBeGreaterThanOrEqual(7)
      })
    }
  }
})

describe('gain and loss text on a light page', () => {
  it('uses darker good and bad colours that reach 7:1 on white and on the page background', () => {
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const m = css.match(/:root\[data-mode='light'\]\s*\{\s*--tone-good:\s*(#[0-9a-fA-F]{6});\s*--tone-bad:\s*(#[0-9a-fA-F]{6});/)
    expect(m, 'a light-mode --tone-good / --tone-bad rule in index.css').not.toBeNull()
    for (const colour of [m![1], m![2]]) {
      for (const bg of ['#ffffff', '#fafafa', '#f6f1e7']) expect(contrastRatio(colour, bg), `${colour} on ${bg}`).toBeGreaterThanOrEqual(7)
    }
  })
})
