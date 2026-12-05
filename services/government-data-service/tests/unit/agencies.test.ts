import { describe, expect, it } from 'vitest';
import { cfpbFlag, fdaRecalls, cfpbComplaints, nhtsaRecalls } from '../../src/regulatory/agencies';

const recall = (n: string, cls: string, date: string, reason = 'Subpotent Drug', status = 'Ongoing') => ({
  recall_number: n, classification: cls, report_date: date, status, reason_for_recall: reason, recalling_firm: 'Pfizer', product_description: `Product ${n}`,
});

describe('fdaRecalls', () => {
  it('counts distinct recalls, flags Class I, and reports the newest date and main reason', async () => {
    const getJson = async () => ({
      meta: { results: { total: 3 } },
      results: [recall('D-1', 'Class II', '20261028'), recall('D-1', 'Class II', '20261028'), recall('D-2', 'Class I', '20261015', 'Contamination')],
    });
    const r = await fdaRecalls('fda-drug', 'pfizer', '2026-11-30', getJson);
    expect(r).toMatchObject({ source: 'fda-drug', count: 2, classI: 1, latest: '2026-10-28', flag: true });
    expect(r?.text).toContain('2 FDA drug recalls');
    expect(r?.text).toContain('1 Class I');
  });

  it('alerts on a Class I recall and says why; lower classes are information only', async () => {
    const serious = await fdaRecalls('fda-drug', 'pfizer', '2026-11-30', async () => ({ results: [recall('D-9', 'Class I', '20261015', 'Contamination')] }));
    expect(serious).toMatchObject({ level: 'alert' });
    expect(serious?.why).toMatch(/serious injury or death/);
    const mild = await fdaRecalls('fda-drug', 'pfizer', '2026-11-30', async () => ({ results: [recall('D-8', 'Class II', '20261015')] }));
    expect(mild).toMatchObject({ level: 'info', flag: false });
    expect(mild?.why).toMatch(/repeat/i);
  });

  it('shortens a very long recall reason', async () => {
    const long = 'Product contains tartar sauce, resulting in undeclared ingredients including but not limited to mustard and soybean oil and more';
    const r = await fdaRecalls('fda-food', 'kraft heinz', '2026-11-30', async () => ({ results: [recall('F-1', 'Class II', '20260923', long)] }));
    const reason = r!.text.split('most common reason: ')[1]!;
    expect(reason.length).toBeLessThanOrEqual(81);
    expect(reason.endsWith('\u2026')).toBe(true);
  });

  it('is undefined when the FDA lists none (its API answers 404 for an empty search)', async () => {
    const getJson = async () => {
      throw Object.assign(new Error('Not Found'), { status: 404 });
    };
    expect(await fdaRecalls('fda-device', 'nobody', '2026-11-30', getJson)).toBeUndefined();
  });

  it('asks for the 90 days before asOf and quotes the firm name', async () => {
    let url = '';
    await fdaRecalls('fda-food', 'kraft heinz', '2026-11-30', async (u: string) => {
      url = u;
      return { results: [] };
    });
    expect(url).toContain('api.fda.gov/food/enforcement.json');
    expect(decodeURIComponent(url)).toContain('recalling_firm:"kraft heinz"');
    expect(url).toContain('20260901');
    expect(url).toContain('20261130');
  });
});

describe('cfpbFlag', () => {
  it('flags a surge of at least 1.5x with a meaningful base, not noise on small numbers', () => {
    expect(cfpbFlag(300, 150)).toBe(true);
    expect(cfpbFlag(6018, 5800)).toBe(false);
    expect(cfpbFlag(30, 10)).toBe(false);
    expect(cfpbFlag(200, 0)).toBe(false);
  });
});

describe('cfpbComplaints', () => {
  const page = (total: number, name = 'JPMORGAN CHASE & CO.') => ({
    hits: { total: { value: total } },
    aggregations: { company: { company: { buckets: [{ key: name, doc_count: total }] } }, issue: { issue: { buckets: [{ key: 'Managing an account', doc_count: 9 }] } } },
  });

  it('compares the last 90 days with the 90 before and names the top issue', async () => {
    const answers = [page(300), page(100)];
    const r = await cfpbComplaints('jpmorgan chase', '2026-11-30', async () => answers.shift());
    expect(r).toMatchObject({ source: 'cfpb', current: 300, prior: 100, flag: true, company: 'JPMORGAN CHASE & CO.' });
    expect(r?.text).toContain('300 CFPB complaints');
    expect(r?.text).toContain('Managing an account');
  });

  it('is a watch item with a reason on a surge, and information only otherwise', async () => {
    const answers = [page(300), page(100)];
    const surge = await cfpbComplaints('jpmorgan chase', '2026-11-30', async () => answers.shift());
    expect(surge).toMatchObject({ level: 'watch' });
    expect(surge?.why).toMatch(/fines|enforcement|action/i);
    const calm = [page(6018), page(5800)];
    const quiet = await cfpbComplaints('jpmorgan chase', '2026-11-30', async () => calm.shift());
    expect(quiet).toMatchObject({ level: 'info', flag: false });
  });

  it('is undefined when the company has no complaints on file', async () => {
    expect(await cfpbComplaints('nobody', '2026-11-30', async () => page(0))).toBeUndefined();
  });
});

describe('fdaRecalls truncation', () => {
  it('refuses to report when the FDA has more matches than it returned, instead of risking a false "none Class I"', async () => {
    const getJson = async () => ({ meta: { results: { total: 250 } }, results: [recall('D-1', 'Class II', '20261028')] });
    await expect(fdaRecalls('fda-drug', 'pfizer', '2026-11-30', getJson)).rejects.toThrow(/truncat/i);
  });
});

describe('nhtsaRecalls', () => {
  const rec = (id: string, received: string, extra: Record<string, unknown> = {}) => ({ NHTSACampaignNumber: id, ReportReceivedDate: received, Component: 'TIRES', parkIt: false, parkOutSide: false, ...extra });
  const feed = (recalls: Record<string, unknown[]>, models = ['MODEL 3', 'MODEL Y']) => async (url: string) => {
    if (url.includes('/products/vehicle/models')) return { results: models.map((m) => ({ model: m })) };
    const model = decodeURIComponent(/model=([^&]+)/.exec(url)![1]!).toUpperCase();
    return { Count: 0, results: recalls[model] ?? [] };
  };

  it('counts distinct campaigns from the last 90 days across models and years, and ignores older ones', async () => {
    const getJson = feed({ 'MODEL 3': [rec('24V1', '20/11/2026'), rec('24V2', '01/01/2026')], 'MODEL Y': [rec('24V1', '20/11/2026'), rec('24V3', '10/10/2026')] });
    const r = await nhtsaRecalls(['tesla'], '2026-11-30', getJson);
    expect(r?.count).toBe(2);
    expect(r?.level).toBe('info');
    expect(r?.latest).toBe('2026-11-20');
    expect(r?.text).toMatch(/2 vehicle recalls/);
  });

  it('alerts, and says why, when a recall tells owners to stop driving or park outside', async () => {
    const getJson = feed({ 'MODEL 3': [rec('24V9', '20/11/2026', { parkOutSide: true })] });
    const r = await nhtsaRecalls(['tesla'], '2026-11-30', getJson);
    expect(r?.level).toBe('alert');
    expect(r?.text).toMatch(/park outside|stop driving/i);
    expect(r?.why).toMatch(/fire|injur|crash/i);
  });

  it('asks for a model without NHTSA\'s "(ALL VARIANTS)" suffix, which its recall endpoint rejects', async () => {
    const asked: string[] = [];
    const getJson = async (url: string) => {
      if (url.includes('/products/vehicle/models')) return { results: [{ model: 'MODEL 3 (ALL VARIANTS)' }] };
      asked.push(decodeURIComponent(/model=([^&]+)/.exec(url)![1]!));
      return { results: [] };
    };
    await nhtsaRecalls(['tesla'], '2026-11-30', getJson);
    expect(new Set(asked)).toEqual(new Set(['MODEL 3']));
  });
  it('treats a 400 from the recall endpoint as "no recalls for that model and year", as NHTSA does for a year it has no data for', async () => {
    const getJson = async (url: string) => {
      if (url.includes('/products/vehicle/models')) return { results: [{ model: 'MODEL 3' }] };
      throw Object.assign(new Error('400 Bad Request'), { status: 400 });
    };
    expect(await nhtsaRecalls(['tesla'], '2026-11-30', getJson)).toBeUndefined();
  });

  it('still fails on a server error, so an outage is not an all-clear', async () => {
    const getJson = async (url: string) => {
      if (url.includes('/products/vehicle/models')) return { results: [{ model: 'MODEL 3' }] };
      throw Object.assign(new Error('503'), { status: 503 });
    };
    await expect(nhtsaRecalls(['tesla'], '2026-11-30', getJson)).rejects.toThrow();
  });
  it('is undefined when nothing was recalled in the window', async () => {
    expect(await nhtsaRecalls(['tesla'], '2026-11-30', feed({ 'MODEL 3': [rec('24V2', '01/01/2026')] }))).toBeUndefined();
    expect(await nhtsaRecalls([], '2026-11-30', feed({}))).toBeUndefined();
  });

  it('refuses to answer when the lookup is larger than its call budget, instead of reporting a partial check', async () => {
    await expect(nhtsaRecalls(['ford'], '2026-11-30', feed({}, Array.from({ length: 30 }, (_, i) => `M${i}`)), 20)).rejects.toThrow(/budget/i);
  });
});

describe('findings point at the records behind them', () => {
  it('FDA: the exact query that produced the count', async () => {
    const r = await fdaRecalls('fda-drug', 'pfizer', '2026-11-30', async () => ({ results: [recall('D-1', 'Class II', '20261028')] }));
    expect(r?.url).toContain('https://api.fda.gov/drug/enforcement.json?search=');
    expect(decodeURIComponent(r!.url!)).toContain('recalling_firm:"pfizer"');
    expect(r?.url).toContain('20261130');
  });

  it('CFPB: the complaints for the matched company and the 90 days counted', async () => {
    const page = (n: number) => ({ hits: { total: { value: n } }, aggregations: { company: { company: { buckets: [{ key: 'JPMORGAN CHASE & CO.', doc_count: n }] } }, issue: { issue: { buckets: [] } } } });
    const answers = [page(300), page(100)];
    const r = await cfpbComplaints('jpmorgan chase', '2026-11-30', async () => answers.shift());
    expect(r?.url).toContain('https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/?');
    expect(decodeURIComponent(r!.url!)).toContain('company=JPMORGAN CHASE & CO.');
    expect(r?.url).toContain('date_received_min=2026-09-01');
    expect(r?.url).toContain('date_received_max=2026-11-30');
  });

  it('NHTSA: the campaign that most needs attention (a park-it one first, else the newest)', async () => {
    const rec = (id: string, received: string, park = false) => ({ NHTSACampaignNumber: id, ReportReceivedDate: received, parkIt: false, parkOutSide: park });
    const feed = (recalls: unknown[]) => async (url: string) => (url.includes('/products/vehicle/models') ? { results: [{ model: 'MODEL 3' }] } : { results: recalls });
    const parked = await nhtsaRecalls(['tesla'], '2026-11-30', feed([rec('26V300000', '20/11/2026'), rec('26V100000', '01/10/2026', true)]));
    expect(parked?.url).toBe('https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=26V100000');
    const plain = await nhtsaRecalls(['tesla'], '2026-11-30', feed([rec('26V300000', '20/11/2026'), rec('26V200000', '01/10/2026')]));
    expect(plain?.url).toBe('https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=26V300000');
  });
});
