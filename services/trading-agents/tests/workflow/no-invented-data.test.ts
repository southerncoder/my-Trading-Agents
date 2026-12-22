import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import axios from 'axios';
import { GoogleNewsAPI } from '../../src/dataflows/google-news';
import { FinnhubAPI } from '../../src/dataflows/finnhub';
import { RedditAPI } from '../../src/dataflows/reddit';
import { TechnicalIndicatorsAPI } from '../../src/dataflows/technical-indicators';
import { DataProviderFailover } from '../../src/resilience/data-provider-failover';
import { BacktestEngine } from '../../src/backtesting/backtest-engine';
import { FundamentalAnalysisUtils } from '../../src/utils/fundamental-analysis-utils';
import { RiskManagementEngine } from '../../src/utils/risk-management-engine-simple';
import {
  annualVolatility, archTest, correlation, fetchRecentCloses, parseCloses, returnRisk, rsi
} from '../../src/utils/recent-prices';

// When every source fails, the code must say so. It may never hand back made-up text or numbers.

process.env.YAHOO_FINANCE_URL ??= 'http://prices.test'; // every request below is replaced
process.env.NEWS_AGGREGATOR_URL ??= 'http://news.test';
process.env.GOOGLE_NEWS_URL ??= 'http://google-news.test';
const saved = { get: axios.get, post: axios.post, fetch: globalThis.fetch };
const down = async () => { throw new Error('source down'); };
const config: any = { dataDir: 'no-such-folder', onlineTools: true };
const api: any = (instance: object) => instance;

try {
  (axios as any).get = down;
  (axios as any).post = down;
  globalThis.fetch = down as any;

  await assert.rejects(api(new GoogleNewsAPI(config)).getFallbackNews('stock market', '2030-01-15'), /News data unavailable/);
  await assert.rejects(api(new FinnhubAPI(config)).getFinnhubFallbackNews('AAPL', '2030-01-15', 7), /News data unavailable/);
  await assert.rejects(api(new RedditAPI(config)).getFallbackNews('AAPL', '2030-01-15'), /unavailable/);
  await assert.rejects(api(new RedditAPI(config)).getFallbackGlobalNews('2030-01-15'), /unavailable/);

  const failover: any = new DataProviderFailover();
  try {
    const providers: string[] = [...failover.providers.keys()];
    assert.ok(providers.includes('yahoo-finance') && providers.includes('reddit'), 'the real sources stay');
    assert.deepEqual(providers.filter((name) => name.includes('cached')), []);
    await assert.rejects(failover.aggregateRSSFeeds('AAPL', '2030-01-15', 7));
  } finally {
    failover.destroy();
  }

  const indicators: any = new TechnicalIndicatorsAPI(config);
  indicators.fetchRealMarketData = async () => [];
  assert.deepEqual(await indicators.fetchHistoricalData('AAPL', '2030-01-15', 30), []);

  await assert.rejects(
    api(new BacktestEngine()).loadHistoricalData(['AAPL'], { start: new Date('2030-01-01'), end: new Date('2030-01-31') }),
    /No data provider/
  );

  const nothing = { peRatio: null, debtToEquity: null, roe: null, priceToBook: null, currentRatio: null };
  assert.deepEqual(await new FundamentalAnalysisUtils(config, { getQuoteSummary: down }).getFundamentalMetrics('AAPL'), nothing);
  assert.deepEqual(await new FundamentalAnalysisUtils(config, { getQuoteSummary: async () => ({}) }).getFundamentalMetrics('AAPL'), nothing);

  await assert.rejects(fetchRecentCloses('AAPL', 30), /source down/);
  const risk = new RiskManagementEngine({});
  for (const call of ['assessTechnicalIndicatorRisk', 'applyQuantitativeFundamentalRiskModels', 'getSectorSentiment', 'getRecentVolatility', 'detectVolatilityClustering', 'analyzeVolatility'] as const) {
    await assert.rejects(risk[call]('AAPL'), `${call} must fail without data`);
  }
} finally {
  axios.get = saved.get;
  axios.post = saved.post;
  globalThis.fetch = saved.fetch;
}

// Real figures are passed on as reported, plain or wrapped, and out-of-range ones are not trimmed.
assert.deepEqual(
  await new FundamentalAnalysisUtils(config, {
    getQuoteSummary: async () => ({
      summaryDetail: { trailingPE: 80 },
      defaultKeyStatistics: { priceToBook: { raw: 12 } },
      financialData: { debtToEquity: 150, returnOnEquity: -0.2 }
    })
  }).getFundamentalMetrics('AAPL'),
  { peRatio: 80, debtToEquity: 1.5, roe: -0.2, priceToBook: 12, currentRatio: null }
);

// Prices: the service's CSV, with its comment and header lines and a row without a close
assert.deepEqual(
  parseCloses('# Stock data\nDate,Open,High,Low,Close,Adj Close,Volume\n2030-01-02,1,3,1,2,2,10\n2030-01-03,2,4,2,null,null,0\n2030-01-04,2,5,2,4,4,10\n'),
  [2, 4]
);
assert.deepEqual(parseCloses(undefined), []);
for (const measure of [annualVolatility, returnRisk, rsi, archTest]) assert.equal(measure([100, 101, 102]), null);

const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
const rising = Array.from({ length: 40 }, (_, i) => 100 + i);
assert.equal(rsi(rising), 100);
assert.equal(returnRisk(rising)!.maxDrawdown, 0);
// 20 falls from 100 to 80, then a recovery: the deepest fall is 20%
const dip = [...Array.from({ length: 21 }, (_, i) => 100 - i), ...Array.from({ length: 20 }, (_, i) => 81 + i)];
near(returnRisk(dip)!.maxDrawdown, 0.2);
assert.ok(returnRisk(dip)!.conditionalVaR >= returnRisk(dip)!.valueAtRisk);
near(correlation([1, 2, 3, 4], [2, 4, 6, 8])!, 1);
near(correlation([1, 2, 3, 4], [8, 6, 4, 2])!, -1);
// Calm days then wild days: big moves follow big moves
let price = 100;
const clustered = [price, ...Array.from({ length: 80 }, (_, i) => (price *= 1 + (i % 2 ? 1 : -1) * (i < 40 ? 0.001 : 0.04)))];
assert.equal(archTest(clustered)!.isSignificant, true);

// Guard: random numbers and "sample" figures stay out of the code that reads markets
const folders = ['dataflows', 'graph', 'resilience', 'backtesting', 'utils', 'monitoring'];
const offenders: string[] = [];
for (const folder of folders) {
  for (const file of readdirSync(join('src', folder), { recursive: true }) as string[]) {
    if (!file.endsWith('.ts') || /demo|-test\.ts$/.test(file)) continue;
    readFileSync(join('src', folder, file), 'utf8').split('\n').forEach((line, i) => {
      const random = /Math\.random\(\)/.test(line) && !/toString\(36\)|jitter|samplingRate/.test(line);
      if (random || /return sample|generateSynthetic|generateMock|generateFallbackPrice/.test(line)) offenders.push(`${folder}/${file}:${i + 1}`);
    });
  }
}
assert.deepEqual(offenders, []);

console.log('no-invented-data: all checks passed');
