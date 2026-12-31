import { Router } from 'express'
import { z } from 'zod'
import { chancesOn, gradeSaved, refreshPrices, saveChances } from '../jobs/chances.js'
import { dateSchema, type ServiceDeps } from './deps.js'
import { h, ok } from './http.js'

export function chancesRouter(deps: ServiceDeps): Router {
  const { pool } = deps
  const r = Router()

  /** Called by tools/nightly-run.ps1 after the analysis: updates the price history, then saves tonight's chances. */
  r.post('/jobs/chances', h(async (req, res) => {
    const { date } = z.object({ date: dateSchema }).parse(req.body)
    const prices = await refreshPrices(deps, deps.watchlist?.() ?? [], date)
    ok(res, { prices, ...(await saveChances(pool, deps.ledgerPath, date)) })
  }))

  /** The measured chance of each call of a night. */
  r.get('/chances', h(async (req, res) => {
    const { date } = z.object({ date: dateSchema }).parse(req.query)
    ok(res, await chancesOn(pool, date))
  }))

  r.get('/chances/grade', h(async (_req, res) => {
    ok(res, await gradeSaved(pool))
  }))

  return r
}
