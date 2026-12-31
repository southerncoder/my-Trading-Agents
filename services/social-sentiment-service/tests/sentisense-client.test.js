import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SentiSenseClient } from '../src/sentisense-client.js';
import { createSavedAnswers } from '../src/saved-answers.js';

const HOUR = 3600_000;
/** A made-up SentiSense: no request leaves the test. */
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'senti-'));
  const s = { clock: Date.parse('2026-01-05T12:00:00Z'), requests: 0, status: 200 };
  const realFetch = globalThis.fetch;
  process.env.SENTISENSE_BASE_URL = 'http://sentisense.test';
  globalThis.fetch = async () => {
    s.requests++;
    return new Response(JSON.stringify({ data: [{ timestamp: s.clock, value: 10 }], documents: [], stories: [] }), { status: s.status });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  s.client = () => new SentiSenseClient('k', { saved: createSavedAnswers(dir), now: () => s.clock });
  return s;
}

test('an answer is kept for three days, also after a restart', async (t) => {
  const s = setup(t);
  await s.client().getSymbol('AAA');
  s.clock += 71 * HOUR;
  await s.client().getSymbol('aaa');
  assert.equal(s.requests, 3);
  s.clock += 2 * HOUR;
  await s.client().getSymbol('AAA');
  assert.equal(s.requests, 6);
});

test('requests at the same time share one fetch', async (t) => {
  const s = setup(t);
  const client = s.client();
  await Promise.all([client.getSymbol('AAA'), client.getSymbol('AAA')]);
  assert.equal(s.requests, 3);
});

test('a used-up allowance serves the older answer with its own date, and is not asked again for a while', async (t) => {
  const s = setup(t);
  const { fetchedAt } = await s.client().getSymbol('AAA');
  s.clock += 5 * 24 * HOUR;
  s.status = 429;
  assert.equal((await s.client().getSymbol('AAA')).fetchedAt, fetchedAt);
  const asked = s.requests;
  await assert.rejects(s.client().getSymbol('BBB'), /allowance used up/);
  assert.equal(s.requests, asked);
  s.clock += 13 * HOUR;
  s.status = 200;
  assert.ok((await s.client().getSymbol('BBB')).score);
});

test('an answer older than two weeks is not passed off as current', async (t) => {
  const s = setup(t);
  await s.client().getSymbol('AAA');
  s.clock += 15 * 24 * HOUR;
  s.status = 500;
  await assert.rejects(s.client().getSymbol('AAA'), /HTTP 500/);
});
