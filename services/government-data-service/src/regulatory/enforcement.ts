/**
 * SEC enforcement actions that name a company: the SEC's public litigation-release and administrative-proceeding
 * feeds. The feeds only carry the latest few weeks, so releases are merged into a cache that grows while the service
 * runs. Titles are just the parties' names, so a company is matched by exact name (or a subsidiary of a multi-word
 * name), never by a shared word, so a wrong alert does not land on the wrong stock.
 */
import { searchName } from './routing.js';
import type { RegulatoryFinding } from './agencies.js';

export interface EnforcementItem {
  id: string;
  title: string;
  link: string;
  date: string;
  kind: 'litigation' | 'admin';
}

export interface EnforcementFinding extends RegulatoryFinding {
  count: number;
  latest: string;
}

const FEEDS: Array<[EnforcementItem['kind'], string]> = [
  ['litigation', 'https://www.sec.gov/enforcement-litigation/litigation-releases/rss'],
  ['admin', 'https://www.sec.gov/enforcement-litigation/administrative-proceedings/rss'],
];

const WHY =
  'The SEC has brought an enforcement action naming the company or one of its subsidiaries. Outcomes range from small fines to large penalties, restated results, leadership changes and lawsuits; read the release to see what is alleged and whether it is already settled.';

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? decode(m[1]!.replace(/<!\[CDATA\[|\]\]>/g, '')) : '';
};

/** The items of an SEC enforcement RSS feed; an unreadable feed gives none. */
export function parseEnforcementFeed(xml: string, kind: EnforcementItem['kind']): EnforcementItem[] {
  const out: EnforcementItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = m[1]!;
    const time = Date.parse(tag(block, 'pubDate'));
    const title = tag(block, 'title');
    const link = tag(block, 'link');
    if (!title || !link || Number.isNaN(time)) continue;
    out.push({ id: tag(block, 'dc:creator') || link, title, link, date: new Date(time).toISOString().slice(0, 10), kind });
  }
  return out;
}

/** The parties a release title names, lower-cased and without legal suffixes. */
export function entityNames(title: string): string[] {
  return title
    .split(/[,;]|\band\b(?=\s+[A-Z])/)
    .map((p) => p.trim().replace(/^and\s+/i, ''))
    .map((p) => {
      const words = searchName(p).split(' ');
      while (words.length > 1 && words[words.length - 1] === 'se') words.pop();
      return words.join(' ');
    })
    .filter(Boolean);
}

const STRUCTURE = new Set([
  'capital', 'services', 'securities', 'bank', 'financial', 'markets', 'europe', 'international', 'usa', 'us', 'america', 'americas',
  'north', 'holdings', 'group', 'co', 'na', 'investments', 'management', 'advisors', 'global', 'ltd', 'limited', 'corp', 'asia', 'pacific',
]);

/** True when a party in `title` is the company itself, or (for a name of two or more words) a subsidiary named in structure words only. */
export function matchesCompany(name: string, title: string): boolean {
  if (!name) return false;
  const multi = name.includes(' ');
  return entityNames(title).some((e) => {
    if (e === name) return true;
    if (!multi || !e.startsWith(`${name} `)) return false;
    return e
      .slice(name.length + 1)
      .split(' ')
      .every((w) => STRUCTURE.has(w));
  });
}

export type GetText = (url: string) => Promise<string>;

export const fetchText: GetText = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'TradingAgents/1.0 (research)', Accept: 'application/rss+xml, application/xml' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return res.text();
};

const REFRESH_MS = 6 * 60 * 60 * 1000;
const seen = new Map<string, EnforcementItem>();
let refreshedAt = 0;

export function resetEnforcementCache() {
  seen.clear();
  refreshedAt = 0;
}

async function refresh(getText: GetText) {
  if (Date.now() - refreshedAt < REFRESH_MS) return;
  const settled = await Promise.allSettled(FEEDS.map(async ([kind, url]) => parseEnforcementFeed(await getText(url), kind)));
  if (settled.every((s) => s.status === 'rejected')) throw new Error('SEC enforcement feeds unavailable');
  for (const s of settled) if (s.status === 'fulfilled') for (const i of s.value) seen.set(`${i.kind}:${i.id}`, i);
  // Only a full refresh is remembered, so a feed that failed is retried on the next call.
  if (settled.every((s) => s.status === 'fulfilled')) refreshedAt = Date.now();
}

const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);

/** Enforcement actions in the 90 days up to `asOf` that name the company (by its search name). */
export async function secEnforcement(name: string, asOf: string, getText: GetText = fetchText): Promise<EnforcementFinding | undefined> {
  await refresh(getText);
  const from = shift(asOf, -90);
  const hits = [...seen.values()].filter((i) => i.date >= from && i.date <= asOf && matchesCompany(name, i.title)).sort((a, b) => b.date.localeCompare(a.date));
  if (!hits.length) return undefined;
  const n = hits.length;
  const ids = hits.slice(0, 3).map((h) => h.id).join(', ');
  const latest = hits[0]!.date;
  return {
    source: 'sec-enforcement',
    flag: true,
    level: 'watch',
    text: `${n} SEC enforcement action${n === 1 ? '' : 's'} naming the company or an affiliate in the last 90 days (${ids}); latest ${latest}, ${hits[0]!.link}`,
    why: WHY,
    count: n,
    latest,
  };
}
