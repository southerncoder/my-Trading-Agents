import { describe, expect, it } from 'vitest'
import { PROFESSOR_SECTIONS } from '../professorSections'
import { TEMPLATES } from './templates'
import { parseInfographics } from './spec'

// The golden sample both services validate. Absent only in a container build, where tests do not run.
const files = import.meta.glob('../../../../../trading-agents/tests/fixtures/professor-infographics.sample.json', { eager: true, import: 'default' })
const sample = Object.values(files)[0] as { sections: Record<string, Record<string, unknown>> }

describe('parseInfographics', () => {
  it('reads all seven slides of the golden sample', () => {
    expect(Object.keys(parseInfographics(sample)!.sections)).toEqual(PROFESSOR_SECTIONS.map((s) => s.id))
  })
  it('drops only the broken slide', () => {
    const broken = { ...sample, sections: { ...sample.sections, risk: { headline: 'x' } } }
    expect(Object.keys(parseInfographics(broken)!.sections)).not.toContain('risk')
    expect(Object.keys(parseInfographics(broken)!.sections)).toHaveLength(6)
  })
  it('keeps a slide whose story is malformed, without the story', () => {
    const timing = sample.sections.timing as { story: { panels: unknown[] } }
    expect(parseInfographics(sample)!.sections.timing!.story?.panels).toHaveLength(3)
    const broken = { ...sample, sections: { ...sample.sections, timing: { ...timing, story: { ...timing.story, panels: timing.story.panels.slice(0, 2) } } } }
    const timingSlide = parseInfographics(broken)!.sections.timing!
    expect(timingSlide.headline).toBeTruthy()
    expect(timingSlide.story).toBeUndefined()
  })
  it('returns null for older nights and unknown shapes', () => {
    for (const raw of [null, undefined, 'text', {}, { ...sample, schema_version: 2 }, { ...sample, sections: {} }]) {
      expect(parseInfographics(raw)).toBeNull()
    }
  })
})

describe('templates', () => {
  it('has one for every registry entry', () => {
    for (const s of PROFESSOR_SECTIONS) expect(TEMPLATES[s.template], s.template).toBeTypeOf('function')
  })
})
