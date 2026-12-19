import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseUniverse } from './domain/random-draw.js'

function readJson(path: string): unknown {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

/** The decision model of the default profile in tools/model-profiles.json: the starter, used when REVIEW_MODEL is not set. */
export function reviewModelFrom(toolsDir: string): string | null {
  const cfg = readJson(join(toolsDir, 'model-profiles.json')) as { default?: string; profiles?: Record<string, { decision?: string }> } | null
  if (!cfg?.profiles) return null
  return cfg.profiles[cfg.default ?? '']?.decision ?? null
}

/** The stocks the random picker draws from: tools/universe.json (see tools/refresh-universe.ps1). */
export function universeFrom(toolsDir: string): string[] {
  return parseUniverse(readJson(join(toolsDir, 'universe.json')))
}

/** Every ticker on the watchlist (data/watchlist/watchlist.json), whatever its schedule (read each time: the nightly launcher rewrites it). */
export function watchlistFrom(path: string): string[] {
  const wl = readJson(path) as { stocks?: { ticker?: unknown }[] } | null
  return (wl?.stocks ?? []).map((s) => String(s.ticker ?? '').trim().toUpperCase()).filter((t) => /^[A-Z][A-Z0-9.-]{0,9}$/.test(t))
}

