import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, FONTS, PRESETS, contrastRatio, mixHex, parseSettings, readability, terminalTheme } from './terminal'

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for identical colors', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5)
  })
})

describe('presets', () => {
  it('all use valid hex colors and are readable on their own background', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      for (const c of Object.values(p.colors)) expect(c, id).toMatch(/^#[0-9a-f]{6}$/i)
      expect(contrastRatio(p.colors.text, p.colors.background), id).toBeGreaterThanOrEqual(7)
      expect(contrastRatio(p.colors.gain, p.colors.background), id).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.colors.loss, p.colors.background), id).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('defaults to amber on black', () => {
    expect(DEFAULT_SETTINGS.preset).toBe('amber')
    expect(DEFAULT_SETTINGS.colors.background).toBe('#000000')
    expect(DEFAULT_SETTINGS.colors.text.toLowerCase()).toBe('#ffb000')
  })
})

describe('parseSettings (what was saved in the browser)', () => {
  it('falls back to the default for nothing, junk, or a non-object', () => {
    for (const raw of [null, '', 'not json', '[1,2]', '42', 'null']) expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS)
  })
  it('keeps good values and replaces bad ones one by one', () => {
    const s = parseSettings(JSON.stringify({ preset: 'green', font: 'jetbrains', fontSize: 99, density: 'huge', colors: { background: '#001100', text: 'red', accent: '#abcdef' } }))
    expect(s.preset).toBe('green')
    expect(s.font).toBe('jetbrains')
    expect(s.fontSize).toBe(16)
    expect(s.density).toBe(DEFAULT_SETTINGS.density)
    expect(s.colors.background).toBe('#001100')
    expect(s.colors.text).toBe(DEFAULT_SETTINGS.colors.text)
    expect(s.colors.accent).toBe('#abcdef')
  })
  it('raises a tiny font size to 11', () => {
    expect(parseSettings(JSON.stringify({ fontSize: 2 })).fontSize).toBe(11)
  })
  it('accepts any installed font name but strips characters that could break out of the CSS', () => {
    const s = parseSettings(JSON.stringify({ font: 'custom', customFont: 'Cascadia Code"; } body { display:none' }))
    expect(s.customFont).toBe('Cascadia Code body  displaynone'.replace(/\s+/g, ' ').trim())
    expect(s.customFont).not.toMatch(/["{};]/)
  })
  it('treats an unknown font id as the default font', () => {
    expect(parseSettings(JSON.stringify({ font: 'comic-sans-9000' })).font).toBe(DEFAULT_SETTINGS.font)
  })
})

describe('readability', () => {
  it('passes the default and flags text that is too close to the background', () => {
    expect(readability(DEFAULT_SETTINGS).ok).toBe(true)
    const bad = { ...DEFAULT_SETTINGS, colors: { ...DEFAULT_SETTINGS.colors, text: '#101010' } }
    const r = readability(bad)
    expect(r.ok).toBe(false)
    expect(r.ratio).toBeLessThan(4.5)
  })
})

describe('terminalTheme', () => {
  it('maps gain and loss to bull and bear, accent to primary, and has no shadows or rounded corners', () => {
    const t = terminalTheme({ ...DEFAULT_SETTINGS, colors: { ...DEFAULT_SETTINGS.colors, gain: '#00ff00', loss: '#ff0000' } })
    expect(t.name).toBe('terminal')
    expect(t.colors.bull).toBe('#00ff00')
    expect(t.colors.bear).toBe('#ff0000')
    expect(t.colors.primary).toBe(DEFAULT_SETTINGS.colors.accent)
    expect(t.colors.background).toBe(DEFAULT_SETTINGS.colors.background)
    expect(t.shadows.md).toBe('none')
    expect(t.borderRadius.lg).toBe('0')
  })
  it('puts the chosen font first in every font slot and always falls back to monospace', () => {
    const f = FONTS.find((x) => x.id === 'jetbrains')!
    const t = terminalTheme({ ...DEFAULT_SETTINGS, font: 'jetbrains' })
    expect(t.fonts.primary.startsWith(f.stack.split(',')[0])).toBe(true)
    expect(t.fonts.mono).toMatch(/monospace$/)
    expect(terminalTheme({ ...DEFAULT_SETTINGS, font: 'custom', customFont: 'Cascadia Code' }).fonts.primary).toMatch(/^"Cascadia Code", /)
  })
  it('makes text steps fade toward the background', () => {
    const t = terminalTheme(DEFAULT_SETTINGS)
    expect(contrastRatio(t.colors.text.primary, t.colors.background)).toBeGreaterThan(contrastRatio(t.colors.text.muted, t.colors.background))
  })
})

describe('mixHex', () => {
  it('blends two colors', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixHex('#102030', '#102030', 0.3)).toBe('#102030')
  })
})

describe('terminalTheme faded text', () => {
  it('keeps secondary and muted text readable on the background for every preset', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      const t = terminalTheme({ ...DEFAULT_SETTINGS, preset: id as never, colors: p.colors })
      // Cards sit on a slightly lighter surface than the page, so both backgrounds must pass.
      for (const bg of [p.colors.background, t.colors.surface]) {
        expect(contrastRatio(t.colors.text.secondary, bg), id + ' secondary on ' + bg).toBeGreaterThanOrEqual(Math.min(12, contrastRatio(t.colors.text.primary, bg) - 0.5))
        expect(contrastRatio(t.colors.text.muted, bg), id + ' muted on ' + bg).toBeGreaterThanOrEqual(Math.min(11, contrastRatio(t.colors.text.primary, bg) - 0.5))
        expect(contrastRatio(t.colors.neutral, bg), id + ' neutral on ' + bg).toBeGreaterThanOrEqual(Math.min(11, contrastRatio(t.colors.text.primary, bg) - 0.5))
      }
    }
  })
})
