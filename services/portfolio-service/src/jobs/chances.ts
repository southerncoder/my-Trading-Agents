import type pg from 'pg'
import { lastTradingDay } from '../domain/calendar.js'
import { buildChanceModel, callGroup, gradeChances, ENOUGH_NIGHTS, type Chance, type ChanceModel, type DayClose, type Grade, type PastCall } from '../domain/chance.js'
import type { Market } from '../market/yahoo.js'
import { readLedger } from './ingest.js'

/** Three years of background, with a year to spare for the 200-session average. */
export const PRICES_FROM = '2023-01-01'
const PARALLEL = 4

/**
 * Stores every daily bar since PRICES_FROM. The whole history is read each time: Yahoo rewrites old prices after a
 * split, and it is one request per stock either way. The stocks are SPY, the watchlist and every stock ever called.
 */
export async function refreshPrices(deps: { pool: pg.Pool; market: Market; ledgerPath: string }, watchlist: string[], to: string): Promise<{ stocks: number; bars: number; notes: string[] }> {
  const queue = [...new Set(['SPY', ...watchlist, ...loadCalls(deps.ledgerPath).map((c) => c.ticker)])]
  const out = { stocks: 0, bars: 0, notes: [] as string[] }
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        const bars = await deps.market.bars(t, PRICES_FROM, to)
        if (!bars.length) {
          out.notes.push(`${t}: no prices`)
          continue
        }
        const r = await deps.pool.query(
          `INSERT INTO bars (ticker, date, open, high, low, close, volume)
           SELECT DISTINCT ON (d) $1, d, o, h, l, c, v FROM unnest($2::date[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[], $7::bigint[]) AS t(d, o, h, l, c, v)
           ON CONFLICT (ticker, date) DO UPDATE SET open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close, volume = EXCLUDED.volume`,
          [t, bars.map((b) => b.date), bars.map((b) => b.open), bars.map((b) => b.high), bars.map((b) => b.low), bars.map((b) => b.close), bars.map((b) => b.volume ?? null)],
        )
        out.stocks++
        out.bars += r.rowCount ?? 0
      } catch (e) {
        out.notes.push(`${t}: ${(e as Error).message}`)
      }
    }
  }))
  return out
}

/** Every nightly call, from the ledger: it is the complete record, where the journal starts later. A re-run's line wins. */
function loadCalls(ledgerPath: string): PastCall[] {
  const ledger = readLedger(ledgerPath)
  if (!ledger) throw new Error(`No decision ledger at ${ledgerPath}`)
  const latest = new Map(ledger.lines.map((a) => [`${a.date} ${a.ticker}`, a]))
  return [...latest.values()].map((a) => ({ date: a.date, ticker: a.ticker, group: callGroup(a.decision, a.action_now ?? null) }))
}

async function loadPrices(pool: pg.Pool): Promise<{ prices: Map<string, DayClose[]>; spy: DayClose[] }> {
  const { rows } = await pool.query<{ ticker: string; date: string; close: number }>('SELECT ticker, date, close FROM bars WHERE date >= $1 ORDER BY ticker, date', [PRICES_FROM])
  const prices = new Map<string, DayClose[]>()
  for (const r of rows) {
    const list = prices.get(r.ticker)
    if (list) list.push({ date: r.date, close: r.close })
    else prices.set(r.ticker, [{ date: r.date, close: r.close }])
  }
  return { prices, spy: prices.get('SPY') ?? [] }
}

/**
 * Saves the chance of each call that has none yet, night by night with only what was known then. `tonight` marks the
 * night being run: its chances are the live ones, older nights are filled in afterwards and marked as such.
 */
export async function saveChances(pool: pg.Pool, ledgerPath: string, tonight: string): Promise<{ saved: number; noHistory: string[] }> {
  const calls = loadCalls(ledgerPath)
  const { prices, spy } = await loadPrices(pool)
  if (!spy.length || spy[spy.length - 1].date < lastTradingDay(tonight)) throw new Error(`SPY prices do not reach ${lastTradingDay(tonight)} yet`)
  const have = new Set((await pool.query<{ k: string }>(`SELECT run_date || ' ' || ticker AS k FROM call_chances`)).rows.map((r) => r.k))
  const todo = new Map<string, PastCall[]>()
  for (const c of calls) if (c.date <= tonight && !have.has(`${c.date} ${c.ticker}`)) todo.set(c.date, [...(todo.get(c.date) ?? []), c])
  let saved = 0
  const noHistory: string[] = []
  for (const [night, list] of todo) {
    const model = buildChanceModel(prices, spy, calls, night)
    for (const c of list) {
      const x = model.chanceFor(c.ticker, night, c.group)
      if (!x) {
        if (night === tonight) noHistory.push(c.ticker)
        continue
      }
      const r = await pool.query(
        `INSERT INTO call_chances (run_date, ticker, chance, price_chance, call_group, setup, past_calls, past_wins, past_nights, live)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [night, c.ticker, x.chance, x.priceChance, x.group, JSON.stringify(x.setup), x.pastCalls, x.pastWins, x.pastNights, night === tonight],
      )
      saved += r.rowCount ?? 0
    }
  }
  return { saved, noHistory }
}

export interface SavedChance extends Chance {
  ticker: string
  live: boolean
  early: boolean
}

export async function chancesOn(pool: pg.Pool, date: string): Promise<SavedChance[]> {
  const { rows } = await pool.query(
    `SELECT ticker, chance, price_chance AS "priceChance", call_group AS "group", setup, past_calls AS "pastCalls", past_wins AS "pastWins",
            past_nights AS "pastNights", live FROM call_chances WHERE run_date = $1 ORDER BY ticker`, [date])
  return rows.map((r) => ({ ...r, early: r.pastNights < ENOUGH_NIGHTS }) as SavedChance)
}

/** How the saved chances did, nights graded live apart from the ones filled in afterwards. */
export async function gradeSaved(pool: pg.Pool): Promise<{ live: Grade | null; filledIn: Grade | null }> {
  const { prices, spy } = await loadPrices(pool)
  const model: ChanceModel = buildChanceModel(prices, spy, [], spy[spy.length - 1]?.date ?? PRICES_FROM)
  const { rows } = await pool.query<{ date: string; ticker: string; chance: number; priceChance: number; live: boolean }>(
    'SELECT run_date AS date, ticker, chance, price_chance AS "priceChance", live FROM call_chances')
  const scored = rows.flatMap((r) => {
    const result = model.resultOf(r.ticker, r.date)
    return result === null ? [] : [{ ...r, won: result > 0 }]
  })
  return { live: gradeChances(scored.filter((r) => r.live)), filledIn: gradeChances(scored.filter((r) => !r.live)) }
}
