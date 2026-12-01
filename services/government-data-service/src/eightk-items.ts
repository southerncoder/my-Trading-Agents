/**
 * Form 8-K item codes, decoded. The SEC publishes the codes with each filing; what they mean is fixed by
 * Form 8-K's general instructions. `flag` marks items that usually move a stock or change the risk picture
 * (distress, delisting, restatement, cyber incident, leadership change, control change, impairment).
 */
export interface EightKItem {
  /** Short phrase for an analyst prompt. */
  label: string;
  /** True when the item deserves attention on its own. */
  flag: boolean;
}

const ITEMS: Record<string, EightKItem> = {
  '1.01': { label: 'material agreement entered', flag: false },
  '1.02': { label: 'material agreement terminated', flag: true },
  '1.03': { label: 'bankruptcy or receivership', flag: true },
  '1.04': { label: 'mine safety shutdown', flag: true },
  '1.05': { label: 'material cybersecurity incident', flag: true },
  '2.01': { label: 'acquisition or disposition completed', flag: false },
  '2.02': { label: 'earnings release', flag: false },
  '2.03': { label: 'new direct financial obligation', flag: false },
  '2.04': { label: 'debt acceleration triggered', flag: true },
  '2.05': { label: 'exit or restructuring costs', flag: true },
  '2.06': { label: 'material impairment', flag: true },
  '3.01': { label: 'delisting notice or listing-standard failure', flag: true },
  '3.02': { label: 'unregistered equity sale', flag: false },
  '3.03': { label: 'change to shareholder rights', flag: false },
  '4.01': { label: 'auditor change', flag: true },
  '4.02': { label: 'financials non-reliance (restatement)', flag: true },
  '5.01': { label: 'change in control', flag: true },
  '5.02': { label: 'officer/director change', flag: true },
  '5.03': { label: 'bylaw or charter amendment', flag: false },
  '5.04': { label: 'trading blackout on employee plans', flag: false },
  '5.05': { label: 'ethics code amendment or waiver', flag: false },
  '5.06': { label: 'change in shell company status', flag: false },
  '5.07': { label: 'shareholder vote results', flag: false },
  '5.08': { label: 'shareholder director nominations', flag: false },
  '6.01': { label: 'asset-backed securities report', flag: false },
  '7.01': { label: 'Regulation FD disclosure', flag: false },
  '8.01': { label: 'other events', flag: false },
  '9.01': { label: 'financial statements and exhibits', flag: false },
};

// The code 2.02 reads as "results of operations" in the form; the shorter phrases above are for prompts.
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
