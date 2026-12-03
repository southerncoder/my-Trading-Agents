import { describe, expect, it } from 'vitest';
import { FORM4_CAP, form4Urls, parseForm4, readForm4s, summarizeInsiders } from '../../src/regulatory/insider';

describe('form4Urls', () => {
  const recent = {
    form: ['4', '8-K', '4', '4', '4'],
    filingDate: ['2026-11-20', '2026-11-19', '2026-07-01', '2026-11-25', '2026-10-30'],
    accessionNumber: ['0001-26-000001', '0001-26-000002', '0001-26-000003', '0001-26-000004', '0001-26-000005'],
    primaryDocument: ['xslF345X05/wf-form4.xml', 'a.htm', 'xslF345X05/old.xml', 'xslF345X05/future.xml', 'plain.xml'],
  };

  it('picks Form 4s filed inside the window up to asOf, pointing at the raw XML not the rendered page', () => {
    expect(form4Urls('320193', recent, '2026-11-22', 90, 10)).toEqual([
      'https://www.sec.gov/Archives/edgar/data/320193/000126000001/wf-form4.xml',
      'https://www.sec.gov/Archives/edgar/data/320193/000126000005/plain.xml',
    ]);
  });

  it('caps how many filings are fetched', () => {
    expect(form4Urls('320193', recent, '2026-11-22', 90, 1)).toHaveLength(1);
  });

  it('is empty when the submissions have no filing list', () => {
    expect(form4Urls('1', undefined, '2026-11-22', 90, 10)).toEqual([]);
  });
});

const xml = (rows: string, role = '<isOfficer>1</isOfficer><officerTitle>CFO</officerTitle>') => `<?xml version="1.0"?>
<ownershipDocument>
  <reportingOwner>
    <reportingOwnerId><rptOwnerName>DOE JANE</rptOwnerName></reportingOwnerId>
    <reportingOwnerRelationship>${role}</reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>${rows}</nonDerivativeTable>
</ownershipDocument>`;

const tx = (date: string, code: string, shares: number, price: number, ad: 'A' | 'D') => `
<nonDerivativeTransaction>
  <transactionDate><value>${date}</value></transactionDate>
  <transactionCoding><transactionCode>${code}</transactionCode></transactionCoding>
  <transactionAmounts>
    <transactionShares><value>${shares}</value></transactionShares>
    <transactionPricePerShare><value>${price}</value></transactionPricePerShare>
    <transactionAcquiredDisposedCode><value>${ad}</value></transactionAcquiredDisposedCode>
  </transactionAmounts>
</nonDerivativeTransaction>`;

describe('parseForm4', () => {
  it('reads the owner, role and each non-derivative transaction', () => {
    const r = parseForm4(xml(tx('2026-11-10', 'S', 1000, 50.5, 'D') + tx('2026-11-11', 'P', 200, 49, 'A')));
    expect(r.owner).toBe('DOE JANE');
    expect(r.role).toBe('CFO');
    expect(r.transactions).toEqual([
      { date: '2026-11-10', code: 'S', shares: 1000, price: 50.5, direction: 'D' },
      { date: '2026-11-11', code: 'P', shares: 200, price: 49, direction: 'A' },
    ]);
  });

  it('names a director when there is no officer title', () => {
    const r = parseForm4(xml(tx('2026-11-10', 'S', 1, 1, 'D'), '<isDirector>1</isDirector>'));
    expect(r.role).toBe('Director');
  });

  it('returns no transactions for garbage', () => {
    expect(parseForm4('not xml').transactions).toEqual([]);
  });
});

describe('summarizeInsiders', () => {
  const doc = (owner: string, role: string, rows: Parameters<typeof tx>[]) => ({
    owner,
    role,
    transactions: rows.map(([date, code, shares, price, direction]) => ({ date, code, shares, price, direction })),
  });

  it('counts only open-market buys (P) and sells (S); grants and tax withholding are ignored', () => {
    const s = summarizeInsiders([
      doc('A', 'CEO', [['2026-11-10', 'S', 1000, 10, 'D'], ['2026-11-10', 'F', 500, 10, 'D'], ['2026-11-10', 'A', 9000, 0, 'A']]),
      doc('B', 'Director', [['2026-11-12', 'P', 300, 20, 'A']]),
    ]);
    expect(s).toMatchObject({ buys: 1, sells: 1, buyValue: 6000, sellValue: 10000, insiders: 2 });
    expect(s?.text).toContain('1 open-market purchase');
    expect(s?.text).toContain('1 open-market sale');
  });

  it('is undefined when nothing was bought or sold on the open market', () => {
    expect(summarizeInsiders([doc('A', 'CEO', [['2026-11-10', 'A', 9000, 0, 'A']])])).toBeUndefined();
    expect(summarizeInsiders([])).toBeUndefined();
  });
});

describe('readForm4s', () => {
  const xml = '<ownershipDocument></ownershipDocument>';
  it('is complete when every filing was read', async () => {
    const r = await readForm4s(['a', 'b'], async () => xml);
    expect(r.docs).toHaveLength(2);
    expect(r.complete).toBe(true);
  });
  it('is incomplete when a filing cannot be read, so it is never reported as a clean check', async () => {
    const r = await readForm4s(['a', 'b'], async (u) => {
      if (u === 'b') throw new Error('boom');
      return xml;
    });
    expect(r.docs).toHaveLength(1);
    expect(r.complete).toBe(false);
  });
  it('is incomplete when more filings exist than the cap, and reads only the cap', async () => {
    const urls = Array.from({ length: FORM4_CAP + 1 }, (_, i) => `u${i}`);
    let reads = 0;
    const r = await readForm4s(urls, async () => (reads++, xml));
    expect(reads).toBe(FORM4_CAP);
    expect(r.complete).toBe(false);
  });
});
