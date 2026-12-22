/**
 * Volatility and correlation measured from about a year of daily closes. Nothing is assumed: where
 * the price history is too short the answer is null, and the caller says the limit was not checked.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { correlation, fetchClosesUpTo, standardDeviation, type DatedClose } from '../utils/recent-prices';

const TRADING_DAYS = 252;
const HISTORY_DAYS = 365;
/** Fewer daily returns than this say too little about how a stock moves. */
const MIN_RETURNS = 60;
/** The measure stands for the portfolio only when it covers this share of what is invested. */
const MIN_COVERED = 0.9;
const REQUESTS_AT_ONCE = 6;

export type LoadHistory = (symbol: string) => Promise<DatedClose[]>;
export type Histories = Map<string, DatedClose[]>;

/** A signed share of the portfolio: a short position is negative. */
export interface Weight {
  symbol: string;
  weight: number;
}

/**
 * True once the US market has closed for `lastDay`, so the bar for that date is final. An intraday bar must
 * never be cached: a later run the same day would size with a half-formed close.
 */
export function dayIsOver(lastDay: string, now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const today = `${part('year')}-${part('month')}-${part('day')}`;
  if (today !== lastDay) return today > lastDay;
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return (hour % 24) * 60 + minute >= 16 * 60 + 5;
}

/**
 * Loads a year of closes up to `lastDay`. Every stock of a night is analyzed in its own process and looks at
 * the same holdings, so the closes are kept in the temp folder instead of asking the price service again.
 */
export function historyLoader(lastDay: string): LoadHistory {
  const dir = join(tmpdir(), 'trading-agents-closes', lastDay);
  const finished = dayIsOver(lastDay);
  return async (symbol) => {
    const file = join(dir, `${encodeURIComponent(symbol)}.json`);
    if (finished) {
      try {
        return JSON.parse(await readFile(file, 'utf8')) as DatedClose[];
      } catch {
        // Not loaded yet.
      }
    }
    const closes = await fetchClosesUpTo(symbol, lastDay, HISTORY_DAYS);
    // Keep only a finished day: before the last bar is in, a later run must look again.
    if (finished && closes[closes.length - 1]?.date === lastDay) {
      try {
        await mkdir(dir, { recursive: true });
        const part = `${file}.${process.pid}`;
        await writeFile(part, JSON.stringify(closes));
        await rename(part, file);
      } catch {
        // Only a shortcut: without it the next run asks the price service.
      }
    }
    return closes;
  };
}

/** Histories of all symbols; one that cannot be loaded is left out. */
export async function loadHistories(symbols: string[], load: LoadHistory): Promise<Histories> {
  const histories: Histories = new Map();
  const waiting = [...new Set(symbols)];
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, async () => {
    for (let symbol = waiting.shift(); symbol !== undefined; symbol = waiting.shift()) {
      try {
        histories.set(symbol, await load(symbol));
      } catch {
        // Missing history is reported by whoever needs it.
      }
    }
  }));
  return histories;
}

function returnsByDate(closes: DatedClose[] | undefined): Map<string, number> | null {
  if (!closes || closes.length <= MIN_RETURNS) return null;
  return new Map(closes.slice(1).map(({ date, close }, i) => [date, close / closes[i]!.close - 1]));
}

const yearly = (returns: number[]) => standardDeviation(returns) * Math.sqrt(TRADING_DAYS);

/** Correlation of the daily moves on the days both traded, or null with too little shared history. */
export function measuredCorrelation(a: string, b: string, histories: Histories): number | null {
  const x = returnsByDate(histories.get(a));
  const y = returnsByDate(histories.get(b));
  if (!x || !y) return null;
  const days = [...x.keys()].filter((day) => y.has(day));
  return days.length < MIN_RETURNS ? null : correlation(days.map((d) => x.get(d)!), days.map((d) => y.get(d)!));
}

export function measuredVolatility(symbol: string, histories: Histories): number | null {
  const returns = returnsByDate(histories.get(symbol));
  return returns && yearly([...returns.values()]);
}

/**
 * Yearly volatility of the holdings plus `extra` of `symbol`, at today's weights; cash does not move. Adding up
 * the daily moves per day counts every correlation. Null when too little of the portfolio has enough history.
 */
export function volatilityWith(holdings: Weight[], histories: Histories, symbol: string): ((extra: number) => number) | null {
  const added = returnsByDate(histories.get(symbol));
  if (!added) return null;
  const invested = holdings.reduce((sum, h) => sum + Math.abs(h.weight), 0);
  const known = holdings.flatMap((h) => {
    const returns = returnsByDate(histories.get(h.symbol));
    return returns ? [{ weight: h.weight, returns }] : [];
  });
  if (known.reduce((sum, h) => sum + Math.abs(h.weight), 0) < invested * MIN_COVERED) return null;
  const days = [...added.keys()].filter((day) => known.every((h) => h.returns.has(day)));
  if (days.length < MIN_RETURNS) return null;
  const book = days.map((day) => known.reduce((sum, h) => sum + h.weight * h.returns.get(day)!, 0));
  const moves = days.map((day) => added.get(day)!);
  return (extra) => yearly(book.map((move, i) => move + extra * moves[i]!));
}

/**
 * The largest part of `weight` that keeps the volatility within the limit. A portfolio already above the limit
 * may only take what does not raise it further.
 */
export function capByVolatility(volatility: (extra: number) => number, weight: number, limit: number): number {
  const allowed = Math.max(limit, volatility(0)) + 1e-9;
  if (volatility(weight) <= allowed) return weight;
  let low = 0;
  let high = weight;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (volatility(middle) <= allowed) low = middle;
    else high = middle;
  }
  return low;
}
