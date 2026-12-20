// Run: npx vite-node tests/workflow/social-allowance.test.ts
import assert from 'node:assert/strict';
import { assessDataQuality } from '../../src/agents/base/evidence';
import { fetchSocialDigest } from '../../src/dataflows/service-digests';

// Outside the nightly run and app requests, social data is not asked for at all.
const names = ['SOCIAL_DATA', 'REDDIT_SERVICE_URL'];
const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
const realFetch = globalThis.fetch;
try {
  process.env.REDDIT_SERVICE_URL = 'http://social.test';
  let asked = 0;
  globalThis.fetch = (async () => { asked++; return { ok: false, status: 503 }; }) as unknown as typeof fetch;
  for (const setting of [undefined, '', 'off']) {
    if (setting === undefined) delete process.env.SOCIAL_DATA;
    else process.env.SOCIAL_DATA = setting;
    const digest = await fetchSocialDigest('KO');
    assert.match(digest, /^SOCIAL DATA UNAVAILABLE: not requested/);

    // Going without it is noted, but does not force a HOLD.
    const report = 'Price closed at 70.10, above its 50-day average of 69.20, with volume near normal.';
    const q = assessDataQuality({ market_report: report, news_report: report, fundamentals_report: report, sentiment_report: digest });
    assert.deepEqual([q.criticalMissing, q.missing], [false, ['social']]);
  }
  assert.equal(asked, 0);
  process.env.SOCIAL_DATA = 'live';
  assert.match(await fetchSocialDigest('KO'), /HTTP 503/);
  assert.equal(asked, 1);
} finally {
  globalThis.fetch = realFetch;
  for (const n of names) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
}
console.log('social-allowance tests passed');
