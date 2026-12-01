import { describe, expect, it } from 'vitest';
import { flaggedEightKs, regulatoryFlags, regulatoryText } from '../../src/regulatory/block';

describe('flaggedEightKs', () => {
  const recent = {
    form: ['8-K', '8-K', '10-Q', '8-K', '8-K'],
    filingDate: ['2026-11-23', '2026-11-17', '2026-11-10', '2026-06-01', '2026-11-28'],
    items: ['5.02,9.01', '2.02', '4.02', '1.03', '2.06'],
  };

  it('keeps one entry per flagged item in 8-Ks of the last 90 days', () => {
    expect(flaggedEightKs(recent, '2026-11-25', 90)).toEqual([{ filed: '2026-11-23', code: '5.02' }]);
  });

  it('splits a filing with several flagged items', () => {
    const r = { form: ['8-K'], filingDate: ['2026-11-20'], items: ['2.06,5.02,2.02'] };
    expect(flaggedEightKs(r, '2026-11-25', 90).map((e) => e.code)).toEqual(['2.06', '5.02']);
  });

  it('is empty without a filing list', () => {
    expect(flaggedEightKs(undefined, '2026-11-25', 90)).toEqual([]);
  });
});

describe('regulatoryFlags', () => {
  const insider = (o: Partial<{ buys: number; sells: number; buyValue: number; sellValue: number }> = {}) => ({
    buys: 0, sells: 0, buyValue: 0, sellValue: 0, insiders: 2, text: 'x', ...o,
  });

  it('turns 8-K items into flags that carry their reason and date', () => {
    const [f] = regulatoryFlags({ eightKs: [{ filed: '2026-11-17', code: '4.02' }], findings: [] });
    expect(f).toMatchObject({ level: 'alert', source: 'sec-8k', date: '2026-11-17' });
    expect(f!.why).toMatch(/restate/i);
  });

  it('sorts alerts before watch before info', () => {
    const flags = regulatoryFlags({
      eightKs: [{ filed: '2026-11-23', code: '5.02' }, { filed: '2026-11-17', code: '1.03' }],
      findings: [{ source: 'cfpb', level: 'info', flag: false, text: 'calm', why: 'context' }],
    });
    expect(flags.map((f) => f.level)).toEqual(['alert', 'watch', 'info']);
  });

  it('flags insider buying, with a reason, and treats big sales as information only', () => {
    const [buy] = regulatoryFlags({ eightKs: [], findings: [], insider: insider({ buys: 1, buyValue: 1e6, sells: 0 }) });
    expect(buy).toMatchObject({ level: 'watch', source: 'sec-form4' });
    expect(buy!.why).toMatch(/own money/i);
    const [sale] = regulatoryFlags({ eightKs: [], findings: [], insider: insider({ sells: 3, sellValue: 40e6 }) });
    expect(sale).toMatchObject({ level: 'info' });
    expect(sale!.why).toMatch(/taxes|diversif|scheduled/i);
  });

  it('leaves out small insider sales entirely', () => {
    expect(regulatoryFlags({ eightKs: [], findings: [], insider: insider({ sells: 2, sellValue: 2e6 }) })).toEqual([]);
  });
});

describe('regulatoryText', () => {
  it('is undefined when there is nothing to alert or watch (information alone adds nothing to a prompt)', () => {
    expect(regulatoryText([])).toBeUndefined();
    expect(regulatoryText([{ level: 'info', source: 'cfpb', title: 'calm', detail: 'calm', why: 'context' }])).toBeUndefined();
  });

  it('lists each alert and watch item with the reason it matters', () => {
    const text = regulatoryText([
      { level: 'alert', source: 'sec-8k', title: '8-K 2026-11-17: financials non-reliance (restatement)', detail: '', why: 'Statements will be restated.' },
      { level: 'watch', source: 'cfpb', title: '300 CFPB complaints', detail: '', why: 'Complaints can precede fines.' },
      { level: 'info', source: 'cfpb', title: 'ignored', detail: '', why: 'ignored' },
    ]);
    const lines = text!.split('\n');
    expect(lines[0]).toBe('REGULATORY FLAGS (last 90 days). Say in your report which of these matter for the thesis and why:');
    expect(lines[1]).toBe('- ALERT: 8-K 2026-11-17: financials non-reliance (restatement)');
    expect(lines[2]).toBe('  Why it matters: Statements will be restated.');
    expect(lines[3]).toBe('- WATCH: 300 CFPB complaints');
    expect(text).not.toContain('ignored');
  });
});
