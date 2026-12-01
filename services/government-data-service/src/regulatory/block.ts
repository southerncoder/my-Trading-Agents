import { eightKItem, type FlagLevel } from '../eightk-items.js';
import type { RegulatoryFinding } from './agencies.js';
import type { InsiderSummary } from './insider.js';
import { WHY_OFFICER_EXIT, type OfficerExit } from './officer-change.js';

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
}

interface RecentLike {
  form?: string[];
  filingDate?: string[];
  items?: string[];
}

export interface FlaggedEightK {
  filed: string;
  code: string;
}

/** One entry per flagged item in the 8-Ks filed in the `windowDays` up to `asOf`. */
export function flaggedEightKs(recent: RecentLike | undefined, asOf: string, windowDays: number): FlaggedEightK[] {
  if (!recent?.form || !recent.filingDate) return [];
  const from = new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: FlaggedEightK[] = [];
  recent.form.forEach((form, i) => {
    const filed = recent.filingDate![i];
    if (form !== '8-K' || !filed || filed > asOf || filed < from) return;
    for (const code of (recent.items?.[i] ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      if (eightKItem(code)?.flag) out.push({ filed, code });
    }
  });
  return out;
}

const RANK: Record<FlagLevel, number> = { alert: 0, watch: 1, info: 2 };

/** Every flag for a company, most serious first. Information-level flags are kept for the stock page. */
export function regulatoryFlags(a: { eightKs: FlaggedEightK[]; insider?: InsiderSummary; findings: RegulatoryFinding[]; officers?: OfficerExit[] }): Flag[] {
  const flags: Flag[] = [];
  for (const e of a.eightKs) {
    const item = eightKItem(e.code);
    if (!item?.why) continue;
    flags.push({ level: item.level, source: 'sec-8k', title: `8-K ${e.filed}: ${item.label}`, detail: `Item ${e.code}`, why: item.why, date: e.filed });
  }
  for (const o of a.officers ?? []) flags.push({ level: 'watch', source: 'sec-8k', title: `8-K ${o.filed}: ${o.role} leaving`, detail: 'Item 5.02', why: WHY_OFFICER_EXIT, date: o.filed });
  for (const f of a.findings) flags.push({ level: f.level, source: f.source, title: f.text, detail: '', why: f.why });
  const ins = a.insider;
  if (ins && ins.buys > 0) flags.push({ level: 'watch', source: 'sec-form4', title: `Insiders: ${ins.text}`, detail: '', why: WHY_INSIDER_BUY });
  else if (ins && ins.sells > 0 && ins.sellValue >= NOTABLE_SELL_USD) flags.push({ level: 'info', source: 'sec-form4', title: `Insiders: ${ins.text}`, detail: '', why: WHY_INSIDER_SELL });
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
