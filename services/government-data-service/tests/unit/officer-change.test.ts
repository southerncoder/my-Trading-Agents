import { describe, expect, it } from 'vitest';
import { item502Text, officerChangeUrls, seniorDeparture } from '../../src/regulatory/officer-change';
import { regulatoryFlags } from '../../src/regulatory/block';

const html = (body: string) => `<html><body><p>Item 2.02 Results.</p><p>Item 5.02 Departure of Directors or Certain Officers.</p>${body}<p>Item 9.01 Exhibits.</p><p>Signature</p></body></html>`;

describe('item502Text', () => {
  it('returns only the 5.02 section as plain text', () => {
    const t = item502Text(html('<p>On Nov&nbsp;3, the Board accepted the resignation of Jane Roe.</p>'))!;
    expect(t).toContain('accepted the resignation of Jane Roe');
    expect(t).not.toContain('Results');
    expect(t).not.toContain('Exhibits');
    expect(t).not.toContain('<p>');
  });
  it('is undefined when the filing has no Item 5.02', () => {
    expect(item502Text('<p>Item 2.02 only</p>')).toBeUndefined();
  });
});

describe('seniorDeparture', () => {
  it('names a departing CEO or CFO', () => {
    expect(seniorDeparture('John Doe, Chief Financial Officer, resigned effective immediately.')).toBe('chief financial officer');
    expect(seniorDeparture('The Board terminated the employment of the Chief Executive Officer.')).toBe('chief executive officer');
    expect(seniorDeparture('Our President and CEO announced his retirement.')).toBe('chief executive officer');
  });
  it('ignores arrivals and board changes', () => {
    expect(seniorDeparture('The Board appointed Ann Lee as Chief Financial Officer.')).toBeUndefined();
    expect(seniorDeparture('Director Sam Poe resigned from the Board to focus on other duties.')).toBeUndefined();
    expect(seniorDeparture('The Compensation Committee approved a bonus for the Chief Executive Officer.')).toBeUndefined();
  });
});

describe('officerChangeUrls', () => {
  const recent = {
    form: ['8-K', '8-K', '10-Q', '8-K'],
    filingDate: ['2026-11-20', '2026-11-18', '2026-11-10', '2026-06-01'],
    items: ['5.02,9.01', '2.02', '', '5.02'],
    accessionNumber: ['0000000000-26-000001', '0000000000-26-000002', '0000000000-26-000003', '0000000000-26-000004'],
    primaryDocument: ['a.htm', 'b.htm', 'c.htm', 'd.htm'],
  };
  it('picks 8-Ks with Item 5.02 inside the window', () => {
    expect(officerChangeUrls('320193', recent, '2026-11-25', 90, 5)).toEqual([
      { filed: '2026-11-20', url: 'https://www.sec.gov/Archives/edgar/data/320193/000000000026000001/a.htm' },
    ]);
  });
});

describe('regulatoryFlags with officers', () => {
  it('raises a watch flag that says why a CEO/CFO exit matters', () => {
    const f = regulatoryFlags({ eightKs: [], findings: [], officers: [{ filed: '2026-11-20', role: 'chief financial officer' }] });
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ level: 'watch', source: 'sec-8k' });
    expect(f[0].title).toContain('chief financial officer');
    expect(f[0].why).toMatch(/unexpected|successor/i);
  });
});
