import { Router } from 'express'
import { pickIntent, type Candidate } from '../store/candidates.js'
import { repairDeep } from '../store/mojibake.js'
import { dateSchema, type ServiceDeps } from './deps.js'
import { UserError, h, ok } from './http.js'

const PICK_SOURCES = ['watchlist', 'screen', 'news']
/** Analyses you asked for (a ticker, or Surprise me). Nightly picks and re-analyses of held positions are not these. */
const ON_DEMAND_SOURCES = ['on_demand', 'random_draw']

/** Lists carry a flag instead of the full analysis (about 30 KB a call); GET /picks/:id returns all of it. */
const lean = <T extends { full_analysis?: unknown }>(c: T) => {
  const { full_analysis, ...rest } = c
  return { ...rest, has_full_analysis: full_analysis !== null && full_analysis !== undefined }
}

export function picksRouter(deps: ServiceDeps): Router {
  const { pool } = deps
  const r = Router()

  /** One night's calls from every source, with whether each can be traded and why screen/news picked it. */
  r.get('/picks', h(async (req, res) => {
    const { rows: dates } = await pool.query<{ d: string }>(
      `SELECT DISTINCT run_date::text d FROM candidates WHERE source = ANY($1) ORDER BY 1 DESC LIMIT 90`,
      [PICK_SOURCES],
    )
    const date = req.query.date ? dateSchema.parse(req.query.date) : dates[0]?.d ?? null
    if (!date) return ok(res, { date: null, dates: [], picks: [] })
    const { rows } = await pool.query<Candidate & { reasons: unknown; score: number | null; company: string | null; sector: string | null }>(
      `SELECT c.*, sp.reasons, sp.score, t.name AS company, t.sector
       FROM candidates c
       LEFT JOIN source_picks sp ON sp.run_date = c.run_date AND sp.ticker = c.ticker AND sp.source = c.source
       LEFT JOIN tickers t ON t.ticker = c.ticker
       WHERE c.run_date = $1 ORDER BY c.source, c.confidence DESC NULLS LAST, c.ticker`,
      [date],
    )
    ok(res, {
      date,
      dates: dates.map((d) => d.d),
      picks: rows.map((c) => {
        const intent = pickIntent(c.label)
        // Calls stored before the capture was fixed (and locked by an order) are repaired on the way out.
        return { ...lean(repairDeep(c)), tradeable: intent !== null, direction: intent?.direction ?? null, kind: intent?.kind ?? null }
      }),
    })
  }))

  /**
   * The latest saved analysis of every stock you asked for (typed in, or Surprise me) that is not on the watchlist,
   * newest first. The Stocks page shows these so an analysis is not only reachable from Picks.
   */
  r.get('/picks/on-demand', h(async (_req, res) => {
    const onList = (deps.watchlist?.() ?? []).map((t) => t.toUpperCase())
    const { rows } = await pool.query<Candidate & { company: string | null; sector: string | null }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (c.ticker) c.*, t.name AS company, t.sector
         FROM candidates c LEFT JOIN tickers t ON t.ticker = c.ticker
         WHERE c.source = ANY($1) AND NOT (upper(c.ticker) = ANY($2))
         ORDER BY c.ticker, c.run_date DESC, c.id DESC
       ) latest ORDER BY run_date DESC, id DESC LIMIT 200`,
      [ON_DEMAND_SOURCES, onList],
    )
    ok(res, rows.map((c) => {
      const intent = pickIntent(c.label)
      return { ...lean(repairDeep(c)), tradeable: intent !== null, direction: intent?.direction ?? null, kind: intent?.kind ?? null }
    }))
  }))

  /** Every journal entry for one ticker, newest first (the decision history behind a position). */
  r.get('/picks/ticker/:ticker', h(async (req, res) => {
    const t = String(req.params.ticker).trim().toUpperCase()
    ok(res, (await pool.query(`SELECT * FROM candidates WHERE ticker = $1 ORDER BY run_date DESC, id DESC LIMIT 60`, [t])).rows.map(lean))
  }))

  /** One call with everything stored for it: the plan, the Professor's review and every stage's full text. */
  r.get('/picks/:id', h(async (req, res) => {
    if (!/^\d+$/.test(String(req.params.id))) throw new UserError('Invalid id: must be a number')
    const { rows } = await pool.query<Candidate & { reasons: unknown; score: number | null; company: string | null; sector: string | null }>(
      `SELECT c.*, sp.reasons, sp.score, t.name AS company, t.sector
       FROM candidates c
       LEFT JOIN source_picks sp ON sp.run_date = c.run_date AND sp.ticker = c.ticker AND sp.source = c.source
       LEFT JOIN tickers t ON t.ticker = c.ticker
       WHERE c.id = $1`,
      [Number(req.params.id)],
    )
    if (!rows[0]) throw new UserError('No such pick', 404)
    const intent = pickIntent(rows[0].label)
    ok(res, { ...repairDeep(rows[0]), tradeable: intent !== null, direction: intent?.direction ?? null, kind: intent?.kind ?? null })
  }))

  return r
}
