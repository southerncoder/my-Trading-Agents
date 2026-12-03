import { describe, expect, it } from 'vitest';
import { describeItems, eightKItem } from '../../src/eightk-items';
import { digest, summarizeFundamentals, type SubmissionsLike } from '../../src/fundamentals';

describe('eightKItem', () => {
  it('decodes known item codes and tags how serious they are', () => {
    expect(eightKItem('2.02')).toMatchObject({ label: 'Results of operations (earnings release)', flag: false });
    expect(eightKItem('4.02')).toMatchObject({ label: expect.stringContaining('non-reliance'), flag: true });
    expect(eightKItem('1.03')).toMatchObject({ flag: true });
    expect(eightKItem('3.01')).toMatchObject({ flag: true });
    expect(eightKItem('1.05')).toMatchObject({ flag: true });
  });

  it('ranks the serious items as alerts and explains each flagged item in plain words', () => {
    expect(eightKItem('4.02')).toMatchObject({ level: 'alert' });
    expect(eightKItem('4.02')?.why).toMatch(/restate/i);
    expect(eightKItem('1.03')).toMatchObject({ level: 'alert' });
    expect(eightKItem('5.02')).toMatchObject({ level: 'info', flag: false });
    expect(eightKItem('4.01')).toMatchObject({ level: 'watch', flag: true });
    expect(eightKItem('2.02')).toMatchObject({ level: 'info' });
  });

  it('gives every flagged item a reason, so no alert is shown without one', () => {
    for (const code of ['1.02', '1.03', '1.04', '1.05', '2.04', '2.05', '2.06', '3.01', '4.01', '4.02', '5.01']) {
      const item = eightKItem(code);
      expect(item?.flag, code).toBe(true);
      expect(item?.why?.length, code).toBeGreaterThan(30);
    }
  });

  it('returns undefined for a code it does not know', () => {
    expect(eightKItem('9.99')).toBeUndefined();
  });
});

describe('describeItems', () => {
  it('lists flagged items first and drops pure exhibit lines', () => {
    expect(describeItems(['9.01', '4.01', '5.02', '2.02'])).toBe('4.01 auditor change [flag]; 5.02 officer/director change; 2.02 earnings release');
  });

  it('keeps unknown codes verbatim and returns empty text for nothing', () => {
    expect(describeItems(['9.99'])).toBe('9.99');
    expect(describeItems(['9.01'])).toBe('');
    expect(describeItems(undefined)).toBe('');
  });
});

describe('digest', () => {
  it('explains each 8-K in the recent filings line', () => {
    const sub: SubmissionsLike = {
      filings: {
        recent: {
          form: ['8-K', '10-Q'],
          filingDate: ['2026-11-03', '2026-10-30'],
          accessionNumber: ['0000000000-26-000001', '0000000000-26-000002'],
          primaryDocument: ['a.htm', 'b.htm'],
          reportDate: ['2026-11-03', '2026-09-30'],
          items: ['4.01,9.01', ''],
        },
      },
    } as SubmissionsLike;
    const s = summarizeFundamentals({ ticker: 'ACME', cik: '1', name: 'Acme', asOf: '2026-11-30', facts: null, submissions: sub });
    expect(digest(s)).toContain('8-K 2026-11-03 (4.01 auditor change [flag])');
    expect(digest(s)).toContain('10-Q 2026-10-30');
  });
});
