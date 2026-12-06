import { describe, expect, it } from 'vitest'
import type { NextFunction, Request, Response } from 'express'
import { validateInput } from './security.js'

function run(url: string, query: Record<string, string> = {}, body?: unknown) {
  let status = 200
  let passed = false
  const res = { status: (s: number) => ((status = s), res), json: () => res } as unknown as Response
  validateInput({ url, query, body } as unknown as Request, res, (() => (passed = true)) as NextFunction)
  return passed ? 'pass' : status
}

describe('validateInput', () => {
  it('lets ordinary words that contain "on...=" through', () => {
    expect(run('/api/nightly/backtest?calls=both&minConfidence=60', { calls: 'both', minConfidence: '60' })).toBe('pass')
  })
  it('blocks an event handler attribute and path traversal', () => {
    expect(run('/api/x?q=%3Cimg%20onerror%3Dx%3E', { q: '<img onerror=x>' })).toBe(400)
    expect(run('/api/../../etc/passwd')).toBe(400)
  })
  it('lets ordinary text with an ellipsis through: market titles end in "by...?"', () => {
    expect(run('/api/nightly/odds/us-links', {}, { bets: [{ title: 'Crude Oil all time high by...?' }] })).toBe('pass')
    expect(run('/api/x?q=by...', { q: 'Israel x Iran ceasefire continues through...?' })).toBe('pass')
    expect(run('/api/x', {}, { note: 'wait.. what' })).toBe('pass')
  })
  it('still blocks every form of climbing out of a directory', () => {
    for (const q of ['../etc/passwd', 'a/../b', '..\\windows\\win.ini', 'x/..', '..', '%2e%2e/secret', '..%2fsecret', '%2E%2E%5Csecret']) {
      expect(run('/api/x', { q }), q).toBe(400)
      expect(run('/api/x', {}, { path: q }), q).toBe(400)
    }
  })
  it('gives the same answer every time (no global-flag state between calls)', () => {
    const answers = Array.from({ length: 4 }, () => run('/api/x', { q: '<img onclick=alert(1)>' }))
    expect(answers).toEqual([400, 400, 400, 400])
  })
})
