/** Pure helpers for brand icons: Simple Icons slugs, favicon URLs and the lettered fallback badge. */

/** Simple Icons slug for a company name, using its rules (+ -> plus, . -> dot, & -> and, accents dropped). */
export function simpleIconSlug(name: string): string {
  const core = name
    .replace(/^the\s+/i, '')
    .replace(/[,.]?\s+(inc|incorporated|corp|corporation|co|company|plc|ltd|limited|holdings?|group|n\.?v|s\.?a|ag)\.?$/i, '')
    .replace(/[,.]?\s+(inc|corp|co|company|holdings?)\.?$/i, '')
    .replace(/\s*&\s*$/, '')
  return core
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\+/g, 'plus')
    .replace(/\./g, 'dot')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '')
}

/**
 * Simple Icons slugs checked to exist (December 2026). A guessed slug that does not exist answers 404, which the
 * browser logs as a network error every time, so only slugs on this list are ever requested; every other company
 * goes straight to its site icon or a lettered badge. Many large brands are absent on purpose (Microsoft, Amazon,
 * Walmart, Exxon, Pfizer...). Add a slug here only after confirming https://cdn.simpleicons.org/<slug> loads.
 */
export const KNOWN_SLUGS: ReadonlySet<string> = new Set(
  (
    'apple nvidia tesla cocacola caterpillar atandt nike netflix spotify intel amd paypal visa mastercard americanexpress ' +
    'bankofamerica goldmansachs wellsfargo target starbucks mcdonalds boeing ford generalmotors uber airbnb shopify ' +
    'snapchat pinterest reddit meta qualcomm cisco dell hp broadcom ups fedex delta unitedairlines americanairlines ' +
    'southwestairlines shell merck abbvie 3m generalelectric johndeere robinhood coinbase square palantir snowflake ' +
    'datadog zoom roku etsy ebay lucid macys google anthropic verizon samsung sony toyota honda volkswagen bmw porsche ' +
    'ferrari kfc burgerking marriott hilton expedia tripadvisor lyft doordash instacart peloton fitbit garmin ea ' +
    'activision epicgames roblox unity okta cloudflare fastly akamai splunk intuit autodesk ansys seagate netapp ' +
    'vmware redhat suse docker'
  ).split(' '),
)

/** Names that guess to a slug with no page, though the brand is there under another word. */
export const SLUG_ALIASES: Readonly<Record<string, string>> = {
  alphabet: 'google',
  metaplatforms: 'meta',
  att: 'atandt',
  squareinc: 'square',
}

/** The Simple Icons slug for a company name, or null when no logo is known to exist. */
export function knownIconSlug(name: string): string | null {
  const guess = simpleIconSlug(name)
  const slug = SLUG_ALIASES[guess] ?? guess
  return KNOWN_SLUGS.has(slug) ? slug : null
}
export const simpleIconUrl = (slug: string) => `https://cdn.simpleicons.org/${encodeURIComponent(slug)}`

/** The site's icon through DuckDuckGo's icon service (the browser asks it, not the company, for the image). */
export const faviconUrl = (domain: string) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`

/** Badge colors: dark enough for white letters (≥ 4.5:1). */
const BADGE = ['#1d4ed8', '#047857', '#b45309', '#7c3aed', '#be123c', '#0e7490', '#4d7c0f', '#9d174d', '#334155', '#c2410c']

export function badgeColor(ticker: string): string {
  let h = 0
  for (const c of ticker) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return BADGE[h % BADGE.length]
}
