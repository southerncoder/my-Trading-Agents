import { parseDecision } from '../agents/base/decision-parser';

/**
 * What a Portfolio Manager memo asks for. Votes are counted on this and not on BUY/HOLD/SELL, because most calls are
 * "buy if the price reaches X", which the decision field reports as a plain HOLD.
 */
export type Intent = 'long_now' | 'long_wait' | 'none' | 'reduce' | 'short_now' | 'short_wait';

/** The memo's intent, or null when it holds no readable decision: that member abstains. */
export function toIntent(memo: string): Intent | null {
  const d = parseDecision(memo);
  if (d.source === 'default') return null;
  if (d.decision === 'BUY') return 'long_now';
  if (d.decision === 'SELL') return d.actionNow === 'enter_now' ? 'short_now' : 'reduce';
  if (d.pendingSide === 'short') return 'short_wait';
  return d.actionNow === 'wait_for_trigger' ? 'long_wait' : 'none';
}

/** The intent more than half of ALL members share, else no trade. Null when no member answered. */
export function majority(votes: ReadonlyArray<Intent | null>): Intent | null {
  const count = new Map<Intent, number>();
  for (const v of votes) if (v) count.set(v, (count.get(v) ?? 0) + 1);
  if (!count.size) return null;
  for (const [intent, n] of count) if (n * 2 > votes.length) return intent;
  return 'none';
}

/** A second model has to agree before a new position is opened today. Everything else, exits included, passes through. */
export function confirmEntry(first: Intent | null, second: Intent | null): Intent | null {
  if (first !== 'long_now' && first !== 'short_now') return first;
  return second === first ? first : 'none';
}

/** How often two independent answers to the same case differ. Pairs with a failed side are left out. */
export function disagreement(pairs: ReadonlyArray<readonly [Intent | null, Intent | null]>): { n: number; rate: number | null } {
  const both = pairs.filter(([a, b]) => a && b);
  return { n: both.length, rate: both.length ? both.filter(([a, b]) => a !== b).length / both.length : null };
}
