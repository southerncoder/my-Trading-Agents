import { describe, expect, it } from 'vitest'
import { groupId, groupStages } from './analysisStages'
import { pickLinkTargets } from './pickLinks'

describe('pickLinkTargets', () => {
  const groups = groupStages({ market: 'm', bull: 'b', pm: 'p' })

  it('points the trigger, walk-away and risk/reward words at the plan', () => {
    const t = pickLinkTargets([])
    for (const w of ['trigger', 'walk away', 'walk-away', 'risk/reward']) expect(t.find((l) => l.match === w)?.href).toBe('#plan')
  })
  it('points each report group and each stage at its own anchor', () => {
    const t = pickLinkTargets(groups)
    expect(t.find((l) => l.match === 'The debate')?.href).toBe(`#${groupId('The debate')}`)
    const stage = groups[0].stages[0]
    expect(t.find((l) => l.match === stage.title)?.href).toBe(`#stage-${stage.key}`)
  })
  it('has no duplicate matches, so nothing links two ways', () => {
    const t = pickLinkTargets(groups).map((l) => l.match.toLowerCase())
    expect(new Set(t).size).toBe(t.length)
  })
})
