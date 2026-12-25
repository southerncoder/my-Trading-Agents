/**
 * The ENTRY LEVELS line for the Trader and Portfolio Manager (the 'levels' adjustment), from the price service's bars
 * up to the trade date. Fetched here rather than read from the market report, so a stage-frozen replay from the
 * Trader gets the levels too. One fetch per stock and date, shared by both stages.
 */
import { YahooFinanceAPI } from '../../dataflows/yahoo-finance';
import type { TradingAgentsConfig } from '../../types/config';
import { createLogger } from '../../utils/enhanced-logger';
import { adjustmentOn } from './evidence';
import { entryLevels, entryLevelsLine, parseBars } from './indicators';

const logger = createLogger('agent', 'entry-levels');
const cache = new Map<string, Promise<string>>();

const shift = (iso: string, days: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function fetchLine(symbol: string, tradeDate: string): Promise<string> {
  try {
    // The historical route reads data only (no offline files), so the config is not used.
    const text = await new YahooFinanceAPI({} as TradingAgentsConfig).getData(
      symbol,
      shift(tradeDate, -120),
      shift(tradeDate, 1),
      true
    );
    const levels = entryLevels(parseBars(text), tradeDate);
    logger.info('entryLevels', 'Entry levels', { symbol, tradeDate, ...(levels ?? { available: false }) });
    return entryLevelsLine(levels);
  } catch (error) {
    logger.warn('entryLevels', 'Price history for the entry levels could not be fetched', {
      symbol,
      error: error instanceof Error ? error.message : String(error)
    });
    return entryLevelsLine(undefined);
  }
}

/** The levels line and rule for a prompt, or '' when the adjustment is off. */
export async function entryLevelsBlock(symbol: string, tradeDate: string): Promise<string> {
  if (!adjustmentOn('levels')) return '';
  const key = `${symbol}|${tradeDate}`;
  if (!cache.has(key)) cache.set(key, fetchLine(symbol, tradeDate));
  const line = await cache.get(key)!;
  return (
    '\n\n' +
    line +
    '\n\nLEVELS RULE: take your trigger_price and walk_away_price from the ENTRY LEVELS line above: act now, or use its ' +
    'breakout, pullback or breakdown level with the walk-away given for that entry. Do not work out other levels. If none ' +
    'of them fits the plan, pass. When the line says not available, work out levels yourself and say how.'
  );
}
