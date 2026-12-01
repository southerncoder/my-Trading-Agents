import { describe, expect, it } from 'vitest';
import { flaggedEightKs, regulatoryBlock } from '../../src/regulatory/block';

describe('flaggedEightKs', () => {
  const recent = {
    form: ['8-K', '8-K', '10-Q', '8-K', '8-K'],
    filingDate: ['2026-11-23', '2026-11-17', '2026-11-10', '2026-06-01', '2026-11-28'],
    items: ['5.02,9.01', '2.02', '4.02', '1.03', '2.06'],
  };

  it('keeps only 8-Ks in the last 90 days that carry a flagged item', () => {
    expect(flaggedEightKs(recent, '2026-11-25', 90)).toEqual([{ filed: '2026-11-23', items: '5.02 officer/director change [flag]' }]);
  });

  it('is empty without a filing list', () => {
    expect(flaggedEightKs(undefined, '2026-11-25', 90)).toEqual([]);
  });
});

describe('regulatoryBlock', () => {
  it('is undefined when nothing happened', () => {
    expect(regulatoryBlock({ eightKs: [], findings: [] })).toBeUndefined();
  });

  it('puts flagged items first, then the rest, under one heading', () => {
    const b = regulatoryBlock({
      eightKs: [{ filed: '2026-11-23', items: '5.02 officer/director change [flag]' }],
      insider: { buys: 0, sells: 3, buyValue: 0, sellValue: 40e6, insiders: 2, text: '3 open-market sales ($40.0M) by 2 insiders' },
      findings: [
        { source: 'fda-drug', flag: false, text: '2 FDA drug recalls in the last 90 days, none Class I' },
        { source: 'cfpb', flag: true, text: '300 CFPB complaints in the last 90 days (+200% vs the 90 days before)' },
      ],
    });
    expect(b?.flagged).toBe(true);
    const lines = b!.text.split('\n');
    expect(lines[0]).toBe('REGULATORY FLAGS (last 90 days):');
    expect(lines[1]).toContain('8-K 2026-11-23');
    expect(lines[2]).toContain('CFPB');
    expect(b!.text).toContain('FDA drug recalls');
    expect(b!.text).toContain('Insiders: 3 open-market sales');
  });

  it('shows insider purchases as a flag but small sales not at all', () => {
    const buys = regulatoryBlock({ eightKs: [], findings: [], insider: { buys: 1, sells: 0, buyValue: 1e6, sellValue: 0, insiders: 1, text: '1 open-market purchase ($1.0M) by 1 insider' } });
    expect(buys?.flagged).toBe(true);
    const small = regulatoryBlock({ eightKs: [], findings: [], insider: { buys: 0, sells: 2, buyValue: 0, sellValue: 2e6, insiders: 1, text: '2 open-market sales ($2.0M) by 1 insider' } });
    expect(small).toBeUndefined();
  });
});
