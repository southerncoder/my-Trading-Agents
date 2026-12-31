// Run: npx vite-node tests/agents/indicators.test.ts
import assert from 'node:assert/strict';
import { parseBars, rsi, macd, atr, indicatorBlock, typicalMoveLine, coolOffCheck, coolOffLine, entryLevels, entryLevelsLine } from '../../src/agents/base/indicators';
import { adjustmentOn, entryCheck, entryVerdictLine, noiseRule, tradePlanRequest, VERDICT_LINE, coolOffRule, orderNumber, reordered, buildEvidenceBlock } from '../../src/agents/base/evidence';

const near = (a: number | undefined, b: number, tol = 0.01) => assert.ok(a !== undefined && Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

// Wilder's own RSI worked example (first value 70.46 after 14 changes, 66.25 one bar later)
const wilder = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00];
near(rsi(wilder.slice(0, 15)), 70.46, 0.1);
near(rsi(wilder), 66.25, 0.1);
assert.equal(rsi([1, 2, 3]), undefined);
assert.equal(rsi(Array.from({ length: 20 }, (_, i) => 10 + i)), 100); // only gains

// MACD: a steady uptrend has a positive line; too little data gives undefined
const up = Array.from({ length: 60 }, (_, i) => 100 + i);
const m = macd(up)!;
assert.ok(m.macd > 0);
near(m.macd, 7, 0.01); // EMA12 lags by 5.5 bars, EMA26 by 12.5 bars on a +1/bar line
near(m.histogram, 0, 0.01);
assert.equal(macd(up.slice(0, 30)), undefined);

// ATR: constant 2-point daily range with no gaps
const flat = Array.from({ length: 20 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, open: 10, high: 11, low: 9, close: 10 }));
near(atr(flat), 2, 1e-9);

// CSV parsing skips comments and headers, and sorts by date
const csv = '# Stock data for X\nDate,Open,High,Low,Close,Adj Close,Volume\n2026-01-02,10,11,9,10.5,10.5,100\n2026-01-01,9,10,8,9.5,9.5,100\nbad,row\n';
const bars = parseBars(csv);
assert.equal(bars.length, 2);
assert.equal(bars[0]!.date, '2026-01-01');
assert.equal(bars[1]!.close, 10.5);

// Block: empty when history is too short, otherwise names the indicators
assert.equal(indicatorBlock(csv), '');
const rows = up.map((c, i) => `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')},${c},${c + 1},${c - 1},${c},${c},1000`).join('\n');
const block = indicatorBlock(rows);
assert.match(block, /computed_indicators/);
assert.match(block, /RSI\(14\): 100\.0 - overbought/);
assert.match(block, /MACD\(12,26,9\)/);
assert.match(block, /ATR\(14\): 2\.00/);
assert.match(block, /Bollinger\(20,2\)/);

// Adjustment switches
process.env.ANALYSIS_ADJUSTMENTS = 'indicators, flat';
assert.equal(adjustmentOn('indicators'), true);
assert.equal(adjustmentOn('flat'), true);
assert.equal(adjustmentOn('entrycheck'), false);
process.env.ANALYSIS_ADJUSTMENTS = 'all';
assert.equal(adjustmentOn('entrycheck'), true);
delete process.env.ANALYSIS_ADJUSTMENTS;
assert.equal(adjustmentOn('indicators'), false);

// Typical daily move line: ATR 2.00 on the +1/bar series, last close 159
const move = typicalMoveLine(rows);
assert.match(move, /^TYPICAL DAILY MOVE/);
assert.match(move, /last close 159\.00; ATR\(14\) 2\.00/);
assert.match(move, /within 1\.00 of the price/);
assert.equal(typicalMoveLine(csv), '');

// Noise rule follows its switch
delete process.env.ANALYSIS_ADJUSTMENTS;
assert.equal(noiseRule(), '');
process.env.ANALYSIS_ADJUSTMENTS = 'noise';
assert.match(noiseRule(), /NOISE RULE/);
process.env.ANALYSIS_ADJUSTMENTS = 'all';
assert.match(noiseRule(), /NOISE RULE/);
delete process.env.ANALYSIS_ADJUSTMENTS;

// Neutral entry wording is under test: only its own name turns it on, and it replaces the wording that argues against waiting
for (const setting of ['', 'entrycheck', 'all']) {
  process.env.ANALYSIS_ADJUSTMENTS = setting;
  assert.equal(adjustmentOn('neutral'), false);
  assert.equal(entryVerdictLine(), VERDICT_LINE);
  assert.match(tradePlanRequest(), /If no trade is justified/);
}
assert.match(entryCheck(), /Waiting has a cost/);
for (const setting of ['neutral', 'all,neutral']) {
  process.env.ANALYSIS_ADJUSTMENTS = setting;
  assert.match(entryCheck(), /equally good answers/);
  assert.doesNotMatch(entryCheck(), /Waiting has a cost/);
  assert.match(entryVerdictLine(), /VERDICT: BULLISH or NEUTRAL or BEARISH/);
  assert.match(entryVerdictLine(), /next 5 trading sessions/);
  assert.doesNotMatch(entryVerdictLine(), /multi-month/);
  assert.doesNotMatch(tradePlanRequest(), /for the trade you recommend/);
}
delete process.env.ANALYSIS_ADJUSTMENTS;

// Cool-off check: made-up bars. A stock flat at 100 in a 80-110 year, then +6% in its last 5 sessions while SPY is flat.
const day = (i: number) => new Date(Date.UTC(2030, 0, 1 + i)).toISOString().slice(0, 10);
const bar = (i: number, close: number, high = close, low = close) => ({ date: day(i), open: close, high, low, close });
const year = [bar(0, 100, 110, 80), ...Array.from({ length: 30 }, (_, i) => bar(i + 1, 100))];
const runUp = [...year, ...[101, 102, 103, 104, 106].map((c, i) => bar(31 + i, c))];
const spyFlat = Array.from({ length: 36 }, (_, i) => bar(i, 400));
const hot = coolOffCheck(runUp, spyFlat, day(35))!;
near(hot.stockRet5, 6, 1e-9);
near(hot.spyRet5, 0, 1e-9);
near(hot.rangePos, ((106 - 80) / (110 - 80)) * 100, 1e-9);
assert.equal(hot.hot, true);
assert.match(coolOffLine(hot), /^COOL-OFF CHECK \(computed in code, as of 2030-02-05\): last 5 sessions \+6\.0% vs SPY \+0\.0% \(\+6\.0 points\); price at 87% .*HOT:/);
// The same run while SPY rose 5%: only 1 point ahead, not hot
const spyUp = spyFlat.map((b, i) => (i >= 31 ? bar(i, 400 * (1 + 0.01 * (i - 30))) : b));
assert.equal(coolOffCheck(runUp, spyUp, day(35))!.hot, false);
// Bars after the trade date are ignored (no look-ahead): as of day 30 there is no run yet
assert.equal(coolOffCheck(runUp, spyFlat, day(30))!.hot, false);
near(coolOffCheck(runUp, spyFlat, day(30))!.stockRet5, 0, 1e-9);
// A big run low in the range is not hot
const low = [bar(0, 100, 200, 80), ...runUp.slice(1)];
assert.equal(coolOffCheck(low, spyFlat, day(35))!.hot, false);
// Too little history, or no SPY bar on the same dates: no check, and the line says the rule does not apply
assert.equal(coolOffCheck(runUp.slice(0, 5), spyFlat, day(35)), undefined);
assert.equal(coolOffCheck(runUp, spyFlat.slice(0, 20), day(35)), undefined);
assert.match(coolOffLine(undefined), /not available.*does not apply/);
assert.match(coolOffLine({ ...hot, hot: false }), /NOT HOT\.$/);

// cooloff is still being measured: only its own name turns it on, never 'all'
const hotReport = coolOffLine(hot) + '\n\nThe chart shows...';
for (const setting of ['', 'all', 'all,neutral,noconsensus']) {
  process.env.ANALYSIS_ADJUSTMENTS = setting;
  assert.equal(adjustmentOn('cooloff'), false);
  assert.equal(coolOffRule(hotReport), '');
}
for (const setting of ['cooloff', 'all,cooloff']) {
  process.env.ANALYSIS_ADJUSTMENTS = setting;
  assert.equal(adjustmentOn('cooloff'), true);
  assert.match(coolOffRule(hotReport), /COOL-OFF RULE/);
  assert.match(coolOffRule(hotReport), /never blocks a short/);
  // The rule is shown only for a HOT stock: for any other stock the prompt is the same as without the adjustment.
  assert.equal(coolOffRule(coolOffLine({ ...hot, hot: false })), '');
  assert.equal(coolOffRule(coolOffLine(undefined)), '');
  assert.equal(coolOffRule('The chart shows...'), '');
  assert.equal(coolOffRule(undefined), '');
}
process.env.ANALYSIS_ADJUSTMENTS = 'all,cooloff';
assert.equal(adjustmentOn('neutral'), false);
assert.equal(adjustmentOn('noise'), true);
delete process.env.ANALYSIS_ADJUSTMENTS;

// order:N (order-sensitivity test) picks the Nth reordering; without it the usual order is kept
assert.equal(orderNumber(), 0);
assert.deepEqual(reordered(['a', 'b', 'c']), ['a', 'b', 'c']);
process.env.ANALYSIS_ADJUSTMENTS = 'all,order:1';
assert.equal(orderNumber(), 1);
assert.equal(adjustmentOn('noise'), true, 'the order token leaves the other settings alone');
const seen = new Set([0, 1, 2, 3, 4, 5].map((n) => reordered(['a', 'b', 'c'], n).join('')));
assert.equal(seen.size, 6, 'six numbers give the six orders of three items');
assert.deepEqual(reordered(['a', 'b', 'c'], 6), ['a', 'b', 'c'], 'numbers wrap around');
process.env.ANALYSIS_ADJUSTMENTS = 'all,order:6';
const orderBlock = buildEvidenceBlock({ market_report: 'M'.repeat(120), news_report: 'N'.repeat(120), fundamentals_report: 'F'.repeat(120), sentiment_report: 'S'.repeat(120) });
assert.ok(orderBlock.indexOf('### Market report') > orderBlock.indexOf('### News report'), 'order 6 puts the news report first');
assert.ok(orderBlock.indexOf('DATA QUALITY') > orderBlock.indexOf('### Social sentiment report') && orderBlock.indexOf('DATA QUALITY') > orderBlock.indexOf('### Market report'));
process.env.ANALYSIS_ADJUSTMENTS = 'all,order:x';
assert.throws(() => orderNumber(), /order:/);
delete process.env.ANALYSIS_ADJUSTMENTS;

// Entry levels: computed from bars up to the trade date; walk-aways 2 typical days from the entry
{
  // 60 sessions: a slow climb from 90 to 101.8 (each bar 1 high to 1 low), then a dip to 100 on the last day
  const climb = Array.from({ length: 60 }, (_, i) => bar(i, 90 + i * 0.2, 90 + i * 0.2 + 1, 90 + i * 0.2 - 1));
  const series = [...climb, bar(60, 100, 101, 99), bar(61, 130, 131, 129)];
  const l = entryLevels(series, day(60))!;
  assert.equal(l.asOf, day(60), 'a later bar is never used');
  assert.equal(l.price, 100);
  near(l.breakout!, 90 + 59 * 0.2 + 1, 1e-9);
  assert.equal(l.pullbackIs, '50-day average');
  assert.ok(l.pullback! < 100 && l.pullback! > 95);
  near(l.breakdown!, Math.min(...climb.slice(-20).map((b) => b.low)), 1e-9);
  const line = entryLevelsLine(l);
  assert.match(line, /^ENTRY LEVELS \(computed in code, as of 2030-03-02; one typical day = \$\d+\.\d\d\): buy now at \$100\.00: walk-away \$\d+/);
  assert.match(line, /breakout trigger \$102\.80 \(the 20-session high; \+2\.8%/);
  assert.match(line, /short on a breakdown below/);
  const walk = Number(/buy now at \$100\.00: walk-away \$([0-9.]+)/.exec(line)![1]);
  near(walk, 100 - 2 * l.atr, 0.011);
  // At a new high there is no breakout level; too little history gives no levels
  const top = entryLevels([...climb, bar(60, 120, 121, 119)], day(60))!;
  assert.equal(top.breakout, null);
  assert.match(entryLevelsLine(top), /no breakout level/);
  assert.equal(entryLevels(climb.slice(0, 30), day(60)), undefined);
  assert.match(entryLevelsLine(undefined), /not available/);
}
// levels is still being measured: never through 'all'
process.env.ANALYSIS_ADJUSTMENTS = 'all';
assert.equal(adjustmentOn('levels'), false);
process.env.ANALYSIS_ADJUSTMENTS = 'all,levels';
assert.equal(adjustmentOn('levels'), true);
delete process.env.ANALYSIS_ADJUSTMENTS;

console.log('indicators tests passed');
