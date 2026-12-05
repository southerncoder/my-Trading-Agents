import { Router } from 'express'
import { z } from 'zod'
import { dateSchema, tickerSchema, type ServiceDeps } from './deps.js'
import { h, ok, UserError } from './http.js'

const bodySchema = z
  .object({ savedAt: z.string().datetime().optional(), media: z.unknown().optional(), extras: z.unknown().optional() })
  .refine((b) => b.media !== undefined || b.extras !== undefined, 'needs media or extras')

const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)

export function snapshotsRouter(deps: ServiceDeps): Router {
  const { pool } = deps
  const r = Router()

  /** Saves a night's copy of what one stock page knew, replacing any earlier copy of that night. */
  r.put('/snapshots/:night/:ticker', h(async (req, res) => {
    const night = dateSchema.parse(req.params.night)
    const ticker = tickerSchema.parse(req.params.ticker)
    const b = bodySchema.parse(req.body)
    if ((b.media !== undefined && !isObject(b.media)) || (b.extras !== undefined && !isObject(b.extras))) throw new UserError('media and extras must be objects', 400)
    await pool.query(
      `INSERT INTO input_snapshots (night, ticker, saved_at, media, extras) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (night, ticker) DO UPDATE SET saved_at = EXCLUDED.saved_at, media = EXCLUDED.media, extras = EXCLUDED.extras`,
      [night, ticker, b.savedAt ?? (deps.now ? deps.now() : new Date()).toISOString(), b.media === undefined ? null : JSON.stringify(b.media), b.extras === undefined ? null : JSON.stringify(b.extras)],
    )
    ok(res, { night, ticker })
  }))

  r.get('/snapshots/:night/:ticker', h(async (req, res) => {
    const night = dateSchema.parse(req.params.night)
    const ticker = tickerSchema.parse(req.params.ticker)
    const row = (await pool.query<{ saved_at: Date; media: unknown; extras: unknown }>(
      'SELECT saved_at, media, extras FROM input_snapshots WHERE night = $1 AND ticker = $2', [night, ticker])).rows[0]
    if (!row) throw new UserError('No snapshot for that night and ticker', 404)
    ok(res, {
      savedAt: row.saved_at.toISOString(),
      ...(row.media === null ? {} : { media: row.media }),
      ...(row.extras === null ? {} : { extras: row.extras }),
    })
  }))

  return r
}