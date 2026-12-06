/** What a section prompt is told about the call: facts by key and their relations, never a digit. */
import { readFile } from 'node:fs/promises';
import { decisionLabel, parseDecision } from '../../base/decision-parser';
import { callTiming, TIMING_QUESTION, type CallTiming } from '../professor';
import type { FactKey } from './spec';
import { trendNotes, type HistoryPoint } from './trend-notes';
import { extractJson } from './validate';

/** Numbers from the live quote; absent when the trade date is old or the quote failed. */
export interface Quote {
  price?: number | undefined;
  ma50?: number | undefined;
  ma200?: number | undefined;
  company?: string | undefined;
}

export interface CallCard {
  ticker: string;
  date: string;
  company?: string | undefined;
  label: string;
  decision: string;
  actionNow: string;
  timing: CallTiming;
  confidence: 'low' | 'medium' | 'high';
  triggerType: string | null;
  factKeys: FactKey[];
  relations: string[];
  notes: string[];
}

export const confidenceBucket = (c: number): CallCard['confidence'] => (c < 0.45 ? 'low' : c < 0.7 ? 'medium' : 'high');

const positive = (v: unknown): number | undefined => {
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

interface Levels {
  price?: number | undefined;
  ma50?: number | undefined;
  ma200?: number | undefined;
  trigger?: number | undefined;
  walkAway?: number | undefined;
  triggerType: string | null;
}

export function buildRelations({ price, ma50, ma200, trigger, walkAway, triggerType }: Levels): string[] {
  const side = (a: number, b: number) => (a >= b ? 'ABOVE' : 'BELOW');
  const out: string[] = [];
  if (price && ma50) out.push(`price is ${side(price, ma50)} ma50`);
  if (price && ma200) out.push(`price is ${side(price, ma200)} ma200`);
  if (ma50 && ma200) out.push(`ma50 is ${side(ma50, ma200)} ma200 (longer-term ${ma50 >= ma200 ? 'uptrend' : 'downtrend'})`);
  if (trigger && triggerType === 'breakout') out.push('trigger_type is breakout: price must RISE to trigger_price');
  if (trigger && triggerType === 'pullback') out.push('trigger_type is pullback: price must FALL to trigger_price');
  if (triggerType === 'event') out.push('trigger_type is event: the call waits for news, not a price');
  if (price && walkAway) out.push(`price is ${side(price, walkAway)} walk_away`);
  return out;
}

/** Read the Portfolio Manager's levels with the same sanity rules the nightly script applies to the ledger. */
export function buildCallCard(input: { ticker: string; date: string; pmText: string; quote: Quote; history: HistoryPoint[] }): CallCard {
  const { ticker, date, pmText, quote, history } = input;
  const parsed = parseDecision(pmText);
  const json = (extractJson(pmText) ?? {}) as Record<string, unknown>;
  const price = positive(quote.price);
  const near = (v: number | undefined, lo: number, hi: number) => (v && price && (v < lo * price || v > hi * price) ? undefined : v);
  const trigger = parsed.actionNow === 'wait_for_trigger' ? near(positive(json.trigger_price), 0.5, 1.5) : undefined;
  const walkAway = near(positive(json.walk_away_price), 0.4, 1.6);
  const stated = typeof json.trigger_type === 'string' ? json.trigger_type.toLowerCase() : null;
  const triggerType = stated === 'event' ? 'event' : trigger && price ? (trigger >= price ? 'breakout' : 'pullback') : trigger ? stated : null;
  // Same label as the ledger (CallLabel in tools/decision-parse.ps1): any wait for a trigger is a pending entry.
  const label = parsed.actionNow === 'wait_for_trigger'
    ? (parsed.pendingSide === 'short' ? 'Short if price reaches trigger' : 'Buy if price reaches trigger')
    : decisionLabel(parsed);
  const ma50 = positive(quote.ma50);
  const ma200 = positive(quote.ma200);

  const earlier = history.filter((h) => h.date < date);
  const tonight = price ? { date, price, label, confidence: parsed.confidence, trigger_price: trigger, walk_away: walkAway, ma50, ma200 } : null;
  const notes = tonight ? trendNotes([...earlier, tonight], date) : [];

  const has: Record<FactKey, unknown> = {
    price, trigger_price: trigger, walk_away: walkAway, ma50, ma200, atr: price, atr_pct: price, confidence: true,
    downside_pct: price && walkAway, trigger_gap_pct: price && trigger,
    price_change_pct: price && earlier.length, nights_tracked: earlier.length,
  };

  return {
    ticker, date, company: quote.company, label,
    decision: parsed.decision,
    actionNow: parsed.actionNow ?? 'unknown',
    timing: callTiming(pmText),
    confidence: confidenceBucket(parsed.confidence),
    triggerType,
    factKeys: (Object.keys(has) as FactKey[]).filter((k) => has[k]),
    relations: buildRelations({ price, ma50, ma200, trigger, walkAway, triggerType }),
    notes,
  };
}

export function sectionMessage(card: CallCard, said: string, task: string, example: unknown): string {
  return `STOCK: ${card.ticker} on ${card.date}
THE CALL: ${card.label}  (decision ${card.decision}, action_now ${card.actionNow}, timing ${card.timing})
CALL TIMING: ${TIMING_QUESTION[card.timing]}
CONFIDENCE: ${card.confidence}
FACTS AVAILABLE (refer by key): ${card.factKeys.join(', ')}
RELATIONS (computed): ${card.relations.join('; ') || 'none available'}
${said ? `THE PROFESSOR SAID (this section): "${said}"\n` : ''}SCHEMA: ${JSON.stringify(example)}

${task}`;
}

function ledgerPaths(): string[] {
  const set = process.env.DECISION_LEDGER;
  return set ? [set] : ['data/ledger/decisions.jsonl', '../../data/ledger/decisions.jsonl'];
}

/** Earlier nights of this ticker from the append-only ledger (read only); empty when it is not reachable. */
export async function loadHistory(ticker: string, paths = ledgerPaths()): Promise<HistoryPoint[]> {
  for (const path of paths) {
    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    const byDate = new Map<string, HistoryPoint>();
    for (const line of raw.replace(/^\uFEFF/, '').split('\n')) {
      let r: Record<string, unknown>;
      try {
        r = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      const price = positive(r.price);
      if (r.ticker !== ticker || !price || typeof r.date !== 'string') continue;
      byDate.set(r.date, {
        date: r.date, price, label: String(r.label ?? ''), confidence: Number(r.confidence) || 0,
        trigger_price: positive(r.trigger_price), walk_away: positive(r.walk_away), ma50: positive(r.ma50), ma200: positive(r.ma200),
      });
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  return [];
}
