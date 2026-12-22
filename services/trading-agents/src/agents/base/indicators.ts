/**
 * Technical indicators computed in code from the fetched daily price history.
 *
 * The Market Analyst used to write "RSI/MACD not available, confirm before acting" in nearly
 * every report, which fed the pipeline's habit of waiting for a trigger. These are standard
 * formulas (Wilder RSI and ATR, 12/26/9 MACD, 20-day Bollinger bands), so the model no longer
 * has to guess or hedge.
 */

export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Rows look like `2026-11-13,98.1,99.6,97.9,99.34,...` (date, open, high, low, close). */
export function parseBars(text: string): Bar[] {
  const bars: Bar[] = [];
  // A row cut off by the prompt size limit would parse as a wrong price: drop it.
  const whole = String(text || '').replace(/[^\n]*\n\[truncated\]/g, '');
  for (const line of whole.split(/\r?\n/)) {
    if (!/^\d{4}-\d\d-\d\d,/.test(line)) continue;
    const c = line.split(',');
    const [open, high, low, close] = [c[1], c[2], c[3], c[4]].map(Number);
    if ([open, high, low, close].every(Number.isFinite)) {
      bars.push({ date: c[0] as string, open: open as number, high: high as number, low: low as number, close: close as number });
    }
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date));
}

function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period - 1; i < values.length; i++) {
    prev = i === period - 1 ? prev : (values[i] as number) * k + prev * (1 - k);
    out.push(prev);
  }
  return out; // out[0] corresponds to values[period - 1]
}

export function rsi(closes: number[], period = 14): number | undefined {
  if (closes.length < period + 1) return undefined;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = (closes[i] as number) - (closes[i - 1] as number);
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = (closes[i] as number) - (closes[i - 1] as number);
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

export function macd(closes: number[]): { macd: number; signal: number; histogram: number } | undefined {
  if (closes.length < 35) return undefined;
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const line = slow.map((s, i) => (fast[i + 14] as number) - s); // align: fast starts 14 bars earlier
  const sig = ema(line, 9);
  const m = line[line.length - 1] as number;
  const s = sig[sig.length - 1] as number;
  return { macd: m, signal: s, histogram: m - s };
}

export function atr(bars: Bar[], period = 14): number | undefined {
  if (bars.length < period + 1) return undefined;
  const tr: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i] as Bar;
    const pc = (bars[i - 1] as Bar).close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)));
  }
  let v = tr.slice(0, period).reduce((s, x) => s + x, 0) / period;
  for (let i = period; i < tr.length; i++) v = (v * (period - 1) + (tr[i] as number)) / period;
  return v;
}

const f2 = (n: number) => n.toFixed(2);

/** A prompt-ready block, or '' when there is too little history to compute anything. */
export function indicatorBlock(priceText: string): string {
  const bars = parseBars(priceText);
  if (bars.length < 15) return '';
  const closes = bars.map((b) => b.close);
  const last = closes[closes.length - 1] as number;
  const lines: string[] = [];

  const r = rsi(closes);
  if (r !== undefined) {
    const zone = r >= 70 ? 'overbought (70+)' : r <= 30 ? 'oversold (30 or less)' : 'neutral (between 30 and 70)';
    lines.push(`RSI(14): ${r.toFixed(1)} - ${zone}`);
  }
  const m = macd(closes);
  if (m) {
    lines.push(
      `MACD(12,26,9): line ${f2(m.macd)}, signal ${f2(m.signal)}, histogram ${f2(m.histogram)} - ` +
        (m.histogram > 0 ? 'momentum positive (line above signal)' : 'momentum negative (line below signal)')
    );
  }
  const a = atr(bars);
  if (a !== undefined) lines.push(`ATR(14): ${f2(a)} (${((a / last) * 100).toFixed(1)}% of price) - a typical day's range`);
  if (closes.length >= 20) {
    const w = closes.slice(-20);
    const mean = w.reduce((s, v) => s + v, 0) / 20;
    const sd = Math.sqrt(w.reduce((s, v) => s + (v - mean) ** 2, 0) / 20);
    const upper = mean + 2 * sd;
    const lower = mean - 2 * sd;
    const pos = upper > lower ? ((last - lower) / (upper - lower)) * 100 : 50;
    lines.push(`Bollinger(20,2): lower ${f2(lower)}, middle ${f2(mean)}, upper ${f2(upper)} - price is ${pos.toFixed(0)}% of the way from lower to upper band`);
    const hi = Math.max(...bars.slice(-20).map((b) => b.high));
    const lo = Math.min(...bars.slice(-20).map((b) => b.low));
    lines.push(`20-day range: low ${f2(lo)}, high ${f2(hi)}`);
  }
  if (!lines.length) return '';
  return (
    `### computed_indicators (calculated in code from the ${bars.length} daily bars above, last bar ${(bars[bars.length - 1] as Bar).date}; these ARE available, use them)\n` +
    lines.join('\n')
  );
}

/**
 * One line every later stage can rely on: last close and ATR (one typical day's move).
 * Prepended to the market report so the Trader and Portfolio Manager see it even when the
 * report is shortened for their prompts.
 */
export function typicalMoveLine(priceText: string): string {
  const bars = parseBars(priceText);
  const a = atr(bars);
  if (a === undefined || !bars.length) return '';
  const last = (bars[bars.length - 1] as Bar).close;
  return (
    `TYPICAL DAILY MOVE (computed in code): last close ${f2(last)}; ATR(14) ${f2(a)} (${((a / last) * 100).toFixed(1)}% of price) = one typical day's move. ` +
    `A trigger or stop within ${f2(a / 2)} of the price is inside ordinary daily noise.`
  );
}

/**
 * Cool-off check (ANALYSIS_ADJUSTMENTS=cooloff): is the stock just after a short, sharp run near its 1-year high?
 * In the decision ledger, "Buy now" calls on such stocks trailed SPY badly over the next 5 sessions: the pipeline
 * chased one-week winners, and one-week winners tend to give some of it back. Both numbers are computed in code
 * from bars up to the trade date only, so a replay of a past date gives the same answer as on the day.
 */
export const COOLOFF_GAP_POINTS = 2;
export const COOLOFF_RANGE_PCT = 75;

export interface CoolOff {
  asOf: string;
  stockRet5: number;
  spyRet5: number;
  /** stock 5-session return minus SPY's, in percentage points */
  gap: number;
  /** last close within the high/low of the last 252 sessions, 0-100 */
  rangePos: number;
  hot: boolean;
}

export function coolOffCheck(stock: Bar[], spy: Bar[], tradeDate: string): CoolOff | undefined {
  const s = stock.filter((b) => b.date <= tradeDate);
  if (s.length < 6) return undefined;
  const last = s[s.length - 1] as Bar;
  const first = s[s.length - 6] as Bar;
  const spyAt = new Map(spy.map((b) => [b.date, b.close]));
  const spyEnd = spyAt.get(last.date);
  const spyStart = spyAt.get(first.date);
  if (spyEnd === undefined || spyStart === undefined || !first.close || !spyStart) return undefined;
  const year = s.slice(-252);
  const hi = Math.max(...year.map((b) => b.high));
  const lo = Math.min(...year.map((b) => b.low));
  const rangePos = hi > lo ? ((last.close - lo) / (hi - lo)) * 100 : 50;
  const stockRet5 = (last.close / first.close - 1) * 100;
  const spyRet5 = (spyEnd / spyStart - 1) * 100;
  const gap = stockRet5 - spyRet5;
  return { asOf: last.date, stockRet5, spyRet5, gap, rangePos, hot: gap > COOLOFF_GAP_POINTS && rangePos >= COOLOFF_RANGE_PCT };
}

/** The line put at the top of the market report, so the Trader and Portfolio Manager see it even in a shortened report. */
export function coolOffLine(c: CoolOff | undefined): string {
  if (!c) return 'COOL-OFF CHECK: not available (too little price history for the stock or SPY); the cool-off rule does not apply.';
  const pct = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  return (
    `COOL-OFF CHECK (computed in code, as of ${c.asOf}): last 5 sessions ${pct(c.stockRet5)} vs SPY ${pct(c.spyRet5)} ` +
    `(${c.gap >= 0 ? '+' : ''}${c.gap.toFixed(1)} points); price at ${Math.round(c.rangePos)}% of its 1-year range. ` +
    (c.hot
      ? `HOT: more than ${COOLOFF_GAP_POINTS} points ahead of SPY in a week and in the top quarter of the range.`
      : 'NOT HOT.')
  );
}

/**
 * Entry levels computed in code (research plan, step 3): the Trader and Portfolio Manager pick among these instead of
 * working out their own numbers, so a repeat cannot drift to another level by arithmetic alone. From bars up to the
 * trade date only. Walk-away prices sit WALK_AWAY_ATR typical daily moves (ATR 14) from the entry.
 */
export const WALK_AWAY_ATR = 2;

export interface EntryLevels {
  asOf: string;
  price: number;
  atr: number;
  /** the 20-session high, when above today's close */
  breakout: number | null;
  /** the 50-day average when below today's close, otherwise the 10-session low (when below the close) */
  pullback: number | null;
  pullbackIs: '50-day average' | '10-session low' | null;
  /** the 20-session low, when below today's close (for a short) */
  breakdown: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function entryLevels(bars: Bar[], tradeDate: string): EntryLevels | undefined {
  const b = bars.filter((x) => x.date <= tradeDate);
  const a = atr(b);
  if (b.length < 50 || a === undefined) return undefined;
  const last = b[b.length - 1] as Bar;
  const price = last.close;
  const prior20 = b.slice(-21, -1);
  const high20 = Math.max(...prior20.map((x) => x.high));
  const low20 = Math.min(...prior20.map((x) => x.low));
  const low10 = Math.min(...b.slice(-11, -1).map((x) => x.low));
  const ma50 = b.slice(-50).reduce((s, x) => s + x.close, 0) / 50;
  const pullback = ma50 < price ? ma50 : low10 < price ? low10 : null;
  return {
    asOf: last.date,
    price: round2(price),
    atr: round2(a),
    breakout: high20 > price ? round2(high20) : null,
    pullback: pullback === null ? null : round2(pullback),
    pullbackIs: pullback === null ? null : ma50 < price ? '50-day average' : '10-session low',
    breakdown: low20 < price ? round2(low20) : null,
  };
}

/** The ENTRY LEVELS line for the Trader and Portfolio Manager prompts. */
export function entryLevelsLine(l: EntryLevels | undefined): string {
  if (!l) return 'ENTRY LEVELS: not available (too little price history); work out levels yourself and say how.';
  const gap = (x: number) => `${x > l.price ? '+' : ''}${(((x - l.price) / l.price) * 100).toFixed(1)}%, ${(Math.abs(x - l.price) / l.atr).toFixed(1)} typical days`;
  const walk = (entry: number, side: 1 | -1) => f2(round2(entry - side * WALK_AWAY_ATR * l.atr));
  const parts = [
    `buy now at $${f2(l.price)}: walk-away $${walk(l.price, 1)}`,
    l.breakout === null ? 'no breakout level (the price is at its 20-session high)'
      : `breakout trigger $${f2(l.breakout)} (the 20-session high; ${gap(l.breakout)}): walk-away $${walk(l.breakout, 1)}`,
    l.pullback === null ? 'no pullback level below the price'
      : `pullback trigger $${f2(l.pullback)} (the ${l.pullbackIs}; ${gap(l.pullback)}): walk-away $${walk(l.pullback, 1)}`,
    l.breakdown === null ? 'no breakdown level for a short'
      : `short on a breakdown below $${f2(l.breakdown)} (the 20-session low; ${gap(l.breakdown)}): walk-away $${walk(l.breakdown, -1)}`,
  ];
  return `ENTRY LEVELS (computed in code, as of ${l.asOf}; one typical day = $${f2(l.atr)}): ` + parts.join('; ') + '.';
}
