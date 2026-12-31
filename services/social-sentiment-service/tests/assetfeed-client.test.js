import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AssetFeedClient, summarizeMentions, summarizeIndex } from '../src/assetfeed-client.js';
import { createSavedAnswers } from '../src/saved-answers.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

// A placeholder, not a real key.
const KEY = 'placeholder-key-for-tests';

// Date `offset` days from today (UTC): -1 is yesterday, 0 is today.
const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

// Points for consecutive days, oldest first, the last one dated `lastOffset` days from today.
// Daily data arrives late, so by default a series ends the day before yesterday.
const points = (values, lastOffset = -2) =>
  values.map((value, i) => ({ date: day(lastOffset - (values.length - 1 - i)), value }));

const okBody = (kind, series, extra = {}) => ({
  success: true,
  data: {
    asset: { class: 'stock', identifier: 'NVDA', name: 'NVIDIA' },
    kind,
    unit: kind === 'index' ? 'index points' : 'mentions per day',
    days: 7,
    series,
    ...extra
  }
});
const errBody = (status, code) => ({ status, body: { success: false, error: { code, message: 'not for parsing' } } });

// Fake fetch: handler(call) returns { status, body } or a plain body for a 200.
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(url);
    const call = { url: u.toString(), params: Object.fromEntries(u.searchParams), init };
    calls.push(call);
    const out = handler(call, calls.length);
    const { status, body } = out && out.body !== undefined ? out : { status: 200, body: out };
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

const standard = call =>
  call.params.kind === 'index'
    ? okBody('index', points([48, 49, 51, 50, 52, 55, null]))
    : okBody('mentions', points([3, 5, 4, 4, 6, 8, 9]));

/** A client with a saved-answers folder of its own, so answers survive a restart. */
function withSaved(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assetfeed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return createSavedAnswers(dir);
}

// ---------- pure helpers ----------

test('summarizeMentions ignores a point dated today', () => {
  const s = summarizeMentions([...points([5, 7, 9], -1), { date: day(0), value: 100 }], day(0));
  assert.equal(s.latestDate, day(-1));
  assert.equal(s.latestMentions, 9);
  assert.equal(s.avgPrevMentions, 6);
  assert.equal(s.ratio, 1.5);
  assert.equal(s.daysUsed, 2);
});

test('summarizeMentions carries the date of a series that ends two days back', () => {
  const s = summarizeMentions(points([3, 4, 8], -2), day(0));
  assert.equal(s.latestDate, day(-2));
  assert.equal(s.latestMentions, 8);
});

test('summarizeMentions on a 7-day answer whose last days have not arrived takes the newest day with a value', () => {
  const s = summarizeMentions(points([2, 4, 6, 4, 8, null, null]), day(0));
  assert.equal(s.latestDate, day(-4));
  assert.equal(s.latestMentions, 8);
  assert.equal(s.daysUsed, 4);
  assert.equal(s.recent.length, 5);
  assert.equal(summarizeMentions(points([null, null, null, null, null, null, null]), day(0)), null);
});

test('summarizeMentions on 7 points compares the latest day with the 6 before it', () => {
  const s = summarizeMentions(points([2, 4, 6, 4, 2, 6, 8]), day(0));
  assert.equal(s.latestDate, day(-2));
  assert.equal(s.daysUsed, 6);
  assert.equal(s.avgPrevMentions, 4);
  assert.equal(s.ratio, 2);
  assert.equal(s.recent.length, 7);
});

test('summarizeMentions counts an empty mention day between days with values as 0', () => {
  const s = summarizeMentions(points([6, null, null, 4]), day(0));
  assert.equal(s.latestMentions, 4);
  assert.equal(s.avgPrevMentions, 2);
  assert.equal(s.ratio, 2);
  assert.deepEqual(s.recent.map(p => p.mentions), [6, 0, 0, 4]);
});

test('summarizeMentions ratio is null when the average before is 0', () => {
  const s = summarizeMentions(points([0, 0, 0, 5]), day(0));
  assert.equal(s.avgPrevMentions, 0);
  assert.equal(s.ratio, null);
});

test('summarizeMentions with one day has no average and no ratio', () => {
  const s = summarizeMentions(points([5]), day(0));
  assert.equal(s.avgPrevMentions, null);
  assert.equal(s.ratio, null);
  assert.equal(s.daysUsed, 0);
});

test('summarizeMentions averages at most the 6 days before the latest and rounds the ratio to 2 decimals', () => {
  const s = summarizeMentions(points([100, 100, 100, 1, 1, 1, 1, 1, 1, 2]), day(0));
  assert.equal(s.daysUsed, 6);
  const r = summarizeMentions(points([3, 1]), day(0));
  assert.equal(r.ratio, 0.33);
});

test('summarizeMentions sorts its input and returns null without a complete day', () => {
  const shuffled = points([1, 2, 3]).reverse();
  assert.equal(summarizeMentions(shuffled, day(0)).latestMentions, 3);
  assert.equal(summarizeMentions([], day(0)), null);
  assert.equal(summarizeMentions([{ date: day(0), value: 4 }], day(0)), null);
  assert.equal(summarizeMentions(undefined, day(0)), null);
});

test('summarizeIndex skips null values and takes the newest real one with its date and unit', () => {
  const s = summarizeIndex(points([50, 55, null]), 'index points', day(0));
  assert.equal(s.latestDate, day(-3));
  assert.equal(s.latestValue, 55);
  assert.equal(s.unit, 'index points');
  assert.deepEqual(s.recent.map(p => p.value), [50, 55]);
});

test('summarizeIndex ignores today and keeps at most 7 recent points', () => {
  const s = summarizeIndex([...points([1, 2, 3, 4, 5, 6, 7, 8, 9]), { date: day(0), value: 99 }], 'u', day(0));
  assert.equal(s.latestValue, 9);
  assert.equal(s.recent.length, 7);
  assert.deepEqual(s.recent.map(p => p.value), [3, 4, 5, 6, 7, 8, 9]);
});

test('summarizeIndex is null when every value is missing', () => {
  assert.equal(summarizeIndex(points([null, null]), 'u', day(0)), null);
  assert.equal(summarizeIndex([], 'u', day(0)), null);
});

test('summarizeIndex keeps a real 0 (missing is not 0)', () => {
  assert.equal(summarizeIndex(points([10, 0]), 'u', day(0)).latestValue, 0);
});

// ---------- client ----------

test('not configured: no key means a plain error and no request', async () => {
  const f = mockFetch(standard);
  const client = new AssetFeedClient(undefined, f);
  assert.equal(client.configured, false);
  await assert.rejects(client.getSymbol('NVDA'), /not configured/);
  assert.equal(new AssetFeedClient('', f).configured, false);
  assert.equal(new AssetFeedClient(KEY, f).configured, true);
  assert.equal(f.calls.length, 0);
});

test('getSymbol asks for 7 days of mentions and of the index, stock class, cleaned uppercase ticker', async () => {
  const f = mockFetch(standard);
  const data = await new AssetFeedClient(KEY, f).getSymbol(' nvda$ ');
  assert.equal(f.calls.length, 2);
  for (const c of f.calls) {
    assert.equal(c.url.split('?')[0], 'https://api.assetfeed.com/api/v2/get_chart_data');
    assert.equal(c.params.class, 'stock');
    assert.equal(c.params.identifier, 'NVDA');
    assert.equal(c.params.days, '7');
  }
  assert.deepEqual(f.calls.map(c => c.params.kind).sort(), ['index', 'mentions']);
  assert.equal(data.symbol, 'NVDA');
  assert.equal(data.provider, 'assetfeed');
  assert.equal(data.windowDays, 7);
  assert.equal(data.mentions.latestDate, day(-2));
  assert.equal(data.mentions.latestMentions, 9);
  assert.equal(data.mentions.daysUsed, 6);
  assert.equal(data.mentions.recent.length, 7);
  assert.equal(data.index.latestValue, 55);
  assert.equal(data.index.latestDate, day(-3));
  assert.equal(data.index.unit, 'index points');
});

test('one 7-day request per series: a 403 is an error and no other window is tried', async () => {
  const f = mockFetch(() => errBody(403, 'tier_restricted'));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), /does not include that many days, set ASSETFEED_DAYS to 7/);
  assert.deepEqual(f.calls.map(c => c.params.days), ['7']);
});

test('401 gives a clear error and the key is not in it', async () => {
  const f = mockFetch(() => errBody(401, 'invalid_api_key'));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), err => {
    assert.match(err.message, /AssetFeed: the API key was not accepted \(HTTP 401\)/);
    assert.ok(!err.message.includes(KEY));
    return true;
  });
  assert.equal(f.calls.length, 1);
});

test('429 is reported as rate limited', async () => {
  const f = mockFetch(() => errBody(429, 'rate_limited'));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), /too many requests with this key for now \(HTTP 429\)/);
});

test('a fund: HTTP 422 for stock is retried once with class etf, and the index uses etf straight away', async () => {
  const f = mockFetch(call => (call.params.class === 'stock' ? errBody(422, 'unavailable') : standard(call)));
  const data = await new AssetFeedClient(KEY, f).getSymbol('SPY');
  const mentions = f.calls.filter(c => c.params.kind === 'mentions');
  assert.deepEqual(mentions.map(c => c.params.class), ['stock', 'etf']);
  assert.deepEqual(f.calls.filter(c => c.params.kind === 'index').map(c => c.params.class), ['etf']);
  assert.equal(data.mentions.latestMentions, 9);
});

test('422 for stock and for etf means no data, with a plain message', async () => {
  const f = mockFetch(() => errBody(422, 'unavailable'));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('ZZZZ'), /no data for ZZZZ/);
  assert.deepEqual(f.calls.map(c => c.params.class), ['stock', 'etf']);
});

test('a failed index request does not fail the mentions result', async () => {
  const f = mockFetch(call => (call.params.kind === 'index' ? errBody(422, 'unavailable') : standard(call)));
  const data = await new AssetFeedClient(KEY, f).getSymbol('NVDA');
  assert.equal(data.index, null);
  assert.equal(data.mentions.latestMentions, 9);
});

test('an index with only missing values gives index null, mentions still served', async () => {
  const f = mockFetch(call => (call.params.kind === 'index' ? okBody('index', points([null, null])) : standard(call)));
  const data = await new AssetFeedClient(KEY, f).getSymbol('NVDA');
  assert.equal(data.index, null);
  assert.equal(data.mentions.latestDate, day(-2));
});

test('a mentions series with no complete day is an error', async () => {
  const f = mockFetch(call => okBody(call.params.kind, [{ date: day(0), value: 3 }]));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), /no complete day/);
});

test('today is ignored and a series that ends two days back reports that date', async () => {
  const f = mockFetch(call =>
    call.params.kind === 'index'
      ? okBody('index', [...points([40, 41], -2), { date: day(0), value: 99 }])
      : okBody('mentions', [...points([2, 3, 7], -2), { date: day(0), value: 500 }])
  );
  const data = await new AssetFeedClient(KEY, f).getSymbol('NVDA');
  assert.equal(data.mentions.latestDate, day(-2));
  assert.equal(data.mentions.latestMentions, 7);
  assert.equal(data.index.latestDate, day(-2));
  assert.equal(data.index.latestValue, 41);
});

test('the request carries Authorization: Bearer <key>, JSON accept and a timeout signal', async () => {
  const f = mockFetch(standard);
  await new AssetFeedClient(KEY, f).getSymbol('NVDA');
  for (const c of f.calls) {
    assert.equal(c.init.headers.Authorization, `Bearer ${KEY}`);
    assert.equal(c.init.headers.Accept, 'application/json');
    assert.ok(c.init.signal instanceof AbortSignal);
    assert.ok(!c.url.includes(KEY));
  }
});

test('the key never appears in a thrown error, even when the transport error repeats it', async () => {
  const f = async () => {
    throw new Error(`connect failed with Authorization: Bearer ${KEY}`);
  };
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), err => {
    assert.ok(!String(err.message).includes(KEY));
    assert.ok(!String(err.stack).includes(KEY));
    assert.match(err.message, /AssetFeed request failed/);
    return true;
  });
});

test('a successful answer in an unexpected shape is an error without the key', async () => {
  const f = mockFetch(() => ({ success: true, data: {} }));
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('NVDA'), err => {
    assert.match(err.message, /AssetFeed/);
    assert.ok(!err.message.includes(KEY));
    return true;
  });
});

test('a second call for the same symbol is served from the cache', async () => {
  const f = mockFetch(standard);
  const client = new AssetFeedClient(KEY, f);
  const a = await client.getSymbol('NVDA');
  const n = f.calls.length;
  const b = await client.getSymbol('nvda');
  assert.equal(f.calls.length, n);
  assert.deepEqual(b, a);
  await client.getSymbol('KO');
  assert.ok(f.calls.length > n);
});

test('errors are not cached', async () => {
  let fail = true;
  // A plain error, not a refusal: a refused key is left alone for a while (see the tests below).
  const f = mockFetch(call => (fail ? errBody(500, 'server_error') : standard(call)));
  const client = new AssetFeedClient(KEY, f);
  await assert.rejects(client.getSymbol('NVDA'));
  fail = false;
  const data = await client.getSymbol('NVDA');
  assert.equal(data.mentions.latestMentions, 9);
});

test('a symbol with nothing usable in it is refused before any request', async () => {
  const f = mockFetch(standard);
  await assert.rejects(new AssetFeedClient(KEY, f).getSymbol('$$$'), /symbol/i);
  assert.equal(f.calls.length, 0);
});

test('a mention value that is not a count is left out, never shown and never counted as 0', () => {
  for (const bad of [JSON.parse('1e400'), JSON.parse('1' + '0'.repeat(400)), 1e308, -50, 2.5, '7']) {
    const s = summarizeMentions(points([3, 5, bad, 4, 6, 8, 9]), day(0));
    assert.deepEqual(s.recent.map(p => p.mentions), [3, 5, 4, 6, 8, 9], `middle day ${bad}`);
    assert.equal(s.avgPrevMentions, 5.2);
    const last = summarizeMentions(points([3, 5, 4, 6, 8, bad]), day(0));
    assert.equal(last.latestDate, day(-3), `latest day ${bad}`);
    assert.equal(last.latestMentions, 8);
  }
});

test('an index value outside 0 to 100 is left out', () => {
  for (const bad of [JSON.parse('1e400'), 1e308, -50, 100.5]) {
    const s = summarizeIndex(points([48, 55, bad]), 'index points', day(0));
    assert.equal(s.latestValue, 55, `value ${bad}`);
    assert.equal(s.recent.length, 2);
  }
  assert.equal(summarizeIndex(points([0, 100]), 'index points', day(0)).latestValue, 100);
});

// The index request fails once, then works.
const indexFailsOnce = fail => {
  let failed = false;
  return mockFetch(call => {
    if (call.params.kind !== 'index' || failed) return standard(call);
    failed = true;
    return fail();
  });
};

test('a result whose index request failed keeps its mentions, and only the index is asked for again', async () => {
  const cutOff = () => ({ status: 200, body: null });
  for (const fail of [() => errBody(429, 'rate_limited'), () => errBody(500, 'server_error'), cutOff]) {
    const f = indexFailsOnce(fail);
    const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
    const client = new AssetFeedClient(KEY, f, '7', { now: () => clock.at });
    const first = await client.getSymbol('NVDA');
    assert.equal(first.index, null);
    assert.equal(first.mentions.latestMentions, 9);
    const asked = f.calls.length;
    // A refused key is left alone for a quarter of an hour; a plain error is not.
    clock.at += 16 * 60 * 1000;
    const second = await client.getSymbol('NVDA');
    assert.equal(second.index.latestValue, 55);
    // The mentions were not bought a second time: only the index was asked for.
    assert.equal(f.calls.filter(c => c.params.kind === 'mentions').length, 1);
    assert.ok(f.calls.length > asked);
  }
});

test('an HTTP 422 for the index means the asset has none, so that result is kept', async () => {
  const f = mockFetch(call => (call.params.kind === 'index' ? errBody(422, 'unavailable') : standard(call)));
  const client = new AssetFeedClient(KEY, f);
  await client.getSymbol('NVDA');
  const asked = f.calls.length;
  await client.getSymbol('NVDA');
  assert.equal(f.calls.length, asked);
});

test('a body cut off while it is read is an ordinary error and nothing is kept', async () => {
  let cut = true;
  const inner = mockFetch(standard);
  const client = new AssetFeedClient(KEY, async (url, init) => {
    const res = await inner(url, init);
    return cut ? { ...res, json: async () => { throw new TypeError('terminated'); } } : res;
  });
  await assert.rejects(client.getSymbol('NVDA'), /unexpected shape/);
  cut = false;
  assert.equal((await client.getSymbol('NVDA')).mentions.latestMentions, 9);
});

test('every refusal says what happened, in our words, and carries it as a notice', async () => {
  const cases = [
    [403, 'waitlist_access_required', /not allowed to read this data/],
    [429, 'credits_exhausted', /no requests left for now/],
    [429, 'insufficient_credits', /no requests left for now/],
    [429, 'member_limit_reached', /no requests left for now/]
  ];
  for (const [status, code, expected] of cases) {
    const client = new AssetFeedClient(KEY, mockFetch(() => errBody(status, code)));
    await assert.rejects(client.getSymbol('NVDA'), err => {
      assert.match(err.message, expected);
      assert.equal(err.notice, err.message);
      assert.doesNotMatch(err.message, /not for parsing|placeholder-key/);
      return true;
    });
  }
});

test('ASSETFEED_DAYS widens the request and the average; empty means 7', async () => {
  const values = [...Array(23).fill(100), ...Array(6).fill(10), 40];
  const f = mockFetch(call =>
    call.params.kind === 'index' ? okBody('index', points(values.map(() => 50))) : okBody('mentions', points(values))
  );
  const data = await new AssetFeedClient(KEY, f, '30').getSymbol('NVDA');
  assert.deepEqual(f.calls.map(c => c.params.days), ['30', '30']);
  assert.equal(data.windowDays, 30);
  assert.equal(data.mentions.daysUsed, 29);
  assert.equal(data.mentions.avgPrevMentions, 81.38);

  const g = mockFetch(standard);
  await new AssetFeedClient(KEY, g, '').getSymbol('NVDA');
  assert.equal(g.calls[0].params.days, '7');
});

test('a window the API does not have is refused without a request', async () => {
  for (const days of ['60', 'month']) {
    const f = mockFetch(standard);
    await assert.rejects(new AssetFeedClient(KEY, f, days).getSymbol('NVDA'), /ASSETFEED_DAYS must be 3, 7, 14, 30/);
    assert.equal(f.calls.length, 0);
  }
});

test('requests running out between the two series keeps the mentions and reports why', async () => {
  const f = mockFetch(call => (call.params.kind === 'index' ? errBody(429, 'credits_exhausted') : standard(call)));
  const client = new AssetFeedClient(KEY, f);
  const data = await client.getSymbol('NVDA');
  assert.equal(data.index, null);
  assert.equal(data.mentions.latestMentions, 9);
  assert.match(data.notice, /no requests left for now/);
});

// ---------- the allowance ----------

test('an answer is kept for a day, also after a restart, so the key is not asked again', async (t) => {
  const saved = withSaved(t);
  const f = mockFetch(standard);
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const client = () => new AssetFeedClient(KEY, f, '7', { saved, now: () => clock.at });
  await client().getSymbol('AAA');
  assert.equal(f.calls.length, 2);
  // A new client, as after a container restart: the answer on disk is used.
  await client().getSymbol('aaa');
  assert.equal(f.calls.length, 2);
  // The next day the vendor is asked again.
  clock.at += DAY + HOUR;
  await client().getSymbol('AAA');
  assert.equal(f.calls.length, 4);
});

test('an answer for another window is not used, so the figures match the window asked for', async (t) => {
  const saved = withSaved(t);
  const f = mockFetch(standard);
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const seven = new AssetFeedClient(KEY, f, '7', { saved, now: () => clock.at });
  await seven.getSymbol('AAA');
  assert.equal(f.calls.length, 2);
  // Another window says something different, so the vendor is asked again.
  const thirty = new AssetFeedClient(KEY, f, '30', { saved, now: () => clock.at });
  await thirty.getSymbol('AAA');
  assert.equal(f.calls.length, 4);
  // The first window's answer is still there and is used.
  await seven.getSymbol('AAA');
  assert.equal(f.calls.length, 4);
});

test('the answer says the window it was built with, and it is kept under that window', async (t) => {
  const saved = withSaved(t);
  const f = mockFetch(standard);
  const client = new AssetFeedClient(KEY, f, '7', { saved });
  const data = await client.getSymbol('AAA');
  assert.equal(data.windowDays, 7);
  const kept = saved.get('AAA-7');
  assert.ok(kept, 'the answer is kept under its own window');
  assert.equal(kept.windowDays, 7);
  // A client for another window does not find it.
  assert.equal(saved.get('AAA-30'), undefined);
});

test('a refused key is not asked again for a while', async (t) => {
  const saved = withSaved(t);
  const f = mockFetch(() => errBody(429, 'credits_exhausted'));
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const client = () => new AssetFeedClient(KEY, f, '7', { saved, now: () => clock.at });
  await assert.rejects(client().getSymbol('AAA'), /no requests left for now/);
  const asked = f.calls.length;
  await assert.rejects(client().getSymbol('AAA'), /not asked again for a while/);
  assert.equal(f.calls.length, asked);
  clock.at += 13 * HOUR;
  // The pause is over, so the key is asked again and refused again.
  await assert.rejects(client().getSymbol('AAA'), /no requests left for now/);
});

test('the requests made this month are counted, so the allowance cannot be spent by accident', async (t) => {
  const saved = withSaved(t);
  const f = mockFetch(standard);
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const client = () => new AssetFeedClient(KEY, f, '7', { saved, now: () => clock.at, monthlyRequests: 4 });
  await client().getSymbol('AAA'); // two requests
  await client().getSymbol('BBB'); // two more: the month's four are used
  await assert.rejects(client().getSymbol('CCC'), /allowance of 4 requests is used up/);
  assert.equal(f.calls.length, 4);
});

test('the allowance is watched even when nothing can be written to disk', async () => {
  const f = mockFetch(standard);
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const client = new AssetFeedClient(KEY, f, '7', { now: () => clock.at, monthlyRequests: 4 });
  await client.getSymbol('AAA'); // two requests
  await client.getSymbol('BBB'); // two more: the month's four are used
  await assert.rejects(client.getSymbol('CCC'), /allowance of 4 requests is used up/);
  assert.equal(f.calls.length, 4);
});

test('a refused key is left alone for a while even when nothing can be written to disk', async () => {
  const f = mockFetch(() => errBody(429, 'credits_exhausted'));
  const clock = { at: Date.parse('2026-01-05T12:00:00Z') };
  const client = new AssetFeedClient(KEY, f, '7', { now: () => clock.at });
  await assert.rejects(client.getSymbol('AAA'), /no requests left for now/);
  const asked = f.calls.length;
  await assert.rejects(client.getSymbol('AAA'), /not asked again for a while/);
  assert.equal(f.calls.length, asked);
});
