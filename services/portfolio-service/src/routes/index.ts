import type { Router } from 'express'
import { analysisRouter } from './analysis.js'
import { chancesRouter } from './chances.js'
import type { ServiceDeps } from './deps.js'
import { jobsRouter } from './jobs.js'
import { oddsRouter } from './odds.js'
import { picksRouter } from './picks.js'
import { portfoliosRouter } from './portfolios.js'
import { snapshotsRouter } from './snapshots.js'
import { sourcesRouter } from './sources.js'

/** Every API router, mounted under /api/portfolio. */
export function buildRouters(deps: ServiceDeps): Router[] {
  return [portfoliosRouter(deps), picksRouter(deps), analysisRouter(deps), jobsRouter(deps), sourcesRouter(deps), oddsRouter(deps), snapshotsRouter(deps), chancesRouter(deps)]
}
