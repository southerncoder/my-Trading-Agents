import { describe, expect, it } from 'vitest'
import { loadStockMedia, pickArticles, pickSocial, pickTraders, titleFromUrl } from './stock-media.js'

describe('titleFromUrl', () => {
  it('turns the slug into words', () => {
    expect(titleFromUrl('https://www.fool.com/investing/2026/11/23/as-tech-stocks-crash-is-berkshire-a-safe-haven/?x=1')).toBe(
      'As tech stocks crash is berkshire a safe haven',
    )
    expect(titleFromUrl('https://finance.yahoo.com/markets/stocks/articles/coca-cola-company-names-david-213000723.html')).toBe(
      'Coca cola company names david',
    )
  })
  it('falls back to the site name', () => {
    expect(titleFromUrl('https://example.com/a/1')).toBe('example.com')
  })
  it('never passes an opaque code or video id off as a headline', () => {
    const gnews = 'https://news.google.com/rss/articles/CBMirgFBVV95cUxOT0k0WHNmMTlENGVHajBYaG96VUxkcmN1d2RrcHEtbG13RlFFN3dmSzNGNnNGVW9a?oc=5'
    expect(titleFromUrl(gnews)).toBe('Google News story (headline not available)')
    expect(titleFromUrl('https://youtu.be/4xTZe0wK3mE')).toBe('Video on YouTube (title not available)')
    expect(titleFromUrl('https://www.youtube.com/watch?v=4xTZe0wK3mE')).toBe('Video on YouTube (title not available)')
    expect(titleFromUrl('https://x.com/udderbruva/status/2126338157314531592')).toBe('Post on X (text not available)')
    expect(titleFromUrl('https://twitter.com/someone/status/123456789012')).toBe('Post on X (text not available)')
  })
  it('still reads real slugs on sites that also host opaque links', () => {
    expect(titleFromUrl('https://www.youtube.com/watch/kraft-heinz-split-explained-in-five-minutes')).toBe('Kraft heinz split explained in five minutes')
    expect(titleFromUrl('https://news.google.com/stories/kraft-heinz-breakup-what-investors-should-know')).toBe('Kraft heinz breakup what investors should know')
  })
  it('treats a single long mixed-case token on any site as a code, not words', () => {
    expect(titleFromUrl('https://example.com/a/Zk3Qp9TnR2xLw8VbY4')).toBe('example.com')
  })
})

describe('pickArticles', () => {
  it('keeps real links, newest first, once each', () => {
    const body = {
      data: {
        articles: [
          { title: 'Old', url: 'https://a.com/1', source: { name: 'A' }, publishedAt: '2026-11-20T00:00:00Z' },
          { title: 'New', url: 'https://b.com/2', source: { name: 'B' }, publishedAt: '2026-11-23T00:00:00Z', urlToImage: 'javascript:x' },
          { title: 'Dup', url: 'https://a.com/1' },
          { title: 'Bad', url: 'ftp://x' },
        ],
      },
    }
    const out = pickArticles(body)
    expect(out.map((a) => a.title)).toEqual(['New', 'Old'])
    expect(out[0].image).toBeUndefined()
  })
})

describe('pickSocial', () => {
  it('reads the daily scores and documents', () => {
    const s = pickSocial({
      data: {
        score: { avg7d: 3.8, recent: [{ date: '2026-11-23', score: -24.6, bull: 30, bear: 46 }] },
        documents: [{ source: 'NEWS', url: 'https://www.fool.com/x/as-tech-stocks-crash-today/', averageSentiment: 0.28, tickerSentiment: 'POSITIVE' }],
      },
    })!
    expect(s.days[0]).toEqual({ date: '2026-11-23', score: -24.6, bull: 30, bear: 46 })
    expect(s.docs[0]).toMatchObject({ domain: 'fool.com', stance: 'POSITIVE', title: 'As tech stocks crash today' })
  })
  it('is null when empty', () => {
    expect(pickSocial({ data: {} })).toBeNull()
  })
})

describe('loadStockMedia', () => {
  it('caches a complete answer and retries a failed one', async () => {
    let calls = 0
    const deps = {
      newsUrl: 'http://n',
      socialUrl: 'http://s',
      fetchText: async (u: string) => {
        calls++
        if (u.includes('/api/sentisense/')) return JSON.stringify({ data: { score: { recent: [] }, documents: [] } })
        return JSON.stringify({ data: { articles: [{ title: 'T', url: 'https://x.com/a' }] } })
      },
    }
    const a = await loadStockMedia(deps, 'ZZZ', 1000)
    expect(a.articles).toHaveLength(1)
    await loadStockMedia(deps, 'ZZZ', 2000)
    expect(calls).toBe(3)

    const failing = { ...deps, fetchText: async () => Promise.reject(new Error('down')) }
    const b = await loadStockMedia(failing, 'YYY', 1000)
    expect(b.articlesError).toBeTruthy()
    await loadStockMedia(failing, 'YYY', 2000).catch(() => null)
  })
})

describe('pickSocial stories', () => {
  it('reads SentiSense story titles, newest first, with a link', () => {
    const s = pickSocial({
      data: {
        stories: [
          { id: 'a-story-12022026', cluster: { title: 'Older story' }, brokeAt: 1764640000, impactScore: 2.5 },
          { id: 'b-story-12032026', cluster: { title: 'Newer story' }, brokeAt: 1764726400 },
          { id: 'no-title', cluster: {} },
        ],
      },
    })!
    expect(s.stories.map((x) => x.title)).toEqual(['Newer story', 'Older story'])
    expect(s.stories[1]).toMatchObject({ url: 'https://app.sentisense.ai/stories/a-story-12022026', impact: 2.5 })
    expect(s.stories[0].published).toBe(new Date(1764726400 * 1000).toISOString())
  })
  it('is not empty when only stories came back', () => {
    expect(pickSocial({ data: { stories: [{ id: 'x', cluster: { title: 'Only story' } }] } })).not.toBeNull()
  })
})

describe('pickTraders', () => {
  const msg = (id: number, body: string, basic?: string, user = 'trader1') => ({
    id,
    body,
    created_at: '2026-12-03T23:19:56Z',
    user: { username: user },
    entities: { sentiment: basic ? { basic } : null },
  })
  it('keeps readable posts with a link to each, and counts the tagged mood across all of them', () => {
    const t = pickTraders({
      symbol: { watchlist_count: 698839 },
      messages: [msg(1, '$NVDA I had said all day &amp; it&#39;s true', 'Bullish'), msg(2, '  ', 'Bearish'), msg(3, 'Cheap here', 'Bearish', 'bob'), msg(4, 'No tag')],
    })!
    expect(t.posts.map((p) => p.id)).toEqual([1, 3, 4])
    expect(t.posts[0].body).toBe("$NVDA I had said all day & it's true")
    expect(t.posts[1]).toMatchObject({ stance: 'Bearish', url: 'https://stocktwits.com/bob/message/3' })
    expect(t.posts[2].stance).toBeUndefined()
    expect(t).toMatchObject({ bullish: 1, bearish: 1, untagged: 1, watchers: 698839 })
  })
  it('shortens very long posts and is null when there are none', () => {
    const t = pickTraders({ messages: [msg(1, 'word '.repeat(200), 'Bullish')] })!
    expect(t.posts[0].body.length).toBeLessThanOrEqual(401)
    expect(pickTraders({ messages: [] })).toBeNull()
    expect(pickTraders({ errors: [{ message: 'rate limit' }] })).toBeNull()
  })
  it('never cuts an emoji in half when it shortens a post: a lone surrogate made Postgres refuse the whole night', () => {
    // 399 letters, then a two-unit emoji straddling the 400 limit, then more text: the old cut kept only its first half
    const t = pickTraders({ messages: [msg(1, `${'a'.repeat(399)}\u{1F4C8} and a good deal more to say after it`, 'Bullish')] })!
    const body = t.posts[0].body
    expect(body.endsWith('…')).toBe(true)
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(body)).toBe(false)
    expect(JSON.stringify(t)).not.toMatch(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i)
  })
})
