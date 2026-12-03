/**
 * Form 4 insider filings. Only open-market purchases (code P) and sales (code S) are signals; grants (A),
 * tax withholding (F), option exercises (M) and gifts (G) are routine pay mechanics and are ignored.
 */
export interface InsiderTransaction {
  date: string;
  code: string;
  shares: number;
  price: number;
  direction: 'A' | 'D';
}

export interface ParsedForm4 {
  owner: string;
  role: string;
  transactions: InsiderTransaction[];
}

const tag = (xml: string, name: string): string | undefined =>
  new RegExp(`<${name}>\\s*([\\s\\S]*?)\\s*</${name}>`).exec(xml)?.[1];
const valueOf = (xml: string, name: string): string | undefined => {
  const inner = tag(xml, name);
  return inner === undefined ? undefined : (tag(inner, 'value') ?? inner).trim();
};

export function parseForm4(xml: string): ParsedForm4 {
  const owner = tag(xml, 'rptOwnerName')?.trim() ?? '';
  const rel = tag(xml, 'reportingOwnerRelationship') ?? '';
  const title = tag(rel, 'officerTitle')?.trim();
  const role = title || (/<isDirector>\s*(1|true)\s*<\/isDirector>/i.test(rel) ? 'Director' : /<isTenPercentOwner>\s*(1|true)/i.test(rel) ? '10% owner' : '');
  const transactions: InsiderTransaction[] = [];
  const re = /<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const t = m[1]!;
    const date = valueOf(t, 'transactionDate');
    const code = tag(t, 'transactionCode')?.trim();
    const direction = valueOf(t, 'transactionAcquiredDisposedCode');
    const shares = Number(valueOf(t, 'transactionShares'));
    const price = Number(valueOf(t, 'transactionPricePerShare') ?? 0);
    if (!date || !code || (direction !== 'A' && direction !== 'D') || !Number.isFinite(shares)) continue;
    transactions.push({ date, code, shares, price: Number.isFinite(price) ? price : 0, direction });
  }
  return { owner, role, transactions };
}

interface RecentLike {
  form?: string[];
  filingDate?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
}

/**
 * Raw-XML URLs of the Form 4s filed in the `windowDays` up to `asOf`, newest first, at most `max`.
 * EDGAR's primaryDocument points at a rendered page (xslF345X05/file.xml); the data is the same name without the folder.
 */
export function form4Urls(cik: string, recent: RecentLike | undefined, asOf: string, windowDays: number, max: number): string[] {
  if (!recent?.form || !recent.filingDate || !recent.accessionNumber || !recent.primaryDocument) return [];
  const from = new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: string[] = [];
  for (let i = 0; i < recent.form.length && out.length < max; i++) {
    const filed = recent.filingDate[i];
    const doc = recent.primaryDocument[i];
    const acc = recent.accessionNumber[i];
    if (recent.form[i] !== '4' || !filed || !doc || !acc || filed > asOf || filed < from) continue;
    out.push(`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/${doc.split('/').pop()}`);
  }
  return out;
}

export interface InsiderSummary {
  buys: number;
  sells: number;
  buyValue: number;
  sellValue: number;
  insiders: number;
  text: string;
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Undefined when no insider bought or sold on the open market. */
export function summarizeInsiders(docs: ParsedForm4[]): InsiderSummary | undefined {
  let buys = 0, sells = 0, buyValue = 0, sellValue = 0;
  const who = new Set<string>();
  for (const d of docs) {
    for (const t of d.transactions) {
      if (t.code === 'P') { buys++; buyValue += t.shares * t.price; who.add(d.owner); }
      else if (t.code === 'S') { sells++; sellValue += t.shares * t.price; who.add(d.owner); }
    }
  }
  if (!buys && !sells) return undefined;
  const parts = [
    buys ? `${plural(buys, 'open-market purchase')} (${usd(buyValue)})` : '',
    sells ? `${plural(sells, 'open-market sale')} (${usd(sellValue)})` : '',
  ].filter(Boolean);
  return { buys, sells, buyValue, sellValue, insiders: who.size, text: `${parts.join(', ')} by ${plural(who.size, 'insider')}` };
}

/** The most Form 4s read per company; a company with more is reported as incomplete rather than quiet. */
export const FORM4_CAP = 60;
const FORM4_AT_ONCE = 4;

/**
 * Reads up to FORM4_CAP filings, a few at a time. `complete` is false when any filing could not be read or when more
 * filings exist than the cap, so the caller can say so instead of presenting a partial check as all-clear.
 */
export async function readForm4s(urls: string[], read: (url: string) => Promise<string>): Promise<{ docs: ParsedForm4[]; complete: boolean }> {
  const wanted = urls.slice(0, FORM4_CAP);
  const results: Array<ParsedForm4 | undefined> = new Array(wanted.length).fill(undefined);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < wanted.length; i = next++) {
      try {
        results[i] = parseForm4(await read(wanted[i]!));
      } catch {
        // left undefined: counted as incomplete below
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FORM4_AT_ONCE, wanted.length) }, worker));
  const docs = results.filter((d): d is ParsedForm4 => d !== undefined);
  return { docs, complete: urls.length <= FORM4_CAP && docs.length === wanted.length };
}