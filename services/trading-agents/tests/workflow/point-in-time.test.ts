// Run: npx vite-node tests/workflow/point-in-time.test.ts
import assert from 'node:assert/strict';
import { assessDataQuality, buildEvidenceBlock, pointInTime, withheldReport } from '../../src/agents/base/evidence';
import { NewsAnalyst } from '../../src/agents/analysts/news-analyst';
import { Professor } from '../../src/agents/educational/professor';
import { SocialAnalyst } from '../../src/agents/analysts/social-analyst';

const before = process.env.POINT_IN_TIME;
const realFetch = globalThis.fetch;
try {
  delete process.env.POINT_IN_TIME;
  assert.equal(pointInTime(), false);
  process.env.POINT_IN_TIME = '1';
  assert.equal(pointInTime(), true);

  // A replay neither fetches today's news and posts nor asks a model about them.
  const forbidden = () => { throw new Error('a replay must not fetch or call the model'); };
  globalThis.fetch = forbidden as unknown as typeof fetch;
  const llm = { invoke: forbidden } as any;
  const state = { company_of_interest: 'KO', trade_date: '2026-07-06', messages: [] } as any;
  const news = (await new NewsAnalyst(llm, []).process(state)).news_report!;
  const social = (await new SocialAnalyst(llm, []).process(state)).sentiment_report!;
  assert.match(news, /^NEWS WITHHELD: .*2026-07-06/);
  assert.match(social, /^SOCIAL WITHHELD/);

  assert.deepEqual(Object.keys(await new Professor(llm, []).process(state)), ['sender']);

  // Left out on purpose is not a failed fetch: the call stands, but the later stages are told what is missing.
  const report = 'Price closed at 70.10, above its 50-day average of 69.20, with volume near normal.';
  const replay = { market_report: report, news_report: news, sentiment_report: social, fundamentals_report: report };
  const q = assessDataQuality(replay);
  assert.deepEqual([q.criticalMissing, q.missing], [false, ['news', 'social']]);
  assert.match(buildEvidenceBlock(replay), /UNAVAILABLE -> news, social/);

  // Anything that really failed still forces HOLD, also in a replay.
  assert.equal(assessDataQuality({ ...replay, fundamentals_report: 'FUNDAMENTALS DATA UNAVAILABLE: the SEC has no filer for this ticker' }).criticalMissing, true);
  assert.equal(assessDataQuality({ ...replay, news_report: 'NEWS DATA UNAVAILABLE: no articles returned by the service' }).criticalMissing, true);
  assert.equal(withheldReport('NEWS', '2026-07-06'), news);
} finally {
  globalThis.fetch = realFetch;
  if (before === undefined) delete process.env.POINT_IN_TIME;
  else process.env.POINT_IN_TIME = before;
}
console.log('point-in-time tests passed');
