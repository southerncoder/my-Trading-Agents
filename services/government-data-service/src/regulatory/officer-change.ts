/**
 * Item 5.02 covers every officer and director change, which nearly every large company files each quarter.
 * What an investor should not miss is a top executive leaving, so the filing text is read for that one case.
 */

export interface RecentWithDocs {
  form?: string[];
  filingDate?: string[];
  items?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
}

/** The text of the Item 5.02 section of an 8-K (HTML or text), or undefined when the filing has none. */
export function item502Text(raw: string): string | undefined {
  const text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8217;|&rsquo;/gi, "'")
    .replace(/\s+/g, ' ');
  const starts = [...text.matchAll(/Item\s+5\.02\b/gi)];
  if (!starts.length) return undefined;
  // The last match is the section itself when the filing's cover page also lists the item.
  const from = starts[starts.length - 1].index!;
  const rest = text.slice(from + 9);
  const next = rest.search(/Item\s+(?:[1-9]\.\d{2})\b/i);
  return (next >= 0 ? rest.slice(0, next) : rest).trim();
}

const ROLES: Array<[RegExp, string]> = [
  [/chief executive officer|\bCEO\b/i, 'chief executive officer'],
  [/chief financial officer|\bCFO\b/i, 'chief financial officer'],
  [/chief operating officer|\bCOO\b/i, 'chief operating officer'],
  [/\bpresident\b/i, 'president'],
];
const LEAVES = /\b(resign\w*|retire\w*|step(?:s|ping)?\s+down|terminat\w*|removed|removal|depart\w*|leav\w+|separation|will not continue|cease[sd]? to serve)\b/i;

/** The top role that leaves in this text, or undefined when it only describes arrivals, pay or board changes. */
export function seniorDeparture(text: string): string | undefined {
  for (const sentence of text.split(/(?<=[.;])\s+/)) {
    if (!LEAVES.test(sentence)) continue;
    for (const [re, role] of ROLES) if (re.test(sentence)) return role;
  }
  return undefined;
}

/** The address of a filing's main document at the SEC, from the company number, accession number and file name. */
export function filingUrl(cik: string, accession: string, doc: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}/${doc.split('/').pop()}`;
}

/** 8-Ks with Item 5.02 filed inside the window, as `{filed, url}` for the filing's main document. */
export function officerChangeUrls(cik: string, recent: RecentWithDocs | undefined, asOf: string, windowDays: number, max: number): Array<{ filed: string; url: string }> {
  if (!recent?.form || !recent.filingDate || !recent.accessionNumber || !recent.primaryDocument) return [];
  const from = new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: Array<{ filed: string; url: string }> = [];
  for (let i = 0; i < recent.form.length && out.length < max; i++) {
    const filed = recent.filingDate[i];
    const doc = recent.primaryDocument[i];
    const acc = recent.accessionNumber[i];
    const codes = (recent.items?.[i] ?? '').split(',').map((x) => x.trim());
    if (recent.form[i] !== '8-K' || !codes.includes('5.02') || !filed || !doc || !acc || filed > asOf || filed < from) continue;
    out.push({ filed, url: filingUrl(cik, acc, doc) });
  }
  return out;
}

export interface OfficerExit {
  filed: string;
  role: string;
  /** The 8-K that announced it. */
  url?: string;
}

export const WHY_OFFICER_EXIT =
  'The top executive is leaving. A planned retirement with a named successor is routine, but an unexpected exit, a sudden resignation or a departure with no successor can signal trouble; read who is leaving, why, and who takes over.';
