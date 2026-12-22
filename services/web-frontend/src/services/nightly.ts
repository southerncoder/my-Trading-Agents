import { z } from 'zod'
import { oddsSchema, type Odds } from './oddsSchema'
import { alertsSchema } from '../components/alerts/alertModel'
import { educationalReviewSchema } from './portfolio'

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api'

const numOpt = z.number().nullish()

export const nightlyRowSchema = z.object({
  date: z.string(),
  ticker: z.string(),
  group: z.string(),
  profile: z.string(),
  label: z.string(),
  action_now: z.string(),
  decision: z.string(),
  confidence: z.number(),
  price: z.number(),
  trigger_price: numOpt,
  trigger_type: z.string().nullish(),
  trigger_reason: z.string().nullish(),
  walk_away: numOpt,
  atr: numOpt,
  // Filled into the {ma50}/{ma200} slots of the Professor's slide text.
  ma50: numOpt,
  ma200: numOpt,
  // The Professor's plain-English review of the call (runs since it was added); malformed reviews are dropped.
  educational_review: z.record(z.string(), z.unknown()).nullish().catch(null),
  educational_infographics: z.unknown().optional(),
  stance: z.record(z.string(), z.string()),
  pm: z.object({
    rationale: z.string().nullish(),
    key_risks: z.array(z.string()).nullish(),
    what_would_change_my_mind: z.string().nullish(),
  }),
  change_pct: z.number().nullable(),
  distance_to_trigger_pct: z.number().nullable(),
  inside_half_day: z.boolean(),
})

export const nightlyDaySchema = z.object({
  date: z.string(),
  profile: z.string(),
  stale: z.boolean(),
  expected_date: z.string(),
  skipped_lines: z.number(),
  rows: z.array(nightlyRowSchema),
  summary: z.object({
    by_label: z.record(z.string(), z.number()),
    inside_half_day: z.number(),
    biggest_mover: z.object({ ticker: z.string(), change_pct: z.number() }).nullable(),
  }),
})

export type NightlyRow = z.infer<typeof nightlyRowSchema>
export type NightlyDay = z.infer<typeof nightlyDaySchema>

async function getJson(path: string): Promise<unknown> {
  return getApi(`nightly/${path}`)
}

async function getApi(path: string): Promise<unknown> {
  const res = await fetch(`${API_BASE_URL}/${path}`)
  type Reply = { success?: boolean; data?: unknown; error?: string }
  // A proxy error page (nginx 502) is HTML, so a failed parse must not hide the status code.
  const body: Reply | null = await res.json().then(
    (b) => b as Reply,
    () => null,
  )
  if (!res.ok || !body || body.success === false) {
    throw new Error(body?.error || `Request failed (${res.status})`)
  }
  return body.data
}

export async function fetchLatestNight(): Promise<NightlyDay> {
  return nightlyDaySchema.parse(await getJson('latest'))
}

export async function fetchNight(date: string): Promise<NightlyDay> {
  return nightlyDaySchema.parse(await getJson(encodeURIComponent(date)))
}

export async function fetchNightDates(): Promise<string[]> {
  return z.array(z.string()).parse(await getJson('dates'))
}

export const historyPointSchema = z.object({
  date: z.string(),
  profile: z.string(),
  price: z.number(),
  label: z.string(),
  decision: z.string(),
  confidence: z.number(),
  trigger_price: numOpt,
  trigger_type: z.string().nullish(),
  walk_away: numOpt,
  ma50: numOpt,
  ma200: numOpt,
  atr: numOpt,
})

export const stockDetailSchema = z.object({
  ticker: z.string(),
  date: z.string(),
  history: z.array(historyPointSchema),
  stages: z.record(z.string(), z.string()).nullable(),
  review: educationalReviewSchema.nullable().optional(),
  // The Professor's slide specs; checked where they are drawn (components/stock/infographics/spec.ts).
  infographics: z.unknown().optional(),
  stance: z.record(z.string(), z.string()).optional(),
})

export type HistoryPoint = z.infer<typeof historyPointSchema>
export type StockDetail = z.infer<typeof stockDetailSchema>

export async function fetchStock(ticker: string, date?: string): Promise<StockDetail> {
  const q = date ? `?date=${encodeURIComponent(date)}` : ''
  return stockDetailSchema.parse(await getJson(`stock/${encodeURIComponent(ticker)}${q}`))
}
export const macroIndicatorSchema = z.object({
  key: z.string(),
  source: z.string(),
  group: z.string(),
  label: z.string(),
  value: z.number(),
  display: z.string(),
  date: z.string(),
  dateLabel: z.string(),
  compare: z.array(z.object({ label: z.string(), value: z.number(), display: z.string() })),
  url: z.string(),
})

export const macroSchema = z.object({
  asOf: z.string(),
  sources: z.object({ bls: z.boolean(), fred: z.boolean() }),
  indicators: z.array(macroIndicatorSchema).default([]),
  notes: z.array(z.string()),
})

export type MacroIndicator = z.infer<typeof macroIndicatorSchema>
export type Macro = z.infer<typeof macroSchema>

/** Official macro figures (BLS, FRED) as known on a night: the same data the market analyst was given. */
export async function fetchMacro(date?: string): Promise<Macro> {
  const q = date ? `?date=${encodeURIComponent(date)}` : ''
  return macroSchema.parse(await getJson(`macro${q}`))
}

const cadenceSchema = z.enum(['nightly', 'weekly', 'once', 'paused'])

export const watchlistSchema = z.object({
  available: z.boolean(),
  skipped: z.number(),
  counts: z.object({ nightly: z.number(), weekly: z.number(), once: z.number(), paused: z.number() }),
  pending: z
    .array(
      z.object({
        id: z.string(),
        at: z.string(),
        action: z.enum(['add', 'set_cadence']),
        ticker: z.string(),
        list: z.enum(['core', 'brands']).nullish(),
        cadence: cadenceSchema,
      }),
    )
    .default([]),
  stocks: z.array(
    z.object({
      ticker: z.string(),
      list: z.enum(['core', 'brands']),
      cadence: cadenceSchema,
      lesson: z.string().nullish(),
      latest: z
        .object({
          date: z.string(),
          price: z.number(),
          label: z.string(),
          decision: z.string(),
          confidence: z.number(),
          trigger_price: numOpt,
        })
        .nullable(),
    }),
  ),
})

export const runStatusSchema = z.object({
  status: z.object({ date: z.string(), lines: z.array(z.string()) }).nullable(),
  models: z
    .object({
      date: z.string(),
      profile: z.string(),
      fast_model: z.string().nullish(),
      decision_model: z.string().nullish(),
      rows: z.number(),
    })
    .nullable(),
})

export interface WatchlistRequestInput {
  action: 'add' | 'set_cadence'
  ticker: string
  cadence: 'nightly' | 'weekly' | 'once' | 'paused'
  list?: 'core' | 'brands'
  lesson?: string
}

/** Queues a change for the next nightly run. The API never edits the watchlist itself. */
export async function postWatchlistRequest(req: WatchlistRequestInput): Promise<{ id: string }> {
  const res = await fetch(`${API_BASE_URL}/watchlist/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  type Reply = { success?: boolean; data?: { id?: string }; error?: string }
  const body: Reply | null = await res.json().then(
    (j: unknown) => j as Reply,
    () => null,
  )
  const id = body?.data?.id
  if (!res.ok || !body || body.success === false || typeof id !== 'string') {
    throw new Error(body?.error || `Could not save the change (error ${res.status})`)
  }
  return { id }
}

export type Watchlist = z.infer<typeof watchlistSchema>
export type WatchStock = Watchlist['stocks'][number]
export type RunStatus = z.infer<typeof runStatusSchema>

export async function fetchWatchlist(): Promise<Watchlist> {
  return watchlistSchema.parse(await getApi('watchlist'))
}

export async function fetchRunStatus(): Promise<RunStatus> {
  return runStatusSchema.parse(await getJson('status'))
}

const platformSchema = z.object({
  nights: z.array(
    z.object({
      date: z.string(),
      calls: z.number(),
      bySource: z.record(z.string(), z.number()),
      profile: z.string(),
      fast_model: z.string().optional(),
      decision_model: z.string().optional(),
      seconds_total: z.number().nullable(),
      seconds_median: z.number().nullable(),
      minutes: z.number().nullable(),
    }),
  ),
  lastNight: z.object({ date: z.string(), stocks: z.array(z.object({ ticker: z.string(), group: z.string(), seconds: z.number() })) }).nullable(),
  services: z.array(z.object({ name: z.string(), role: z.string(), ok: z.boolean(), ms: z.number().nullable(), status: z.number().nullable() })),
})
export type Platform = z.infer<typeof platformSchema>

export async function fetchPlatform(): Promise<Platform> {
  return platformSchema.parse(await getJson('platform'))
}

const scoreCellSchema = z.object({
  key: z.string(),
  horizon: z.number(),
  n: z.number(),
  avg_ret_pct: z.number(),
  avg_excess_pct: z.number(),
  up_share: z.number(),
  enough: z.boolean(),
  trigger: z
    .object({ n: z.number(), fill_rate: z.number(), cancelled_rate: z.number(), wait_minus_now_pct: z.number() })
    .nullish(),
})

export const scorecardSchema = z.object({
  generated_at: z.string(),
  benchmark: z.string(),
  horizons: z.array(z.number()),
  calls: z.number(),
  unscored: z.number(),
  matured: z.record(z.string(), z.number()),
  groups: z.object({
    label: z.array(scoreCellSchema),
    band: z.array(scoreCellSchema),
    profile: z.array(scoreCellSchema),
    ticker: z.array(scoreCellSchema).default([]),
    night: z.array(scoreCellSchema).default([]),
  }),
  detail: z
    .array(
      z.object({
        date: z.string(),
        ticker: z.string(),
        label: z.string(),
        confidence: z.number(),
        horizon: z.number(),
        ret_pct: z.number(),
        excess_pct: z.number(),
        fill: z.enum(['filled', 'not_filled', 'cancelled']).optional(),
        wait_ret_pct: z.number().optional(),
      }),
    )
    .default([]),
})

export type ScoreCell = z.infer<typeof scoreCellSchema>
export type ScoreDetail = z.infer<typeof scorecardSchema>['detail'][number]
export type Scorecard = z.infer<typeof scorecardSchema>

export async function fetchScorecard(): Promise<Scorecard | null> {
  const data = z.object({ scorecard: scorecardSchema.nullable() }).parse(await getJson('scorecard'))
  return data.scorecard
}

const mentionSchema = z.object({ stage: z.string(), text: z.string(), hypothetical: z.boolean() })

export const matterSchema = z.object({
  key: z.string(),
  title: z.string(),
  kind: z.enum(['enforcement', 'policy']),
  stages: z.array(z.string()),
  stage: z.number(),
  active: z.boolean(),
  reported: z.boolean(),
  agencies: z.array(z.string()),
  about: z.array(z.string()).default([]),
  mentions: z.array(mentionSchema),
  usedBy: z.array(z.string()),
  callText: z.array(z.object({ use: z.string(), text: z.string() })),
  fineCapPct: numOpt,
  firstSeen: z.string().nullish(),
  sinceFirst: z.object({ from: z.string(), stockPct: z.number(), spyPct: numOpt }).nullish(),
})

const figuresSchema = z.object({
  end: z.string(),
  filed: z.string(),
  derived: z.boolean().nullish(),
  revenue: numOpt,
  netIncome: numOpt,
  epsDiluted: numOpt,
})

const strOpt = z.string().nullish()

export const companyProfileSchema = z.object({
  name: z.string(),
  exchange: strOpt,
  sector: strOpt,
  industry: strOpt,
  summary: strOpt,
  address: strOpt,
  city: strOpt,
  state: strOpt,
  country: strOpt,
  phone: strOpt,
  website: strOpt,
  irWebsite: strOpt,
  employees: numOpt,
  officers: z.array(z.object({ name: z.string(), title: z.string(), age: numOpt })).default([]),
  marketCap: numOpt,
  trailingPE: numOpt,
  forwardPE: numOpt,
  dividendYield: numOpt,
  beta: numOpt,
  low52: numOpt,
  high52: numOpt,
  sharesOutstanding: numOpt,
  institutionsPct: numOpt,
  insidersPct: numOpt,
  shortPctFloat: numOpt,
  profitMargin: numOpt,
  nextEarnings: strOpt,
  exDividend: strOpt,
})

export type CompanyProfile = z.infer<typeof companyProfileSchema>

export const stockExtrasSchema = z.object({
  /** Set when this night was snapshotted: when the copy shown was saved. */
  snapshotAt: strOpt,
  profile: companyProfileSchema.nullish(),
  properties: z.object({ form: z.string(), filed: z.string(), url: z.string(), text: z.string(), truncated: z.boolean() }).nullish(),
  prices: z.array(z.object({ date: z.string(), close: z.number() })),
  pricesError: z.string().nullish(),
  fundamentals: z
    .object({
      name: z.string(),
      cik: z.string(),
      industry: z.string().nullish(),
      asOf: z.string(),
      quarterly: z.array(figuresSchema),
      annual: z.array(figuresSchema),
      recentFilings: z.array(
        z.object({ form: z.string(), filed: z.string(), period: z.string().nullish(), items: z.array(z.string()).nullish(), url: z.string().nullish() }),
      ),
      company: z
        .object({
          incorporatedIn: z.string().nullish(),
          fiscalYearEnd: z.string().nullish(),
          exchanges: z.array(z.string()).default([]),
          filerCategory: z.string().nullish(),
          businessAddress: z.string().nullish(),
          formerNames: z.array(z.object({ name: z.string(), to: z.string().nullish() })).default([]),
        })
        .nullish(),
    })
    .nullable(),
  fundamentalsError: z.string().nullish(),
  alerts: alertsSchema.nullish(),
  regulatory: z.object({
    exposure: z.enum(['none', 'watch', 'elevated', 'high']),
    matters: z.array(matterSchema),
    nightsChecked: z.number(),
  }),
})

export type Matter = z.infer<typeof matterSchema>
export type StockExtras = z.infer<typeof stockExtrasSchema>

/** Daily prices, SEC quarters and the regulatory matters for a stock's night (loaded after the page itself). */
export async function fetchStockExtras(ticker: string, date?: string): Promise<StockExtras> {
  const q = date ? `?date=${encodeURIComponent(date)}` : ''
  return stockExtrasSchema.parse(await getJson(`stock/${encodeURIComponent(ticker)}/extras${q}`))
}

export const stockMediaSchema = z.object({
  articles: z.array(
    z.object({ title: z.string(), url: z.string(), source: z.string(), published: strOpt, description: strOpt, image: strOpt }),
  ),
  articlesError: strOpt,
  social: z
    .object({
      days: z.array(z.object({ date: z.string(), score: z.number(), bull: z.number(), bear: z.number() })),
      avg7d: numOpt,
      docs: z.array(
        z.object({ url: z.string(), domain: z.string(), title: z.string(), kind: z.string(), published: strOpt, sentiment: numOpt, stance: strOpt }),
      ),
      stories: z.array(z.object({ title: z.string(), url: z.string(), published: strOpt, impact: numOpt })).default([]),
    })
    .nullable(),
  socialError: strOpt,
  traders: z
    .object({
      posts: z.array(
        z.object({ id: z.number(), user: z.string(), body: z.string(), published: z.string(), stance: z.enum(['Bullish', 'Bearish']).nullish(), url: z.string() }),
      ),
      bullish: z.number(),
      bearish: z.number(),
      untagged: z.number(),
      watchers: numOpt,
    })
    .nullish(),
  tradersError: strOpt,
  shortVolume: z.array(z.object({ date: z.string(), short: z.number(), total: z.number(), pct: z.number() })).nullish(),
  fetchedAt: z.string(),
  /** Set when this is a saved copy of a past night: when it was saved. */
  snapshotAt: strOpt,
})

export type StockMedia = z.infer<typeof stockMediaSchema>

/** News articles and social sentiment with links (cached a few hours on the server). */
export async function fetchStockMedia(ticker: string, date?: string): Promise<StockMedia> {
  const q = date ? `?date=${encodeURIComponent(date)}` : ''
  return stockMediaSchema.parse(await getJson(`stock/${encodeURIComponent(ticker)}/media${q}`))
}

const historyRowSchema = z.object({
  date: z.string(),
  ticker: z.string(),
  group: z.string(),
  label: z.string(),
  decision: z.string(),
  confidence: z.number(),
  price: z.number(),
  trigger_price: z.number().nullable(),
  walk_away: z.number().nullable(),
  vs_spy: z.record(z.string(), z.number()),
})
export type HistoryRow = z.infer<typeof historyRowSchema>

export async function fetchHistory(): Promise<{ rows: HistoryRow[]; dates: string[] }> {
  return z.object({ rows: z.array(historyRowSchema), dates: z.array(z.string()) }).parse(await getJson('history'))
}

const outcomeSchema = z.enum(['closed', 'open', 'cancelled', 'expired', 'held', 'no_prices'])
const backtestSchema = z.object({
  rules: z.object({ calls: z.string(), source: z.string(), hold: z.number(), stop: z.boolean(), minConfidence: z.number(), triggerDays: z.number(), size: z.number() }),
  from: z.string().nullable(),
  to: z.string().nullable(),
  trades: z.array(
    z.object({
      ticker: z.string(),
      callDate: z.string(),
      label: z.string(),
      confidence: z.number(),
      outcome: outcomeSchema,
      entryDate: z.string().optional(),
      entry: z.number().optional(),
      exitDate: z.string().optional(),
      exit: z.number().optional(),
      exitReason: z.enum(['hold', 'stop', 'marked']).optional(),
      retPct: z.number().optional(),
      spyRetPct: z.number().optional(),
      pnl: z.number().optional(),
    }),
  ),
  equity: z.array(z.object({ date: z.string(), strategy: z.number(), spy: z.number() })),
  stats: z.object({
    calls: z.number(),
    taken: z.number(),
    closed: z.number(),
    open: z.number(),
    wins: z.number(),
    winRatePct: z.number().nullable(),
    pnl: z.number(),
    spyPnl: z.number(),
    avgRetPct: z.number().nullable(),
    avgVsSpyPct: z.number().nullable(),
    maxDrawdown: z.number(),
    outcomes: z.record(outcomeSchema, z.number()),
  }),
})
export type Backtest = z.infer<typeof backtestSchema>
export type BacktestOutcome = z.infer<typeof outcomeSchema>

export async function fetchBacktest(q: { calls: string; source: string; hold: number; stop: boolean; minConfidence: number; triggerDays: number }): Promise<Backtest> {
  const p = new URLSearchParams({ calls: q.calls, source: q.source, hold: String(q.hold), stop: q.stop ? '1' : '0', minConfidence: String(Math.round(q.minConfidence * 100)), triggerDays: String(q.triggerDays) })
  return backtestSchema.parse(await getJson(`backtest?${p}`))
}

const providerItemSchema = z.object({ group: z.string(), name: z.string(), ok: z.boolean(), off: z.boolean().optional(), detail: z.string() })
export type ProviderItem = z.infer<typeof providerItemSchema>
export async function fetchProviders(): Promise<{ checkedAt: string; items: ProviderItem[] }> {
  return z.object({ checkedAt: z.string(), items: z.array(providerItemSchema) }).parse(await getJson('providers'))
}

const priceCheckSchema = z.object({
  ticker: z.string(),
  status: z.enum(['match', 'mismatch', 'no_second_source', 'no_prices']),
  compared: z.number(),
  maxDiffPct: z.number().nullable(),
  worst: z.object({ date: z.string(), yahoo: z.number(), nasdaq: z.number() }).optional(),
})
export type PriceCheck = z.infer<typeof priceCheckSchema>
export async function fetchPriceCheck(): Promise<PriceCheck[]> {
  return z.object({ checks: z.array(priceCheckSchema) }).parse(await getJson('price-check')).checks
}

export { oddsSchema }
export type { Odds }

/** Polymarket crowd odds on macro topics (cached a few hours). */
export async function fetchOdds(): Promise<Odds> {
  return oddsSchema.parse(await getJson('odds'))
}
const bookSchema = z.object({ bestBid: z.number().nullable(), bestAsk: z.number().nullable(), bidDepth: z.number(), askDepth: z.number() })
export type OddsBook = z.infer<typeof bookSchema>
/** The live order book for one side of a bet: best prices and the dollars standing within 5 cents of them. */
export async function fetchOddsBook(token: string): Promise<OddsBook> {
  return bookSchema.parse(await getJson(`odds/book?token=${encodeURIComponent(token)}`))
}
/** The polymarket.us page of each bet the US site has, keyed by the bet's polymarket.com address. Bets with no US page are left out. */
export async function fetchUsLinks(bets: Array<{ url: string; title: string; ends: string | null }>): Promise<Record<string, string>> {
  if (bets.length === 0) return {}
  const res = await fetch(`${API_BASE_URL}/nightly/odds/us-links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bets: bets.slice(0, 300) }),
  })
  const body = (await res.json().catch(() => null)) as { success?: boolean; data?: unknown } | null
  if (!res.ok || !body || body.success === false) throw new Error(`Request failed (${res.status})`)
  return z.object({ links: z.record(z.string(), z.string()) }).parse(body.data).links
}

/** Polymarket questions that name this company (usually none). */
export async function fetchStockOdds(ticker: string): Promise<Odds['topics'][number]['markets']> {
  const body = z.object({ markets: oddsSchema.shape.topics.element.shape.markets }).parse(await getJson(`stock/${encodeURIComponent(ticker)}/odds`))
  return body.markets
}
