import { describe, expect, it } from 'vitest'
import { foldOpen, readMode, writeMode } from './viewMode'
import type { KeyValueStore } from './introSeen'

const fake = (init: Record<string, string> = {}): KeyValueStore => {
  const d = { ...init }
  return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v }, removeItem: (k) => { delete d[k] } }
}
const broken: KeyValueStore = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') }, removeItem: () => { throw new Error('x') } }

describe('view mode', () => {
  it('defaults to learning, remembers detailed, and ignores junk', () => {
    const s = fake()
    expect(readMode(s)).toBe('learning')
    writeMode(s, 'detailed')
    expect(readMode(s)).toBe('detailed')
    writeMode(s, 'learning')
    expect(readMode(s)).toBe('learning')
    expect(readMode(fake({ 'view-mode': 'everything' }))).toBe('learning')
  })
  it('survives blocked browser storage', () => {
    expect(readMode(broken)).toBe('learning')
    expect(() => writeMode(broken, 'detailed')).not.toThrow()
    expect(readMode(null)).toBe('learning')
  })
})

describe('foldOpen', () => {
  it('detailed opens every fold; learning keeps the page\'s own choice', () => {
    expect(foldOpen('detailed', false)).toBe(true)
    expect(foldOpen('detailed', true)).toBe(true)
    expect(foldOpen('learning', false)).toBe(false)
    expect(foldOpen('learning', true)).toBe(true)
  })
})
