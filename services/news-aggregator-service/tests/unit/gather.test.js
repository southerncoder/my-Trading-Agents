import { describe, it, expect } from '@jest/globals';
import { gatherUntilEnough, newsCacheTtl } from '../../src/utils/gather.js';

describe('gatherUntilEnough', () => {
  const run = async (data, enough = 3) => {
    const asked = [];
    const outcomes = await gatherUntilEnough(
      Object.keys(data),
      async (p) => {
        asked.push(p);
        return { provider: p, articles: data[p] };
      },
      (outs) => outs.reduce((n, o) => n + (o.articles?.length ?? 0), 0) >= enough,
    );
    return { asked, outcomes };
  };

  it('stops asking metered providers once enough came back', async () => {
    const { asked, outcomes } = await run({ 'google-news': [1, 2, 3], tavily: [4], newsapi: [5] });
    expect(asked).toEqual(['google-news']);
    expect(outcomes.filter((o) => o.skipped === 'enough').map((o) => o.provider)).toEqual(['tavily', 'newsapi']);
  });

  it('keeps going, in order, while there are too few', async () => {
    const { asked } = await run({ 'google-news': [1], tavily: [2], newsapi: [3, 4] });
    expect(asked).toEqual(['google-news', 'tavily', 'newsapi']);
  });
});

describe('newsCacheTtl', () => {
  it('keeps real results for hours and "nothing relevant" for a shorter while, never zero', () => {
    expect(newsCacheTtl(5, {})).toBe(6 * 3600);
    expect(newsCacheTtl(0, {})).toBe(2 * 3600);
    expect(newsCacheTtl(5, { NEWS_CACHE_HOURS: '1' })).toBe(3600);
    expect(newsCacheTtl(0, { NEWS_EMPTY_CACHE_HOURS: '0.5' })).toBe(1800);
    expect(newsCacheTtl(5, { NEWS_CACHE_HOURS: 'abc' })).toBe(6 * 3600);
  });
});
