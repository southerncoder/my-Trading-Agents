/**
 * Sizes a BUY or SELL call for a paper portfolio: its own fixed amount per position, held back by its cash and
 * limits. It runs after the decision and never changes it. Whatever is missing gives "not sized" and the reason.
 */
import { requiredEnv } from '../config/required-env';
import axios from 'axios';
import { fetchClosesUpTo, type DatedClose } from '../utils/recent-prices';
import { capByVolatility, historyLoader, loadHistories, volatilityWith, type LoadHistory } from './measured-risk';
import { loadPaperPortfolio, type PaperPortfolio } from './paper-portfolio';
import { PortfolioRiskLimitsSchema } from './position-sizer';

export interface SizedCall {
  sized: true;
  action: 'buy' | 'sell' | 'short';
  portfolio: string;
  shares: number;
  price: number;
  priceDate: string;
  dollarAmount: number;
  portfolioPercentage: number;
  /** What held the amount back, and which limits could not be checked. */
  notes: string[];
}

export type CallSize = SizedCall | { sized: false; reason: string };

export interface CallSizerSources {
  loadPortfolio: () => Promise<PaperPortfolio>;
  loadCloses: (symbol: string, lastDay: string) => Promise<DatedClose[]>;
  loadHistory: (lastDay: string) => LoadHistory;
  loadSector: (symbol: string) => Promise<string | null>;
  maxVolatility: number;
  today: () => string;
}

async function fetchSector(symbol: string): Promise<string | null> {
  const baseUrl = requiredEnv('YAHOO_FINANCE_URL');
  const response = await axios.get(`${baseUrl}/api/quote-summary/${encodeURIComponent(symbol)}`, { params: { modules: 'assetProfile' }, timeout: 30000 });
  return response.data?.data?.assetProfile?.sector ?? null;
}

const SOURCES: CallSizerSources = {
  loadPortfolio: loadPaperPortfolio,
  loadCloses: (symbol, lastDay) => fetchClosesUpTo(symbol, lastDay, 14),
  loadHistory: historyLoader,
  loadSector: fetchSector,
  maxVolatility: PortfolioRiskLimitsSchema.parse({}).maxPortfolioVolatility,
  today: () => new Date().toISOString().slice(0, 10)
};

/** The portfolio is today's, so a call from further back than a long weekend cannot be sized with it. */
const MAX_AGE_DAYS = 5;
const DAY_MS = 86_400_000;
const money = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

export async function sizeCall(
  call: { symbol: string; decision: string; actionNow?: string | undefined; tradeDate: string },
  overrides: Partial<CallSizerSources> = {}
): Promise<CallSize> {
  try {
    return await size(call.symbol.toUpperCase(), call.decision, call.actionNow, call.tradeDate, { ...SOURCES, ...overrides });
  } catch (error) {
    return { sized: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

async function size(
  symbol: string,
  decision: string,
  actionNow: string | undefined,
  tradeDate: string,
  sources: CallSizerSources
): Promise<CallSize> {
  const no = (reason: string): CallSize => ({ sized: false, reason });
  if (decision !== 'BUY' && decision !== 'SELL') return no(`a ${decision} call needs no size`);
  if ((Date.parse(sources.today()) - Date.parse(tradeDate)) / DAY_MS > MAX_AGE_DAYS) {
    return no(`the call is for ${tradeDate} and the portfolio is today's`);
  }

  const portfolio = await sources.loadPortfolio();
  const held = portfolio.positions.filter((p) => p.ticker === symbol);
  const long = held.filter((p) => p.direction === 'long').reduce((sum, p) => sum + p.quantity, 0);
  const short = held.filter((p) => p.direction === 'short').reduce((sum, p) => sum + p.quantity, 0);
  // The label says which kind of SELL this is: enter_now opens a short, reduce trims, exit (or no action) sells all.
  const opensShort = decision === 'SELL' && actionNow === 'enter_now';
  const trims = decision === 'SELL' && actionNow === 'reduce';

  const last = (await sources.loadCloses(symbol, tradeDate)).pop();
  if (!last) return no(`there is no recent price for ${symbol}`);
  const done = (action: 'buy' | 'sell' | 'short', shares: number, notes: string[]): CallSize => ({
    sized: true, action, portfolio: portfolio.name, shares, price: last.close, priceDate: last.date,
    dollarAmount: shares * last.close, portfolioPercentage: (shares * last.close) / portfolio.equity, notes
  });

  if (opensShort) {
    // The baseline portfolio is long only: a short call closes any held long and opens nothing.
    if (portfolio.kind === 'baseline') {
      return long > 0 ? done('sell', long, ['every share held']) : no(`${portfolio.name} holds no ${symbol} to sell (it trades long only)`);
    }
    // The shadow and owner portfolios exit a held long on any SELL call instead of flipping to a short.
    if (long > 0) return done('sell', long, ['every share held']);
    if (short > 0) return no(`${portfolio.name} is already short ${symbol}`);
  } else if (decision === 'SELL') {
    if (!(long > 0)) return no(`${portfolio.name} holds no ${symbol} to sell`);
    // The baseline trims the follow size; the shadow and owner close the position on any SELL call.
    if (trims && portfolio.kind === 'baseline') {
      const qty = Math.min(portfolio.rules.follow_shares ?? 1, long);
      return done('sell', qty, [qty === long ? 'every share held' : `the ${qty}-share trim`]);
    }
    return done('sell', long, ['every share held']);
  } else if (short > 0) {
    return done('buy', short, ['covers the short']);
  } else if (long > 0 && portfolio.kind === 'shadow') {
    return no(`${portfolio.name} already holds ${long} shares of ${symbol} and does not add to a position`);
  }

  const { rules, equity } = portfolio;
  const tickers = new Set(portfolio.positions.map((p) => p.ticker));
  if (!tickers.has(symbol) && tickers.size >= rules.max_open_positions) {
    return no(`${portfolio.name} already holds ${tickers.size} positions (limit ${rules.max_open_positions})`);
  }

  const notes: string[] = [];
  // A short entry adds a negative share of the portfolio; everything else adds a positive one.
  const sign = opensShort ? -1 : 1;
  let amount = portfolio.kind === 'baseline' ? (rules.follow_shares ?? 1) * last.close : rules.position_size;
  const limit = (most: number, why: string) => {
    if (amount <= most + 0.005) return; // less than a cent is rounding
    amount = Math.max(0, most);
    notes.push(`held to ${money(amount)} by ${why}`);
  };
  const valueOf = (list: typeof portfolio.positions) => list.reduce((sum, p) => sum + p.value, 0);

  // A short sale does not spend cash.
  if (!opensShort) limit(portfolio.buyingPower, 'the cash available');
  limit(equity * rules.max_position_pct / 100 - valueOf(held), `the ${rules.max_position_pct}% limit per stock`);
  if (rules.max_sector_pct < 100) {
    const sector = held[0]?.sector ?? await sources.loadSector(symbol).catch(() => null);
    if (sector) {
      limit(equity * rules.max_sector_pct / 100 - valueOf(portfolio.positions.filter((p) => p.sector === sector)), `the ${rules.max_sector_pct}% limit for ${sector}`);
    } else notes.push('sector limit not checked: sector unknown');
  }

  if (amount > 0) {
    const weights = portfolio.positions.map((p) => ({ symbol: p.ticker, weight: (p.direction === 'short' ? -1 : 1) * p.value / equity }));
    const histories = await loadHistories([symbol, ...weights.map((w) => w.symbol)], sources.loadHistory(tradeDate));
    const volatility = volatilityWith(weights, histories, symbol);
    if (volatility) {
      const cap = capByVolatility((part) => volatility(sign * part), amount / equity, sources.maxVolatility);
      limit(cap * equity, `the ${percent(sources.maxVolatility)} volatility limit`);
      notes.push(`portfolio volatility ${percent(volatility(0))} before, ${percent(volatility(sign * amount / equity))} after`);
    } else notes.push('volatility limit not checked: too little price history');
  }

  // Parts of a share, like the paper portfolios.
  const shares = Math.floor((amount / last.close) * 10_000) / 10_000;
  const action = opensShort ? 'short' : 'buy';
  return shares > 0 ? done(action, shares, notes) : no(notes.join('; ') || 'the amount is too small for any share');
}

/** One line for the report. */
export function describeCallSize(size: CallSize): string {
  if (!size.sized) return `Position size: not sized, ${size.reason}`;
  const what = `${size.action} ${size.shares} shares at ${size.price.toFixed(2)} (close of ${size.priceDate})`;
  const part = `${money(size.dollarAmount)}, ${percent(size.portfolioPercentage)} of ${size.portfolio}`;
  return `Position size: ${what} = ${part}${size.notes.length ? `; ${size.notes.join('; ')}` : ''}`;
}
