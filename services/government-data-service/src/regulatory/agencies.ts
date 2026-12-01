/**
 * Public regulator data about a company: FDA enforcement reports (recalls) and CFPB consumer complaints.
 * Neither needs a key. openFDA allows 240 requests a minute and 1000 a day without one, so callers cache.
 */
/** Loose on purpose: the agencies' responses are read defensively, field by field. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export type GetJson = (url: string) => Promise<Json>;

export interface RegulatoryFinding {
  source: 'fda-drug' | 'fda-device' | 'fda-food' | 'cfpb';
  /** True when it deserves attention on its own (level is alert or watch). */
  flag: boolean;
  level: 'alert' | 'watch' | 'info';
  text: string;
  /** Plain-English reason a non-specialist should care, or why it is only context. */
  why: string;
}

const WHY_CLASS_I =
  "Class I is the FDA's most serious recall category: using the product could cause serious injury or death. It can bring lawsuits, lost sales and tighter regulation.";
const WHY_RECALL_ROUTINE =
  'Most recalls are lower-risk (Class II or III) and common for large manufacturers. They matter only if they repeat or grow more serious.';
const WHY_CFPB_SURGE =
  'Complaints to the CFPB rose sharply. A surge can reveal a product or service failure and often comes before fines, refunds or other enforcement action.';
const WHY_CFPB_CALM = 'Large banks and lenders always draw many complaints; the count only matters when it jumps.';

export const fetchJson: GetJson = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'TradingAgents/1.0 (research)', Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return res.json();
};

const compact = (iso: string) => iso.replace(/-/g, '');
const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
const dashed = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export interface FdaFinding extends RegulatoryFinding {
  count: number;
  classI: number;
  latest: string;
}

interface FdaRow {
  recall_number?: string;
  classification?: string;
  report_date?: string;
  reason_for_recall?: string;
  product_description?: string;
}

/** FDA enforcement reports naming `firm` as the recalling firm in the 90 days up to `asOf`. */
export async function fdaRecalls(
  source: 'fda-drug' | 'fda-device' | 'fda-food',
  firm: string,
  asOf: string,
  getJson: GetJson = fetchJson,
): Promise<FdaFinding | undefined> {
  const kind = source.slice(4);
  const search = `recalling_firm:"${firm}" AND report_date:[${compact(shift(asOf, -90))} TO ${compact(asOf)}]`;
  const url = `https://api.fda.gov/${kind}/enforcement.json?search=${encodeURIComponent(search)}&limit=100&sort=report_date:desc`;
  let rows: FdaRow[];
  try {
    const body = await getJson(url);
    rows = (body.results ?? []) as FdaRow[];
    // Only the newest 100 rows come back. If more match, an older Class I recall could be missing, so this is not a complete answer.
    const total = body.meta?.results?.total;
    if (typeof total === 'number' && total > rows.length) throw new Error(`FDA results truncated: ${rows.length} of ${total}`);
  } catch (error) {
    if ((error as { status?: number }).status === 404) return undefined; // the API's way of saying "no matches"
    throw error;
  }
  const distinct = new Map<string, FdaRow>();
  for (const r of rows) distinct.set(r.recall_number ?? r.product_description ?? String(distinct.size), r);
  if (!distinct.size) return undefined;
  const list = [...distinct.values()];
  const classI = list.filter((r) => r.classification === 'Class I').length;
  const latest = dashed(list.map((r) => r.report_date ?? '').sort().pop() ?? '');
  const reasons = new Map<string, number>();
  for (const r of list) {
    const key = (r.reason_for_recall ?? '').split(/[:;.]/)[0]!.trim();
    if (key) reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  const topFull = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const top = topFull && topFull.length > 80 ? `${topFull.slice(0, 80).trimEnd()}…` : topFull;
  const n = list.length;
  const text =
    `${n} FDA ${kind} recall${n === 1 ? '' : 's'} in the last 90 days` +
    (classI ? `, ${classI} Class I (most serious)` : ', none Class I') +
    `; latest ${latest}` +
    (top ? `; most common reason: ${top}` : '');
  return {
    source, count: n, classI, latest, text,
    flag: classI > 0,
    level: classI > 0 ? 'alert' : 'info',
    why: classI > 0 ? WHY_CLASS_I : WHY_RECALL_ROUTINE,
  };
}

/** A surge: at least 1.5x the previous 90 days, with enough complaints that it is not small-number noise. */
export function cfpbFlag(current: number, prior: number): boolean {
  return current >= 100 && prior > 0 && current >= prior * 1.5;
}

export interface CfpbFinding extends RegulatoryFinding {
  company: string;
  current: number;
  prior: number;
}

const CFPB = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/';

/** CFPB consumer complaints about the company matching `name`: last 90 days against the 90 before. */
export async function cfpbComplaints(name: string, asOf: string, getJson: GetJson = fetchJson): Promise<CfpbFinding | undefined> {
  const from = shift(asOf, -90);
  const first = await getJson(`${CFPB}?search_term=${encodeURIComponent(name)}&field=company&size=0&date_received_min=${from}&date_received_max=${asOf}`);
  const top = first?.aggregations?.company?.company?.buckets?.[0] as { key: string; doc_count: number } | undefined;
  if (!top || !top.doc_count) return undefined;
  const prev = await getJson(
    `${CFPB}?company=${encodeURIComponent(top.key)}&size=0&date_received_min=${shift(from, -90)}&date_received_max=${from}`,
  );
  const prior = Number(prev?.hits?.total?.value ?? 0);
  const issue = first?.aggregations?.issue?.issue?.buckets?.[0]?.key as string | undefined;
  const change = prior > 0 ? ` (${top.doc_count >= prior ? '+' : ''}${Math.round(((top.doc_count - prior) / prior) * 100)}% vs the 90 days before)` : '';
  const text = `${top.doc_count} CFPB complaints in the last 90 days${change}${issue ? `; most common: ${issue}` : ''}`;
  const surge = cfpbFlag(top.doc_count, prior);
  return {
    source: 'cfpb', company: top.key, current: top.doc_count, prior, text,
    flag: surge,
    level: surge ? 'watch' : 'info',
    why: surge ? WHY_CFPB_SURGE : WHY_CFPB_CALM,
  };
}
