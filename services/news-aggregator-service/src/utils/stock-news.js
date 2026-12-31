import { mergeArticles } from './merge-articles.js';
import { filterRelevant } from './relevance.js';
import { newsCacheTtl } from './gather.js';

/** What one search is made for: the nightly analysis's window and count. Every other request is cut from its answer. */
export const SEARCH = { lookBackDays: 7, pageSize: 12 };
/** A test run takes any answer saved within a day; it never searches. */
const TEST_MAX_AGE_MS = 24 * 3600_000;

export const relevantNews = (articles, { symbol, company, lookBackDays, now }) =>
  filterRelevant(mergeArticles(articles, 200), { symbol, company, lookBackDays, maxUndated: 2, ...(now ? { now } : {}) });

/**
 * One set of provider searches per stock, saved on disk and shared by every caller whatever window or count it asks for
 * (the analysis, the stock page and the data check used to pay for separate searches).
 *
 * search(symbol) -> { company, outcomes: [{ provider, articles? | error? | skipped? }] }
 */
export function createStockNews({ store, search, env = process.env, now = Date.now }) {
  const searching = new Map();

  const relevantCount = (symbol, v) =>
    relevantNews(v.outcomes.filter((o) => o.articles?.length), { symbol, company: v.company, lookBackDays: SEARCH.lookBackDays, now: now() }).articles.length;

  async function fresh(symbol) {
    if (!searching.has(symbol)) {
      searching.set(symbol, (async () => {
        const value = await search(symbol);
        // When every provider failed it may be a passing fault, so the next request may try again.
        if (!value.outcomes.every((o) => o.error || o.skipped === 'unhealthy')) store.set(symbol, value);
        return value;
      })().finally(() => searching.delete(symbol)));
    }
    return searching.get(symbol);
  }

  return async function stockNews(rawSymbol, { lookBackDays, pageSize, savedOnly = false }) {
    const symbol = String(rawSymbol).toUpperCase();
    const saved = store.get(symbol);
    const age = saved ? now() - saved.at : Infinity;
    const usable = saved && age < (savedOnly ? TEST_MAX_AGE_MS : 1000 * newsCacheTtl(relevantCount(symbol, saved.value), env));
    if (!usable && savedOnly) return { status: 'success', saved: false, provider: null, providers: null, data: { articles: [] } };
    const { company, outcomes } = usable ? saved.value : await fresh(symbol);

    const { articles, stats } = relevantNews(outcomes.filter((o) => o.articles?.length), { symbol, company, lookBackDays, now: now() });
    const used = outcomes.filter((o) => o.articles?.length);
    const page = articles.slice(0, pageSize);
    return {
      status: 'success',
      saved: Boolean(usable),
      provider: page.length ? used.map((o) => o.provider).join('+') : null,
      providers: {
        used: used.map((o) => ({ name: o.provider, articles: o.articles.length })),
        empty: outcomes.filter((o) => o.articles && !o.articles.length).map((o) => o.provider),
        skipped: outcomes.filter((o) => o.skipped).map((o) => o.provider),
        skippedBecause: outcomes.filter((o) => o.skipped).map((o) => `${o.provider}: ${o.skipped}`),
        failed: outcomes.filter((o) => o.error).map((o) => ({ name: o.provider, error: o.error })),
        filtered: stats,
      },
      data: page.length ? { symbol, articles: page } : { articles: [] },
    };
  };
}
