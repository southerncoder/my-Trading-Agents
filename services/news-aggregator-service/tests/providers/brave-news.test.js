import BraveNewsProvider from '../../src/providers/brave-news.js';

describe('BraveNewsProvider', () => {
  let provider;

  beforeEach(() => {
    // Clear any existing environment variables
    delete process.env.BRAVE_NEWS_API_KEY;

    // Create a new provider instance for each test
    provider = new BraveNewsProvider();
  });

  describe('initialization', () => {
    test('should initialize without API key', () => {
      expect(provider).toBeDefined();
      expect(provider.isConfigured()).toBe(false);
    });

    test('should initialize with API key', () => {
      process.env.BRAVE_NEWS_API_KEY = 'test-api-key';
      const configuredProvider = new BraveNewsProvider();
      expect(configuredProvider.isConfigured()).toBe(true);
    });
  });

  // Brave's free plan: 1 request per second, 2000 a month. Its headers say "x-ratelimit-remaining: 0, 1998" and
  // "x-ratelimit-reset: 1, <seconds>" after every request: the one-second window runs from the RESPONSE.
  describe('rate limiting', () => {
    const okResponse = (headers = {}) => ({ status: 200, data: { results: [] }, headers });
    const limited = (headers) => Object.assign(new Error('Request failed with status code 429'), { response: { status: 429, headers, data: {} } });
    const withKey = (http, over = {}) => {
      process.env.BRAVE_NEWS_API_KEY = 'test-api-key';
      const p = new BraveNewsProvider();
      p.http = http;
      Object.assign(p, over);
      return p;
    };

    test('runs one request at a time and leaves the gap after the previous one FINISHED', async () => {
      const marks = [];
      const http = { get: async () => { marks.push(['start', Date.now()]); await new Promise((r) => setTimeout(r, 40)); marks.push(['end', Date.now()]); return okResponse(); } };
      const p = withKey(http, { minGapMs: 60 });
      await Promise.all([p.searchNews({ query: 'a' }), p.searchNews({ query: 'b' }), p.searchNews({ query: 'c' })]);
      const starts = marks.filter((m) => m[0] === 'start').map((m) => m[1]);
      const ends = marks.filter((m) => m[0] === 'end').map((m) => m[1]);
      expect(starts[1] - ends[0]).toBeGreaterThanOrEqual(55);
      expect(starts[2] - ends[1]).toBeGreaterThanOrEqual(55);
    });

    test('waits as long as the reset header says, when that is longer than the usual gap', async () => {
      let n = 0;
      const stamps = [];
      const http = { get: async () => { stamps.push(Date.now()); n += 1; return okResponse(n === 1 ? { 'x-ratelimit-remaining': '0, 1998', 'x-ratelimit-reset': '0.15, 2675035' } : {}); } };
      const p = withKey(http, { minGapMs: 10 });
      await p.searchNews({ query: 'a' });
      await p.searchNews({ query: 'b' });
      expect(stamps[1] - stamps[0]).toBeGreaterThanOrEqual(140);
    });

    test('keeps the monthly quota it was told about', async () => {
      const http = { get: async () => okResponse({ 'x-ratelimit-limit': '1, 2000', 'x-ratelimit-remaining': '0, 1998', 'x-ratelimit-reset': '1, 2675035' }) };
      const p = withKey(http, { minGapMs: 1 });
      await p.searchNews({ query: 'a' });
      expect(p.getQuota()).toMatchObject({ remaining: 1998, limit: 2000 });
    });

    test('retries once, after the window, when the per-second limit is hit', async () => {
      let n = 0;
      const http = { get: async () => { n += 1; if (n === 1) throw limited({ 'x-ratelimit-remaining': '0, 1500', 'x-ratelimit-reset': '0.05, 2675035' }); return okResponse(); } };
      const p = withKey(http, { minGapMs: 20 });
      const r = await p.searchNews({ query: 'a' });
      expect(r.status).toBe('ok');
      expect(n).toBe(2);
    });

    test('does not retry or keep asking once the monthly quota is used up', async () => {
      let n = 0;
      const http = { get: async () => { n += 1; throw limited({ 'x-ratelimit-remaining': '0, 0', 'x-ratelimit-reset': '1, 86400' }); } };
      const p = withKey(http, { minGapMs: 1 });
      await expect(p.searchNews({ query: 'a' })).rejects.toMatchObject({ hard: true, message: expect.stringMatching(/quota/i) });
      await expect(p.searchNews({ query: 'b' })).rejects.toMatchObject({ hard: true });
      expect(n).toBe(1);
    });
  });

  describe('isConfigured', () => {
    test('should return false when API key is not set', () => {
      expect(provider.isConfigured()).toBe(false);
    });

    test('should return true when API key is set', () => {
      process.env.BRAVE_NEWS_API_KEY = 'test-api-key';
      const configuredProvider = new BraveNewsProvider();
      expect(configuredProvider.isConfigured()).toBe(true);
    });
  });

  describe('searchNews', () => {
    test('should throw error when API key is not configured', async () => {
      await expect(provider.searchNews({ query: 'test' })).rejects.toThrow('Brave News API key not configured');
    });

    test('should throw error when query is missing', async () => {
      process.env.BRAVE_NEWS_API_KEY = 'test-api-key';
      const configuredProvider = new BraveNewsProvider();
      await expect(configuredProvider.searchNews({})).rejects.toThrow('Query parameter is required');
    });
  });

  describe('getTrendingTopics', () => {
    test('should throw error when API key is not configured', async () => {
      await expect(provider.getTrendingTopics()).rejects.toThrow('Brave News API key not configured');
    });
  });

  describe('getNewsByCategory', () => {
    test('should throw error when API key is not configured', async () => {
      await expect(provider.getNewsByCategory('business')).rejects.toThrow('Brave News API key not configured');
    });
  });

  describe('healthCheck', () => {
    test('should return unhealthy when API key is not configured', async () => {
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(false);
      expect(health.message).toBe('API key not configured');
    });
  });
});