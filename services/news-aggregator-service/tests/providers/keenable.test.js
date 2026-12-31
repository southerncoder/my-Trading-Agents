import { jest } from '@jest/globals';
import KeenableProvider from '../../src/providers/keenable.js';

describe('KeenableProvider', () => {
  const originalKey = process.env.KEENABLE_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.KEENABLE_API_KEY;
    else process.env.KEENABLE_API_KEY = originalKey;
  });

  test('is not configured without a key', () => {
    delete process.env.KEENABLE_API_KEY;
    expect(new KeenableProvider().isConfigured()).toBe(false);
  });

  test('is configured with a key', () => {
    process.env.KEENABLE_API_KEY = 'keen_test';
    expect(new KeenableProvider().isConfigured()).toBe(true);
  });

  test('refuses to search without a key and sends nothing', async () => {
    delete process.env.KEENABLE_API_KEY;
    const provider = new KeenableProvider();
    provider.http = jest.fn();
    await expect(provider.searchNews({ query: 'apple earnings' })).rejects.toThrow('Keenable API key not configured');
    expect(provider.http).not.toHaveBeenCalled();
  });

  test('posts the query to the keyed search endpoint with X-API-Key and maps snippet', async () => {
    process.env.KEENABLE_API_KEY = 'keen_test';
    const provider = new KeenableProvider();
    provider.http = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [{
          title: 'Apple earnings',
          url: 'https://example.com/apple',
          snippet: 'Quarterly results.',
          published_at: '2026-12-30'
        }]
      })
    });

    const out = await provider.searchNews({ query: 'apple earnings', maxResults: 5 });

    expect(provider.http).toHaveBeenCalledTimes(1);
    const [url, init] = provider.http.mock.calls[0];
    expect(url).toBe('https://api.keenable.ai/v1/search');
    expect(init.method).toBe('POST');
    expect(init.headers['X-API-Key']).toBe('keen_test');
    expect(JSON.parse(init.body)).toEqual({ query: 'apple earnings', max_results: 5 });
    expect(out.provider).toBe('keenable');
    expect(out.articles).toEqual([expect.objectContaining({
      title: 'Apple earnings',
      description: 'Quarterly results.',
      url: 'https://example.com/apple',
      publishedAt: '2026-12-30'
    })]);
  });

  test('caps max_results at 50', async () => {
    process.env.KEENABLE_API_KEY = 'keen_test';
    const provider = new KeenableProvider();
    provider.http = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: [] }) });
    await provider.searchNews({ query: 'q', maxResults: 80 });
    expect(JSON.parse(provider.http.mock.calls[0][1].body).max_results).toBe(50);
  });

  test('maps an auth failure', async () => {
    process.env.KEENABLE_API_KEY = 'keen_test';
    const provider = new KeenableProvider();
    provider.http = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    await expect(provider.searchNews({ query: 'q' })).rejects.toThrow('authentication failed');
  });
});
