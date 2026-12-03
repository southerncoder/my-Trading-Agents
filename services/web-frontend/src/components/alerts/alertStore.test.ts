import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestAlertBadge, resetAlertStore } from './alertStore'

const reply = (data: unknown, unavailable: string[] = []) => ({ ok: true, json: async () => ({ data, unavailable }) }) as unknown as Response

describe('alert badge store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetAlertStore()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('does not send the same tickers again while a batch is still in flight', async () => {
    let finish!: (r: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (finish = r)))
    vi.stubGlobal('fetch', fetchMock)
    const first = vi.fn()
    const joiner = vi.fn()
    requestAlertBadge('NVDA', first)
    await vi.advanceTimersByTimeAsync(25)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    requestAlertBadge('NVDA', joiner) // a component mounting mid-flight
    await vi.advanceTimersByTimeAsync(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    finish(reply({ NVDA: { level: 'watch', count: 2 } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(first).toHaveBeenCalledWith({ level: 'watch', count: 2 })
    expect(joiner).toHaveBeenCalledWith({ level: 'watch', count: 2 })
  })

  it('asks again later for a ticker the API could not fully check, instead of remembering it as quiet', async () => {
    const fetchMock = vi.fn(async () => reply({}, ['KO']))
    vi.stubGlobal('fetch', fetchMock)
    requestAlertBadge('KO', () => {})
    await vi.advanceTimersByTimeAsync(25)
    requestAlertBadge('KO', () => {})
    await vi.advanceTimersByTimeAsync(25)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('remembers a confirmed quiet ticker', async () => {
    const fetchMock = vi.fn(async () => reply({}))
    vi.stubGlobal('fetch', fetchMock)
    requestAlertBadge('KO', () => {})
    await vi.advanceTimersByTimeAsync(25)
    requestAlertBadge('KO', () => {})
    await vi.advanceTimersByTimeAsync(25)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
