import assert from 'node:assert/strict';
import axios from 'axios';
import { describeCallSize, sizeCall, type CallSizerSources } from '../../src/portfolio/call-sizer';
import { capByVolatility, dayIsOver, measuredCorrelation, volatilityWith } from '../../src/portfolio/measured-risk';
import { loadPaperPortfolio, type PaperPortfolio, type PaperPosition } from '../../src/portfolio/paper-portfolio';
import { PortfolioRiskManager, PositionSizer } from '../../src/portfolio/position-sizer';
import { fetchClosesUpTo, type DatedClose } from '../../src/utils/recent-prices';

// A call is sized from a real portfolio and real prices, or not at all.

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not near ${b}`);
const day = (i: number) => new Date(Date.UTC(2030, 0, 1 + i)).toISOString().slice(0, 10);
/** Daily moves of `size` up and down in turn; `flip` reverses them. */
const wave = (size: number, flip = 1, days = 120): DatedClose[] => {
  let close = 100;
  return Array.from({ length: days }, (_, i) => ({ date: day(i), close: (close *= 1 + (i % 2 ? 1 : -1) * flip * size) }));
};
const long = (ticker: string, value: number, sector: string | null = null): PaperPosition =>
  ({ ticker, direction: 'long', quantity: value / 10, avgCost: 10, mark: 10, value, sector });
const book = (change: Partial<PaperPortfolio> = {}): PaperPortfolio => ({
  id: 1, name: 'Test book', kind: 'owner', equity: 10_000, buyingPower: 10_000, maxDrawdown: 0,
  rules: { position_size: 1000, max_position_pct: 15, max_sector_pct: 100, max_open_positions: 5 }, positions: [], ...change
});
const rules = (change: object) => ({ rules: { ...book().rules, ...change } });
const ask = (decision: string, portfolio: PaperPortfolio, more: Partial<CallSizerSources> = {}, tradeDate = '2030-06-03', actionNow?: string) =>
  sizeCall({ symbol: 'AAA', decision, actionNow, tradeDate }, {
    loadPortfolio: async () => portfolio,
    loadCloses: async () => [{ date: '2030-06-03', close: 50 }],
    loadHistory: () => async () => wave(0.002),
    loadSector: async () => null,
    today: () => '2030-06-03',
    maxVolatility: 0.15,
    ...more
  });
const sized = async (...args: Parameters<typeof ask>) => {
  const size = await ask(...args);
  assert.ok(size.sized, JSON.stringify(size));
  return size;
};
const refused = async (why: RegExp, ...args: Parameters<typeof ask>) => {
  const size = await ask(...args);
  assert.ok(!size.sized, JSON.stringify(size));
  assert.match(size.reason, why);
  assert.match(describeCallSize(size), /^Position size: not sized, /);
};

process.env.YAHOO_FINANCE_URL ??= 'http://prices.test'; // axios is replaced below; nothing is called
const saved = { get: axios.get, url: process.env.PORTFOLIO_URL, choice: process.env.POSITION_SIZING_PORTFOLIO };
try {
  // The portfolio's fixed amount, at the real price
  const plain = await sized('BUY', book());
  assert.deepEqual([plain.action, plain.shares, plain.dollarAmount, plain.portfolioPercentage], ['buy', 20, 1000, 0.1]);
  assert.ok(!plain.notes.some((n) => /held to/.test(n)), plain.notes.join());
  assert.match(describeCallSize(plain), /buy 20 shares at 50\.00 \(close of 2030-06-03\) = \$1,000, 10\.0% of Test book/);
  assert.equal((await sized('BUY', book(), { loadCloses: async () => [{ date: '2030-06-03', close: 300 }] })).shares, 3.3333, 'parts of a share, like the app');
  assert.equal((await sized('BUY', book({ kind: 'baseline', ...rules({ follow_shares: 2 }) }))).shares, 2);

  // Each limit
  assert.equal((await sized('BUY', book({ buyingPower: 400 }))).dollarAmount, 400);
  assert.equal((await sized('BUY', book(rules({ max_position_pct: 5 })))).dollarAmount, 500);
  assert.equal((await sized('BUY', book({ positions: [long('AAA', 1200)] }))).dollarAmount, 300, 'what is already held counts');
  const sector = { positions: [long('BBB', 1800, 'Energy')], ...rules({ max_sector_pct: 25 }) };
  assert.equal((await sized('BUY', book(sector), { loadSector: async () => 'Energy' })).dollarAmount, 700);
  assert.match((await sized('BUY', book(sector), { loadSector: async () => { throw new Error('down'); } })).notes.join(), /sector limit not checked/);
  const calm = await sized('BUY', book(), { loadHistory: () => async () => wave(0.2), maxVolatility: 0.15 });
  assert.ok(calm.dollarAmount < 1000 && calm.notes.some((n) => /volatility limit/.test(n)));
  assert.match((await sized('BUY', book(), { loadHistory: () => async () => wave(0.2, 1, 30) })).notes.join(), /volatility limit not checked/);
  await refused(/cash/, 'BUY', book({ buyingPower: -50 }));
  await refused(/already holds 5 positions/, 'BUY', book({ positions: ['B', 'C', 'D', 'E', 'F'].map((t) => long(t, 100)) }));

  // Nothing to go on
  await refused(/no recent price/, 'BUY', book(), { loadCloses: async () => [] });
  await refused(/prices down/, 'BUY', book(), { loadCloses: async () => { throw new Error('prices down'); } });
  await refused(/the portfolio is today's/, 'BUY', book(), {}, '2030-05-01');
  await refused(/needs no size/, 'HOLD', book());

  // Selling, and what is held already
  assert.equal((await sized('SELL', book({ positions: [long('AAA', 700)] }))).shares, 70);
  await refused(/holds no AAA to sell/, 'SELL', book());
  await refused(/does not add to a position/, 'BUY', book({ kind: 'shadow', positions: [long('AAA', 700)] }));
  const cover = await sized('BUY', book({ positions: [{ ...long('AAA', 700), direction: 'short', quantity: 40 }] }));
  assert.deepEqual([cover.action, cover.shares], ['buy', 40], 'a BUY against a short covers it');
  assert.match(cover.notes.join(), /covers the short/);

  // action_now decides which kind of SELL this is
  const shortEntry = await sized('SELL', book(), {}, '2030-06-03', 'enter_now');
  assert.deepEqual([shortEntry.action, shortEntry.shares, shortEntry.dollarAmount], ['short', 20, 1000]);
  assert.match(describeCallSize(shortEntry), /^Position size: short 20 shares/);
  assert.equal((await sized('SELL', book({ buyingPower: 10 }), {}, '2030-06-03', 'enter_now')).dollarAmount, 1000, 'a short does not spend cash');
  const hedged = await sized('SELL', book({ positions: [long('BBB', 5000)] }), {}, '2030-06-03', 'enter_now');
  const beforeAfter = hedged.notes.join().match(/volatility ([\d.]+)% before, ([\d.]+)% after/)!;
  assert.ok(Number(beforeAfter[2]) < Number(beforeAfter[1]), `shorting a correlated holding should lower risk: ${hedged.notes.join()}`);
  assert.equal((await sized('SELL', book({ kind: 'shadow', positions: [long('AAA', 700)] }), {}, '2030-06-03', 'enter_now')).shares, 70, 'a held long is closed, not flipped');
  await refused(/already short/, 'SELL', book({ positions: [{ ...long('AAA', 700), direction: 'short', quantity: 40 }] }), {}, '2030-06-03', 'enter_now');
  await refused(/long only/, 'SELL', book({ kind: 'baseline' }), {}, '2030-06-03', 'enter_now');
  assert.equal((await sized('SELL', book({ kind: 'baseline', ...rules({ follow_shares: 2 }), positions: [long('AAA', 700)] }), {}, '2030-06-03', 'reduce')).shares, 2, 'the baseline trims the follow size');
  assert.equal((await sized('SELL', book({ positions: [long('AAA', 700)] }), {}, '2030-06-03', 'reduce')).shares, 70, 'the shadow and owner close the position');

  // Reading the chosen portfolio
  delete process.env.PORTFOLIO_URL;
  await assert.rejects(loadPaperPortfolio(), /no portfolio is set/);
  process.env.PORTFOLIO_URL = 'http://portfolio.test/api';
  process.env.POSITION_SIZING_PORTFOLIO = 'shadow';
  const row = { id: 7, name: 'Shadow', kind: 'shadow', equity: 9000, cash: 5000, maxDrawdownPct: 4, rules: book().rules };
  const positions = [{ ticker: 'BBB', direction: 'short', quantity: 10, avg_cost: 20, mark: 25, market_value: 250, sector: null }];
  let answer: any = [row];
  (axios as any).get = async (url: string) => ({ data: { data: url.endsWith('/portfolios') ? answer : positions } });
  const paper = await loadPaperPortfolio();
  assert.deepEqual([paper.id, paper.buyingPower, paper.maxDrawdown, paper.positions[0]!.value], [7, 4600, 0.04, 250]);
  process.env.POSITION_SIZING_PORTFOLIO = '7';
  assert.equal((await loadPaperPortfolio()).name, 'Shadow');
  answer = [{ ...row, equity: null }];
  await assert.rejects(loadPaperPortfolio(), /incomplete/);
  answer = [];
  await assert.rejects(loadPaperPortfolio(), /no active portfolio "7"/);
  (axios as any).get = async () => { throw new Error('refused'); };
  await assert.rejects(loadPaperPortfolio(), /did not answer/);

  // The price on the day of the call, never a later one
  const asked: any[] = [];
  (axios as any).get = async (_url: string, options: any) => {
    asked.push(options.params);
    return { data: 'Date,Open,High,Low,Close\n2030-06-02,1,1,1,48\n2030-06-03,1,1,1,50\n2030-06-04,1,1,1,60\n' };
  };
  assert.deepEqual((await fetchClosesUpTo('AAA', '2030-06-03', 14)).map((c) => c.close), [48, 50]);
  assert.deepEqual(asked, [{ startDate: '2030-05-20', endDate: '2030-06-04' }]);
} finally {
  axios.get = saved.get;
  for (const [name, value] of [['PORTFOLIO_URL', saved.url], ['POSITION_SIZING_PORTFOLIO', saved.choice]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

// Measured risk: opposite movers cancel out, equal movers add up
const histories = new Map([['AAA', wave(0.01)], ['SAME', wave(0.01)], ['ANTI', wave(0.01, -1)], ['NEW', wave(0.01, 1, 20)]]);
near(measuredCorrelation('AAA', 'SAME', histories)!, 1);
near(measuredCorrelation('AAA', 'ANTI', histories)!, -1);
assert.equal(measuredCorrelation('AAA', 'NEW', histories), null);
const alone = volatilityWith([], histories, 'AAA')!;
near(volatilityWith([{ symbol: 'ANTI', weight: 0.5 }], histories, 'AAA')!(0.5), 0);
near(volatilityWith([{ symbol: 'SAME', weight: 0.5 }], histories, 'AAA')!(0.5), alone(1));
near(volatilityWith([{ symbol: 'SAME', weight: -0.5 }], histories, 'AAA')!(0.5), 0);
assert.equal(volatilityWith([{ symbol: 'NEW', weight: 0.5 }], histories, 'AAA'), null, 'too much of the portfolio unknown');
near(capByVolatility(alone, 1, alone(0.4)), 0.4, 1e-4);
assert.equal(capByVolatility(alone, 0.3, alone(0.4)), 0.3);
near(capByVolatility(volatilityWith([{ symbol: 'ANTI', weight: 1 }], histories, 'AAA')!, 0.5, 0.01), 0.5, 1e-9);

// A bar is final only after the US market has closed for that day, so an intraday one is never cached
assert.equal(dayIsOver('2030-06-03', new Date('2030-06-03T19:00:00Z')), false, 'before the 16:00 close in New York');
assert.equal(dayIsOver('2030-06-03', new Date('2030-06-03T21:00:00Z')), true, 'after the close');
assert.equal(dayIsOver('2030-06-02', new Date('2030-06-03T12:00:00Z')), true, 'an earlier day is finished');
assert.equal(dayIsOver('2030-06-04', new Date('2030-06-03T23:00:00Z')), false, 'a later day has not happened');

// The other sizing methods refuse to guess, and a limit really changes the number of shares
const signal: any = { symbol: 'AAA', signal: 'BUY', strength: 3, confidence: 80, price: 50, riskLevel: 'moderate' };
const portfolio: any = { totalValue: 10_000, availableCash: 10_000, holdings: [], riskMetrics: {} };
const sizer: any = new PositionSizer();
await assert.rejects(sizer.calculateConfidenceBasedSize({ ...signal, price: undefined }, portfolio, 0.8), /Not sized: no price/);
await assert.rejects(sizer.calculateConfidenceBasedSize(signal, portfolio), /no past accuracy/);
await assert.rejects(sizer.calculateVolatilityAdjustedSize(signal, NaN, portfolio), /no volatility/);
await assert.rejects(sizer.calculateKellySize(signal, portfolio, { winRate: 0.6, averageWin: 2, confidence: 1 }), /no average loss/);
await assert.rejects(sizer.calculateRiskParitySize(portfolio, { symbol: 'AAA' }, { targetRisk: 0.1, assetVolatility: 0.2, correlationAdjustment: 0 }), /no price/);
const manager = new PortfolioRiskManager({}, {}, async () => wave(0.001));
const proposed: any = { symbol: 'AAA', shares: 100, dollarAmount: 5000, portfolioPercentage: 0.5, riskAdjustment: 1, reasoning: '', algorithm: 'kelly', confidence: 1 };
const limited = await manager.enforceRiskLimits(proposed, portfolio);
assert.deepEqual([limited.shares, limited.dollarAmount, limited.portfolioPercentage], [40, 2000, 0.2]);
await assert.rejects(manager.enforceRiskLimits({ ...proposed, shares: NaN }, portfolio), /Not sized/);

// A short counts by its size, not its sign
const diversifier = new PortfolioRiskManager({}, { minDiversification: 0 }, async () => wave(0.01));
const holding = (weight: number, symbol = 'AAA') => ({ symbol, quantity: 1, average_cost: 100, current_price: 100, weight });
const risky: any = { totalValue: 10_000, availableCash: 0, holdings: [holding(-0.3)], riskMetrics: {} };
const rulesCheck = await diversifier.checkDiversificationRules(risky);
assert.ok(rulesCheck.violations.some((v) => /AAA/.test(v)), 'a 30% short is over the 20% concentration limit');
const correlated: any = { totalValue: 10_000, availableCash: 0, holdings: [holding(-0.5), holding(-0.5, 'SAME')], riskMetrics: {} };
const adjustment = await diversifier.calculateCorrelationAdjustment({ ...proposed, symbol: 'AAA' }, correlated);
assert.ok(adjustment.diversificationBenefit <= 1, `diversificationBenefit stays in 0..1: ${adjustment.diversificationBenefit}`);

console.log('position-sizing: all checks passed');
