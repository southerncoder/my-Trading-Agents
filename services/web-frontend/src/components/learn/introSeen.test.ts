import { describe, expect, it } from 'vitest'
import { isSeen, markSeen, unmarkSeen, type KeyValueStore } from './introSeen'

const fake = (init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } => {
  const data = { ...init }
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v }, removeItem: (k) => { delete data[k] } }
}
const broken: KeyValueStore = {
  getItem: () => { throw new Error('blocked') },
  setItem: () => { throw new Error('blocked') },
  removeItem: () => { throw new Error('blocked') },
}

describe('intro notes', () => {
  it('starts unseen, is seen once marked, and can be shown again', () => {
    const s = fake()
    expect(isSeen(s, 'portfolio-shadow')).toBe(false)
    markSeen(s, 'portfolio-shadow')
    expect(isSeen(s, 'portfolio-shadow')).toBe(true)
    expect(isSeen(s, 'portfolio-baseline')).toBe(false)
    unmarkSeen(s, 'portfolio-shadow')
    expect(isSeen(s, 'portfolio-shadow')).toBe(false)
  })

  it('treats blocked browser storage as unseen instead of failing, so the note simply stays open', () => {
    expect(isSeen(broken, 'x')).toBe(false)
    expect(() => markSeen(broken, 'x')).not.toThrow()
    expect(() => unmarkSeen(broken, 'x')).not.toThrow()
    expect(isSeen(null, 'x')).toBe(false)
  })
})
