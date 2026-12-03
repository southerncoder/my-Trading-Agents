/**
 * The random picker: a seeded draw from a list of stocks. Seeded (by the night's date, say) so a re-run of the same
 * night draws the same stocks and never doubles up.
 */

/** FNV-1a hash of the seed text into a 32-bit number. */
function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32: a small, well-spread seeded random number generator returning [0, 1). */
function rng(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `count` distinct tickers from `universe` that are not in `exclude`; fewer when too few remain. */
export function drawRandom(universe: string[], count: number, seed: string, exclude: ReadonlySet<string> = new Set()): string[] {
  const pool = [...new Set(universe)].filter((t) => !exclude.has(t))
  const next = rng(hashSeed(seed))
  const n = Math.min(Math.max(0, Math.floor(count)), pool.length)
  // Partial Fisher-Yates: shuffle only as far as needed.
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(next() * (pool.length - i))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, n)
}

/**
 * How many stocks the control draws tonight: an explicit setting wins; otherwise as many as the system picked
 * (so the two portfolios put the same number of positions to work), never fewer than `floor`.
 */
export function randomCount(configured: number | undefined, systemPicks: number, floor: number): number {
  if (configured !== undefined) return configured
  return Math.max(floor, systemPicks)
}

/** Tickers from the parsed contents of tools/universe.json ({ stocks: [{ ticker }] }); empty for anything else. */
export function parseUniverse(json: unknown): string[] {
  const stocks = (json as { stocks?: unknown } | null)?.stocks
  if (!Array.isArray(stocks)) return []
  const out: string[] = []
  for (const s of stocks) {
    const t = typeof (s as { ticker?: unknown })?.ticker === 'string' ? (s as { ticker: string }).ticker.trim().toUpperCase() : ''
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}
