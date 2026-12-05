import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, visibleCount } from './historyRows'

describe('visibleCount', () => {
  it('shows the latest few nights when there are many', () => {
    expect(visibleCount(12, 0, false)).toBe(HISTORY_LIMIT)
  })

  it('shows everything when there are no more than the limit', () => {
    expect(visibleCount(HISTORY_LIMIT, 0, false)).toBe(HISTORY_LIMIT)
    expect(visibleCount(3, 1, false)).toBe(3)
    expect(visibleCount(0, -1, false)).toBe(0)
  })

  it('keeps the selected night on screen even when it is an older one', () => {
    expect(visibleCount(12, 9, false)).toBe(10)
  })

  it('shows every night once expanded', () => {
    expect(visibleCount(12, 0, true)).toBe(12)
  })

  it('ignores a selection that is not in the list', () => {
    expect(visibleCount(12, -1, false)).toBe(HISTORY_LIMIT)
  })
})
