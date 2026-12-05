// Host-side entry: npm run snapshot [YYYY-MM-DD] (from services/web-api). Called by tools/nightly-run.ps1 after the scorecard.
// Saves what the stock pages know tonight (news, social, short volume, regulators) so an old night can be reopened
// as it was. Reads the running web-api, so the caches are shared and nothing is fetched twice.
import { resolve } from 'path'
import { loadLedger } from '../services/ledger-reader.js'
import { httpSnapshotStore } from '../services/snapshots.js'

const ledgerPath = resolve(process.env.NIGHTLY_LEDGER_PATH || '../../data/ledger/decisions.jsonl')
const api = (process.env.WEB_API_URL || 'http://localhost:38401').replace(/\/$/, '')
const portfolioApi = (process.env.PORTFOLIO_API_URL || 'http://localhost:38408/api/portfolio').replace(/\/$/, '')
const store = httpSnapshotStore(portfolioApi)
const CONCURRENCY = 3

async function part(ticker: string, kind: 'media' | 'extras'): Promise<unknown> {
  const res = await fetch(`${api}/api/nightly/stock/${encodeURIComponent(ticker)}/${kind}`, { signal: AbortSignal.timeout(170_000) })
  if (!res.ok) throw new Error(`${kind} answered ${res.status}`)
  return ((await res.json()) as { data?: unknown }).data
}

/** Polymarket questions naming this company: usually none, and a miss must not cost the night its other parts. */
async function companyBets(ticker: string): Promise<unknown[]> {
  const res = await fetch(`${api}/api/nightly/stock/${encodeURIComponent(ticker)}/odds`, { signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`company odds answered ${res.status}`)
  return ((await res.json()) as { data?: { markets?: unknown[] } }).data?.markets ?? []
}

try {
  const ledger = await loadLedger(ledgerPath)
  const dates = [...ledger.byDate.keys()].sort()
  const date = process.argv[2] ?? dates[dates.length - 1]
  const tickers = [...new Set((ledger.byDate.get(date) ?? []).map((r) => r.ticker))]
  if (tickers.length === 0) throw new Error(`The ledger has no calls on ${date}`)

  let saved = 0
  const failed: string[] = []
  const companies: { ticker: string; markets: unknown[] }[] = []
  let next = 0
  const worker = async () => {
    for (let i = next++; i < tickers.length; i = next++) {
      const t = tickers[i]
      // Either part may fail on its own; keep whichever came back rather than lose the night's other half.
      const [media, extras, bets] = await Promise.allSettled([part(t, 'media'), part(t, 'extras'), companyBets(t)])
      if (bets.status === 'fulfilled' && bets.value.length > 0) companies.push({ ticker: t, markets: bets.value })
      else if (bets.status === 'rejected') failed.push(`${t} (company odds)`)
      const parts = {
        ...(media.status === 'fulfilled' && media.value ? { media: media.value } : {}),
        ...(extras.status === 'fulfilled' && extras.value ? { extras: extras.value } : {}),
      }
      if (Object.keys(parts).length === 0) { failed.push(t); continue }
      await store.save(date, t, parts)
      saved++
      if (media.status === 'rejected' || extras.status === 'rejected') failed.push(`${t} (partial)`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tickers.length) }, worker))
  // Crowd odds as they stood tonight go to Postgres (portfolio service), one row per market per night.
  try {
    const r = await fetch(`${api}/api/nightly/odds`, { signal: AbortSignal.timeout(120_000) })
    if (!r.ok) throw new Error(`odds answered ${r.status}`)
    const odds = ((await r.json()) as { data?: { fetchedAt: string; topics: unknown[] } }).data
    if (odds) {
      const save = await fetch(`${portfolioApi}/odds/snapshot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ night: date, fetchedAt: odds.fetchedAt, topics: odds.topics, companies }),
        signal: AbortSignal.timeout(30_000),
      })
      if (!save.ok) throw new Error(`saving odds answered ${save.status}`)
    }
  } catch (e) {
    failed.push(`odds (${e instanceof Error ? e.message : e})`)
  }
  console.log(`Snapshots for ${date} saved to Postgres: ${saved} of ${tickers.length} tickers`)
  if (failed.length) {
    console.error(`Incomplete: ${failed.join(', ')}`)
    process.exitCode = 2 // written, but not everything: the launcher logs a warning
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
}