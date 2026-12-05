/**
 * FINRA's daily short sale volume: one free text file per trading day listing, for every stock, how many shares
 * traded that day were sold short. This is trade volume, not short interest (the shares currently owed), and it
 * includes market makers hedging, so a typical stock sits well above zero. The trend is the signal, not one day.
 * Files never change once published, so each day is downloaded once and kept for every ticker.
 */

export interface ShortDay {
  date: string
  short: number
  total: number
  /** Percent of the day's volume that was sold short. */
  pct: number
}

/** symbol -> [short volume, total volume] */
type DayFile = Map<string, [number, number]>

/** Parses one day's file. Rows that are not numbers, or that traded nothing, are left out. */
export function parseShortVolume(text: string): DayFile {
  const out: DayFile = new Map()
  for (const line of text.split(/\r?\n/)) {
    const [, symbol, short, , total] = line.split('|')
    const s = Number(short)
    const t = Number(total)
    if (!symbol || !Number.isFinite(s) || !Number.isFinite(t) || t <= 0) continue
    out.set(symbol, [s, t])
  }
  return out
}

const FILES = new Map<string, DayFile | null>()
const MAX_FILES = 45

export function resetShortVolumeCache(): void {
  FILES.clear()
}

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '')

/** The last `count` weekdays up to and including today (UTC), newest first; weekends have no file. */
function weekdays(now: number, count: number): string[] {
  const out: string[] = []
  const d = new Date(now)
  d.setUTCHours(0, 0, 0, 0)
  while (out.length < count) {
    const dow = d.getUTCDay()
    if (dow !== 0 && dow !== 6) out.push(ymd(d))
    d.setUTCDate(d.getUTCDate() - 1)
  }
  return out
}

async function dayFile(fetchText: (url: string) => Promise<string>, base: string, date: string, today: string): Promise<DayFile | null> {
  if (FILES.has(date)) return FILES.get(date) ?? null
  try {
    const file = parseShortVolume(await fetchText(`${base}/equity/regsho/daily/CNMSshvol${date}.txt`))
    FILES.set(date, file)
    while (FILES.size > MAX_FILES) FILES.delete(FILES.keys().next().value as string)
    return file
  } catch (e) {
    // A 404 is a holiday, or today's file not published yet; either way it is not worth asking again soon.
    // Only a past day's 404 is kept: today's may still appear. Any other failure is retried next time.
    if (e instanceof Error && / 404\b/.test(e.message) && date !== today) FILES.set(date, null)
    return null
  }
}

/** The share of volume sold short on each of the last `days` trading days for a ticker, oldest first. */
export async function loadShortVolume(
  fetchText: (url: string) => Promise<string>,
  base: string,
  ticker: string,
  days = 20,
  now = Date.now(),
): Promise<ShortDay[] | null> {
  const candidates = weekdays(now, days + 10)
  const today = ymd(new Date(now))
  const files = await Promise.all(candidates.map((d) => dayFile(fetchText, base.replace(/\/$/, ''), d, today)))
  const out: ShortDay[] = []
  candidates.forEach((d, i) => {
    const row = files[i]?.get(ticker.toUpperCase())
    if (!row) return
    out.push({ date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, short: row[0], total: row[1], pct: (row[0] / row[1]) * 100 })
  })
  return out.length ? out.slice(0, days).reverse() : null
}