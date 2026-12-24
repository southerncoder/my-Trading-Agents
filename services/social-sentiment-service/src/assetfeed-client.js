// AssetFeed client: posts mentioning a stock per day, and the AssetFeed sentiment index, for one symbol.
// Optional source: each user brings their own key (https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=my-Trading-Agents).
// Values are daily (UTC). The day still in progress is left out, and the newest complete day can be
// more than one day back, so the date used is always carried with the numbers.
const BASE = 'https://api.assetfeed.com/api/v2/get_chart_data';
const TTL_MS = 3 * 60 * 60 * 1000;
const TIMEOUT_MS = 20000;
const DAYS = 7;
const PREV_DAYS = 6;
const RECENT_DAYS = 7;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const round = (n, d = 2) => (typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(d)) : null);
const utcToday = () => new Date().toISOString().slice(0, 10);
// A number of posts is a whole number, 0 or more. The API gives the index as points from 0 to 100.
const isCount = n => Number.isSafeInteger(n) && n >= 0;
const isIndexValue = n => Number.isFinite(n) && n >= 0 && n <= 100;

// Points of finished days (dated before `today`), oldest first.
function finishedDays(series, today) {
  return (Array.isArray(series) ? series : [])
    .filter(p => p && typeof p.date === 'string' && DATE.test(p.date) && p.date < today)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Mentions: the newest days without a value have not arrived yet and are left out.
// An empty day between days with values counts as 0 posts. A value that is not a count leaves its day out.
export function summarizeMentions(series, today = utcToday()) {
  const finished = finishedDays(series, today).filter(p => p.value === null || p.value === undefined || isCount(p.value));
  const arrived = finished.findLastIndex(p => isCount(p.value)) + 1;
  const days = finished.slice(0, arrived).map(p => ({
    date: p.date,
    mentions: isCount(p.value) ? p.value : 0
  }));
  if (!days.length) return null;
  const latest = days[days.length - 1];
  const prev = days.slice(-1 - PREV_DAYS, -1);
  const avgPrev = prev.length ? prev.reduce((s, p) => s + p.mentions, 0) / prev.length : null;
  return {
    latestDate: latest.date,
    latestMentions: latest.mentions,
    avgPrevMentions: round(avgPrev),
    ratio: avgPrev ? round(latest.mentions / avgPrev) : null,
    daysUsed: prev.length,
    recent: days.slice(-RECENT_DAYS)
  };
}

// Index: a null value means the day is missing, never 0.
export function summarizeIndex(series, unit, today = utcToday()) {
  const points = finishedDays(series, today)
    .filter(p => isIndexValue(p.value))
    .map(p => ({ date: p.date, value: p.value }));
  if (!points.length) return null;
  const latest = points[points.length - 1];
  return {
    latestDate: latest.date,
    latestValue: latest.value,
    unit: typeof unit === 'string' && unit ? unit : null,
    recent: points.slice(-RECENT_DAYS)
  };
}

export class AssetFeedClient {
  #key;
  #fetch;
  #cache = new Map();

  constructor(apiKey, fetchFn = globalThis.fetch) {
    this.#key = typeof apiKey === 'string' ? apiKey.trim() : '';
    this.#fetch = fetchFn;
  }

  get configured() {
    return this.#key !== '';
  }

  // One request. Errors never carry the key: only our own words, the status and the error code.
  async #request(params) {
    let res;
    let failure = null;
    try {
      res = await this.#fetch(`${BASE}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${this.#key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (e) {
      failure = e?.name === 'TimeoutError' ? 'timeout' : 'network error';
    }
    // Only our own words: the transport's message is dropped so nothing from the request can reach a log.
    if (failure) throw new Error(`AssetFeed request failed (${failure})`);
    let body = null;
    try {
      body = await res.json();
    } catch {
      // Not JSON: the status below says what happened.
    }
    return { ok: res.ok, status: res.status, body };
  }

  // One series, starting at class `cls`. Returns the class that worked so the next call can start there.
  async #series(sym, kind, cls) {
    let c = cls;
    let r = await this.#request({ class: c, identifier: sym, kind, days: DAYS });
    // A fund is not a stock: ask once more as an ETF.
    if (r.status === 422 && c === 'stock') {
      c = 'etf';
      r = await this.#request({ class: c, identifier: sym, kind, days: DAYS });
    }
    if (r.status === 401) throw new Error('AssetFeed API key rejected (HTTP 401)');
    if (r.status === 429) throw new Error('AssetFeed rate limited (HTTP 429)');
    if (r.status === 422) throw Object.assign(new Error(`AssetFeed has no data for ${sym} (HTTP 422)`), { status: 422 });
    if (!r.ok) throw new Error(`AssetFeed ${kind} -> HTTP ${r.status}`);
    const data = r.body?.data;
    if (r.body?.success !== true || !Array.isArray(data?.series)) {
      throw new Error('AssetFeed answered in an unexpected shape');
    }
    return { data, cls: c };
  }

  async getSymbol(symbol) {
    if (!this.configured) throw new Error('ASSETFEED_API_KEY not configured');
    const sym = String(symbol).toUpperCase().replace(/[^A-Z0-9.-]/g, '');
    if (!sym) throw new Error('AssetFeed needs a symbol');
    const hit = this.#cache.get(sym);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

    const today = utcToday();
    const m = await this.#series(sym, 'mentions', 'stock');
    const mentions = summarizeMentions(m.data.series, today);
    if (!mentions) throw new Error(`AssetFeed returned no complete day for ${sym}`);

    // The index is a bonus: its failure leaves the mentions result as it is.
    // HTTP 422 says the asset has no index. After any other failure the result is not cached, so the next call asks again.
    let complete = true;
    const index = await this.#series(sym, 'index', m.cls).then(
      i => summarizeIndex(i.data.series, i.data.unit, today),
      e => {
        complete = e.status === 422;
        return null;
      }
    );

    const data = {
      symbol: sym,
      provider: 'assetfeed',
      fetchedAt: new Date().toISOString(),
      windowDays: DAYS,
      mentions,
      index
    };
    if (complete) this.#cache.set(sym, { at: Date.now(), data });
    return data;
  }
}
