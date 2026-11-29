import { describe, expect, it } from 'vitest'
import { groupStages, rewardRisk } from './analysisStages'

describe('groupStages', () => {
  const full = {
    market: 'm', social: 's', news: 'n', fundamentals: 'f', bull: 'bu', bear: 'be', research_manager: 'rm', trader: 't',
    aggressive: 'a', conservative: 'c', neutral: 'ne', pm: 'p',
  }

  it('puts the stages in pipeline order under plain-English group names', () => {
    const g = groupStages(full)
    expect(g.map((x) => x.title)).toEqual(['The four analysts', 'The debate', 'Manager and trader', 'The risk panel', 'The final call'])
    expect(g[0].stages.map((s) => s.key)).toEqual(['market', 'social', 'news', 'fundamentals'])
    expect(g.flatMap((x) => x.stages).length).toBe(12)
  })

  it('never drops text: unknown stages go under "Other", and only truly empty ones are left out', () => {
    const g = groupStages({ ...full, learning_trader: 'lt notes', pm_json: '', news: '   ' })
    const keys = g.flatMap((x) => x.stages.map((s) => s.key))
    expect(keys).toContain('learning_trader')
    expect(keys).not.toContain('pm_json')
    expect(keys).not.toContain('news')
    expect(g[g.length - 1]).toMatchObject({ title: 'Other', stages: [{ key: 'learning_trader', text: 'lt notes' }] })
  })

  it('shows a stage that was stored as structured data (the PM\'s JSON) as readable text instead of failing', () => {
    const g = groupStages({ ...full, pm_json: { decision: 'HOLD', confidence: 0.6 } })
    const other = g[g.length - 1]
    expect(other.title).toBe('Other')
    expect(other.stages[0]).toMatchObject({ key: 'pm_json', text: expect.stringContaining('"decision": "HOLD"') })
  })

  it('returns no groups when nothing was stored', () => {
    expect(groupStages(null)).toEqual([])
    expect(groupStages({})).toEqual([])
  })
})

describe('rewardRisk', () => {
  it('compares the distance to the target with the distance to the walk-away price', () => {
    expect(rewardRisk(100, 95, 110)).toBe(2)
    expect(rewardRisk(100, 90, 105)).toBe(0.5)
  })
  it('says nothing when a number is missing or there is no risk to divide by', () => {
    expect(rewardRisk(null, 95, 110)).toBeNull()
    expect(rewardRisk(100, null, 110)).toBeNull()
    expect(rewardRisk(100, 100, 110)).toBeNull()
  })
})
