/**
 * Which regulator's public data can say something about a company, decided by its SEC industry (SIC) code.
 * Routing by industry keeps the call count low (a software company never asks the FDA) and covers whatever
 * the screens add to the watchlist, with no per-ticker table to maintain.
 */
export type RegulatorySource = 'fda-drug' | 'fda-device' | 'fda-food' | 'cfpb' | 'nhtsa';

const inRange = (n: number, ranges: Array<[number, number]>) => ranges.some(([a, b]) => n >= a && n <= b);

/** Companies whose SIC code covers only part of what they make. */
const EXTRA_SOURCES: Array<[RegExp, RegulatorySource[]]> = [
  [/^abbott\b/, ['fda-device']],
  [/^johnson johnson\b/, ['fda-device']],
];

/** The sources for an industry code, plus any a known multi-line company adds by its search name. */
export function sourcesFor(sic: string | undefined, name?: string): RegulatorySource[] {
  const base = industrySources(sic);
  const extra = name ? (EXTRA_SOURCES.find(([re]) => re.test(name))?.[1] ?? []) : [];
  return [...base, ...extra.filter((s) => !base.includes(s))];
}

function industrySources(sic: string | undefined): RegulatorySource[] {
  const n = Number(sic);
  if (!sic || !Number.isInteger(n)) return [];
  // 2833-2836 drugs and biologics, 5122 drug wholesalers, 5912 drug stores.
  if (inRange(n, [[2833, 2836], [5122, 5122], [5912, 5912]])) return ['fda-drug'];
  // 3841-3845 medical and dental instruments, 3851 ophthalmic goods.
  if (inRange(n, [[3841, 3845], [3851, 3851]])) return ['fda-device'];
  // 2000-2099 food and beverages.
  if (inRange(n, [[2000, 2099]])) return ['fda-food'];
  // 6020-6036 banks and savings institutions, 6111 federal credit, 6141-6163 consumer and mortgage lenders, 6199 other finance.
  if (inRange(n, [[6020, 6036], [6111, 6111], [6141, 6163], [6199, 6199]])) return ['cfpb'];
  // 3711 motor vehicles and passenger car bodies.
  if (inRange(n, [[3711, 3711]])) return ['nhtsa'];
  return [];
}

/** The brands NHTSA files a carmaker's recalls under, by search name. Empty when unknown, so nothing is guessed. */
const MAKES: Array<[RegExp, string[]]> = [
  [/^ford\b/, ['ford', 'lincoln']],
  [/^general motors\b/, ['chevrolet', 'gmc', 'buick', 'cadillac']],
  [/^tesla\b/, ['tesla']],
  [/^rivian\b/, ['rivian']],
  [/^lucid\b/, ['lucid']],
];

export function vehicleMakes(name: string): string[] {
  return MAKES.find(([re]) => re.test(name))?.[1] ?? [];
}

const SUFFIXES = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'plc', 'llc', 'lp', 'sa', 'nv', 'ag', 'holdings', 'holding', 'group', 'de', 'the']);

/** Lower-case words only, without legal suffixes: "JPMORGAN CHASE & CO" becomes "jpmorgan chase". */
export function searchName(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1]!)) words.pop();
  return words.join(' ');
}
