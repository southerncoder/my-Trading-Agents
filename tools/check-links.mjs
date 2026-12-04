#!/usr/bin/env node
// Smoke check: every risk flag, headline, story and post the stock page shows must carry a link to its source.
// Usage: node tools/check-links.mjs [baseUrl] [TICKER ...]   (defaults: http://localhost:38400 and a few tickers)
// Exits 1 and lists what has no link, so a regression is caught before it ships.

const isLink = (u) => typeof u === 'string' && /^https?:\/\/\S+$/.test(u)

/** What on one stock page has no usable link. `extras` and `media` are the web-api payloads' `data`. */
export function findUnlinked(extras, media) {
  const bad = []
  const check = (where, label, url) => { if (!isLink(url)) bad.push(`${where}: ${String(label).slice(0, 70)}`) }
  for (const f of extras?.alerts?.flags ?? []) check('flag', f.title, f.url)
  if (extras?.properties) check('properties', extras.properties.form, extras.properties.url)
  for (const a of media?.articles ?? []) check('headline', a.title, a.url)
  for (const d of media?.social?.docs ?? []) check('web document', d.title ?? d.domain, d.url)
  for (const s of media?.social?.stories ?? []) check('story', s.title, s.url)
  for (const p of media?.traders?.posts ?? []) check('trader post', `@${p.user}`, p.url)
  return bad
}

async function main() {
  const [base = 'http://localhost:38400', ...rest] = process.argv.slice(2)
  const tickers = rest.length ? rest : ['PFE', 'NKE', 'F', 'JPM', 'AMZN']
  let failed = 0
  for (const t of tickers) {
    const get = async (kind) => (await (await fetch(`${base}/api/nightly/stock/${t}/${kind}`, { signal: AbortSignal.timeout(170_000) })).json()).data
    try {
      const [extras, media] = [await get('extras'), await get('media')]
      const bad = findUnlinked(extras, media)
      const n = (extras?.alerts?.flags?.length ?? 0) + (media?.articles?.length ?? 0) + (media?.social?.stories?.length ?? 0) + (media?.traders?.posts?.length ?? 0)
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${t}: ${n} items checked${bad.length ? `, ${bad.length} without a link` : ''}`)
      for (const b of bad) console.log(`       ${b}`)
      failed += bad.length
    } catch (e) {
      console.log(`FAIL ${t}: could not load (${e.message})`)
      failed++
    }
  }
  process.exit(failed ? 1 : 0)
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}` || process.argv[1]?.endsWith('check-links.mjs')) main()