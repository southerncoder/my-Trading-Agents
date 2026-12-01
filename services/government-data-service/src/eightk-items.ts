/**
 * Form 8-K item codes, decoded. The SEC publishes the codes with each filing; what they mean is fixed by
 * Form 8-K's general instructions.
 *
 * `level` says how much attention an item deserves by itself: 'alert' (can threaten the investment or the
 * trustworthiness of the numbers), 'watch' (worth reading what happened) or 'info' (routine). `why` is the
 * plain-English reason a non-specialist should care, written for people who do not read filings.
 */
export type FlagLevel = 'alert' | 'watch' | 'info';

export interface EightKItem {
  /** Short phrase for an analyst prompt. */
  label: string;
  /** True when the item deserves attention on its own (level is alert or watch). */
  flag: boolean;
  level: FlagLevel;
  /** Why a non-specialist should care. Present on every flagged item. */
  why?: string;
}

const info = (label: string): EightKItem => ({ label, flag: false, level: 'info' });
const flagged = (label: string, level: 'alert' | 'watch', why: string): EightKItem => ({ label, flag: true, level, why });

const ITEMS: Record<string, EightKItem> = {
  '1.01': info('material agreement entered'),
  '1.02': flagged('material agreement terminated', 'watch', 'A contract the company itself called material has ended. That can mean lost revenue or a lost partner; check which contract and whether it was replaced.'),
  '1.03': flagged('bankruptcy or receivership', 'alert', 'The company has filed for bankruptcy protection or entered receivership. Shareholders rank last in line for repayment and often lose most or all of their investment.'),
  '1.04': flagged('mine safety shutdown', 'watch', 'Regulators ordered a mine to stop operating for safety reasons, which halts production and can lead to fines.'),
  '1.05': flagged('material cybersecurity incident', 'alert', 'The company says a cyberattack was serious enough to matter to investors. Costs, lawsuits and lost customers often follow, and the full damage is usually unknown at first.'),
  '2.01': info('acquisition or disposition completed'),
  '2.02': info('earnings release'),
  '2.03': info('new direct financial obligation'),
  '2.04': flagged('debt acceleration triggered', 'alert', 'A lender can now demand repayment early, or an agreement was breached. That can strain cash quickly and is often an early step toward distress.'),
  '2.05': flagged('exit or restructuring costs', 'watch', 'The company is closing or shrinking part of the business, often with layoffs. It costs money now and can signal trouble in that line of business, or a turnaround.'),
  '2.06': flagged('material impairment', 'watch', 'The company is writing an asset down because it is worth less than the books said. It is an admission that an earlier purchase or investment underperformed, and it lowers reported profit.'),
  '3.01': flagged('delisting notice or listing-standard failure', 'alert', 'The stock exchange has warned the company that it no longer meets listing rules. Delisting makes shares harder to sell and usually hurts the price.'),
  '3.02': info('unregistered equity sale'),
  '3.03': info('change to shareholder rights'),
  '4.01': flagged('auditor change', 'watch', 'The company switched accounting firms. Most switches are routine, but a firm that quits or is dismissed after a disagreement is a warning about the numbers, so the stated reason matters.'),
  '4.02': flagged('financials non-reliance (restatement)', 'alert', 'The company is saying that financial statements it already published should not be relied on and will be restated. It is one of the most serious accounting warnings and often comes before investigations and a falling stock price.'),
  '5.01': flagged('change in control', 'watch', 'Ownership or control of the company changed hands. Strategy, management and shareholder terms can change with it.'),
  '5.02': flagged('officer/director change', 'watch', 'A director or senior executive joined, left or changed pay. Planned handovers are routine, but an unexpected exit of the CEO or CFO, or a sudden resignation with no successor, can signal trouble; read who left and whether it was planned.'),
  '5.03': info('bylaw or charter amendment'),
  '5.04': info('trading blackout on employee plans'),
  '5.05': info('ethics code amendment or waiver'),
  '5.06': info('change in shell company status'),
  '5.07': info('shareholder vote results'),
  '5.08': info('shareholder director nominations'),
  '6.01': info('asset-backed securities report'),
  '7.01': info('Regulation FD disclosure'),
  '8.01': info('other events'),
  '9.01': info('financial statements and exhibits'),
};

// Longer labels for the two items whose short phrase is not enough on its own.
const FULL_LABELS: Record<string, string> = {
  '2.02': 'Results of operations (earnings release)',
  '4.02': 'Non-reliance on previously issued financial statements (non-reliance)',
};

export function eightKItem(code: string): EightKItem | undefined {
  const base = ITEMS[code];
  if (!base) return undefined;
  return FULL_LABELS[code] ? { ...base, label: FULL_LABELS[code] } : base;
}

/** "5.02 officer/director change [flag]; 2.02 earnings release". Exhibit-only lines are dropped. */
export function describeItems(codes: string[] | undefined): string {
  if (!codes?.length) return '';
  const rows = codes
    .filter((c) => c !== '9.01')
    .map((code, order) => {
      const item = ITEMS[code];
      return { order, flag: item?.flag ?? false, text: item ? `${code} ${item.label}${item.flag ? ' [flag]' : ''}` : code };
    });
  rows.sort((a, b) => Number(b.flag) - Number(a.flag) || a.order - b.order);
  return rows.map((r) => r.text).join('; ');
}
