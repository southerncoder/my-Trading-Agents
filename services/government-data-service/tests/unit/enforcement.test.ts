import { describe, expect, it } from 'vitest';
import { entityNames, matchesCompany, parseEnforcementFeed, secEnforcement, resetEnforcementCache } from '../../src/regulatory/enforcement';

const feed = (items: Array<{ title: string; link: string; date: string; id: string }>) =>
  `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>x</title>` +
  items.map((i) => `<item><title>${i.title}</title><link>${i.link} </link><description>${i.title}</description><pubDate>${i.date}</pubDate><dc:creator>${i.id}</dc:creator></item>`).join('') +
  `</channel></rss>`;

describe('parseEnforcementFeed', () => {
  it('reads title, link, date and release id', () => {
    const out = parseEnforcementFeed(feed([{ title: 'Morgan Stanley &amp; Co. LLC', link: 'https://www.sec.gov/lr-1', date: 'Wed, 25 Nov 2026 10:35:41 -0500', id: 'LR-1' }]), 'litigation');
    expect(out).toEqual([{ id: 'LR-1', title: 'Morgan Stanley & Co. LLC', link: 'https://www.sec.gov/lr-1', date: '2026-11-25', kind: 'litigation' }]);
  });
  it('returns nothing for an empty or broken feed', () => {
    expect(parseEnforcementFeed('<html>nope</html>', 'admin')).toEqual([]);
  });
});

describe('entityNames', () => {
  it('splits a title into the parties it names, without legal suffixes', () => {
    expect(entityNames('Morgan Stanley Capital Services LLC, Morgan Stanley & Co. International PLC, and Morgan Stanley Europe SE')).toEqual([
      'morgan stanley capital services', 'morgan stanley co international', 'morgan stanley europe',
    ]);
    expect(entityNames('Michael A. Smith; Douglas and Joshua Dalton')).toContain('michael a smith');
  });
});

describe('matchesCompany', () => {
  it('matches a party whose name is exactly the company', () => {
    expect(matchesCompany('tesla', 'Tesla, Inc.')).toBe(true);
    expect(matchesCompany('jpmorgan chase', 'JPMorgan Chase & Co.')).toBe(true);
  });
  it('matches a subsidiary of a multi-word company, by corporate-structure words only', () => {
    expect(matchesCompany('morgan stanley', 'Morgan Stanley Capital Services LLC, Morgan Stanley Europe SE')).toBe(true);
  });
  it('does not match a different company that shares a word, or a one-word name prefix', () => {
    expect(matchesCompany('meta', 'Meta Materials Inc.')).toBe(false);
    expect(matchesCompany('apple', 'Apple Hospitality REIT')).toBe(false);
    expect(matchesCompany('morgan stanley', 'Morgan Stanley Smith Barney Charitable Foundation')).toBe(false);
    expect(matchesCompany('ford', 'Ford Credit Auto Owner Trust')).toBe(false);
  });
  it('never matches an empty name', () => {
    expect(matchesCompany('', 'Anything Inc.')).toBe(false);
  });
});

describe('secEnforcement', () => {
  const lit = feed([
    { title: 'Tesla, Inc.', link: 'https://www.sec.gov/lr-10', date: 'Mon, 23 Nov 2026 09:00:00 -0500', id: 'LR-10' },
    { title: 'Someone Else LLC', link: 'https://www.sec.gov/lr-11', date: 'Mon, 23 Nov 2026 09:00:00 -0500', id: 'LR-11' },
  ]);
  const admin = feed([{ title: 'Tesla Inc', link: 'https://www.sec.gov/files/litigation/admin/2026/34-1.pdf', date: 'Tue, 10 Mar 2026 09:00:00 -0500', id: '34-1' }]);
  const getText = async (url: string) => (url.includes('litigation-releases') ? lit : admin);

  it('reports a recent action that names the company, as a watch item with a reason and the release link', async () => {
    resetEnforcementCache();
    const r = await secEnforcement('tesla', '2026-11-30', getText);
    expect(r?.level).toBe('watch');
    expect(r?.count).toBe(1);
    expect(r?.text).toMatch(/1 SEC enforcement action/);
    expect(r?.text).toContain('LR-10');
    expect(r?.why).toMatch(/penalt|enforcement/i);
  });
  it('is undefined when nothing names the company', async () => {
    resetEnforcementCache();
    expect(await secEnforcement('nvidia', '2026-11-30', getText)).toBeUndefined();
  });
  it('fails, so it is reported as unavailable, when neither feed can be read', async () => {
    resetEnforcementCache();
    await expect(secEnforcement('tesla', '2026-11-30', async () => Promise.reject(new Error('down')))).rejects.toThrow();
  });
  it('keeps what it has when one feed fails', async () => {
    resetEnforcementCache();
    const r = await secEnforcement('tesla', '2026-11-30', async (u) => (u.includes('administrative') ? Promise.reject(new Error('down')) : lit));
    expect(r?.count).toBe(1);
  });
});
