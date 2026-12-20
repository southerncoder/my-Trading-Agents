// Run: npx vite-node tests/workflow/point-in-time.test.ts
import assert from 'node:assert/strict';
import { assessDataQuality, buildEvidenceBlock, pointInTime, withheldReport } from '../../src/agents/base/evidence';
import { fetchSocialDigest } from '../../src/dataflows/service-digests';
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

  // Outside the nightly run and app requests, social data is not asked for at all.
  const social_data = process.env.SOCIAL_DATA;
  const base = process.env.REDDIT_SERVICE_URL;
  process.env.REDDIT_SERVICE_URL = 'http://social.test';
  let asked = 0;
  globalThis.fetch = (async () => { asked++; return { ok: false, status: 503 }; }) as unknown as typeof fetch;
  for (const setting of [undefined, '', 'off']) {
    if (setting === undefined) delete process.env.SOCIAL_DATA;
    else process.env.SOCIAL_DATA = setting;
    assert.match(await fetchSocialDigest('KO'), /^SOCIAL DATA UNAVAILABLE: not requested/);
  }
  assert.equal(asked, 0);
  process.env.SOCIAL_DATA = 'live';
  assert.match(await fetchSocialDigest('KO'), /HTTP 503/);
  assert.equal(asked, 1);
  if (social_data === undefined) delete process.env.SOCIAL_DATA; else process.env.SOCIAL_DATA = social_data;
  if (base === undefined) delete process.env.REDDIT_SERVICE_URL; else process.env.REDDIT_SERVICE_URL = base;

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
