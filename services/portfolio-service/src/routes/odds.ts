import { Router } from 'express'
import { z } from 'zod'
import { dateSchema, tickerSchema, type ServiceDeps } from './deps.js'
import { h, ok, UserError } from './http.js'

const num = z.number().finite()
// Polymarket ids and tokens are digits; Kalshi's carry a kalshi: prefix (kalshi:MARKET, kalshi:SERIES:MARKET).
const marketId = z.string().regex(/^(\d{1,20}|kalshi:[A-Z0-9][A-Z0-9._-]{0,99})$/)
const token = z.string().regex(/^(\d{1,100}|kalshi:[A-Z0-9][A-Z0-9._-]{0,59}:[A-Z0-9][A-Z0-9._-]{0,99})$/)
const marketSchema = z.object({
  venue: z.enum(['polymarket', 'kalshi']).default('polymarket'),
  question: z.string().min(1),
  leading: z.string().min(1),
  probability: num,
  change1d: num.nullable(),
  change1w: num.nullable(),
  volume: num,
  volume24h: num.nullable(),
  liquidity: num,
  ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  url: z.string().min(1),
  thin: z.boolean(),
  eventTitle: z.string().nullish(),
  eventVolume: num.nullish(),
  openInterest: num.nullish(),
  contested: num.nullish(),
  exclusive: z.boolean().nullish(),
  label: z.string().nullish(),
  change1m: num.nullish(),
  spread: num.nullish(),
  source: z.string().nullish(),
  id: marketId.nullish(),
  token: token.nullish(),
})
const companySchema = z.object({ ticker: tickerSchema, markets: z.array(marketSchema).max(20) })
const snapshotSchema = z.object({
  night: dateSchema,
  fetchedAt: z.string().datetime(),
  topics: z.array(z.object({
    id: z.string().min(1),
    title: z.string(),
    blurb: z.string(),
    markets: z.array(marketSchema),
    error: z.string().nullish(),
    // One venue failed while the other answered; reported by the nightly run, not stored.
    warnings: z.array(z.string()).max(10).optional(),
  })).max(50),
  // Bets that name a listed company, saved with the night under topic co:TICKER (not shown as a macro topic).
  companies: z.array(companySchema).max(300).optional(),
})

export function oddsRouter(deps: ServiceDeps): Router {
  const { pool } = deps
  const r = Router()

  /** Called by the nightly run: saves tonight's odds, replacing the night if it is saved again. */
  r.post('/odds/snapshot', h(async (req, res) => {
    const s = snapshotSchema.parse(req.body)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM odds_nights WHERE night = $1', [s.night])
      const meta = s.topics.map((t) => ({ id: t.id, title: t.title, blurb: t.blurb, ...(t.error ? { error: t.error } : {}) }))
      await client.query('INSERT INTO odds_nights (night, fetched_at, topics) VALUES ($1, $2, $3)', [s.night, s.fetchedAt, JSON.stringify(meta)])
      let saved = 0
      const groups = [
        ...s.topics.map((t) => ({ id: t.id, markets: t.markets })),
        ...(s.companies ?? []).map((c) => ({ id: 'co:' + c.ticker, markets: c.markets })),
      ]
      for (const t of groups) {
        for (const [i, m] of t.markets.entries()) {
          const done = await client.query(
            `INSERT INTO odds_markets (night, topic, rank, question, leading_side, probability, change_1d, change_1w, volume, volume_24h, liquidity, ends, url, thin,
               event_title, event_volume, open_interest, contested, exclusive, label, change_1m, spread, source, market_id, token, venue)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) ON CONFLICT DO NOTHING`,
            [s.night, t.id, i, m.question, m.leading, m.probability, m.change1d, m.change1w, m.volume, m.volume24h, m.liquidity, m.ends, m.url, m.thin,
              m.eventTitle ?? null, m.eventVolume ?? null, m.openInterest ?? null, m.contested ?? null, m.exclusive ?? false, m.label ?? null, m.change1m ?? null, m.spread ?? null, m.source ?? null, m.id ?? null, m.token ?? null, m.venue],
          )
          saved += done.rowCount ?? 0
        }
      }
      await client.query('COMMIT')
      ok(res, { night: s.night, markets: saved })
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }))

  /** Bets that name a company, from the newest saved night (or ?date=), grouped by ticker. */
  r.get('/odds/companies', h(async (req, res) => {
    const { date } = z.object({ date: dateSchema.optional() }).parse(req.query)
    const night = date ?? (await pool.query<{ night: string }>(`SELECT to_char(max(night), 'YYYY-MM-DD') AS night FROM odds_nights`)).rows[0]?.night
    if (!night) throw new UserError('No odds saved yet', 404)
    const rows = (await pool.query(
      `SELECT topic, question, leading_side, probability, change_1d, change_1w, volume, volume_24h, liquidity, to_char(ends, 'YYYY-MM-DD') AS ends, url, thin,
              event_title, event_volume, open_interest, contested, exclusive, label, change_1m, spread, source, market_id, token, venue
       FROM odds_markets WHERE night = $1 AND topic LIKE 'co:%' ORDER BY topic, rank`, [night])).rows
    if (rows.length === 0 && !(await pool.query('SELECT 1 FROM odds_nights WHERE night = $1', [night])).rowCount) throw new UserError('No odds saved for that night', 404)
    const by = new Map<string, unknown[]>()
    for (const m of rows) {
      const t = (m.topic as string).slice(3)
      by.set(t, [...(by.get(t) ?? []), {
        question: m.question, leading: m.leading_side, probability: m.probability, change1d: m.change_1d, change1w: m.change_1w,
        volume: m.volume, volume24h: m.volume_24h, liquidity: m.liquidity, ends: m.ends, url: m.url, thin: m.thin,
        eventTitle: m.event_title, eventVolume: m.event_volume, openInterest: m.open_interest, contested: m.contested,
        exclusive: m.exclusive, label: m.label, change1m: m.change_1m, spread: m.spread, source: m.source, id: m.market_id, token: m.token, venue: m.venue,
      }])
    }
    ok(res, { night, companies: [...by.entries()].map(([ticker, markets]) => ({ ticker, markets })) })
  }))

  /** Daily probability per token, as filled in by the nightly run from Polymarket's and Kalshi's price history. */
  r.post('/odds/prices', h(async (req, res) => {
    const body = z.object({
      series: z.array(z.object({
        token,
        points: z.array(z.object({ day: dateSchema, p: z.number().min(0).max(1) })).max(120),
      })).max(500),
    }).parse(req.body)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      for (const s of body.series) {
        if (s.points.length === 0) continue
        await client.query(
          `INSERT INTO odds_prices (token, day, probability) SELECT $1, d, p FROM unnest($2::date[], $3::float8[]) AS t(d, p)
           ON CONFLICT (token, day) DO UPDATE SET probability = EXCLUDED.probability`,
          [s.token, s.points.map((p) => p.day), s.points.map((p) => p.p)],
        )
      }
      await client.query('COMMIT')
      ok(res, { series: body.series.length })
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }))

  r.get('/odds/prices', h(async (req, res) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(120).default(30) }).parse(req.query)
    const rows = (await pool.query<{ token: string; day: string; probability: number }>(
      `SELECT token, to_char(day, 'YYYY-MM-DD') AS day, probability FROM odds_prices
       WHERE day > (SELECT max(day) FROM odds_prices) - $1::int ORDER BY token, day`, [days])).rows
    const by = new Map<string, { day: string; p: number }[]>()
    for (const x of rows) by.set(x.token, [...(by.get(x.token) ?? []), { day: x.day, p: x.probability }])
    ok(res, [...by.entries()].map(([token, points]) => ({ token, points })))
  }))

  /** Markets past their end date that have not been graded: the nightly run looks them up and posts the outcomes back. */
  r.get('/odds/unsettled', h(async (_req, res) => {
    ok(res, (await pool.query<{ id: string; leading: string }>(
      // At most 300 a night. The venues take turns, and each one's order is reshuffled daily, so neither a busy venue nor
      // a bet that never settles (a void one) can keep the others from being checked.
      `WITH due AS (SELECT DISTINCT ON (m.market_id) m.market_id AS id, m.leading_side AS leading, m.venue
       FROM odds_markets m LEFT JOIN odds_outcomes o ON o.market_id = m.market_id
       WHERE m.market_id IS NOT NULL AND o.market_id IS NULL AND m.ends IS NOT NULL AND m.ends <= CURRENT_DATE
       ORDER BY m.market_id, (m.night <= m.ends) DESC, m.night DESC)
       SELECT id, "leading" FROM (SELECT *, row_number() OVER (PARTITION BY venue ORDER BY md5(id || CURRENT_DATE::text)) AS turn FROM due) d
       ORDER BY turn, id LIMIT 300`)).rows)
  }))

  r.post('/odds/outcomes', h(async (req, res) => {
    const body = z.object({ outcomes: z.array(z.object({ id: marketId, won: z.boolean() })).max(500) }).parse(req.body)
    for (const o of body.outcomes) {
      await pool.query('INSERT INTO odds_outcomes (market_id, won) VALUES ($1, $2) ON CONFLICT (market_id) DO UPDATE SET won = EXCLUDED.won', [o.id, o.won])
    }
    ok(res, { saved: body.outcomes.length })
  }))

  /** Settled markets with the odds we last saved before they ended, to see how well the crowd's confidence matched what happened. */
  r.get('/odds/calibration', h(async (_req, res) => {
    ok(res, (await pool.query(
      `SELECT DISTINCT ON (m.market_id) m.market_id AS id, m.venue, m.question, m.url, m.leading_side AS leading, m.probability, o.won,
              to_char(m.night, 'YYYY-MM-DD') AS night, to_char(m.ends, 'YYYY-MM-DD') AS ends
       FROM odds_markets m JOIN odds_outcomes o ON o.market_id = m.market_id
       WHERE m.market_id IS NOT NULL
       ORDER BY m.market_id, (m.ends IS NOT NULL AND m.night <= m.ends) DESC, m.night DESC LIMIT 2000`)).rows)
  }))

  r.get('/odds/nights', h(async (_req, res) => {
    ok(res, (await pool.query<{ night: string }>(`SELECT to_char(night, 'YYYY-MM-DD') AS night FROM odds_nights ORDER BY night DESC LIMIT 400`)).rows.map((x) => x.night))
  }))

  /** Every market's probability over the last N days (counted back from the newest saved night), for trend lines. */
  r.get('/odds/trends', h(async (req, res) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) }).parse(req.query)
    const rows = (await pool.query<{ night: string; url: string; question: string; probability: number }>(
      `SELECT DISTINCT ON (m.night, m.url, m.question) to_char(m.night, 'YYYY-MM-DD') AS night, m.url, m.question, m.probability
       FROM odds_markets m WHERE m.night > (SELECT max(night) FROM odds_nights) - $1::int ORDER BY m.night, m.url, m.question`,
      [days],
    )).rows
    const byMarket = new Map<string, { url: string; question: string; points: { night: string; probability: number }[] }>()
    for (const x of rows) {
      const key = `${x.url}\u0000${x.question}`
      const entry = byMarket.get(key) ?? { url: x.url, question: x.question, points: [] }
      entry.points.push({ night: x.night, probability: x.probability })
      byMarket.set(key, entry)
    }
    ok(res, [...byMarket.values()])
  }))

  /** One market's probability night by night, oldest first. */
  r.get('/odds/history', h(async (req, res) => {
    const { url, question } = z.object({ url: z.string().min(1), question: z.string().min(1) }).parse(req.query)
    const rows = (await pool.query<{ night: string; probability: number }>(
      `SELECT DISTINCT ON (night) to_char(night, 'YYYY-MM-DD') AS night, probability FROM odds_markets WHERE url = $1 AND question = $2 ORDER BY night LIMIT 400`,
      [url, question],
    )).rows
    ok(res, rows)
  }))

  /** A saved night in the shape the live odds route returns, plus snapshotAt. */
  r.get('/odds', h(async (req, res) => {
    const date = dateSchema.parse(req.query.date)
    const night = (await pool.query<{ fetched_at: Date; topics: { id: string; title: string; blurb: string; error?: string }[] }>(
      'SELECT fetched_at, topics FROM odds_nights WHERE night = $1', [date])).rows[0]
    if (!night) throw new UserError('No odds saved for that night', 404)
    const markets = (await pool.query(
      `SELECT topic, question, leading_side, probability, change_1d, change_1w, volume, volume_24h, liquidity, to_char(ends, 'YYYY-MM-DD') AS ends, url, thin,
              event_title, event_volume, open_interest, contested, exclusive, label, change_1m, spread, source, market_id, token, venue
       FROM odds_markets WHERE night = $1 ORDER BY topic, rank`, [date])).rows
    const iso = night.fetched_at.toISOString()
    ok(res, {
      fetchedAt: iso,
      snapshotAt: iso,
      topics: night.topics.map((t) => ({
        ...t,
        markets: markets.filter((m) => m.topic === t.id).map((m) => ({
          question: m.question, leading: m.leading_side, probability: m.probability, change1d: m.change_1d, change1w: m.change_1w,
          volume: m.volume, volume24h: m.volume_24h, liquidity: m.liquidity, ends: m.ends, url: m.url, thin: m.thin,
          eventTitle: m.event_title, eventVolume: m.event_volume, openInterest: m.open_interest, contested: m.contested,
          exclusive: m.exclusive, label: m.label, change1m: m.change_1m, spread: m.spread, source: m.source, id: m.market_id, token: m.token, venue: m.venue,
        })),
      })),
    })
  }))

  return r
}