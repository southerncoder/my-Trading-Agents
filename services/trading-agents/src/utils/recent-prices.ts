/**
 * Closing prices and the measures built on them. Nothing here fills a gap: when the price
 * service has no data the result is empty or null, and the caller leaves that factor out.
 */
import { requiredEnv } from '../config/required-env';
import axios from 'axios';

const TRADING_DAYS = 252;

export interface DatedClose {
  date: string;
  close: number;
}

/** Dated closes from the price service's CSV (Date,Open,High,Low,Close,...), oldest first. */
export function parseDatedCloses(csv: unknown): DatedClose[] {
  if (typeof csv !== 'string') return [];
  return csv
    .split('\n')
    .filter((line) => /^\d{4}-\d{2}-\d{2}/.test(line))
    .map((line) => ({ date: line.slice(0, 10), close: Number.parseFloat(line.split(',')[4] ?? '') }))
    .filter(({ close }) => Number.isFinite(close) && close > 0);
}

export function parseCloses(csv: unknown): number[] {
  return parseDatedCloses(csv).map(({ close }) => close);
}

async function fetchDaily(symbol: string, startDate: string, endDate: string): Promise<unknown> {
  const baseUrl = requiredEnv('YAHOO_FINANCE_URL');
  const response = await axios.get(`${baseUrl}/api/historical/${encodeURIComponent(symbol)}`, {
    params: { startDate, endDate },
    timeout: 30000
  });
  return response.data;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Closes for the last `days` calendar days. Throws when the price service fails. */
export async function fetchRecentCloses(symbol: string, days: number): Promise<number[]> {
  const today = new Date().toISOString().slice(0, 10);
  return parseCloses(await fetchDaily(symbol, addDays(today, -days), today));
}

/** Dated closes for the `days` calendar days up to and including `lastDay`, never later ones. */
export async function fetchClosesUpTo(symbol: string, lastDay: string, days: number): Promise<DatedClose[]> {
  // The price service leaves the end date itself out.
  const csv = await fetchDaily(symbol, addDays(lastDay, -days), addDays(lastDay, 1));
  return parseDatedCloses(csv).filter(({ date }) => date <= lastDay);
}

export function dailyReturns(closes: number[]): number[] {
  return closes.slice(1).map((close, i) => close / closes[i]! - 1);
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function standardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const average = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - average) ** 2)));
}

/** Yearly volatility, or null with fewer than 10 daily returns. */
export function annualVolatility(closes: number[]): number | null {
  const returns = dailyReturns(closes);
  return returns.length < 10 ? null : standardDeviation(returns) * Math.sqrt(TRADING_DAYS);
}

/** Yearly volatility with recent days weighted more (decay 0.94), or null with too few prices. */
export function weightedVolatility(closes: number[]): number | null {
  const returns = dailyReturns(closes);
  if (returns.length < 10) return null;
  const variance = returns.reduce((v, r) => 0.94 * v + 0.06 * r * r, returns[0]! ** 2);
  return Math.sqrt(variance * TRADING_DAYS);
}

/** Simple-average RSI over the last `period` moves, or null with too few prices. */
export function rsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  const moves = closes.slice(-period - 1).map((c, i, all) => (i ? c - all[i - 1]! : 0)).slice(1);
  const gains = moves.filter((m) => m > 0).reduce((s, m) => s + m, 0);
  const losses = -moves.filter((m) => m < 0).reduce((s, m) => s + m, 0);
  if (gains + losses === 0) return 50;
  return (100 * gains) / (gains + losses);
}

/** True when the 20-day Bollinger band is in the narrowest tenth of its recent widths; null with too few prices. */
export function bollingerSqueeze(closes: number[]): boolean | null {
  if (closes.length < 40) return null;
  const widths: number[] = [];
  for (let end = 20; end <= closes.length; end++) {
    const window = closes.slice(end - 20, end);
    widths.push(standardDeviation(window) / mean(window));
  }
  const current = widths[widths.length - 1]!;
  return widths.filter((w) => w < current).length < widths.length * 0.1;
}

function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  for (const v of values) out.push(out.length ? v * k + out[out.length - 1]! * (1 - k) : v);
  return out;
}

/** True when price sets a new 20-day high or low that MACD does not confirm; null with too few prices. */
export function macdDivergence(closes: number[]): boolean | null {
  if (closes.length < 55) return null;
  const slow = ema(closes, 26);
  const macd = ema(closes, 12).map((fast, i) => fast - slow[i]!);
  const price = closes[closes.length - 1]!;
  const now = macd[macd.length - 1]!;
  const before = closes.slice(-20, -1);
  const macdBefore = macd.slice(-20, -1);
  return (price > Math.max(...before) && now < Math.max(...macdBefore)) ||
    (price < Math.min(...before) && now > Math.min(...macdBefore));
}

export interface ReturnRisk {
  valueAtRisk: number;
  conditionalVaR: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdown: number;
}

/** Risk figures from past daily returns (95% daily VaR, no risk-free rate), or null with fewer than 30 returns. */
export function returnRisk(closes: number[]): ReturnRisk | null {
  const returns = dailyReturns(closes);
  if (returns.length < 30) return null;
  const sorted = [...returns].sort((a, b) => a - b);
  const tail = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.05)));
  const yearly = mean(returns) * TRADING_DAYS;
  const ratio = (deviation: number) => (deviation === 0 ? 0 : yearly / (deviation * Math.sqrt(TRADING_DAYS)));
  let peak = closes[0]!;
  let maxDrawdown = 0;
  for (const close of closes) {
    peak = Math.max(peak, close);
    maxDrawdown = Math.max(maxDrawdown, 1 - close / peak);
  }
  return {
    valueAtRisk: Math.max(0, -tail[tail.length - 1]!),
    conditionalVaR: Math.max(0, -mean(tail)),
    sharpeRatio: ratio(standardDeviation(returns)),
    sortinoRatio: ratio(Math.sqrt(mean(returns.map((r) => Math.min(0, r) ** 2)))),
    maxDrawdown
  };
}

export function correlation(x: number[], y: number[]): number | null {
  if (x.length !== y.length || x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  const spread = standardDeviation(x) * standardDeviation(y);
  return spread === 0 ? null : mean(x.map((v, i) => (v - mx) * (y[i]! - my))) / spread;
}

/** Engle's ARCH test with one lag: do large moves follow large moves? Null with fewer than 30 returns. */
export function archTest(closes: number[]): { testStatistic: number; pValue: number; isSignificant: boolean; lagOrder: number } | null {
  const returns = dailyReturns(closes);
  if (returns.length < 30) return null;
  const average = mean(returns);
  const squares = returns.map((r) => (r - average) ** 2);
  const r = correlation(squares.slice(1), squares.slice(0, -1)) ?? 0;
  const testStatistic = (squares.length - 1) * r * r;
  const pValue = chiSquareOneTail(testStatistic);
  return { testStatistic, pValue, isSignificant: r > 0 && pValue < 0.05, lagOrder: 1 };
}

/** Upper tail of the chi-square distribution with one degree of freedom (Abramowitz-Stegun 7.1.26). */
function chiSquareOneTail(x: number): number {
  const z = Math.sqrt(x / 2);
  const t = 1 / (1 + 0.3275911 * z);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return Math.min(1, Math.max(0, poly * Math.exp(-z * z)));
}
