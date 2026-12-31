import test from 'node:test';
import assert from 'node:assert/strict';
import { createCache, historyTtl } from '../src/cache.js';

test('a second request inside the time limit is not fetched again', async () => {
  let clock = 0, loads = 0;
  const cache = createCache({ now: () => clock });
  const load = async () => ++loads;
  assert.deepEqual(await cache.get('a', 100, load), { value: 1, cached: false });
  clock = 99;
  assert.deepEqual(await cache.get('a', 100, load), { value: 1, cached: true });
  clock = 100;
  assert.deepEqual(await cache.get('a', 100, load), { value: 2, cached: false });
});

test('requests at the same time share one fetch', async () => {
  let loads = 0;
  const cache = createCache();
  const load = async () => { await new Promise((r) => setTimeout(r, 5)); return ++loads; };
  const got = await Promise.all([1, 2, 3].map(() => cache.get('a', 1000, load)));
  assert.deepEqual(got.map((g) => g.value), [1, 1, 1]);
  assert.equal(loads, 1);
});

test('a failure is passed on and tried again next time', async () => {
  const cache = createCache();
  await assert.rejects(cache.get('a', 1000, async () => { throw new Error('down'); }), /down/);
  assert.deepEqual(await cache.get('a', 1000, async () => 'ok'), { value: 'ok', cached: false });
});

test('the oldest answer goes when the cache is full', async () => {
  const cache = createCache({ max: 2 });
  for (const k of ['a', 'b', 'c']) await cache.get(k, 1000, async () => k);
  assert.equal((await cache.get('c', 1000, async () => 'new')).cached, true);
  assert.equal((await cache.get('a', 1000, async () => 'new')).cached, false);
});

test('only finished days are kept for long, counted in US time', () => {
  const now = new Date('2026-01-07T02:00:00Z'); // still 6 January in New York
  assert.ok(historyTtl('2026-01-06', now) > 3_600_000);
  assert.equal(historyTtl('2026-01-07', now), 60_000);
  assert.equal(historyTtl('not a date', now), 60_000);
});
