import { Router, type Response } from 'express'
import { readFile } from 'fs/promises'
import { join, resolve, sep } from 'path'
import { loadLedger } from '../services/ledger-reader.js'
import { httpSnapshotStore, partFor } from '../services/snapshots.js'
import { deriveRows, summarize, expectedNightDate } from '../services/nightly-derive.js'
import { stockHistory, loadStages, pickInfographics, pickReview, stockRow } from '../services/stock-detail.js'
import { loadOndemandStages, ondemandRows, pickRows, pickStages, withOndemand, type JournalGet } from '../services/ondemand.js'
import { loadRunStatus } from '../services/run-status.js'
import { loadStockExtras } from '../services/stock-extras.js'
import { loadAlertBadges } from '../services/alert-badges.js'
import { loadStockMedia } from '../services/stock-media.js'
import { loadBrands } from '../services/brands.js'
import { loadCompanyOdds, loadOdds, mergeVenues, type OddsMarket, type OddsResult } from '../services/odds.js'
import { isKalshiId, isKalshiToken, loadKalshiCompany, loadKalshiSeries, shared, throttled } from '../services/kalshi.js'
import { loadKalshiBook, loadKalshiHistory, loadKalshiOutcomes } from '../services/kalshiExtras.js'
import { loadUsLinks } from '../services/usLinks.js'
import { loadBook, loadOutcomes, loadPriceHistory, type Book, type PricePoint } from '../services/oddsExtras.js'
import { loadSparks } from '../services/sparks.js'
import { checkServices, nightStats, runMinutes } from '../services/platform.js'
import { DEFAULT_RULES, loadBars, runBacktest, type BacktestCall, type BacktestRules } from '../services/backtest.js'
import { crossCheckPrices, providerStatus, type ProviderItem } from '../services/data-check.js'

const router = Router()

const DEFAULT_LEDGER_PATH = '/app/data/ledger/decisions.jsonl'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/
const DEFAULT_LOGS_PATH = '/app/logs/nightly'
const logsPath = () => process.env.NIGHTLY_LOGS_PATH || DEFAULT_LOGS_PATH

const ledgerPath = () => process.env.NIGHTLY_LEDGER_PATH || DEFAULT_LEDGER_PATH

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function fail(res: Response, status: number, error: string) {
  return res.status(status).json({ success: false, error })
}

async function night(res: Response, wanted: string | 'latest') {
  try {
    const ledger = await loadLedger(ledgerPath())
    const dates = [...ledger.byDate.keys()].sort().reverse()
    if (dates.length === 0) return fail(res, 404, 'No nightly data found')

    const date = wanted === 'latest' ? dates[0] : wanted
    const rows = ledger.byDate.get(date)
    if (!rows) return fail(res, 404, `No nightly data for ${date}`)

    const prevDate = dates[dates.indexOf(date) + 1]
    const derived = deriveRows(rows, prevDate ? ledger.byDate.get(prevDate) : undefined)
    const expected = expectedNightDate(new Date())

    return res.json({
      success: true,
      data: {
        date,
        profile: rows[0].profile,
        stale: date < expected,
        expected_date: expected,
        skipped_lines: ledger.skipped,
        rows: derived,
        summary: summarize(derived),
      },
    })
  } catch {
    return fail(res, 500, 'Failed to read nightly data')
  }
}

router.get('/dates', async (_req, res) => {
  try {
    const ledger = await loadLedger(ledgerPath())
    res.json({ success: true, data: [...ledger.byDate.keys()].sort().reverse() })
  } catch {
    fail(res, 500, 'Failed to read nightly data')
  }
})

router.get('/latest', (_req, res) => night(res, 'latest'))

router.get('/status', async (_req, res) => {
  try {
    const status = await loadRunStatus(logsPath())
    const ledger = await loadLedger(ledgerPath())
    const date = [...ledger.byDate.keys()].sort().reverse()[0]
    const rows = date ? (ledger.byDate.get(date) ?? []) : []
    const models = date
      ? {
          date,
          profile: rows[0]?.profile ?? '',
          fast_model: rows.find((r) => r.fast_model)?.fast_model,
          decision_model: rows.find((r) => r.decision_model)?.decision_model,
          rows: rows.length,
        }
      : null
    return res.json({ success: true, data: { status, models } })
  } catch {
    return fail(res, 500, 'Failed to read run status')
  }
})

/** Run history (calls, sources, models, run time per night), last night's per-stock timing and service health. */
router.get('/platform', async (_req, res) => {
  try {
    const ledger = await loadLedger(ledgerPath())
    const dates = [...ledger.byDate.keys()]
    const [minutes, services] = await Promise.all([runMinutes(logsPath(), dates), checkServices()])
    const nights = nightStats(ledger.byDate, minutes)
    const last = dates.sort().reverse()[0]
    const lastNight = last
      ? {
          date: last,
          stocks: (ledger.byDate.get(last) ?? [])
            .flatMap((r) => (typeof r.seconds === 'number' && r.seconds > 0 ? [{ ticker: r.ticker, group: r.group, seconds: r.seconds }] : []))
            .sort((a, b) => b.seconds - a.seconds),
        }
      : null
    return res.json({ success: true, data: { nights, lastNight, services } })
  } catch {
    return fail(res, 500, 'Failed to build the platform view')
  }
})

const newsUrl = () => (process.env.NEWS_URL || 'http://news-aggregator:3004').replace(/\/$/, '')
const socialUrl = () => (process.env.SOCIAL_URL || 'http://social-sentiment:3007').replace(/\/$/, '')
let providerCache: { at: number; items: ProviderItem[] } | null = null

/** Whether each data provider behind the services actually returns data. Cached ten minutes (news quotas). */
router.get('/providers', async (_req, res) => {
  try {
    if (!providerCache || Date.now() - providerCache.at > 10 * 60_000) {
      const items = await providerStatus({
        newsUrl: newsUrl(),
        governmentDataUrl: governmentDataUrl(),
        socialUrl: socialUrl(),
        yahooUrl: yahooUrl(),
        getJson: async (url) => {
          const r = await fetch(url, { signal: AbortSignal.timeout(60_000) })
          return { status: r.status, body: await r.json().catch(() => ({})) }
        },
        readVendorStatus: async () => JSON.parse(await readFile(join(logsPath(), '..', 'provider-cache', 'status.json'), 'utf8')),
      })
      providerCache = { at: Date.now(), items }
    }
    return res.json({ success: true, data: { checkedAt: new Date(providerCache.at).toISOString(), items: providerCache.items } })
  } catch {
    return fail(res, 500, 'Failed to check the providers')
  }
})

/** Last week's closes from the Yahoo service against Nasdaq's, for the watchlist and SPY. */
router.get('/price-check', async (_req, res) => {
  try {
    const ledger = await loadLedger(ledgerPath())
    const last = [...ledger.byDate.keys()].sort().reverse()[0]
    const tickers = ['SPY', ...new Set((last ? ledger.byDate.get(last) ?? [] : []).map((r) => r.ticker))].slice(0, 40)
    const checks = await crossCheckPrices(
      {
        yahooUrl: yahooUrl(),
        fetchText,
        fetchJson: async (url, headers) => {
          const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
          if (!r.ok) throw new Error(`${r.status}`)
          return r.json()
        },
      },
      tickers,
    )
    return res.json({ success: true, data: { checks } })
  } catch {
    return fail(res, 500, 'Failed to cross-check prices')
  }
})

router.get('/scorecard', async (_req, res) => {
  try {
    const text = await readFile(join(logsPath(), 'scorecard.json'), 'utf8')
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
    const ok = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    return res.json({ success: true, data: { scorecard: ok ? parsed : null } })
  } catch {
    // missing or unreadable file means "no scorecard yet", not a server error
    return res.json({ success: true, data: { scorecard: null } })
  }
})

const governmentDataUrl = () => process.env.GOVERNMENT_DATA_URL || 'http://government-data:3005'

/** Macro backdrop (BLS jobs and inflation, FRED rates and markets) as known on a night, for the Today page. */
router.get('/macro', async (req, res) => {
  const date = typeof req.query.date === 'string' ? req.query.date : undefined
  if (date !== undefined && !isRealDate(date)) return fail(res, 400, 'Date must be YYYY-MM-DD')
  const asOf = date ?? new Date().toISOString().slice(0, 10)
  try {
    // The first request of a date builds the summary from BLS and FRED (a few seconds); later ones are cached.
    const r = await fetch(`${governmentDataUrl()}/api/macro?asOf=${asOf}`, { signal: AbortSignal.timeout(60_000) })
    if (!r.ok) return fail(res, 502, `Macro data unavailable (government-data answered ${r.status})`)
    return res.json({ success: true, data: await r.json() })
  } catch {
    return fail(res, 502, 'Macro data unavailable (government-data could not be reached)')
  }
})

/** The decision journal in portfolio-service: every analysis ever saved, whichever way it was asked for. */
const journalGet: JournalGet = async (path) => {
  const base = (process.env.PORTFOLIO_URL || 'http://portfolio-service:3008/api/portfolio').replace(/\/$/, '')
  const r = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`journal answered ${r.status}`)
  return ((await r.json()) as { data?: unknown }).data
}

/**
 * Every night the stock page can show for a ticker. The nightly ledger first; then ad-hoc runs from the run archive;
 * then anything saved in the decision journal. Each later source only fills nights the earlier ones lack, so a stock
 * analysed any way at all opens, with no per-stock fixing.
 */
async function stockNights(nightly: Map<string, import('../services/nightly-derive.js').LedgerRow[]>, ticker: string) {
  const withArchive = withOndemand(nightly, await ondemandRows(ledgerPath(), ticker))
  return withOndemand(withArchive, await pickRows(journalGet, ticker))
}

async function stockStages(date: string, ticker: string) {
  return (await loadStages(logsPath(), date, ticker)) ?? (await loadOndemandStages(ledgerPath(), date, ticker)) ?? (await pickStages(journalGet, ticker, date))
}

router.get('/stock/:ticker', async (req, res) => {
  const { ticker } = req.params
  if (!TICKER_RE.test(ticker)) return fail(res, 400, 'Invalid ticker')
  const wanted = typeof req.query.date === 'string' ? req.query.date : undefined
  if (wanted !== undefined && !isRealDate(wanted)) return fail(res, 400, 'Date must be YYYY-MM-DD')

  try {
    const ledger = await loadLedger(ledgerPath())
    const byDate = await stockNights(ledger.byDate, ticker)
    const history = stockHistory(byDate, ticker)
    if (history.length === 0) return fail(res, 404, `No history for ${ticker}`)

    const date = wanted ?? history[history.length - 1].date
    if (!history.some((h) => h.date === date)) return fail(res, 404, `No data for ${ticker} on ${date}`)

    const stages = await stockStages(date, ticker)
    const row = stockRow(byDate, ticker, date)
    const review = pickReview(row?.educational_review)
    const infographics = pickInfographics(row?.educational_infographics)
    // Per-stage timing lean the nightly script recorded (market, rm, trader, pm: "now" or "wait").
    const rawStance = (row as { stance?: unknown } | undefined)?.stance
    const stance: Record<string, string> = {}
    if (rawStance && typeof rawStance === 'object') {
      for (const [k, v] of Object.entries(rawStance)) if (typeof v === 'string' && /^[a-z_]{1,20}$/.test(k)) stance[k] = v
    }
    return res.json({ success: true, data: { ticker, date, history, stages, review, infographics, stance } })
  } catch {
    return fail(res, 500, 'Failed to read nightly data')
  }
})

const portfolioUrl = () => (process.env.PORTFOLIO_URL || 'http://portfolio-service:3008/api/portfolio').replace(/\/$/, '')
const snapshotStore = () => httpSnapshotStore(portfolioUrl())
const yahooUrl = () => (process.env.YAHOO_URL || 'http://yahoo-finance:3002').replace(/\/$/, '')

async function fetchText(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`${url} answered ${r.status}`)
  return r.text()
}

const DEFAULT_ART_PATH = '/app/data/infographics'
// A slide's banner, or one of its three storybook panels (timing-1 to timing-3).
const ART_SECTION = /^(summary|timing|figures|buy_low|risk|portfolio|trend)(-[1-3])?$/

/** The illustration for one slide of a night (tools/render-professor-art.py writes them); 404 when there is none. */
router.get('/stock/:ticker/art/:section', async (req, res) => {
  const { ticker, section } = req.params
  const date = req.query.date
  if (!TICKER_RE.test(ticker)) return fail(res, 400, 'Invalid ticker')
  if (!ART_SECTION.test(section)) return fail(res, 400, 'Invalid section')
  if (typeof date !== 'string' || !isRealDate(date)) return fail(res, 400, 'Date must be YYYY-MM-DD')

  const root = resolve(process.env.NIGHTLY_ART_PATH || DEFAULT_ART_PATH)
  for (const ext of ['webp', 'png']) {
    const file = resolve(join(root, date, ticker, `${section}.${ext}`))
    if (!file.startsWith(root + sep)) return fail(res, 400, 'Invalid path')
    try {
      const body = await readFile(file)
      res.set('Cache-Control', 'public, max-age=604800')
      return res.type(`image/${ext}`).send(body)
    } catch {
      /* try the next format */
    }
  }
  return fail(res, 404, 'No art for this slide')
})

/** Charts and regulatory watch for the stock page: daily prices, SEC quarters, regulatory matters. */
router.get('/stock/:ticker/extras', async (req, res) => {
  const { ticker } = req.params
  if (!TICKER_RE.test(ticker)) return fail(res, 400, 'Invalid ticker')
  const wanted = typeof req.query.date === 'string' ? req.query.date : undefined
  if (wanted !== undefined && !isRealDate(wanted)) return fail(res, 400, 'Date must be YYYY-MM-DD')
  try {
    const ledger = await loadLedger(ledgerPath())
    const history = stockHistory(await stockNights(ledger.byDate, ticker), ticker)
    if (history.length === 0) return fail(res, 404, `No history for ${ticker}`)
    const date = wanted ?? history[history.length - 1].date
    // A past night that was snapshotted shows what was known then; anything else is fetched now.
    const data = await partFor('extras', snapshotStore(), wanted, ticker, () =>
      loadStockExtras(
        { yahooUrl: yahooUrl(), governmentDataUrl: governmentDataUrl(), fetchText, stagesFor: (d) => stockStages(d, ticker) },
        ticker,
        date,
        history,
      ),
    )
    return res.json({ success: true, data })
  } catch {
    return fail(res, 500, 'Failed to build the stock extras')
  }
})

/**
 * Badges for the stock lists: the regulatory level (alert or watch) per ticker, only for tickers that have one.
 * `?tickers=KO,PFE&date=YYYY-MM-DD` (date defaults to today). The reasons are on the stock page, not here.
 */
router.get('/alerts', async (req, res) => {
  const raw = typeof req.query.tickers === 'string' ? req.query.tickers : ''
  const tickers = [...new Set(raw.split(',').map((t) => t.trim().toUpperCase()).filter(Boolean))]
  if (tickers.length === 0 || tickers.length > 100 || !tickers.every((t) => TICKER_RE.test(t))) return fail(res, 400, 'Give 1 to 100 valid tickers')
  const wanted = typeof req.query.date === 'string' ? req.query.date : undefined
  if (wanted !== undefined && !isRealDate(wanted)) return fail(res, 400, 'Date must be YYYY-MM-DD')
  try {
    const { badges, unavailable } = await loadAlertBadges({ governmentDataUrl: governmentDataUrl(), fetchText }, tickers, wanted ?? new Date().toISOString().slice(0, 10))
    return res.json({ success: true, data: badges, unavailable })
  } catch {
    return fail(res, 500, 'Failed to build the alert badges')
  }
})

/** News articles and social sentiment with links, for reading about a stock. */
router.get('/stock/:ticker/media', async (req, res) => {
  const { ticker } = req.params
  if (!TICKER_RE.test(ticker)) return fail(res, 400, 'Invalid ticker')
  const wanted = typeof req.query.date === 'string' ? req.query.date : undefined
  if (wanted !== undefined && !isRealDate(wanted)) return fail(res, 400, 'Date must be YYYY-MM-DD')
  try {
    const data = await partFor('media', snapshotStore(), wanted, ticker, () => loadStockMedia(
      {
        newsUrl: (process.env.NEWS_URL || 'http://news-aggregator:3004').replace(/\/$/, ''),
        socialUrl: (process.env.SOCIAL_URL || 'http://social-sentiment:3007').replace(/\/$/, ''),
        finraUrl: (process.env.FINRA_URL || 'https://cdn.finra.org').replace(/\/$/, ''),
        // News providers are queried in parallel and can take a while on a cold cache.
        fetchText: async (url) => {
          const r = await fetch(url, { signal: AbortSignal.timeout(60_000) })
          if (!r.ok) throw new Error(`${url} answered ${r.status}`)
          return r.text()
        },
      },
      ticker,
    ))
    return res.json({ success: true, data })
  } catch {
    return fail(res, 500, 'Failed to load news and social data')
  }
})

let oddsCache: { at: number; data: OddsResult } | null = null
/** Odds are kept three hours, but only five minutes when a venue failed, so a short outage does not stick. */
const oddsTtl = (incomplete: boolean) => (incomplete ? 5 * 60_000 : 3 * 3600_000)
// Every Kalshi call in this process goes through one spaced-out queue: its public limit is unpublished and low.
const kalshi = { fetchText: throttled(fetchText) }
// A few MB, kept a day; the nightly run asks for several tickers at once and they share one load.
const kalshiSeriesList = shared(() => loadKalshiSeries(kalshi), 24 * 3600_000)

/** Crowd odds (Polymarket and Kalshi) on macro topics, a reading of the world separate from stock prices. Cached three hours. Past nights live in Postgres (portfolio service, /odds). */
router.get('/odds', async (_req, res) => {
  try {
    if (!oddsCache || Date.now() - oddsCache.at > oddsTtl(oddsCache.data.topics.some((t) => t.error || t.warnings?.length))) {
      const data = await loadOdds({ fetchText, kalshi })
      oddsCache = { at: Date.now(), data }
    }
    return res.json({ success: true, data: oddsCache.data })
  } catch {
    return fail(res, 500, 'Failed to load odds')
  }
})

const companyOddsCache = new Map<string, { at: number; markets: OddsMarket[]; warnings: string[] }>()

/**
 * Bets about this company: Polymarket questions that name it, and Kalshi's series for it (EPS, revenue, earnings-call
 * words...). Often none. Kalshi being down costs only its bets, and `warnings` says so.
 */
router.get('/stock/:ticker/odds', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase()
  if (!TICKER_RE.test(ticker)) return fail(res, 400, 'Bad ticker')
  try {
    const hit = companyOddsCache.get(ticker)
    if (hit && Date.now() - hit.at < oddsTtl(hit.warnings.length > 0)) return res.json({ success: true, data: { markets: hit.markets, warnings: hit.warnings } })
    const name = (await loadBrands({ yahooUrl: yahooUrl(), fetchText }, [ticker]))[ticker]?.name ?? ''
    const [poly, kal] = await Promise.all([
      loadCompanyOdds({ fetchText }, name, ticker),
      kalshiSeriesList().then((all) => loadKalshiCompany(kalshi, all, ticker, name))
        .catch(() => ({ markets: [] as OddsMarket[], failed: ['series list'] })),
    ])
    const markets = mergeVenues(poly, kal.markets)
    const warnings = kal.failed.length ? [`kalshi: could not read ${kal.failed.join(', ')}`] : []
    companyOddsCache.set(ticker, { at: Date.now(), markets, warnings })
    return res.json({ success: true, data: { markets, warnings } })
  } catch {
    return fail(res, 500, 'Failed to load odds')
  }
})

// A Polymarket token is digits; a Kalshi one is kalshi:SERIES:MARKET.
const TOKEN_RE = /^\d{1,100}$/
const okToken = (t: string) => TOKEN_RE.test(t) || isKalshiToken(t)
const priceCache = new Map<string, { at: number; points: PricePoint[] }>()
const bookCache = new Map<string, { at: number; book: Book }>()

/** Daily probability for one market's side (token from /odds), last month or so. Cached three hours. */
router.get('/odds/prices', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : ''
  if (!okToken(token)) return fail(res, 400, 'Bad token')
  try {
    const hit = priceCache.get(token)
    if (hit && Date.now() - hit.at < 3 * 3600_000) return res.json({ success: true, data: hit.points })
    const points = isKalshiToken(token) ? await loadKalshiHistory(kalshi, token) : await loadPriceHistory({ fetchText }, token)
    priceCache.set(token, { at: Date.now(), points })
    return res.json({ success: true, data: points })
  } catch {
    return fail(res, 502, 'Could not load price history')
  }
})

/** Order-book depth for one side of one market, read when someone asks. Cached a minute. */
router.get('/odds/book', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : ''
  if (!okToken(token)) return fail(res, 400, 'Bad token')
  try {
    const hit = bookCache.get(token)
    if (hit && Date.now() - hit.at < 60_000) return res.json({ success: true, data: hit.book })
    const book = isKalshiToken(token) ? await loadKalshiBook(kalshi, token) : await loadBook({ fetchText }, token)
    bookCache.set(token, { at: Date.now(), book })
    return res.json({ success: true, data: book })
  } catch {
    return fail(res, 502, 'Could not load the order book')
  }
})

/** The polymarket.us page of each bet the US site has. Body: { bets: [{ url, title, ends }] } (at most 300); the reply maps a bet's url to its US page, leaving out bets with none. */
router.post('/odds/us-links', async (req, res) => {
  const list = (req.body as { bets?: unknown } | undefined)?.bets
  if (!Array.isArray(list) || list.length > 300) return fail(res, 400, 'Send up to 300 bets')
  const bets = list.flatMap((b: unknown) => {
    const x = b as { url?: unknown; title?: unknown; ends?: unknown }
    return typeof x?.url === 'string' && typeof x?.title === 'string' && x.title.length > 0 && x.title.length <= 300
      ? [{ url: x.url, title: x.title, ends: typeof x.ends === 'string' ? x.ends : null }]
      : []
  })
  try {
    return res.json({ success: true, data: { links: await loadUsLinks({ fetchText }, bets) } })
  } catch {
    return fail(res, 502, 'Could not look the bets up on polymarket.us')
  }
})

/** Which of these markets have settled, and did the side the crowd led with win? Body: { markets: [{ id, leading }] } (at most 300). */
router.post('/odds/outcomes', async (req, res) => {
  const list = (req.body as { markets?: unknown } | undefined)?.markets
  if (!Array.isArray(list) || list.length > 300) return fail(res, 400, 'Send up to 300 markets')
  const markets = list.flatMap((m: unknown) => {
    const x = m as { id?: unknown; leading?: unknown }
    return typeof x?.id === 'string' && typeof x?.leading === 'string' ? [{ id: x.id, leading: x.leading }] : []
  })
  try {
    // Kalshi ids (kalshi:MARKET) are graded on Kalshi, the rest on Polymarket; the side shown on Kalshi is always Yes.
    const [poly, kal] = await Promise.all([
      loadOutcomes({ fetchText }, markets.filter((m) => !isKalshiId(m.id))),
      loadKalshiOutcomes(kalshi, markets.filter((m) => isKalshiId(m.id)).map((m) => m.id)),
    ])
    return res.json({ success: true, data: [...poly, ...kal.outcomes], unchecked: kal.unchecked })
  } catch {
    return fail(res, 502, 'Could not check settled markets')
  }
})

/** Company name and website domain per ticker, for brand icons. ?tickers=KO,NVDA (at most 60). */
router.get('/brands', async (req, res) => {
  const raw = typeof req.query.tickers === 'string' ? req.query.tickers : ''
  const tickers = raw.split(',').map((t) => t.trim().toUpperCase()).filter((t) => TICKER_RE.test(t))
  if (!tickers.length) return fail(res, 400, 'Give tickers=A,B,C')
  try {
    return res.json({ success: true, data: await loadBrands({ yahooUrl: yahooUrl(), fetchText }, tickers) })
  } catch {
    return fail(res, 500, 'Failed to load brands')
  }
})

/** About 90 recent daily closes per ticker, for sparklines. ?tickers=KO,NVDA (at most 60). */
router.get('/sparks', async (req, res) => {
  const raw = typeof req.query.tickers === 'string' ? req.query.tickers : ''
  const tickers = raw.split(',').map((t) => t.trim().toUpperCase()).filter((t) => TICKER_RE.test(t))
  if (!tickers.length) return fail(res, 400, 'Give tickers=A,B,C')
  try {
    return res.json({ success: true, data: await loadSparks({ yahooUrl: yahooUrl(), fetchText }, tickers) })
  } catch {
    return fail(res, 500, 'Failed to load price history')
  }
})

/** Every call in the ledger, newest first, with its scored result after 1, 3 and 5 trading days where known. */
router.get('/history', async (_req, res) => {
  try {
    const ledger = await loadLedger(ledgerPath())
    const results = new Map<string, Record<string, number>>()
    try {
      const sc = JSON.parse((await readFile(join(logsPath(), 'scorecard.json'), 'utf8')).replace(/^\uFEFF/, '')) as { detail?: { date: string; ticker: string; horizon: number; excess_pct: number }[] }
      for (const d of sc.detail ?? []) {
        const k = `${d.date}|${d.ticker}`
        results.set(k, { ...(results.get(k) ?? {}), [String(d.horizon)]: d.excess_pct })
      }
    } catch {
      // no scorecard yet: the history still lists the calls
    }
    const rows = [...ledger.byDate.values()]
      .flat()
      .map((r) => ({
        date: r.date,
        ticker: r.ticker,
        group: r.group,
        label: r.label,
        decision: r.decision,
        confidence: r.confidence,
        price: r.price,
        trigger_price: r.trigger_price ?? null,
        walk_away: r.walk_away ?? null,
        vs_spy: results.get(`${r.date}|${r.ticker}`) ?? {},
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.ticker.localeCompare(b.ticker))
    return res.json({ success: true, data: { rows, dates: [...ledger.byDate.keys()].sort() } })
  } catch {
    return fail(res, 500, 'Failed to read the call history')
  }
})

/** Replays past calls on real prices with the given rules (see services/backtest.ts). */
router.get('/backtest', async (req, res) => {
  const q = req.query
  const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d)
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = typeof v === 'string' ? Number(v) : NaN
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d
  }
  const rules: BacktestRules = {
    calls: pick(q.calls, ['now', 'trigger', 'both'] as const, DEFAULT_RULES.calls),
    source: pick(q.source, ['all', 'watchlist', 'screen', 'news'] as const, 'all'),
    hold: int(q.hold, 1, 20, DEFAULT_RULES.hold),
    stop: q.stop !== '0',
    minConfidence: int(q.minConfidence, 0, 100, 0) / 100,
    triggerDays: int(q.triggerDays, 1, 15, DEFAULT_RULES.triggerDays),
    size: 1000,
  }
  try {
    const ledger = await loadLedger(ledgerPath())
    const calls: BacktestCall[] = [...ledger.byDate.values()].flat().map((r) => ({
      date: r.date, ticker: r.ticker, group: r.group, label: r.label, confidence: r.confidence, price: r.price, trigger_price: r.trigger_price, walk_away: r.walk_away,
    }))
    if (!calls.length) return fail(res, 404, 'No calls in the ledger yet')
    const from = calls.map((c) => c.date).sort()[0]
    const tickers = [...new Set(calls.map((c) => c.ticker))]
    const bars = await loadBars(fetchText, yahooUrl(), ['SPY', ...tickers], from)
    return res.json({ success: true, data: runBacktest(calls, bars, bars.get('SPY') ?? [], rules) })
  } catch {
    return fail(res, 500, 'Failed to run the backtest')
  }
})

router.get('/:date', (req, res) => {
  const { date } = req.params
  if (!isRealDate(date)) return fail(res, 400, 'Date must be YYYY-MM-DD')
  return night(res, date)
})

export { router as nightlyRoutes }
