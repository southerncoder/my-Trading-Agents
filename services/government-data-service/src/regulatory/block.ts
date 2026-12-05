import { eightKItem, type FlagLevel } from '../eightk-items.js';
import type { RegulatoryFinding } from './agencies.js';
import type { InsiderSummary } from './insider.js';
import { WHY_OFFICER_EXIT, filingUrl, type OfficerExit } from './officer-change.js';

/** Open-market sales smaller than this are routine diversification, not worth mentioning. */
const NOTABLE_SELL_USD = 25e6;

const WHY_INSIDER_BUY =
  "Insiders buying with their own money on the open market is one of the clearer positive signals: they know the business best and gain nothing from buying unless they expect the stock to rise.";
const WHY_INSIDER_SELL =
  'Executives often sell for taxes, diversification or on a pre-scheduled plan, so sales alone say little. They matter more when they are unusually large, clustered, or made by many insiders at once.';

/** One thing a regulator's data says that an investor may not notice, with the reason it matters. */
export interface Flag {
  level: FlagLevel;
  source: 'sec-8k' | 'sec-form4' | RegulatoryFinding['source'];
  /** One line saying what happened. */
  title: string;
  /** More detail; may be empty. */
  detail: string;
  /** Why a non-specialist should care. Always present. */
  why: string;
  date?: string;
  /** Where to read it at the source: the SEC filing, or the agency's own public search page. */
  url?: string;
}

/** Each agency's own public search page, for findings that come from an agency's data rather than one filing. */
const AGENCY_URL: Record<RegulatoryFinding['source'], string> = {
  'fda-drug': 'https://www.accessdata.fda.gov/scripts/ires/index.cfm',
  'fda-device': 'https://www.accessdata.fda.gov/scripts/ires/index.cfm',
  'fda-food': 'https://www.accessdata.fda.gov/scripts/ires/index.cfm',
  cfpb: 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/',
  nhtsa: 'https://www.nhtsa.gov/recalls',
  'sec-enforcement': 'https://www.sec.gov/enforcement-litigation',
};

interface RecentLike {
  form?: string[];
  filingDate?: string[];
  items?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
}

export interface FlaggedEightK {
  filed: string;
  code: string;
  /** The filing itself, when its address is known. */
  url?: string;
}

/** One entry per flagged item in the 8-Ks filed in the `windowDays` up to `asOf`. */
export function flaggedEightKs(recent: RecentLike | undefined, asOf: string, windowDays: number, cik?: string): FlaggedEightK[] {
  if (!recent?.form || !recent.filingDate) return [];
  const from = new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: FlaggedEightK[] = [];
  recent.form.forEach((form, i) => {
    const filed = recent.filingDate![i];
    if (form !== '8-K' || !filed || filed > asOf || filed < from) return;
    const acc = recent.accessionNumber?.[i];
    const doc = recent.primaryDocument?.[i];
    const url = cik && acc && doc ? filingUrl(cik, acc, doc) : undefined;
    for (const code of (recent.items?.[i] ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      if (eightKItem(code)?.flag) out.push({ filed, code, ...(url ? { url } : {}) });
    }
  });
  return out;
}

const RANK: Record<FlagLevel, number> = { alert: 0, watch: 1, info: 2 };

/** Every flag for a company, most serious first. Information-level flags are kept for the stock page. */
export function regulatoryFlags(a: { eightKs: FlaggedEightK[]; insider?: InsiderSummary; findings: RegulatoryFinding[]; officers?: OfficerExit[]; cik?: string }): Flag[] {
  const flags: Flag[] = [];
  for (const e of a.eightKs) {
    const item = eightKItem(e.code);
    if (!item?.why) continue;
    flags.push({ level: item.level, source: 'sec-8k', title: `8-K ${e.filed}: ${item.label}`, detail: `Item ${e.code}`, why: item.why, date: e.filed, ...(e.url ? { url: e.url } : {}) });
  }
  for (const o of a.officers ?? []) flags.push({ level: 'watch', source: 'sec-8k', title: `8-K ${o.filed}: ${o.role} leaving`, detail: 'Item 5.02', why: WHY_OFFICER_EXIT, date: o.filed, ...(o.url ? { url: o.url } : {}) });
  for (const f of a.findings) flags.push({ level: f.level, source: f.source, title: f.text, detail: '', why: f.why, url: f.url ?? AGENCY_URL[f.source] });
  const ins = a.insider;
  const form4 = a.cik ? { url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${Number(a.cik)}&type=4&owner=include&count=40` } : {};
  if (ins && ins.buys > 0) flags.push({ level: 'watch', source: 'sec-form4', title: `Insiders: ${ins.text}`, detail: '', why: WHY_INSIDER_BUY, ...form4 });
  else if (ins && ins.sells > 0 && ins.sellValue >= NOTABLE_SELL_USD) flags.push({ level: 'info', source: 'sec-form4', title: `Insiders: ${ins.text}`, detail: '', why: WHY_INSIDER_SELL, ...form4 });
  return flags.sort((x, y) => RANK[x.level] - RANK[y.level]); // stable: source order within a level
}

/**
 * The block for an analyst prompt: alerts and watch items, each with the reason it matters. Undefined when
 * there is none, so quiet companies add nothing to the prompt.
 */
export function regulatoryText(flags: Flag[]): string | undefined {
  const shown = flags.filter((f) => f.level !== 'info');
  if (!shown.length) return undefined;
  return [
    'REGULATORY FLAGS (last 90 days). Say in your report which of these matter for the thesis and why:',
    ...shown.flatMap((f) => [`- ${f.level === 'alert' ? 'ALERT' : 'WATCH'}: ${f.title}`, `  Why it matters: ${f.why}`]),
  ].join('\n');
}
