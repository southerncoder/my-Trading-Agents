/**
 * Hand-written price paths for tests. Most symbols get a slow wave with small daily steps; a few
 * names get a climb with a small dip every ten days (RSI at its top) or wide swings, so tests can tell them apart.
 */
const CLIMBING = new Set(['TSLA', 'CRYPTO_STOCK']);
const SWINGING = new Set(['VOLATILE_STOCK', 'TECH_GROWTH']);

export async function sampleCloses(symbol: string): Promise<number[]> {
  if (CLIMBING.has(symbol)) return Array.from({ length: 125 }, (_, i) => 100 + i - (i % 10 === 5 ? 3 : 0));
  const shift = [...symbol].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 11;
  const step = SWINGING.has(symbol) ? 6 : 1;
  return Array.from({ length: 125 }, (_, i) => 100 + 6 * Math.sin((i + shift) / 9) + step * Math.sin((i * (shift + 3)) / 2));
}
