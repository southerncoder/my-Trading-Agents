// AssetFeed client: posts mentioning a stock per day, and the AssetFeed sentiment index, for one symbol.
// Optional source: each user brings their own key (https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=my-Trading-Agents).
// Values are daily (UTC). The day still in progress is left out, and the newest complete day can be
// more than one day back, so the date used is always carried with the numbers.
//
// Every request against the key costs a credit and a free key has few of them a month, so an answer is kept on
// disk and used for a day: the figures are end-of-day data, and a restart or a second run of the same symbol
// costs nothing. The window is part of the key, so an answer built for 7 days is never handed to a run that asked
// for 30. The requests made this month are counted in the same place, so the allowance cannot be spent by
// accident, and a refused key is left alone for a while instead of being asked again and again.
const BASE = 'https://api.assetfeed.com/api/v2/get_chart_data';
const HOUR = 60 * 60 * 1000;
const TTL_MS = 3 * HOUR; // in memory
const FRESH_MS = 24 * HOUR; // on disk: a day's figures do not change within the day
const RATE_LIMIT_MS = 15 * 60 * 1000; // after "too many requests", the key is left alone for this long
const REFUSAL_MS = 12 * HOUR; // after a refused key (no credits, no access), the key is left alone for this long
const DEFAULT_MONTHLY_REQUESTS = 90; // of the 100 credits a free key gets a month
// One request to the vendor. A symbol takes at most four of them (mentions, the retry as an ETF, the index and its
// retry), so the whole lookup stays under 32 seconds and the caller can wait for it.
const TIMEOUT_MS = 8000;
const DAYS = 7; // default window; ASSETFEED_DAYS raises it
// The windows the API accepts; how far back a key can go depends on the key.
const ALLOWED_DAYS = [3, 7, 14, 30, 90, 180, 365];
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

// A refusal the user can act on. `notice` is shown to the user, in our own words.
// `pauseMs` says how long the key is left alone afterwards.
const notice = (text, pauseMs = REFUSAL_MS) =>
  Object.assign(new Error(`AssetFeed: ${text}`), { notice: `AssetFeed: ${text}`, pauseMs });

function refusal(status, code) {
  if (status === 401) return notice('the API key was not accepted (HTTP 401), check assetfeed_api_key.txt');
  if (code === 'tier_restricted') return notice('this key does not include that many days, set ASSETFEED_DAYS to 7');
  if (['credits_exhausted', 'insufficient_credits', 'member_limit_reached'].includes(code)) {
    return notice('this key has no requests left for now, try again later or check the key in your AssetFeed account');
  }
  if (status === 429) return notice('too many requests with this key for now (HTTP 429), try again later', RATE_LIMIT_MS);
  if (status === 403) return notice('this key is not allowed to read this data (HTTP 403), check the key in your AssetFeed account');
  return null;
}

// Mentions: the newest days without a value have not arrived yet and are left out.
// An empty day between days with values counts as 0 posts. A value that is not a count leaves its day out.
export function summarizeMentions(series, today = utcToday(), windowDays = DAYS) {
  const finished = finishedDays(series, today).filter(p => p.value === null || p.value === undefined || isCount(p.value));
  const arrived = finished.findLastIndex(p => isCount(p.value)) + 1;
  const days = finished.slice(0, arrived).map(p => ({
    date: p.date,
    mentions: isCount(p.value) ? p.value : 0
  }));
  if (!days.length) return null;
  const latest = days[days.length - 1];
  const prev = days.slice(-windowDays, -1);
  const avgPrev = prev.length ? prev.reduce((s, p) => s + p.mentions, 0) / prev.length : null;
  return {
    latestDate: latest.date,
    latestMentions: latest.mentions,
    avgPrevMentions: round(avgPrev),
    ratio: avgPrev ? round(latest.mentions / avgPrev) : null,
    daysUsed: prev.length,
    recent: days.slice(-windowDays)
  };
}

// Index: a null value means the day is missing, never 0.
// The unit is the vendor's own wording; it is passed on as it is and made safe where it enters a prompt.
export function summarizeIndex(series, unit, today = utcToday(), windowDays = DAYS) {
  const points = finishedDays(series, today)
    .filter(p => isIndexValue(p.value))
    .map(p => ({ date: p.date, value: p.value }));
  if (!points.length) return null;
  const latest = points[points.length - 1];
  return {
    latestDate: latest.date,
    latestValue: latest.value,
    unit: typeof unit === 'string' && unit ? unit : null,
    recent: points.slice(-windowDays)
  };
}

export class AssetFeedClient {
  constructor(apiKey, fetchFn = globalThis.fetch, days = DAYS, options = {}) {
    this.apiKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    this.fetch = fetchFn;
    this.days = String(days ?? '').trim() === '' ? DAYS : Number(days);
    // Where answers are kept between runs; without it every call asks the vendor again.
    this.saved = options.saved ?? null;
    this.now = options.now ?? (() => Date.now());
    this.monthlyRequests = Number(options.monthlyRequests ?? DEFAULT_MONTHLY_REQUESTS);
    this.memory = new Map();
    // The requests made this month and the pause after a refusal are counted in memory, so the allowance is
    // watched even when nothing can be written to disk, and are written to disk as well, so a restart keeps them.
    this.usage = new Map();
    this.pauseUntil = 0;
  }

  get configured() {
    return this.apiKey !== '';
  }

  async getSymbol(symbol) {
    if (!this.configured) throw new Error('ASSETFEED_API_KEY not configured');
    if (!ALLOWED_DAYS.includes(this.days)) {
      throw notice('ASSETFEED_DAYS must be 3, 7, 14, 30, 90, 180 or 365');
    }
    const sym = String(symbol).toUpperCase().replace(/[^A-Z0-9.-]/g, '');
    if (!sym) throw new Error('AssetFeed needs a symbol');

    // An answer from earlier: the figures are end-of-day, so it is used for a day before the vendor is asked again.
    // The window is part of the key: an answer built for 7 days says something different from one built for 30.
    const cacheKey = this.#cacheKey(sym);
    const known = this.#known(cacheKey);
    if (known && !known.indexFailed) return this.#answer(known);

    try {
      // A key that was refused or rate limited is left alone for a while.
      if (this.now() < this.#pausedUntil()) {
        throw notice('this key is not asked again for a while; try again later or check the key in your AssetFeed account');
      }
      if (this.#requestsThisMonth() >= this.monthlyRequests) {
        throw notice(`this month's allowance of ${this.monthlyRequests} requests is used up, try again next month`);
      }

      // The mentions cost a request each, so an earlier answer is reused: only the index is asked for again.
      const today = utcToday();
      let mentions = known?.mentions ?? null;
      let cls = known?.cls ?? 'stock';
      if (!mentions) {
        const got = await this.#series(sym, 'mentions', 'stock');
        cls = got.cls;
        mentions = summarizeMentions(got.series, today, this.days);
        if (!mentions) throw new Error(`AssetFeed returned no complete day for ${sym}`);
      }

      // The index is a bonus: its failure leaves the mentions as they are, and only the index is asked for later.
      // A 422 means the asset has no index at all, so that answer is complete.
      let index = null;
      let indexFailed = false;
      let indexNotice = null;
      try {
        const got = await this.#series(sym, 'index', cls);
        index = summarizeIndex(got.series, got.unit, today, this.days);
      } catch (error) {
        indexFailed = error.status !== 422;
        indexNotice = error.notice ?? null;
        // A refused key is left alone for a while instead of being asked again on every call.
        if (error.pauseMs) this.#pauseFor(error.pauseMs);
      }

      const entry = {
        at: this.now(),
        symbol: sym,
        // The window the figures were built with, so a later answer never claims another one.
        windowDays: this.days,
        cls,
        mentions,
        index,
        indexFailed,
        ...(indexNotice ? { notice: indexNotice } : {})
      };
      this.#remember(cacheKey, entry);
      return this.#answer(entry);
    } catch (error) {
      // A refused key is left alone for a while instead of being asked again on every call.
      if (error.pauseMs) this.#pauseFor(error.pauseMs);
      throw error;
    }
  }

  // One series, starting at class `cls`. Returns the series, its unit and the class that worked.
  async #series(sym, kind, cls) {
    let c = cls;
    let res = await this.#request({ class: c, identifier: sym, kind, days: this.days });
    // A fund is not a stock: ask once more as an ETF.
    if (res.status === 422 && c === 'stock') {
      c = 'etf';
      res = await this.#request({ class: c, identifier: sym, kind, days: this.days });
    }
    const refused = refusal(res.status, res.body?.error?.code);
    if (refused) throw Object.assign(refused, { status: res.status });
    if (res.status === 422) throw Object.assign(new Error(`AssetFeed has no data for ${sym} (HTTP 422)`), { status: 422 });
    if (!res.ok) throw Object.assign(new Error(`AssetFeed ${kind} -> HTTP ${res.status}`), { status: res.status });
    const data = res.body?.data;
    if (res.body?.success !== true || !Array.isArray(data?.series)) {
      throw Object.assign(new Error('AssetFeed answered in an unexpected shape'), { status: res.status });
    }
    return { series: data.series, unit: data.unit, cls: c };
  }

  // One request. The key never appears in the URL or in an error message.
  async #request(params) {
    let res;
    let failure = null;
    try {
      res = await this.fetch(`${BASE}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (e) {
      failure = e?.name === 'TimeoutError' ? 'timeout' : 'network error';
    }
    // Only our own words: the transport's message is dropped so nothing from the request can reach a log.
    if (failure) throw new Error(`AssetFeed request failed (${failure})`);
    this.#countRequest();
    let body = null;
    try {
      body = await res.json();
    } catch {
      // Not JSON: the status below says what happened.
    }
    return { ok: res.ok, status: res.status, body };
  }

  // ---------- what is kept, and where ----------

  // Where the answer for this symbol and window is kept: the file name carries the window, so an answer built for
  // 7 days is never handed to a run that asked for 30.
  #cacheKey(sym) {
    return `${sym}-${this.days}`;
  }

  // The answer we have for this symbol and window, from memory or from disk.
  #known(key) {
    const hit = this.memory.get(key);
    if (hit && this.now() - hit.at < TTL_MS) return hit;
    const saved = this.#saved(key);
    if (!saved) return null;
    if (this.now() - saved.at >= FRESH_MS) return null;
    this.memory.set(key, saved);
    return saved;
  }

  #remember(key, entry) {
    this.memory.set(key, entry);
    this.#save(key, entry);
  }

  #answer(entry) {
    return {
      symbol: entry.symbol,
      provider: 'assetfeed',
      fetchedAt: new Date(entry.at).toISOString(),
      // The window the figures were built with, not the one this client would ask for now.
      windowDays: entry.windowDays ?? this.days,
      mentions: entry.mentions,
      index: entry.index,
      ...(entry.notice ? { notice: entry.notice } : {})
    };
  }

  #saved(key) {
    if (!this.saved) return undefined;
    return this.saved.get(key);
  }

  #save(key, entry) {
    if (!this.saved) return;
    this.saved.set(key, entry);
  }

  #usageKey() {
    return `_usage-${new Date(this.now()).toISOString().slice(0, 7)}`;
  }

  // The requests made this month. Counted in memory, so the allowance is watched whatever the disk can do, and
  // read from disk once, so a restart does not start the month over.
  #requestsThisMonth() {
    const key = this.#usageKey();
    if (!this.usage.has(key)) {
      this.usage.set(key, Number(this.#saved(key)?.requests) || 0);
    }
    return this.usage.get(key) ?? 0;
  }

  #countRequest() {
    const key = this.#usageKey();
    const requests = this.#requestsThisMonth() + 1;
    this.usage.set(key, requests);
    this.#save(key, { at: this.now(), requests });
  }

  // Until when the key is left alone after a refusal.
  #pausedUntil() {
    if (!this.pauseUntil) {
      this.pauseUntil = Number(this.#saved('_pause')?.until) || 0;
    }
    return this.pauseUntil;
  }

  #pauseFor(ms) {
    this.pauseUntil = this.now() + ms;
    this.#save('_pause', { at: this.now(), until: this.pauseUntil });
  }
}
