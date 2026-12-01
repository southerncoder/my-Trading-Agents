import { describe, expect, it } from 'vitest';
import { cfpbFlag, fdaRecalls, cfpbComplaints } from '../../src/regulatory/agencies';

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
    expect(reason.endsWith('…')).toBe(true);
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
