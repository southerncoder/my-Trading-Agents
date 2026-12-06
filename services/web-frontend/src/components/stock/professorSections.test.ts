import { describe, expect, it } from 'vitest'
import { BODY_SECTIONS, PROFESSOR_SECTIONS, REVIEW_SECTIONS, titleOf } from './professorSections'

describe('professor section registry', () => {
  it('lists the seven parts in slide order', () => {
    expect(PROFESSOR_SECTIONS.map((s) => s.id)).toEqual(['summary', 'timing', 'figures', 'buy_low', 'risk', 'portfolio', 'trend'])
  })
  it('maps review fields, with summary first and no field for the trend', () => {
    expect(REVIEW_SECTIONS.map((s) => s.reviewKey)).toEqual(['summary', 'why_not_before_flag', 'figures_explained', 'buy_low_sell_high', 'risk_temperament', 'portfolio_fit'])
    expect(BODY_SECTIONS[0].id).toBe('timing')
  })
  it('titles the timing part by the call', () => {
    expect(titleOf(BODY_SECTIONS[0].title, 'Wait for trigger')).toBe('Why wait for the trigger?')
    expect(titleOf(BODY_SECTIONS[1].title, 'Wait for trigger')).toBe('The figures, explained')
  })
})
