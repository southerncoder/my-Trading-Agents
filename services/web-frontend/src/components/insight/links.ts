/** Turns the things a model write-up mentions into links, so an insight can point at the numbers behind it. Pure, no React. */

export interface InsightLink {
  /** The word or phrase to look for. */
  match: string
  /** Where it goes: an in-page anchor such as "#wk-results", or a route. */
  href: string
  /** Case-sensitive. Use for tickers, so "KO" links but "ko" does not. */
  exact?: boolean
}

export interface InsightSegment {
  text: string
  href?: string
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** Splits text into plain and linked pieces. Whole words only; where two matches overlap the longer one wins. `firstOnly` links just the first mention of each target, so a repeated word does not turn the paragraph blue. */
export function linkSegments(text: string, links: InsightLink[], opts: { firstOnly?: boolean } = {}): InsightSegment[] {
  if (!text) return []
  const hits: { start: number; end: number; href: string }[] = []
  for (const l of links) {
    if (!l.match) continue
    const re = new RegExp(`(?<![A-Za-z0-9])${escape(l.match)}(?![A-Za-z0-9])`, l.exact ? 'g' : 'gi')
    for (const m of text.matchAll(re)) {
      hits.push({ start: m.index, end: m.index + m[0].length, href: l.href })
      if (opts.firstOnly) break
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start))
  const out: InsightSegment[] = []
  let at = 0
  for (const h of hits) {
    if (h.start < at) continue
    if (h.start > at) out.push({ text: text.slice(at, h.start) })
    out.push({ text: text.slice(h.start, h.end), href: h.href })
    at = h.end
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}
