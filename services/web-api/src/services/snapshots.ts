/**
 * What a stock page knew on a given night, kept as it was fetched. The live feeds (news, StockTwits, short
 * volume, regulators) only describe the present; saving them each night means an old night can be reopened
 * without today's data leaking into it. Stored in Postgres by the portfolio service (input_snapshots).
 */
export interface Snapshot {
  savedAt: string
  media?: unknown
  extras?: unknown
  /** When each part was captured; a retry can refresh one part without touching the other. Older copies lack them. */
  mediaAt?: string
  extrasAt?: string
}

export interface SnapshotStore {
  /** The saved snapshot, or null when there is none for that night or it cannot be reached. */
  read(date: string, ticker: string): Promise<Snapshot | null>
  save(date: string, ticker: string, parts: { media?: unknown; extras?: unknown }, now?: Date): Promise<void>
}

const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Reads and writes snapshots through the portfolio service's HTTP API, e.g. http://portfolio-service:3008/api/portfolio. */
export function httpSnapshotStore(baseUrl: string, fetchImpl: typeof fetch = fetch): SnapshotStore {
  const base = baseUrl.replace(/\/+$/, '')
  return {
    async read(date, ticker) {
      if (!TICKER.test(ticker) || !DATE.test(date)) return null
      try {
        const res = await fetchImpl(`${base}/snapshots/${date}/${ticker}`, { signal: AbortSignal.timeout(10_000) })
        if (!res.ok) return null
        const data = ((await res.json()) as { data?: Snapshot }).data
        return data && typeof data === 'object' && typeof data.savedAt === 'string' ? data : null
      } catch {
        return null // the page falls back to live data rather than fail
      }
    },
    async save(date, ticker, parts, now = new Date()) {
      if (!TICKER.test(ticker)) throw new Error(`Invalid ticker: ${ticker}`)
      if (!DATE.test(date)) throw new Error(`Invalid date: ${date}`)
      const res = await fetchImpl(`${base}/snapshots/${date}/${ticker}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ savedAt: now.toISOString(), ...parts }),
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) throw new Error(`Saving ${ticker} for ${date} answered ${res.status}`)
    },
  }
}

/**
 * One part (media or extras) of a stock page. Asked for a past night that has a saved copy, that copy is
 * returned with `snapshotAt`, so the page shows what was known then. Otherwise it is fetched live.
 */
export async function partFor<T extends object>(
  part: 'media' | 'extras',
  store: SnapshotStore,
  date: string | undefined,
  ticker: string,
  live: () => Promise<T>,
): Promise<T & { snapshotAt?: string }> {
  if (date) {
    const snap = await store.read(date, ticker)
    const saved = snap?.[part]
    if (snap && saved && typeof saved === 'object') return { ...(saved as T), snapshotAt: (part === 'media' ? snap.mediaAt : snap.extrasAt) ?? snap.savedAt }
  }
  return live()
}