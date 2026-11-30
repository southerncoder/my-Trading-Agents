import { describe, expect, it } from 'vitest';
import { GovFinancialData } from '../../src/GovFinancialData';

// A holding company (CIK 2115436) that took over XOM has no 10-K of its own yet; its predecessor (34088) has.
const recent = (cik: string) =>
  cik === '34088'
    ? { form: ['10-Q', '10-K'], filingDate: ['2026-05-01', '2026-02-18'], accessionNumber: ['0000034088-26-000010', '0000034088-26-000004'], primaryDocument: ['q1.htm', 'xom-10k.htm'] }
    : { form: ['10-Q', '8-K'], filingDate: ['2026-11-02', '2026-10-30'], accessionNumber: ['0002115436-26-000020', '0002115436-26-000019'], primaryDocument: ['q3.htm', 'ex.htm'] };

function withStubbedSec() {
  const gov = new GovFinancialData();
  const fetched: string[] = [];
  (gov as unknown as { sec: unknown }).sec = {
    getCompanyByTicker: async () => ({ cik_str: 2115436, ticker: 'XOM', title: 'ExxonMobil Holdings Corp' }),
    getCompanySubmissions: async (cik: string) => ({ filings: { recent: recent(String(Number(cik))) } }),
    getArchiveText: async (url: string) => {
      fetched.push(url);
      return '<p>Item 2. Properties</p><p>Refineries and chemical plants on the Gulf Coast.</p><p>Item 3. Legal Proceedings</p>';
    },
  };
  return { gov, fetched };
}

describe('predecessor filer fallback', () => {
  it("quotes the predecessor's latest 10-K when the successor has filed none yet", async () => {
    const { gov, fetched } = withStubbedSec();
    await gov.getProperties('XOM', '2026-11-27');
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain('/34088/');
    expect(fetched[0]).toContain('xom-10k.htm');
  });
});
