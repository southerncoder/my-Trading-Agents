/**
 * Spend as few provider calls as a stock's news needs. The free plans are small (Brave, Tavily and NewsAPI are
 * metered), so providers are asked one after another in the configured order, free ones first, and the rest are
 * left alone once enough relevant stories are in hand.
 */

/**
 * @param {string[]} providers  in the order to ask them
 * @param {(provider: string) => Promise<{provider: string, articles?: object[]}>} fetchOne  never throws
 * @param {(outcomes: object[]) => boolean} enough  true when the outcomes so far already fill the page
 * @returns {Promise<object[]>} one outcome per provider; those not asked are { provider, skipped: 'enough' }
 */
export async function gatherUntilEnough(providers, fetchOne, enough) {
  const outcomes = [];
  for (const provider of providers) {
    if (outcomes.length && enough(outcomes)) {
      outcomes.push({ provider, skipped: 'enough' });
      continue;
    }
    outcomes.push(await fetchOne(provider));
  }
  return outcomes;
}

const hours = (raw, fallback) => {
  const h = Number(raw);
  return Number.isFinite(h) && h > 0 ? h : fallback;
};

/**
 * Seconds to keep a stock's news answer. Real results are kept for hours (stories do not change by the minute),
 * and "nothing relevant" for a shorter while, so a quiet stock does not cost four provider calls on every visit.
 */
export function newsCacheTtl(relevantCount, env = process.env) {
  return Math.round(
    3600 * (relevantCount > 0 ? hours(env.NEWS_CACHE_HOURS, 6) : hours(env.NEWS_EMPTY_CACHE_HOURS, 2)),
  );
}
