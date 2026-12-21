/**
 * Strip analyst opinion fields (price targets, rating means/keys, opinion counts) from a
 * fundamentals payload before it reaches the model. The remaining payload is filings,
 * margins, growth and balance-sheet data — facts, not the street's vote.
 *
 * Used only when ANALYSIS_ADJUSTMENTS contains noconsensus; see evidence.ts.
 */
const OPINION_KEYS = new Set([
  'targethighprice',
  'targetlowprice',
  'targetmeanprice',
  'targetmedianprice',
  'targetprice',
  'recommendationmean',
  'recommendationkey',
  'recommendationtrend',
  'numberofanalystopinions',
  'averageanalystrating',
  'analysttargetprice',
  'analystratingstrongbuy',
  'analystratingbuy',
  'analystratinghold',
  'analystratingsell',
  'analystratingstrongsell',
  'analystrecommendations',
]);

/** Deep-copies `value` with analyst-opinion keys removed at any depth. */
export function stripAnalystOpinions<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripAnalystOpinions(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (OPINION_KEYS.has(k.toLowerCase())) continue;
      out[k] = stripAnalystOpinions(v);
    }
    return out as T;
  }
  return value;
}
