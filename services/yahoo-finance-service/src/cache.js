/** Answers kept in memory, so repeated runs do not fetch the same data from Yahoo again. */

const MINUTE = 60_000;
export const QUOTE_TTL_MS = MINUTE;
export const SUMMARY_TTL_MS = 30 * MINUTE;
const LIVE_HISTORY_TTL_MS = MINUTE;
const SETTLED_HISTORY_TTL_MS = 6 * 60 * MINUTE;

/** Today's date (YYYY-MM-DD) where the US exchanges are. */
export function usToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
}

/**
 * How long a price history may be reused. endDate is exclusive, so up to today the last bar is from a day that is over
 * and will not change; it still expires, because splits and dividends rewrite adjusted prices.
 */
export function historyTtl(endDate, now = new Date()) {
  const settled = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate)) && String(endDate) <= usToday(now);
  return settled ? SETTLED_HISTORY_TTL_MS : LIVE_HISTORY_TTL_MS;
}

/** get(key, ttl, load): the kept answer, else load() once, however many ask at the same time. Failures are not kept. */
export function createCache({ max = 500, now = Date.now } = {}) {
  const kept = new Map();
  const loading = new Map();
  return {
    async get(key, ttlMs, load) {
      const hit = kept.get(key);
      if (hit && now() < hit.until) return { value: hit.value, cached: true };
      if (loading.has(key)) return { value: await loading.get(key), cached: true };
      const pending = (async () => load())();
      loading.set(key, pending);
      try {
        const value = await pending;
        kept.delete(key);
        kept.set(key, { value, until: now() + ttlMs });
        while (kept.size > max) kept.delete(kept.keys().next().value);
        return { value, cached: false };
      } finally {
        loading.delete(key);
      }
    }
  };
}
