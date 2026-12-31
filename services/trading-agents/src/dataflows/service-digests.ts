/**
 * Text digests of the news-aggregator and social-sentiment services.
 * Fetched in code (not by the model) and injected into analyst prompts.
 * On any failure a clearly labelled UNAVAILABLE line is returned so
 * downstream agents and the decision guard can see the gap.
 */

import { requiredEnv } from '../config/required-env';
import { createLogger } from '../utils/enhanced-logger';

/**
 * Real runs (the nightly run and requests from the app) set SOCIAL_DATA=live. Every other run is a test: it may read answers
 * vendors already gave, but never spends a metered vendor's allowance.
 */
export const liveRun = () => process.env.SOCIAL_DATA === 'live';

const NEWS_URL = () => requiredEnv('NEWS_AGGREGATOR_URL');
const REDDIT_URL = () => process.env.REDDIT_SERVICE_URL || '';

async function getJson(url: string, timeoutMs = 20000): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const logger = createLogger('dataflow', 'service-digests');

export async function fetchNewsDigest(symbol: string): Promise<string> {
  const retrieved = new Date().toISOString();
  try {
    const url = `${NEWS_URL()}/api/financial-news/${encodeURIComponent(symbol)}?pageSize=12&lookBackDays=7${liveRun() ? '' : '&savedOnly=1'}`;
    // One retry: an empty answer is usually a transient provider rate limit (empty results are not cached),
    // and a single miss would otherwise force the whole decision to HOLD at 0.3.
    let body: any;
    let articles: any[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        body = await getJson(url);
        articles = body?.data?.articles ?? body?.articles ?? body?.data ?? [];
        if (Array.isArray(articles) && articles.length > 0) break;
        if (!liveRun()) return 'NEWS WITHHELD: test run. No news was saved for this stock today, and tests do not spend the news allowances.';
      } catch (e) {
        if (attempt === 2) throw e;
      }
      if (attempt === 1) await new Promise(r => setTimeout(r, 2500));
    }
    if (!Array.isArray(articles) || articles.length === 0) {
      return 'NEWS DATA UNAVAILABLE: no articles returned';
    }
    const lines = articles.slice(0, 12).map(a => {
      const src = a?.source?.name ?? a?.source ?? 'unknown';
      const when = a?.publishedAt ? String(a.publishedAt).slice(0, 10) : 'date n/a';
      const desc = clip(a?.description, 220);
      return `- [${src}] ${clip(a?.title, 200)} (${when})${desc ? ' — ' + desc : ''}`;
    });
    const used: string[] = Array.isArray(body?.providers?.used) ? body.providers.used.map((p: any) => p?.name).filter(Boolean) : [];
    const via = used.length ? `merged from ${used.join(', ')}; ` : '';
    return (
      `NEWS DIGEST (retrieved ${retrieved}; ${via}latest available at fetch time, last 7 days, not point-in-time; undated items listed last):\n` +
      lines.join('\n')
    );
  } catch (e: any) {
    return `NEWS DATA UNAVAILABLE: ${e?.message ?? e}`;
  }
}

async function fetchRedditDigest(symbol: string): Promise<string> {
  const base = REDDIT_URL();
  if (!base) return 'SOCIAL DATA UNAVAILABLE: REDDIT_SERVICE_URL not configured';
  const retrieved = new Date().toISOString();
  try {
    const body = await getJson(
      `${base}/api/search?query=${encodeURIComponent(symbol)}&timeframe=week&limit=15`
    );
    const posts: any[] = body?.data?.posts ?? body?.posts ?? body?.data ?? [];
    if (!Array.isArray(posts) || posts.length === 0) {
      return 'SOCIAL DATA UNAVAILABLE: no posts returned';
    }
    const lines = posts.slice(0, 15).map(p => {
      const sub = p?.subreddit ? `r/${p.subreddit}` : 'reddit';
      return `- [${sub}] ${clip(p?.title, 200)} (score ${p?.score ?? 'n/a'}, comments ${p?.num_comments ?? p?.numComments ?? 'n/a'})`;
    });
    return `SOCIAL DIGEST (retrieved ${retrieved}; last week):\n` + lines.join('\n');
  } catch (e: any) {
    return `SOCIAL DATA UNAVAILABLE: ${e?.message ?? e}`;
  }
}

async function fetchSentiSenseDigest(symbol: string): Promise<string> {
  const base = REDDIT_URL();
  if (!base) return 'SOCIAL DATA UNAVAILABLE: social service URL not configured';
  const retrieved = new Date().toISOString();
  try {
    const body = await getJson(`${base}/api/sentisense/${encodeURIComponent(symbol)}`);
    const d = body?.data;
    const s = d?.score;
    const docs: any[] = Array.isArray(d?.documents) ? d.documents : [];
    if (!s && docs.length === 0) return 'SOCIAL DATA UNAVAILABLE: SentiSense returned no data';
    const out: string[] = [
      `SOCIAL DIGEST via SentiSense (retrieved ${d?.fetchedAt ?? retrieved}; end-of-day data, may lag intraday moves):`
    ];
    if (d?.isPreview) out.push('NOTE: SentiSense free-tier PREVIEW slice, not full coverage.');
    if (s) {
      out.push(
        `SentiSense Score (-100 bearish .. +100 bullish): latest ${s.latest?.score} on ${s.latest?.date}; 7-day avg ${s.avg7d}` +
          (s.avgPrev7d !== null && s.avgPrev7d !== undefined ? `; prior 7-day avg ${s.avgPrev7d}` : '') +
          `; latest day mentions: bull ${s.latest?.bull ?? 'n/a'}, bear ${s.latest?.bear ?? 'n/a'} of ${s.latest?.directional ?? 'n/a'} directional`
      );
      if (s.latestIsPartialDay) out.push('NOTE: the latest day is a PARTIAL day (very few mentions so far); weight the 7-day average and prior full days, not the latest score.');
      out.push('Recent daily scores: ' + (s.recent ?? []).map((r: any) => `${r.date} ${r.score}`).join(', '));
    }
    if (docs.length) {
      out.push('Recent posts/articles driving sentiment (sentiment -1..+1, reliability 0..1):');
      for (const x of docs.slice(0, 12)) {
        out.push(`- [${x.source}] ${x.tickerSentiment ?? 'n/a'} (avg ${x.averageSentiment}, rel ${x.reliability}) ${x.published?.slice(0, 10) ?? ''} ${x.url}`);
      }
    }
    return out.join('\n');
  } catch (e: any) {
    return `SOCIAL DATA UNAVAILABLE: ${e?.message ?? e}`;
  }
}

const ASSETFEED_MAX_CHARS = 700;
const ASSETFEED_RECENT_DAYS = 7;
// The social service answers this route after at most four requests to the vendor (mentions, the retry as an ETF,
// the index and its retry), each of them 8 seconds. This waits longer than that, so a slow vendor is answered
// instead of cut off: a cut-off answer would cost a credit and be thrown away.
const ASSETFEED_TIMEOUT_MS = 45000;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'n/a');

// The unit is the one piece of the vendor's own wording that reaches the analyst prompt, so only a scale
// description is passed on: a label from a fixed vocabulary, optionally with "number = phrase" pairs that say what
// the scale means. Anything else is dropped, and the block says the unit is not stated.
const UNIT_LABEL_WORDS = new Set([
  'index', 'point', 'points', 'score', 'z-score', 'zscore', 'sentiment', 'percent', 'percentage', 'ratio',
  'count', 'counts', 'mentions', 'posts', 'value', 'values', 'level', 'unit', 'units', 'net', 'gross',
  'total', 'breadth', 'volume', 'price', 'close', 'average', 'avg', 'daily', 'per', 'day', 'days', 'raw',
  'adjusted', 'the', 'of', 'in', 'on', 'a', 'an', 'and', 'or', 'to', 'from', 'with', 'at', 'by', 'is', 'are'
]);
const UNIT_SCALE_WORDS = new Set([
  'bullish', 'bearish', 'neutral', 'oversold', 'overbought', 'very', 'slightly', 'extremely', 'moderately',
  'strongly', 'weakly', 'high', 'low', 'max', 'min', 'flat', 'positive', 'negative', 'zero', 'one', 'ten',
  'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred'
]);

/** The unit when it reads as a scale description, otherwise null. */
function safeUnit(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text || text.length > 120) return null;
  const m = /^([^(]{1,60}?)(?:\s*\(([^)]{1,60})\))?$/.exec(text);
  if (!m) return null;
  const label = m[1] ?? '';
  const scale = m[2];
  const labelWords = label.toLowerCase().split(/[^a-z0-9.+-]+/).filter(Boolean);
  if (!labelWords.length || labelWords.length > 4 || !labelWords.every((w) => UNIT_LABEL_WORDS.has(w))) return null;
  if (scale === undefined) return label.trim();
  const pairs = scale.split(',');
  if (!pairs.length || pairs.length > 3) return null;
  for (const pair of pairs) {
    const pm = /^\s*(-?\d+(?:\.\d+)?)\s*=\s*([A-Za-z][A-Za-z ]{0,30}?)\s*$/.exec(pair);
    if (!pm) return null;
    const words = (pm[2] ?? '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (!words.length || words.length > 3 || !words.every((w) => UNIT_SCALE_WORDS.has(w))) return null;
  }
  return text;
}

/**
 * AssetFeed block: daily counts of posts mentioning the stock, and the AssetFeed sentiment index, as plain facts.
 * 4 to 6 lines, at most ASSETFEED_MAX_CHARS characters. The dates used are always stated: the newest complete day
 * can be a day or more back. The index unit is whatever the response says; no scale is assumed here.
 * The header time is the data's own fetchedAt; without a valid one it says "digest built" with the time `retrieved`.
 */
export function formatAssetFeedBlock(data: any, retrieved: string): string {
  const m = data?.mentions;
  const ix = data?.index;
  const sym = clip(data?.symbol, 12) || 'this stock';
  const fetchedAt =
    typeof data?.fetchedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(data.fetchedAt) && !Number.isNaN(Date.parse(data.fetchedAt))
      ? data.fetchedAt
      : null;
  const stamp = fetchedAt ? `retrieved ${fetchedAt}` : `digest built ${retrieved}`;

  let mentions = `Posts mentioning ${sym}: ${num(m?.latestMentions)} on ${m?.latestDate}; `;
  if (m?.avgPrevMentions === null || m?.avgPrevMentions === undefined) {
    mentions += 'no earlier days to compare';
  } else {
    mentions += `average of the ${m.daysUsed} days before: ${num(m.avgPrevMentions)}; `;
    mentions += m.ratio === null || m.ratio === undefined ? 'ratio not defined (average is 0)' : `latest divided by that average: ${num(m.ratio)}`;
  }

  const index = ix
    ? `AssetFeed sentiment index: latest ${num(ix.latestValue)} (${safeUnit(ix.unit) || 'unit not stated'}) on ${ix.latestDate}`
    : 'AssetFeed sentiment index: no value in this window';

  const build = (days: number): string => {
    const lines = [
      `SOCIAL DIGEST via AssetFeed (${stamp}; daily counts, latest complete day ${m?.latestDate}, may lag by a day or more):`,
      mentions,
      index,
      'Recent daily mention counts: ' + (m?.recent ?? []).slice(-days).map((p: any) => `${p?.date} ${num(p?.mentions)}`).join(', ')
    ];
    const recentIndex: any[] = Array.isArray(ix?.recent) ? ix.recent.slice(-days) : [];
    if (recentIndex.length > 1) lines.push('Recent index values: ' + recentIndex.map(p => `${p?.date} ${num(p?.value)}`).join(', '));
    return lines.join('\n');
  };
  // Fewer recent days until it fits.
  for (let days = ASSETFEED_RECENT_DAYS; days > 1; days--) {
    const text = build(days);
    if (text.length <= ASSETFEED_MAX_CHARS) return text;
  }
  return build(1).slice(0, ASSETFEED_MAX_CHARS);
}

/**
 * The AssetFeed block; one "AssetFeed: ..." line when the key, the window or the requests left stop it, so the
 * user learns why; or null when there is nothing to add: not configured, service or network error, or no data.
 * Null is deliberate. A failure here must not put UNAVAILABLE text into the digest, because the social analyst
 * and the data-quality guard read that text as missing social data, and AssetFeed is only an optional extra.
 */
export async function fetchAssetFeedBlock(symbol: string): Promise<string | null> {
  const base = REDDIT_URL();
  if (!base) return null;
  const retrieved = new Date().toISOString();
  // The route spends the AssetFeed key's credits, so it takes the internal service key: without it the service asks
  // nothing. The AssetFeed key itself stays in the social service.
  const key = process.env.REDDIT_SERVICE_API_KEY;
  if (!key) {
    // Not configured on this side: the source is off. It is said in the log, not in the digest, so no internal
    // setting ends up in an analyst prompt or in the report the user reads.
    logger.warn('AssetFeed is on but REDDIT_SERVICE_API_KEY is not set, so the AssetFeed block is left out');
    return null;
  }
  try {
    // Not getJson: a refusal comes with an error status and its reason is in the body.
    const res = await fetch(`${base}/api/assetfeed/${encodeURIComponent(symbol)}`, {
      headers: { 'x-api-key': key },
      signal: AbortSignal.timeout(ASSETFEED_TIMEOUT_MS)
    });
    const body: any = await res.json();
    if (!res.ok) return typeof body?.notice === 'string' ? clip(body.notice, 200) : null;
    const m = body?.data?.mentions;
    if (body?.success !== true || typeof m?.latestDate !== 'string' || typeof m?.latestMentions !== 'number') return null;
    const block = formatAssetFeedBlock(body.data, retrieved);
    return typeof body.data.notice === 'string' ? `${block}\n${clip(body.data.notice, 200)}` : block;
  } catch {
    return null;
  }
}

// SentiSense is the primary social source; Reddit is kept as a fallback only.
export async function fetchSocialDigest(symbol: string): Promise<string> {
  // SentiSense allows 1,000 requests a month and a stock costs three, so only real runs (the nightly run and requests
  // from the app) may use it. They set SOCIAL_DATA=live; tests, evaluations and runs by hand go without.
  if (!liveRun()) {
    return 'SOCIAL DATA UNAVAILABLE: not requested for this run (test runs do not use the monthly SentiSense allowance)';
  }
  // SentiSense only: Reddit is no longer supported, so there is no fallback.
  // AssetFeed (optional, on with ASSETFEED_DIGEST=on): its block is added after the SentiSense text, when it has data.
  const assetFeedOn = process.env.ASSETFEED_DIGEST === 'on';
  const [sentiSense, assetFeed] = await Promise.all([fetchSentiSenseDigest(symbol), assetFeedOn ? fetchAssetFeedBlock(symbol) : null]);
  if (!assetFeed) return sentiSense;
  // With SentiSense unavailable the block stands alone, so its unavailable line is not carried along.
  // A refusal line alone is not data, so then the unavailable line stays.
  if (sentiSense.startsWith('SOCIAL DATA UNAVAILABLE') && assetFeed.startsWith('SOCIAL DIGEST')) return assetFeed;
  return `${sentiSense}\n\n${assetFeed}`;
}