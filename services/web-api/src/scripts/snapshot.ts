// Host-side entry: npm run snapshot [YYYY-MM-DD] (from services/web-api). Called by tools/nightly-run.ps1 after the scorecard.
// Saves what the stock pages know tonight (news, social, short volume, regulators) so an old night can be reopened
// as it was. Reads the running web-api, so the caches are shared and nothing is fetched twice.
import { resolve } from 'path'
import { loadLedger } from '../services/ledger-reader.js'
import { httpSnapshotStore } from '../services/snapshots.js'

const ledgerPath = resolve(process.env.NIGHTLY_LEDGER_PATH || '../../data/ledger/decisions.jsonl')
const api = (process.env.WEB_API_URL ?? '').replace(/\/$/, '')
if (!api) throw new Error('WEB_API_URL is not set (the web-api URL on this PC)')
const portfolioApi = (process.env.PORTFOLIO_API_URL ?? '').replace(/\/$/, '')
if (!portfolioApi) throw new Error('PORTFOLIO_API_URL is not set (the portfolio service URL on this PC)')
const store = httpSnapshotStore(portfolioApi)
const CONCURRENCY = 3

async function part(ticker: string, kind: 'media' | 'extras'): Promise<unknown> {
  const res = await fetch(`${api}/api/nightly/stock/${encodeURIComponent(ticker)}/${kind}`, { signal: AbortSignal.timeout(170_000) })
  if (!res.ok) throw new Error(`${kind} answered ${res.status}`)
  return ((await res.json()) as { data?: unknown }).data
}

/** Polymarket and Kalshi bets about this company: usually none, and a miss must not cost the night its other parts. */
async function companyBets(ticker: string): Promise<{ markets: unknown[]; warnings: string[] }> {
  const res = await fetch(`${api}/api/nightly/stock/${encodeURIComponent(ticker)}/odds`, { signal: AbortSignal.timeout(180_000) })
  if (!res.ok) throw new Error(`company odds answered ${res.status}`)
  const data = ((await res.json()) as { data?: { markets?: unknown[]; warnings?: string[] } }).data
  return { markets: data?.markets ?? [], warnings: data?.warnings ?? [] }
}

type Bet = { token?: string | null }
const tokensIn = (groups: { markets: Bet[] }[]) => groups.flatMap((g) => g.markets.map((m) => m.token).filter((t): t is string => !!t))

/** Runs fn over items, a few at a time; a failure is counted, not thrown. */
async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>): Promise<number> {
  let next = 0, failures = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) await fn(items[i]).catch(() => { failures++ })
  }))
  return failures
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
      if (bets.status === 'fulfilled') {
        if (bets.value.markets.length > 0) companies.push({ ticker: t, markets: bets.value.markets })
        for (const w of bets.value.warnings) failed.push(`${t} (company odds, ${w})`)
      } else failed.push(`${t} (company odds)`)
      const parts = {
        ...(media.status === 'fulfilled' && media.value ? { media: media.value } : {}),
        ...(extras.status === 'fulfilled' && extras.value ? { extras: extras.value } : {}),
      }
      if (Object.keys(parts).length === 0) { failed.push(t); continue }
      // A save the portfolio service refuses must cost that stock its snapshot, not the rest of the night's job
      // (the odds, price history and settled bets below used to be skipped when one save threw).
      try {
        await store.save(date, t, parts)
      } catch (e) {
        failed.push(`${t} (${e instanceof Error ? e.message : 'save failed'})`)
        continue
      }
      saved++
      if (media.status === 'rejected' || extras.status === 'rejected') failed.push(`${t} (partial)`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tickers.length) }, worker))
  // Crowd odds as they stood tonight go to Postgres (portfolio service), one row per market per night.
  type Topic = { id?: string; error?: string | null; warnings?: string[]; markets: Bet[] }
  let oddsTopics: Topic[] = []
  try {
    const r = await fetch(`${api}/api/nightly/odds`, { signal: AbortSignal.timeout(180_000) })
    if (!r.ok) throw new Error(`odds answered ${r.status}`)
    const odds = ((await r.json()) as { data?: { fetchedAt: string; topics: Topic[] } }).data
    if (odds) {
      // The odds route answers 200 even when a venue is down, with the failure inside each topic. A failed topic is
      // not saved as if it were an empty night: it is left out and reported, and when every topic failed nothing is saved.
      // A topic where only one venue failed is saved with the other's bets, and the failure is still reported.
      const bad = odds.topics.filter((t) => t.error)
      for (const t of bad) failed.push(`odds topic ${t.id ?? '?'} (${t.error})`)
      for (const t of odds.topics) for (const w of t.warnings ?? []) failed.push(`odds topic ${t.id ?? '?'} (${w})`)
      oddsTopics = odds.topics.filter((t) => !t.error)
      if (oddsTopics.length === 0) throw new Error('every topic failed, so no odds were saved')
      const save = await fetch(`${portfolioApi}/odds/snapshot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ night: date, fetchedAt: odds.fetchedAt, topics: oddsTopics, companies }),
        signal: AbortSignal.timeout(30_000),
      })
      if (!save.ok) throw new Error(`saving odds answered ${save.status}`)
    }
  } catch (e) {
    failed.push(`odds (${e instanceof Error ? e.message : e})`)
  }
  // A month of daily prices for every market shown (Polymarket price history), so trend lines do not wait for saved nights.
  try {
    const tokens = [...new Set([...tokensIn(oddsTopics), ...tokensIn(companies as { markets: Bet[] }[])])]
    const series: { token: string; points: { day: string; p: number }[] }[] = []
    // Kalshi tokens queue behind one throttle in web-api, so they get a longer timeout than Polymarket's.
    const missed = await pool(tokens, 4, async (token) => {
      const r = await fetch(`${api}/api/nightly/odds/prices?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(token.startsWith('kalshi:') ? 180_000 : 30_000) })
      if (!r.ok) throw new Error(String(r.status))
      const points = ((await r.json()) as { data?: { day: string; p: number }[] }).data ?? []
      if (points.length > 0) series.push({ token, points })
    })
    for (let i = 0; i < series.length; i += 100) {
      const save = await fetch(`${portfolioApi}/odds/prices`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ series: series.slice(i, i + 100) }), signal: AbortSignal.timeout(30_000),
      })
      if (!save.ok) throw new Error(`saving prices answered ${save.status}`)
    }
    if (missed > 0) failed.push(`price history (${missed} of ${tokens.length} markets missed)`)
  } catch (e) {
    failed.push(`price history (${e instanceof Error ? e.message : e})`)
  }
  // Grade markets that have ended: ask each venue how they settled and keep the outcome next to the odds we saved.
  try {
    const open = ((await (await fetch(`${portfolioApi}/odds/unsettled`, { signal: AbortSignal.timeout(30_000) })).json()) as { data?: { id: string; leading: string }[] }).data ?? []
    if (open.length > 0) {
      const r = await fetch(`${api}/api/nightly/odds/outcomes`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ markets: open }), signal: AbortSignal.timeout(300_000),
      })
      if (!r.ok) throw new Error(`outcomes answered ${r.status}`)
      const body = (await r.json()) as { data?: { id: string; won: boolean }[]; unchecked?: number }
      const outcomes = body.data ?? []
      if (body.unchecked) failed.push(`settled bets (${body.unchecked} on Kalshi left for another night)`)
      if (outcomes.length > 0) {
        const save = await fetch(`${portfolioApi}/odds/outcomes`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outcomes }), signal: AbortSignal.timeout(30_000),
        })
        if (!save.ok) throw new Error(`saving outcomes answered ${save.status}`)
      }
    }
  } catch (e) {
    failed.push(`settled bets (${e instanceof Error ? e.message : e})`)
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