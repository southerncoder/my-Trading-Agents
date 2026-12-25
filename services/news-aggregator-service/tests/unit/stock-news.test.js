import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDiskStore } from '../../src/utils/disk-store.js';
import { createHealthTracker } from '../../src/utils/provider-health.js';
import { quotaError } from '../../src/utils/quota-error.js';
import { createStockNews } from '../../src/utils/stock-news.js';

const HOUR = 3600_000;
let dir, clock, search;
const now = () => clock;
const article = (n, days) => ({ title: `Acme story ${n}`, url: `https://news.test/${n}`, publishedAt: new Date(clock - days * 24 * HOUR).toISOString() });
const service = () => createStockNews({ store: createDiskStore({ dir, now }), search, env: {}, now });
const ANALYSIS = { lookBackDays: 7, pageSize: 12 };
const PAGE = { lookBackDays: 14, pageSize: 30 };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-'));
  clock = Date.parse('2026-01-05T12:00:00Z');
  search = jest.fn(async () => ({ company: 'Acme', outcomes: [{ provider: 'p1', articles: [article(1, 1), article(2, 10)] }, { provider: 'p2', error: 'down' }] }));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('stock news', () => {
  test('the analysis and the stock page share one search, each with its own window', async () => {
    const news = service();
    expect((await news('ACME', ANALYSIS)).data.articles).toHaveLength(1);
    const page = await news('acme', PAGE);
    expect(page.data.articles).toHaveLength(2);
    expect(page.providers.failed).toEqual([{ name: 'p2', error: 'down' }]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  test('requests at the same time share one search', async () => {
    const news = service();
    await Promise.all([news('ACME', ANALYSIS), news('ACME', PAGE)]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  test('a restart keeps the saved answer until it is six hours old', async () => {
    await service()('ACME', ANALYSIS);
    clock += 5 * HOUR;
    expect((await service()('ACME', ANALYSIS)).saved).toBe(true);
    clock += 2 * HOUR;
    await service()('ACME', ANALYSIS);
    expect(search).toHaveBeenCalledTimes(2);
  });

  test('a test run never searches, and takes any answer saved within a day', async () => {
    const none = await service()('ACME', { ...ANALYSIS, savedOnly: true });
    expect(none.data.articles).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    await service()('ACME', ANALYSIS);
    clock += 20 * HOUR;
    expect((await service()('ACME', { ...ANALYSIS, savedOnly: true })).data.articles).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  test('when every provider failed the next request tries again', async () => {
    search = jest.fn(async () => ({ company: 'Acme', outcomes: [{ provider: 'p1', error: 'down' }] }));
    await service()('ACME', ANALYSIS);
    await service()('ACME', ANALYSIS);
    expect(search).toHaveBeenCalledTimes(2);
  });
});

test('a used-up allowance pauses the provider, also after a restart', () => {
  const store = createDiskStore({ dir, now });
  const providers = { p1: { isConfigured: () => true } };
  createHealthTracker({ providers, store, now }).recordFailure('p1', quotaError('P1', "This request exceeds your plan's set usage limit.", 24 * HOUR));
  const restarted = createHealthTracker({ providers, store, now });
  clock += 23 * HOUR;
  expect(restarted.isHealthy('p1')).toBe(false);
  clock += 2 * HOUR;
  expect(restarted.isHealthy('p1')).toBe(true);
  expect(quotaError('P1', 'You have made too many requests recently.', 1)).not.toBeNull();
  expect(quotaError('P1', 'socket hang up', 1)).toBeNull();
});
