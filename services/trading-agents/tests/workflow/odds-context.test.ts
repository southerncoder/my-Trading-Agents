// Prediction-market odds as analyst evidence: off by default, never sent to a cloud model, never a reason to fail.
import assert from 'node:assert/strict';
import { adjustmentOn, outputDiscipline } from '../../src/agents/base/evidence';
import { cloudModelReason, companyOddsBlock, companyOddsText, macroOddsBlock, macroOddsText, type OddsBet } from '../../src/agents/base/odds-context';

const NOW = new Date('2026-12-18T23:00:00Z');
const LOCAL = { LLM_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://host.docker.internal:11434', DEFAULT_LLM_MODEL: 'qwen3.5:9b', TRADER_LLM_MODEL: 'qwen3.5:9b' };
const bet = (o: Partial<OddsBet> = {}): OddsBet => ({
  venue: 'kalshi', question: 'Hike 25bps in January?', eventTitle: 'Fed decision in Jan 2027?', leading: 'Yes', probability: 0.81,
  volume: 1_500_000, ends: '2027-01-27', thin: false, ...o,
});

(async () => {
  try {
    console.log('🧪 Odds context');

    // The flag: `all` (what the nightly run uses) does not include it.
    process.env.ANALYSIS_ADJUSTMENTS = 'all';
    assert.equal(adjustmentOn('odds'), false);
    assert.equal(adjustmentOn('noise'), true);
    process.env.ANALYSIS_ADJUSTMENTS = 'all,odds';
    assert.equal(adjustmentOn('odds'), true);

    // Only local models.
    assert.equal(cloudModelReason(LOCAL), null);
    assert.equal(cloudModelReason({ ...LOCAL, LLM_PROVIDER: 'remote_lmstudio', REMOTE_LM_STUDIO_BASE_URL: 'http://192.168.0.5:1234/v1' }), null);
    for (const bad of [
      { TRADER_LLM_MODEL: 'gpt-oss:20b-cloud' }, { QUICK_THINK_LLM: 'glm-5.3-flash:cloud' }, { LLM_PROVIDER: 'openai' }, { LLM_PROVIDER: undefined },
      { OLLAMA_BASE_URL: 'https://ollama.com' }, { LLM_BACKEND_URL: 'not a url' }, { REMOTE_LM_STUDIO_BASE_URL: 'https://models.example.com/v1' },
    ]) assert.ok(cloudModelReason({ ...LOCAL, ...bad }), `must refuse ${JSON.stringify(bad)}`);

    // Macro: the next event of each kind, per venue; other countries, later meetings and untested prices stay out.
    const topics = [
      { id: 'fed', markets: [bet(), bet({ eventTitle: 'Fed decision in Mar 2027?', question: 'March?', ends: '2027-03-17' }), bet({ venue: 'polymarket', eventTitle: 'Fed Decision in January?', question: 'Poly January?' }), bet({ question: 'Will the Federal Reserve Hike rates by 0bps at their January 2027 meeting?' }), bet({ eventTitle: 'Fed decisions (Oct-Jan)', question: 'Pause-Hike?' })] },
      { id: 'inflation', markets: [bet({ venue: 'polymarket', eventTitle: 'China Annual Inflation 2026', question: 'China?' }), bet({ eventTitle: 'CPI YoY in December', question: 'CPI above 3.3%?' }), bet({ eventTitle: 'Core CPI YoY in December', question: 'Core above 2.8%?' }), bet({ eventTitle: 'CPI YoY in December', question: 'Thin?', thin: true })] },
      { id: 'recession', markets: [bet({ eventTitle: 'Recession in 2027?', question: 'Recession in 2027?', probability: 0.004, ends: '2028-01-31' }), bet({ eventTitle: 'Recession this year?', question: 'Nearly over?', ends: '2027-01-31' }), bet({ eventTitle: 'UK Recession in 2026?', question: 'UK?' }), bet({ eventTitle: 'Recession this year?', question: 'Already over?', ends: '2026-12-01' })] },
      { id: 'stocks', markets: [bet({ eventTitle: 'S&P close price end of 2026?', question: 'S&P 7200-7399?' }), bet({ eventTitle: "Nvidia's Market Cap end of 2026?", question: 'Nvidia cap?' })] },
    ];
    const macro = macroOddsText(topics, '2026-12-18');
    for (const yes of ['[Kalshi] Hike 25bps in January? 81%', '[Polymarket] Poly January?', 'CPI above 3.3%?', 'Core above 2.8%?', 'Recession in 2027? under 1%', 'leave rates unchanged at', 'S&P 7200-7399?', '1,500,000 contracts', '1,500,000 dollars']) assert.ok(macro.includes(yes), `has ${yes}`);
    for (const no of ['March?', 'Pause-Hike?', 'China?', 'Thin?', 'Nearly over?', 'UK?', 'Already over?', 'Nvidia cap?']) assert.ok(!macro.includes(no), `leaves out ${no}`);
    assert.ok(outputDiscipline(100).includes('[odds]'), 'later stages are told the tag');
    assert.equal(macroOddsText([], '2026-12-18'), '');

    // Company: results only.
    const company = companyOddsText([
      bet({ eventTitle: 'Acme revenue in Q4', question: 'Revenue above $10 billion?' }), bet({ eventTitle: 'Acme revenue guidance', question: 'Guidance above $11 billion?' }),
      bet({ eventTitle: 'What will Acme say during their next earnings call?', question: 'Says tariff?' }), bet({ eventTitle: 'Acme board member out?', question: 'Board?' }),
    ], 'ACME', '2026-12-18');
    assert.ok(company.includes('Revenue above') && company.includes('Guidance above') && !company.includes('Says tariff') && !company.includes('Board?'));

    // The blocks: every way out is an empty string, and nothing is fetched when odds may not be used.
    let calls = 0;
    const fetcher = async () => { calls++; return { data: { topics } }; };
    assert.equal(await macroOddsBlock('2026-12-18', fetcher, { ...LOCAL, TRADER_LLM_MODEL: 'x:20b-cloud' }, NOW), '');
    assert.equal(await macroOddsBlock('2026-11-17', fetcher, LOCAL, NOW), '', 'an older date must not see today\'s odds');
    process.env.ANALYSIS_ADJUSTMENTS = 'all';
    assert.ok(!outputDiscipline(100).includes('[odds]'));
    assert.equal(await macroOddsBlock('2026-12-18', fetcher, LOCAL, NOW), '');
    assert.equal(calls, 0);
    process.env.ANALYSIS_ADJUSTMENTS = 'odds';
    assert.ok((await macroOddsBlock('2026-12-18', fetcher, LOCAL, NOW)).startsWith('WHAT PREDICTION MARKETS PRICE'));
    assert.ok(await macroOddsBlock('2026-12-18', fetcher, LOCAL, new Date('2026-12-19T01:00:00Z')), 'an evening run, when UTC is already tomorrow');
    let path = '';
    assert.equal(await companyOddsBlock('BRK.B', '2026-12-18', async (p) => { path = p; throw new Error('down'); }, LOCAL, NOW), '');
    assert.equal(path, '/stock/BRK.B/odds');
    console.log('🎉 Odds context test complete');
  } catch (e) {
    console.error('❌ Test failed:', e);
    process.exit(1);
  } finally {
    delete process.env.ANALYSIS_ADJUSTMENTS;
  }
})();
