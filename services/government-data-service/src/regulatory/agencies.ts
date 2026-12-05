/**
 * Public regulator data about a company: FDA enforcement reports (recalls) and CFPB consumer complaints.
 * Neither needs a key. openFDA allows 240 requests a minute and 1000 a day without one, so callers cache.
 */
/** Loose on purpose: the agencies' responses are read defensively, field by field. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export type GetJson = (url: string) => Promise<Json>;

export interface RegulatoryFinding {
  source: 'fda-drug' | 'fda-device' | 'fda-food' | 'cfpb' | 'nhtsa' | 'sec-enforcement';
  /** True when it deserves attention on its own (level is alert or watch). */
  flag: boolean;
  level: 'alert' | 'watch' | 'info';
  text: string;
  /** Plain-English reason a non-specialist should care, or why it is only context. */
  why: string;
  /** The agency's own record of what was counted: the exact query behind the finding. */
  url?: string;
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
  const top = topFull && topFull.length > 80 ? `${topFull.slice(0, 80).trimEnd()}\u2026` : topFull;
  const n = list.length;
  const text =
    `${n} FDA ${kind} recall${n === 1 ? '' : 's'} in the last 90 days` +
    (classI ? `, ${classI} Class I (most serious)` : ', none Class I') +
    `; latest ${latest}` +
    (top ? `; most common reason: ${top}` : '');
  return {
    source, count: n, classI, latest, text, url,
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
    url: `${CFPB}?company=${encodeURIComponent(top.key)}&size=25&sort=created_date_desc&date_received_min=${from}&date_received_max=${asOf}`,
    flag: surge,
    level: surge ? 'watch' : 'info',
    why: surge ? WHY_CFPB_SURGE : WHY_CFPB_CALM,
  };
}

const WHY_NHTSA_PARK =
  'The manufacturer told owners to stop driving the vehicle or park it outside, which regulators reserve for a risk of fire or crash. That can mean costly repairs, lost sales, lawsuits and tighter oversight.';
const WHY_NHTSA_ROUTINE =
  'Vehicle recalls are common and many are fixed with a software update or a small part. They matter more when they repeat, cover many vehicles, or involve fire or crash risk.';

export interface NhtsaFinding extends RegulatoryFinding {
  count: number;
  parkIt: number;
  latest: string;
}

interface NhtsaRow {
  NHTSACampaignNumber?: string;
  ReportReceivedDate?: string;
  parkIt?: boolean;
  parkOutSide?: boolean;
}

/** NHTSA writes dates as dd/mm/yyyy. */
const nhtsaDate = (d: string | undefined) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/**
 * Vehicle recalls for a carmaker's brands in the 90 days up to `asOf`. NHTSA only answers per make, model and model
 * year, so this lists the models with recalls for the current and two prior model years, then reads each one. It
 * gives up (throws) past `maxCalls` rather than report a partial check as all-clear.
 */
export async function nhtsaRecalls(makes: string[], asOf: string, getJson: GetJson = fetchJson, maxCalls = 150): Promise<NhtsaFinding | undefined> {
  if (!makes.length) return undefined;
  const year = Number(asOf.slice(0, 4));
  const years = [year + 1, year, year - 1];
  const from = shift(asOf, -90);
  let calls = 0;
  const get = async (url: string) => {
    if (++calls > maxCalls) throw new Error('NHTSA lookup exceeded its call budget');
    return getJson(url);
  };
  const jobs: string[] = [];
  for (const make of makes) {
    for (const y of years) {
      const models = ((await get(`https://api.nhtsa.gov/products/vehicle/models?modelYear=${y}&make=${encodeURIComponent(make)}&issueType=r`)).results ?? []) as Array<{ model?: string }>;
      // NHTSA lists some models as "MODEL 3 (ALL VARIANTS)" but its recall endpoint rejects that spelling.
      for (const model of new Set(models.map((m) => m.model?.replace(/\s*\(all variants\)\s*$/i, '')).filter((m): m is string => !!m))) {
        jobs.push(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${y}`);
      }
    }
  }
  const campaigns = new Map<string, { id: string; date: string; park: boolean }>();
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < jobs.length; i = next++) {
      // NHTSA answers 400 (with an empty result) for a model year it has no recall data for yet, such as next year's.
      const body = await get(jobs[i]!).catch((error) => {
        if ((error as { status?: number }).status === 400) return { results: [] };
        throw error;
      });
      const rows = (body.results ?? []) as NhtsaRow[];
      for (const r of rows) {
        const date = nhtsaDate(r.ReportReceivedDate);
        if (!r.NHTSACampaignNumber || date < from || date > asOf) continue;
        const park = !!(r.parkIt || r.parkOutSide);
        const prev = campaigns.get(r.NHTSACampaignNumber);
        campaigns.set(r.NHTSACampaignNumber, { id: r.NHTSACampaignNumber, date, park: park || !!prev?.park });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  if (!campaigns.size) return undefined;
  const list = [...campaigns.values()];
  const parkIt = list.filter((c) => c.park).length;
  const latest = list.map((c) => c.date).sort().pop() ?? '';
  // The one that most needs a look: a park-it campaign if there is one, otherwise the newest.
  const lead = [...list].sort((a, b) => Number(b.park) - Number(a.park) || b.date.localeCompare(a.date))[0]!;
  const url = `https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=${encodeURIComponent(lead.id)}`;
  const n = list.length;
  const text =
    `${n} vehicle recall${n === 1 ? '' : 's'} in the last 90 days (${makes.join(', ')})` +
    (parkIt ? `, ${parkIt} telling owners to stop driving or park outside` : '') +
    `; latest ${latest}`;
  return { source: 'nhtsa', flag: parkIt > 0, level: parkIt > 0 ? 'alert' : 'info', text, why: parkIt > 0 ? WHY_NHTSA_PARK : WHY_NHTSA_ROUTINE, count: n, parkIt, latest, url };
}