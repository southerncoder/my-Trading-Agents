import { describeItems } from '../eightk-items.js';
import type { RegulatoryFinding } from './agencies.js';
import type { InsiderSummary } from './insider.js';

/** Open-market sales smaller than this are routine diversification, not worth the analyst's attention. */
const NOTABLE_SELL_USD = 25e6;

interface RecentLike {
  form?: string[];
  filingDate?: string[];
  items?: string[];
}

export interface FlaggedEightK {
  filed: string;
  items: string;
}

/** 8-Ks filed in the `windowDays` up to `asOf` that carry at least one item worth attention. */
export function flaggedEightKs(recent: RecentLike | undefined, asOf: string, windowDays: number): FlaggedEightK[] {
  if (!recent?.form || !recent.filingDate) return [];
  const from = new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: FlaggedEightK[] = [];
  recent.form.forEach((form, i) => {
    const filed = recent.filingDate![i];
    if (form !== '8-K' || !filed || filed > asOf || filed < from) return;
    const items = describeItems(recent.items?.[i]?.split(',').map((x) => x.trim()).filter(Boolean));
    if (items.includes('[flag]')) out.push({ filed, items: items.split('; ').filter((s) => s.includes('[flag]')).join('; ') });
  });
  return out;
}

export interface RegulatoryBlock {
  /** True when at least one line deserves attention on its own. */
  flagged: boolean;
  text: string;
}

/** The analyst-facing block. Undefined when nothing happened, so quiet companies add nothing to the prompt. */
export function regulatoryBlock(a: { eightKs: FlaggedEightK[]; insider?: InsiderSummary; findings: RegulatoryFinding[] }): RegulatoryBlock | undefined {
  const buys = a.insider && a.insider.buys > 0;
  const bigSells = a.insider && a.insider.sells > 0 && a.insider.sellValue >= NOTABLE_SELL_USD;
  const lines: Array<{ flag: boolean; text: string }> = [
    ...a.eightKs.map((e) => ({ flag: true, text: `8-K ${e.filed}: ${e.items}` })),
    ...a.findings.map((f) => ({ flag: f.flag, text: f.text })),
    ...(a.insider && (buys || bigSells) ? [{ flag: Boolean(buys), text: `Insiders: ${a.insider.text}` }] : []),
  ];
  if (!lines.length) return undefined;
  lines.sort((x, y) => Number(y.flag) - Number(x.flag)); // stable: keeps source order within each group
  return {
    flagged: lines.some((l) => l.flag),
    text: ['REGULATORY FLAGS (last 90 days):', ...lines.map((l) => `- ${l.text}`)].join('\n'),
  };
}
