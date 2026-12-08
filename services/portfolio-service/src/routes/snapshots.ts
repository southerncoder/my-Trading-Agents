import { Router } from 'express'
import { z } from 'zod'
import { dateSchema, tickerSchema, type ServiceDeps } from './deps.js'
import { h, ok, UserError } from './http.js'

const bodySchema = z
  .object({ savedAt: z.string().datetime().optional(), media: z.unknown().optional(), extras: z.unknown().optional() })
  .refine((b) => b.media !== undefined || b.extras !== undefined, 'needs media or extras')

const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)

// A text cut in the middle of an emoji leaves half of it, a lone surrogate. JSON.stringify writes that as \ud83d and
// Postgres refuses the whole document ("invalid input syntax for type json"), so one clipped post would cost a stock
// its night's snapshot. Whatever feed sent it, keep the night and show the broken character as U+FFFD instead.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
const wellFormed = (_key: string, value: unknown) => (typeof value === 'string' ? value.replace(LONE_SURROGATE, '�') : value)

export function snapshotsRouter(deps: ServiceDeps): Router {
  const { pool } = deps
  const r = Router()

  /** Saves a night's copy of what one stock page knew. A part sent replaces the earlier one; a part not sent is kept, with its own capture time. */
  r.put('/snapshots/:night/:ticker', h(async (req, res) => {
    const night = dateSchema.parse(req.params.night)
    const ticker = tickerSchema.parse(req.params.ticker)
    const b = bodySchema.parse(req.body)
    if ((b.media !== undefined && !isObject(b.media)) || (b.extras !== undefined && !isObject(b.extras))) throw new UserError('media and extras must be objects', 400)
    const at = b.savedAt ?? (deps.now ? deps.now() : new Date()).toISOString()
    const media = b.media === undefined ? null : JSON.stringify(b.media, wellFormed)
    const extras = b.extras === undefined ? null : JSON.stringify(b.extras, wellFormed)
    await pool.query(
      `INSERT INTO input_snapshots (night, ticker, saved_at, media, extras, media_saved_at, extras_saved_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $4::jsonb IS NULL THEN NULL ELSE $3::timestamptz END, CASE WHEN $5::jsonb IS NULL THEN NULL ELSE $3::timestamptz END)
       ON CONFLICT (night, ticker) DO UPDATE SET
         saved_at = EXCLUDED.saved_at,
         media = COALESCE(EXCLUDED.media, input_snapshots.media),
         extras = COALESCE(EXCLUDED.extras, input_snapshots.extras),
         media_saved_at = CASE WHEN EXCLUDED.media IS NOT NULL THEN EXCLUDED.saved_at ELSE COALESCE(input_snapshots.media_saved_at, CASE WHEN input_snapshots.media IS NOT NULL THEN input_snapshots.saved_at END) END,
         extras_saved_at = CASE WHEN EXCLUDED.extras IS NOT NULL THEN EXCLUDED.saved_at ELSE COALESCE(input_snapshots.extras_saved_at, CASE WHEN input_snapshots.extras IS NOT NULL THEN input_snapshots.saved_at END) END`,
      [night, ticker, at, media, extras],
    )
    ok(res, { night, ticker })
  }))

  r.get('/snapshots/:night/:ticker', h(async (req, res) => {
    const night = dateSchema.parse(req.params.night)
    const ticker = tickerSchema.parse(req.params.ticker)
    const row = (await pool.query<{ saved_at: Date; media: unknown; extras: unknown; media_at: Date | null; extras_at: Date | null }>(
      `SELECT saved_at, media, extras, COALESCE(media_saved_at, saved_at) AS media_at, COALESCE(extras_saved_at, saved_at) AS extras_at
       FROM input_snapshots WHERE night = $1 AND ticker = $2`, [night, ticker])).rows[0]
    if (!row) throw new UserError('No snapshot for that night and ticker', 404)
    ok(res, {
      savedAt: row.saved_at.toISOString(),
      ...(row.media === null ? {} : { media: row.media, mediaAt: row.media_at?.toISOString() }),
      ...(row.extras === null ? {} : { extras: row.extras, extrasAt: row.extras_at?.toISOString() }),
    })
  }))

  return r
}