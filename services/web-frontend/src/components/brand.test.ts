import { describe, expect, it } from 'vitest'
import { SLUG_ALIASES, KNOWN_SLUGS, badgeColor, knownIconSlug, simpleIconSlug } from './brand'

describe('simpleIconSlug', () => {
  it('follows the Simple Icons naming rules', () => {
    expect(simpleIconSlug('The Coca-Cola Company')).toBe('cocacola')
    expect(simpleIconSlug('NVIDIA Corporation')).toBe('nvidia')
    expect(simpleIconSlug('JPMorgan Chase & Co.')).toBe('jpmorganchase')
    expect(simpleIconSlug('Société Générale')).toBe('societegenerale')
  })
})

describe('badgeColor', () => {
  it('is stable per ticker', () => {
    expect(badgeColor('KO')).toBe(badgeColor('KO'))
  })
})

describe('knownIconSlug', () => {
  it('gives the slug only for logos that exist, so no request is made for the rest', () => {
    expect(knownIconSlug('NVIDIA Corporation')).toBe('nvidia')
    expect(knownIconSlug('The Coca-Cola Company')).toBe('cocacola')
    expect(knownIconSlug('AT&T Inc.')).toBe('atandt')
    expect(knownIconSlug('Microsoft Corporation')).toBeNull()
    expect(knownIconSlug('Walmart Inc.')).toBeNull()
    expect(knownIconSlug('Carnival Corporation & plc')).toBeNull()
  })
  it('maps names whose Simple Icons page uses a different word', () => {
    expect(knownIconSlug('Alphabet Inc.')).toBe('google')
    expect(knownIconSlug('Meta Platforms, Inc.')).toBe('meta')
  })
  it('every alias points at a known slug, and nothing unknown is returned', () => {
    for (const to of Object.values(SLUG_ALIASES)) expect(KNOWN_SLUGS.has(to), to).toBe(true)
    expect(knownIconSlug('')).toBeNull()
  })
})
