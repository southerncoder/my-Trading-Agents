import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'

/**
 * What a stock page knew on a given night, kept as it was fetched. The live feeds (news, StockTwits, short
 * volume, regulators) only describe the present; saving them each night means an old night can be reopened
 * without today's data leaking into it.
 */
export interface Snapshot {
  savedAt: string
  media?: unknown
  extras?: unknown
}

const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export const snapshotFile = (logsDir: string, date: string, ticker: string) => join(logsDir, date, 'inputs', `${ticker}.json`)

export async function saveSnapshot(
  logsDir: string,
  date: string,
  ticker: string,
  parts: { media?: unknown; extras?: unknown },
  now: Date = new Date(),
): Promise<void> {
  if (!TICKER.test(ticker)) throw new Error(`Invalid ticker: ${ticker}`)
  if (!DATE.test(date)) throw new Error(`Invalid date: ${date}`)
  const file = snapshotFile(logsDir, date, ticker)
  await mkdir(join(logsDir, date, 'inputs'), { recursive: true })
  const body: Snapshot = { savedAt: now.toISOString(), ...parts }
  const tmp = `${file}.tmp`
  await writeFile(tmp, JSON.stringify(body))
  await rename(tmp, file) // a reader never sees half a file
}

/** The saved snapshot, or null when there is none for that night or the file cannot be read. */
export async function readSnapshot(logsDir: string, date: string, ticker: string): Promise<Snapshot | null> {
  if (!TICKER.test(ticker) || !DATE.test(date)) return null
  try {
    const parsed = JSON.parse((await readFile(snapshotFile(logsDir, date, ticker), 'utf8')).replace(/^\uFEFF/, '')) as Snapshot
    return parsed && typeof parsed === 'object' && typeof parsed.savedAt === 'string' ? parsed : null
  } catch {
    return null
  }
}

/**
 * One part (media or extras) of a stock page. Asked for a past night that has a saved copy, that copy is
 * returned with `snapshotAt`, so the page shows what was known then. Otherwise it is fetched live.
 */
export async function partFor<T extends object>(
  part: 'media' | 'extras',
  logsDir: string,
  date: string | undefined,
  ticker: string,
  live: () => Promise<T>,
): Promise<T & { snapshotAt?: string }> {
  if (date) {
    const snap = await readSnapshot(logsDir, date, ticker)
    const saved = snap?.[part]
    if (snap && saved && typeof saved === 'object') return { ...(saved as T), snapshotAt: snap.savedAt }
  }
  return live()
}
