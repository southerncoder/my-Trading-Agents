import { describe, expect, it } from 'vitest'
import { attentionSummary } from './attention'

describe('attentionSummary', () => {
  it('says nothing when the run was clean and every service answers', () => {
    expect(attentionSummary(['Calls: Buy now: 3', 'Took 71 minutes'], [{ ok: true }, { ok: true }])).toBeNull()
  })

  it('counts problems and things to check from the last run', () => {
    const lines = ['PROBLEMS: nightly-brief.ps1 threw: x', 'Step 3 FAILED for AMD', 'Watchlist changes rejected: KO (already on the watchlist)']
    expect(attentionSummary(lines, [])).toBe('2 problems in the last run, 1 to check')
  })

  it('uses the singular for one problem and leaves out zero counts', () => {
    expect(attentionSummary(['PROBLEMS: x'], [])).toBe('1 problem in the last run')
  })

  it('counts data services that did not answer', () => {
    expect(attentionSummary([], [{ ok: true }, { ok: false }, { ok: false }])).toBe('2 data services not answering')
    expect(attentionSummary([], [{ ok: false }])).toBe('1 data service not answering')
  })

  it('joins run and service notes', () => {
    expect(attentionSummary(['PROBLEMS: x'], [{ ok: false }])).toBe('1 problem in the last run, 1 data service not answering')
  })
})
