import { describe, expect, it } from 'vitest';
import { flaggedEightKs, regulatoryFlags, regulatoryText } from '../../src/regulatory/block';

describe('flaggedEightKs', () => {
  const recent = {
    form: ['8-K', '8-K', '10-Q', '8-K', '8-K'],
    filingDate: ['2026-11-23', '2026-11-17', '2026-11-10', '2026-06-01', '2026-11-28'],
    items: ['4.01,9.01', '2.02', '4.02', '1.03', '2.06'],
  };

  it('keeps one entry per flagged item in 8-Ks of the last 90 days', () => {
    expect(flaggedEightKs(recent, '2026-11-25', 90)).toEqual([{ filed: '2026-11-23', code: '4.01' }]);
  });

  it('splits a filing with several flagged items', () => {
    const r = { form: ['8-K'], filingDate: ['2026-11-20'], items: ['2.06,4.01,2.02'] };
    expect(flaggedEightKs(r, '2026-11-25', 90).map((e) => e.code)).toEqual(['2.06', '4.01']);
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
      eightKs: [{ filed: '2026-11-23', code: '4.01' }, { filed: '2026-11-17', code: '1.03' }],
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

describe('flags link to their source', () => {
  const recent = {
    form: ['8-K', '10-Q'],
    filingDate: ['2026-11-17', '2026-11-10'],
    items: ['4.02', ''],
    accessionNumber: ['0001045810-26-000123', '0001045810-26-000100'],
    primaryDocument: ['xslF345X05/nvda-20261117.htm', 'nvda-20261110.htm'],
  };
  const filing = 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000123/nvda-20261117.htm';

  it('gives each flagged 8-K the address of the filing itself', () => {
    expect(flaggedEightKs(recent, '2026-11-25', 90, '0001045810')).toEqual([{ filed: '2026-11-17', code: '4.02', url: filing }]);
  });

  it('leaves the address out when the filing list or company number is missing', () => {
    expect(flaggedEightKs(recent, '2026-11-25', 90)[0]).not.toHaveProperty('url');
    const bare = { form: ['8-K'], filingDate: ['2026-11-17'], items: ['4.02'] };
    expect(flaggedEightKs(bare, '2026-11-25', 90, '1045810')[0]).not.toHaveProperty('url');
  });

  it('carries the filing address onto the 8-K flag and onto a leaving-executive flag', () => {
    const flags = regulatoryFlags({
      eightKs: [{ filed: '2026-11-17', code: '4.02', url: filing }],
      officers: [{ filed: '2026-11-12', role: 'chief executive officer', url: 'https://www.sec.gov/Archives/edgar/data/1/2/x.htm' }],
      findings: [],
    });
    expect(flags.find((f) => f.title.includes('non-reliance'))?.url).toBe(filing);
    expect(flags.find((f) => f.title.includes('leaving'))?.url).toBe('https://www.sec.gov/Archives/edgar/data/1/2/x.htm');
  });

  it('links insider flags to the company\'s Form 4 list at the SEC, when the company number is known', () => {
    const insider = { buys: 0, sells: 3, buyValue: 0, sellValue: 40e6, insiders: 2, text: 'x' };
    const [withCik] = regulatoryFlags({ eightKs: [], findings: [], insider, cik: '1045810' });
    expect(withCik!.url).toBe('https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=1045810&type=4&owner=include&count=40');
    const [without] = regulatoryFlags({ eightKs: [], findings: [], insider });
    expect(without).not.toHaveProperty('url');
  });

  it('sends agency findings to the agency\'s own public search page', () => {
    const f = (source: 'cfpb' | 'nhtsa' | 'fda-drug' | 'sec-enforcement') => regulatoryFlags({ eightKs: [], findings: [{ source, level: 'watch', flag: true, text: 't', why: 'w' }] })[0]!.url;
    expect(f('cfpb')).toMatch(/^https:\/\/www\.consumerfinance\.gov\//);
    expect(f('nhtsa')).toMatch(/^https:\/\/www\.nhtsa\.gov\//);
    expect(f('fda-drug')).toMatch(/^https:\/\/www\.accessdata\.fda\.gov\//);
    expect(f('sec-enforcement')).toMatch(/^https:\/\/www\.sec\.gov\//);
  });
});
