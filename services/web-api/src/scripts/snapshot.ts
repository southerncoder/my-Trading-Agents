// Host-side entry: npm run snapshot [YYYY-MM-DD] (from services/web-api). Called by tools/nightly-run.ps1 after the scorecard.
// Saves what the stock pages know tonight (news, social, short volume, regulators) so an old night can be reopened
// as it was. Reads the running web-api, so the caches are shared and nothing is fetched twice.
import { mkdir, rename, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { loadLedger } from '../services/ledger-reader.js'
import { saveSnapshot } from '../services/snapshots.js'

const ledgerPath = resolve(process.env.NIGHTLY_LEDGER_PATH || '../../data/ledger/decisions.jsonl')
const logsDir = resolve(process.env.NIGHTLY_LOGS_PATH || '../../logs/nightly')
const api = (process.env.WEB_API_URL || 'http://localhost:38401').replace(/\/$/, '')
const CONCURRENCY = 3

async function part(ticker: string, kind: 'media' | 'extras'): Promise<unknown> {
  const res = await fetch(`${api}/api/nightly/stock/${encodeURIComponent(ticker)}/${kind}`, { signal: AbortSignal.timeout(170_000) })
  if (!res.ok) throw new Error(`${kind} answered ${res.status}`)
  return ((await res.json()) as { data?: unknown }).data
}

try {
  const ledger = await loadLedger(ledgerPath)
  const dates = [...ledger.byDate.keys()].sort()
  const date = process.argv[2] ?? dates[dates.length - 1]
  const tickers = [...new Set((ledger.byDate.get(date) ?? []).map((r) => r.ticker))]
  if (tickers.length === 0) throw new Error(`The ledger has no calls on ${date}`)

  let saved = 0
  const failed: string[] = []
  let next = 0
  const worker = async () => {
    for (let i = next++; i < tickers.length; i = next++) {
      const t = tickers[i]
      // Either part may fail on its own; keep whichever came back rather than lose the night's other half.
      const [media, extras] = await Promise.allSettled([part(t, 'media'), part(t, 'extras')])
      const parts = {
        ...(media.status === 'fulfilled' && media.value ? { media: media.value } : {}),
        ...(extras.status === 'fulfilled' && extras.value ? { extras: extras.value } : {}),
      }
      if (Object.keys(parts).length === 0) { failed.push(t); continue }
      await saveSnapshot(logsDir, date, t, parts)
      saved++
      if (media.status === 'rejected' || extras.status === 'rejected') failed.push(`${t} (partial)`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tickers.length) }, worker))
  // Crowd odds as they stood tonight, so an old night shows the odds of that night.
  try {
    const r = await fetch(`${api}/api/nightly/odds`, { signal: AbortSignal.timeout(120_000) })
    if (!r.ok) throw new Error(`odds answered ${r.status}`)
    const odds = ((await r.json()) as { data?: unknown }).data
    if (odds) {
      const file = join(logsDir, date, 'odds.json')
      await mkdir(join(logsDir, date), { recursive: true })
      await writeFile(`${file}.tmp`, JSON.stringify(odds), 'utf8')
      await rename(`${file}.tmp`, file)
    }
  } catch (e) {
    failed.push(`odds (${e instanceof Error ? e.message : e})`)
  }
  console.log(`Snapshots for ${date} written to ${join(logsDir, date, 'inputs')}: ${saved} of ${tickers.length} tickers`)
  if (failed.length) {
    console.error(`Incomplete: ${failed.join(', ')}`)
    process.exitCode = 2 // written, but not everything: the launcher logs a warning
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
}