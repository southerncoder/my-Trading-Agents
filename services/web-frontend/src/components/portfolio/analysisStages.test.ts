import verdictCasesRaw from '../../../../../tools/fixtures/verdict-cases.json?raw'
import { describe, expect, it } from 'vitest'
import { groupId, groupStages, pageIndex, parseVerdict, rewardRisk, verdictChips } from './analysisStages'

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

describe('pageIndex (the sticky "on this page" list)', () => {
  const groups = groupStages({ market: 'm', bull: 'b', pm: 'p' })
  it('lists the plan, the review when there is one, then each analysis group in order', () => {
    expect(pageIndex(groups, true).map((e) => e.label)).toEqual(["Professor's review", 'The plan', 'The four analysts', 'The debate', 'The final call'])
  })
  it('puts the written insight first: why the call, then the review, then the plan', () => {
    expect(pageIndex(groups, true, true).slice(0, 3).map((e) => e.id)).toEqual(['why', 'review', 'plan'])
  })
  it('leaves the review out when the call has none', () => {
    expect(pageIndex(groups, false).map((e) => e.id)).not.toContain('review')
  })
  it('gives every entry a unique id that matches the group anchor', () => {
    const ids = pageIndex(groups, true).map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain(groupId('The debate'))
    expect(groupId('The debate')).toBe('group-the-debate')
  })
  it('still lists the plan when the full reports were not saved', () => {
    expect(pageIndex([], false).map((e) => e.id)).toEqual(['plan'])
  })
})

describe('parseVerdict', () => {
  it('reads the own stage VERDICT line, with or without confidence and markdown', () => {
    expect(parseVerdict('text\nVERDICT: BULLISH; CONFIDENCE: 7\nENTRY STANCE: WAIT')).toEqual({ verdict: 'bullish', confidence: 7, stated: true })
    expect(parseVerdict('**VERDICT: bearish**')).toEqual({ verdict: 'bearish', confidence: null, stated: true })
  })
  it('uses the last VERDICT line when there are several', () => {
    expect(parseVerdict('VERDICT: BULLISH; CONFIDENCE: 9\n...\nVERDICT: NEUTRAL; CONFIDENCE: 4')?.verdict).toBe('neutral')
  })
  it('falls back to an outlook or recommendation line and marks it as a guess', () => {
    expect(parseVerdict('- **Overall Social Sentiment Outlook:** Bullish (Short-term).')).toEqual({ verdict: 'bullish', confidence: null, stated: false })
    expect(parseVerdict('- **Recommendation**: BUY')).toEqual({ verdict: 'bullish', confidence: null, stated: false })
    expect(parseVerdict('- **Recommendation**: SELL')?.verdict).toBe('bearish')
  })
  it('returns null rather than guessing when nothing says', () => {
    expect(parseVerdict('Some prose with no stance.')).toBeNull()
    expect(parseVerdict('')).toBeNull()
  })
})

describe('verdictChips', () => {
  it('lists every known layer in pipeline order, with null where no verdict can be read', () => {
    const chips = verdictChips({ market: 'VERDICT: NEUTRAL; CONFIDENCE: 6', pm: JSON.stringify({ decision: 'HOLD', confidence: 0.6 }) })
    expect(chips.map((c) => c.key)).toEqual(['market', 'social', 'news', 'fundamentals', 'bull', 'bear', 'research_manager', 'trader', 'aggressive', 'conservative', 'neutral', 'pm'])
    expect(chips[0].v).toEqual({ verdict: 'neutral', confidence: 6, stated: true })
    expect(chips[1].v).toBeNull()
    expect(chips[11].v).toEqual({ verdict: 'neutral', confidence: 6, stated: true })
  })
  it('reads the portfolio manager verdict from the stored pm_json when the pm text has none', () => {
    const chips = verdictChips({ pm: 'long prose, no verdict line', pm_json: { decision: 'BUY', confidence: 0.7 } })
    expect(chips.find((c) => c.key === 'pm')?.v).toEqual({ verdict: 'bullish', confidence: 7, stated: true })
  })
  it('returns no chips when there is no stored analysis', () => {
    expect(verdictChips(null)).toEqual([])
  })
})
/** The same cases are run by the Python archiver (tools/test_archive_run.py). Change both or neither. */
describe('shared verdict cases (tools/fixtures/verdict-cases.json)', () => {
  type Expect = { verdict: string; confidence: number | null; stated: boolean } | null
  const cases = JSON.parse(verdictCasesRaw) as {
    parse: { name: string; text: string; expect: Expect }[]
    pm: { name: string; stored: Record<string, unknown>; expect: Expect }[]
  }

  it.each(cases.parse.map((c) => [c.name, c] as const))('parseVerdict: %s', (_n, c) => {
    expect(parseVerdict(c.text)).toEqual(c.expect)
  })

  it.each(cases.pm.map((c) => [c.name, c] as const))('verdictChips pm: %s', (_n, c) => {
    expect(verdictChips(c.stored).find((chip) => chip.key === 'pm')?.v ?? null).toEqual(c.expect)
  })
})
