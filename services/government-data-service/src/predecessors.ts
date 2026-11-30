/**
 * Filers that took over a ticker from an earlier SEC registrant (a holding-company reorganization), mapped to that
 * earlier filer. The SEC data does not link the two, and the new filer's XBRL starts at the reorganization, so
 * without this the history (every 10-K before it) is missing. Keys and values are CIKs without leading zeros.
 */
const PREDECESSORS: Readonly<Record<string, { cik: string; name: string }>> = {
  // ExxonMobil Holdings Corporation (2026) took over XOM from Exxon Mobil Corporation.
  '2115436': { cik: '34088', name: 'Exxon Mobil Corporation' },
};

export function predecessorOf(cik: string | number): { cik: string; name: string } | undefined {
  const key = String(Number(cik));
  const found = PREDECESSORS[key];
  return found ? { ...found } : undefined;
}
