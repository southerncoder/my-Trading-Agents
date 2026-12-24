/**
 * Text digests of the news-aggregator and social-sentiment services.
 * Fetched in code (not by the model) and injected into analyst prompts.
 * On any failure a clearly labelled UNAVAILABLE line is returned so
 * downstream agents and the decision guard can see the gap.
 */

import { requiredEnv } from '../config/required-env';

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

// SentiSense is the primary social source; Reddit is kept as a fallback only.
export async function fetchSocialDigest(symbol: string): Promise<string> {
  // SentiSense allows 1,000 requests a month and a stock costs three, so only real runs (the nightly run and requests
  // from the app) may use it. They set SOCIAL_DATA=live; tests, evaluations and runs by hand go without.
  if (!liveRun()) {
    return 'SOCIAL DATA UNAVAILABLE: not requested for this run (test runs do not use the monthly SentiSense allowance)';
  }
  // SentiSense only: Reddit is no longer supported, so there is no fallback.
  return fetchSentiSenseDigest(symbol);
}