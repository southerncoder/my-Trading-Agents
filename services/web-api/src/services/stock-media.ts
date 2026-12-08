/**
 * Reading material for a stock page: news articles (news-aggregator, all providers merged) and the social
 * sentiment feed (SentiSense daily scores plus the documents behind them). Every item carries its link.
 * Cached per ticker, because the news providers have daily quotas.
 */

import { loadShortVolume, type ShortDay } from './short-volume.js'
import { cutText } from './text.js'

export type { ShortDay }

export interface Article {
  title: string
  url: string
  source: string
  published?: string
  description?: string
  image?: string
}

export interface SocialDoc {
  url: string
  domain: string
  /** Words taken from the link's address (SentiSense gives no headline). */
  title: string
  kind: string
  published?: string
  sentiment?: number
  stance?: string
}

export interface SentimentDay {
  date: string
  score: number
  bull: number
  bear: number
}

/** A story SentiSense wrote about a stock: its own title over clustered coverage, never a publisher headline. */
export interface SocialStory {
  title: string
  url: string
  published?: string
  impact?: number
}

/** One StockTwits post: a trader's own words, with the mood they tagged it (if any). */
export interface TraderPost {
  id: number
  user: string
  body: string
  published: string
  stance?: 'Bullish' | 'Bearish'
  url: string
}

export interface Traders {
  posts: TraderPost[]
  /** Counted over the whole page StockTwits returned, not only the posts shown. */
  bullish: number
  bearish: number
  untagged: number
  watchers?: number
}

export interface StockMedia {
  articles: Article[]
  articlesError?: string
  social: { days: SentimentDay[]; avg7d?: number; docs: SocialDoc[]; stories: SocialStory[] } | null
  socialError?: string
  traders: Traders | null
  tradersError?: string
  /** Share of each day's trading sold short, last 20 trading days (FINRA). Trade volume, not short interest. */
  shortVolume: ShortDay[] | null
  fetchedAt: string
}

export interface MediaDeps {
  newsUrl: string
  socialUrl: string
  /** StockTwits' public stream; no key needed. */
  stocktwitsUrl?: string
  /** FINRA's file host. Short volume is skipped when this is not given. */
  finraUrl?: string
  fetchText: (url: string) => Promise<string>
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

const isHttp = (u?: string): u is string => !!u && /^https?:\/\//i.test(u)

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** A word as it appears in a readable slug: "stocks", "Berkshire", "MindControl". Random codes ("FBVV95cUx") are not. */
const WORDLIKE = /^(?:[A-Z]?[a-z]+)(?:[A-Z][a-z]+)*$|^\d{1,4}$/

/** True when most of the pieces look like words, so a link's slug can stand in for a headline. */
function readable(words: string): boolean {
  const tokens = words.split(' ').filter(Boolean)
  if (tokens.length === 0) return false
  if (tokens.length === 1) return /^[a-z]{8,}$/.test(tokens[0])
  return tokens.filter((t) => WORDLIKE.test(t)).length / tokens.length >= 0.7
}

/** What to call a link that has no readable slug: say what kind of thing it is instead of showing a code. */
function opaqueLabel(url: string): string {
  const host = domainOf(url)
  if (host === 'news.google.com') return 'Google News story (headline not available)'
  if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'Video on YouTube (title not available)'
  if (host === 'x.com' || host === 'twitter.com') return 'Post on X (text not available)'
  return host
}

/**
 * "as-tech-stocks-crash-is-berkshire-a-safe-haven" -> "As tech stocks crash is berkshire a safe haven".
 * Links with no readable slug (Google News codes, video ids, social posts) get a plain label, never the code.
 */
export function titleFromUrl(url: string): string {
  let path: string
  try {
    path = new URL(url).pathname
  } catch {
    return url
  }
  const parts = path.split('/').filter(Boolean)
  const slug = [...parts].reverse().find((p) => /[a-z]{3,}[-_][a-z]{3,}/i.test(p)) ?? parts[parts.length - 1] ?? ''
  let decoded = slug
  try {
    decoded = decodeURIComponent(slug)
  } catch {
    /* keep the raw slug */
  }
  const words = decoded
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b[0-9a-f]{8,}\b|\b\d{5,}\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (words.length < 8 || !readable(words)) return opaqueLabel(url)
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Articles from the news-aggregator response: real links only, newest first, one per address. */
export function pickArticles(body: unknown): Article[] {
  const seen = new Set<string>()
  const out: Article[] = []
  for (const a of arr(obj(obj(body).data).articles).map(obj)) {
    const url = str(a.url)
    const title = str(a.title)
    if (!isHttp(url) || !title || seen.has(url)) continue
    seen.add(url)
    const source = str(obj(a.source).name) ?? str(a.source) ?? domainOf(url)
    const image = str(a.urlToImage)
    out.push({
      title,
      url,
      source,
      published: str(a.publishedAt),
      description: str(a.description)?.replace(/^#+\s*/gm, '').replace(/\s+/g, ' ').slice(0, 280),
      image: isHttp(image) ? image : undefined,
    })
  }
  return out.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
}

/** Daily scores and linked documents from the social-sentiment SentiSense response. */
export function pickSocial(body: unknown): StockMedia['social'] {
  const d = obj(obj(body).data)
  const score = obj(d.score)
  const days = arr(score.recent)
    .map(obj)
    .map((x) => ({ date: str(x.date) ?? '', score: num(x.score) ?? NaN, bull: num(x.bull) ?? 0, bear: num(x.bear) ?? 0 }))
    .filter((x) => x.date && Number.isFinite(x.score))
  const seen = new Set<string>()
  const docs: SocialDoc[] = []
  for (const x of arr(d.documents).map(obj)) {
    const url = str(x.url)
    if (!isHttp(url) || seen.has(url)) continue
    seen.add(url)
    docs.push({
      url,
      domain: domainOf(url),
      title: titleFromUrl(url),
      kind: str(x.source) ?? 'NEWS',
      published: str(x.published),
      sentiment: num(x.averageSentiment),
      stance: str(x.tickerSentiment),
    })
  }
  const stories = arr(d.stories)
    .map(obj)
    .map((s): (SocialStory & { at: number }) | null => {
      const id = str(s.id) ?? str(obj(s.cluster).id)
      const title = str(obj(s.cluster).title) ?? str(s.title)
      if (!id || !title) return null
      const raw = s.brokeAt
      const ms = typeof raw === 'number' ? (raw < 1e12 ? raw * 1000 : raw) : typeof raw === 'string' ? Date.parse(raw) : NaN
      return {
        title,
        url: `https://app.sentisense.ai/stories/${encodeURIComponent(id)}`,
        published: Number.isFinite(ms) ? new Date(ms).toISOString() : undefined,
        impact: num(s.impactScore),
        at: Number.isFinite(ms) ? ms : 0,
      }
    })
    .filter((s): s is SocialStory & { at: number } => s !== null)
    .sort((a, b) => b.at - a.at)
    .map(({ at: _at, ...s }) => s)
  if (!days.length && !docs.length && !stories.length) return null
  return { days, avg7d: num(score.avg7d), docs, stories }
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" }
const POST_LIMIT = 400

/** StockTwits posts for a stock: readable ones with a link each, plus the tagged mood across the whole page. */
export function pickTraders(body: unknown): Traders | null {
  const b = obj(body)
  const out: TraderPost[] = []
  let bullish = 0
  let bearish = 0
  let untagged = 0
  for (const m of arr(b.messages).map(obj)) {
    const id = num(m.id)
    const user = str(obj(m.user).username)
    const text = str(m.body)?.replace(/&(?:amp|lt|gt|quot|#39|apos);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim()
    const basic = str(obj(obj(m.entities).sentiment).basic)
    const stance = basic === 'Bullish' || basic === 'Bearish' ? basic : undefined
    if (id === undefined || !user || !text) continue
    if (stance === 'Bullish') bullish++
    else if (stance === 'Bearish') bearish++
    else untagged++
    out.push({
      id,
      user,
      body: text.length > POST_LIMIT ? `${cutText(text, POST_LIMIT).trimEnd()}…` : text,
      published: str(m.created_at) ?? '',
      stance,
      url: `https://stocktwits.com/${encodeURIComponent(user)}/message/${id}`,
    })
  }
  if (!out.length) return null
  return { posts: out, bullish, bearish, untagged, watchers: num(obj(b.symbol).watchlist_count) }
}

const TTL_MS = 3 * 60 * 60 * 1000
const cache = new Map<string, { at: number; data: StockMedia }>()

export async function loadStockMedia(d: MediaDeps, ticker: string, now = Date.now()): Promise<StockMedia> {
  const hit = cache.get(ticker)
  if (hit && now - hit.at < TTL_MS) return hit.data
  const [news, social, traders, shorts] = await Promise.allSettled([
    d.fetchText(`${d.newsUrl}/api/financial-news/${encodeURIComponent(ticker)}?lookBackDays=14&pageSize=30`).then((t) => pickArticles(JSON.parse(t))),
    d.fetchText(`${d.socialUrl}/api/sentisense/${encodeURIComponent(ticker)}`).then((t) => pickSocial(JSON.parse(t))),
    d
      .fetchText(`${(d.stocktwitsUrl ?? 'https://api.stocktwits.com').replace(/\/$/, '')}/api/2/streams/symbol/${encodeURIComponent(ticker)}.json`)
      .then((t) => pickTraders(JSON.parse(t))),
    d.finraUrl ? loadShortVolume(d.fetchText, d.finraUrl, ticker, 20, now) : Promise.resolve(null),
  ])
  const data: StockMedia = {
    articles: news.status === 'fulfilled' ? news.value : [],
    articlesError: news.status === 'rejected' ? 'News could not be loaded' : undefined,
    social: social.status === 'fulfilled' ? social.value : null,
    socialError: social.status === 'rejected' ? 'Social sentiment could not be loaded' : undefined,
    traders: traders.status === 'fulfilled' ? traders.value : null,
    tradersError: traders.status === 'rejected' ? 'StockTwits could not be loaded' : undefined,
    shortVolume: shorts.status === 'fulfilled' ? shorts.value : null,
    fetchedAt: new Date(now).toISOString(),
  }
  // News and SentiSense are kept only when complete, so an outage is retried on the next view. StockTwits is
  // left out of that test: it is a free public stream with a request cap, so one that stays down must not
  // make every page view re-run the quota-limited news providers.
  if (news.status === 'fulfilled' && social.status === 'fulfilled') {
    cache.set(ticker, { at: now, data })
    while (cache.size > 200) cache.delete(cache.keys().next().value as string)
  }
  return data
}
