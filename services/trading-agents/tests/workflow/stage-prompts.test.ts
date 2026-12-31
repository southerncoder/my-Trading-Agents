/** Every stage's prompt as the model receives it: whole reports, the plan it judges, and no request to answer no one. */
import assert from 'node:assert/strict';
import { assessDataQuality, buildEvidenceBlock, outputDiscipline, reportRules } from '../../src/agents/base/evidence';
import { NewsAnalyst } from '../../src/agents/analysts/news-analyst';
import { SocialAnalyst } from '../../src/agents/analysts/social-analyst';
import { BullResearcher } from '../../src/agents/researchers/bull-researcher';
import { BearResearcher } from '../../src/agents/researchers/bear-researcher';
import { ResearchManager } from '../../src/agents/managers/research-manager';
import { Trader } from '../../src/agents/trader/trader';
import { RiskyAnalyst } from '../../src/agents/risk-mgmt/risky-analyst';
import { SafeAnalyst } from '../../src/agents/risk-mgmt/safe-analyst';
import { NeutralAnalyst } from '../../src/agents/risk-mgmt/neutral-analyst';
import { PortfolioManager } from '../../src/agents/risk-mgmt/portfolio-manager';

process.env.ANALYSIS_ADJUSTMENTS = 'indicators,entrycheck,flat,noise';
process.env.SOCIAL_DATA = 'off';

let calls: string[] = [];
const llm: any = {
  invoke: async (messages: any[]) => {
    calls.push(messages.map((m) => String(m.content)).join('\n'));
    return { content: 'reply' };
  }
};
const report = (name: string) => `${name} start ${'x'.repeat(3000)} ${name} end`;
const state = (): any => ({
  messages: [],
  company_of_interest: 'AAA',
  trade_date: '2026-01-05',
  market_report: report('MARKET'),
  news_report: report('NEWS'),
  fundamentals_report: report('FUND'),
  sentiment_report: report('SOCIAL'),
  investment_debate_state: { bull_history: 'BULL CASE', bear_history: 'BEAR CASE', history: '', current_response: '', judge_decision: '', count: 0 },
  investment_plan: 'RESEARCH PLAN',
  trader_investment_plan: 'TRADER PLAN',
  risk_debate_state: { current_risky_response: 'RISKY VIEW', current_safe_response: 'SAFE VIEW', current_neutral_response: 'NEUTRAL VIEW', history: '', count: 0 }
});
async function promptOf(Stage: any): Promise<string> {
  calls = [];
  await new Stage(llm, []).process(state());
  assert.equal(calls.length, 1, `${Stage.name} makes one model call`);
  const text = calls[0]!;
  assert.doesNotMatch(text, /undefined|\[object Object\]|\$\{/, `${Stage.name} has an unfilled value`);
  assert.equal((text.match(/VERDICT: BULLISH or/g) ?? []).length, Stage === PortfolioManager ? 0 : 1, `${Stage.name} verdict line`);
  return text;
}
const ANSWER = /Address the opposing arguments/;

for (const Stage of [BullResearcher, BearResearcher, Trader, RiskyAnalyst, SafeAnalyst, NeutralAnalyst, PortfolioManager]) {
  const text = await promptOf(Stage);
  for (const name of ['MARKET', 'NEWS', 'FUND', 'SOCIAL']) {
    assert.equal(text.split(`${name} end`).length - 1, 1, `${Stage.name} gets the whole ${name} report once`);
  }
}

for (const Stage of [BullResearcher, ResearchManager, Trader, RiskyAnalyst]) assert.doesNotMatch(await promptOf(Stage), ANSWER, Stage.name);
for (const Stage of [BearResearcher, SafeAnalyst, NeutralAnalyst]) assert.match(await promptOf(Stage), ANSWER, Stage.name);

const pm = await promptOf(PortfolioManager);
for (const part of ['RESEARCH PLAN', 'TRADER PLAN', 'RISKY VIEW', 'SAFE VIEW', 'NEUTRAL VIEW', '"action_now"', 'FINAL DECISION:']) assert.ok(pm.includes(part), `PM prompt has ${part}`);
for (const text of [pm, await promptOf(ResearchManager)]) assert.match(text, /conflict alone is not a reason to choose HOLD/);
assert.match(await promptOf(BearResearcher), /BULL CASE/);
// Only stages asked for an entry stance hear of one; the others used to add their own version of the line.
for (const Stage of [BullResearcher, BearResearcher, RiskyAnalyst]) assert.doesNotMatch(await promptOf(Stage), /ENTRY STANCE/, Stage.name);
assert.match(await promptOf(Trader), /ENTRY STANCE: NOW or/);

// With no data there is nothing to analyze: the reason goes through as the report, without a model call.
calls = [];
const social = await new SocialAnalyst(llm, []).process(state());
assert.match(String(social.sentiment_report), /^SOCIAL DATA UNAVAILABLE/);
const realFetch = globalThis.fetch;
process.env.NEWS_AGGREGATOR_URL = 'http://news.test';
globalThis.fetch = (async () => { throw new Error('source down'); }) as any;
const news = await new NewsAnalyst(llm, []).process(state());
assert.match(String(news.news_report), /^NEWS DATA UNAVAILABLE/);
// A test run asks for saved news only; with none saved, news is left out on purpose and does not force HOLD.
let asked = '';
globalThis.fetch = (async (url: any) => { asked = String(url); return new Response(JSON.stringify({ data: { articles: [] } })); }) as any;
const withheld = await new NewsAnalyst(llm, []).process(state());
assert.match(asked, /&savedOnly=1$/);
assert.match(String(withheld.news_report), /^NEWS WITHHELD: test run/);
assert.equal(assessDataQuality({ ...state(), news_report: withheld.news_report }).criticalMissing, false);
globalThis.fetch = realFetch;
assert.equal(calls.length, 0, 'no model call without data');

assert.match(buildEvidenceBlock({ market_report: 'M'.repeat(9000) }), /report cut here for length/);
assert.match(reportRules(300), /Maximum 300 words/);
assert.match(outputDiscipline(200), ANSWER);
// sharedprefix: what several stages receive comes first and word for word the same, so the provider can reuse it.
process.env.ANALYSIS_ADJUSTMENTS = 'all';
const start = async (A: any, B: any) => {
  const [a, b] = [await promptOf(A), await promptOf(B)];
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return a.slice(0, n);
};
const EVERY_REPORT = /MARKET end[^]*NEWS end[^]*FUND end[^]*SOCIAL end/;
for (const Stage of [BearResearcher, RiskyAnalyst, SafeAnalyst, NeutralAnalyst]) assert.match(await start(BullResearcher, Stage), EVERY_REPORT, Stage.name);
assert.match(await start(RiskyAnalyst, SafeAnalyst), /TRADER PLAN/);
assert.match(await start(SafeAnalyst, NeutralAnalyst), /TRADER PLAN[^]*RISKY VIEW/);
assert.match(await start(Trader, PortfolioManager), new RegExp(EVERY_REPORT.source + '[^]*RESEARCH PLAN'));
assert.match(await promptOf(Trader), /YOUR ROLE\nYou are the Trader[^]*YOUR TASK\nWrite the trading plan[^]*analyst evidence above/);
for (const Stage of [BearResearcher, SafeAnalyst, NeutralAnalyst, Trader, PortfolioManager]) {
  const text = await promptOf(Stage);
  for (const part of ['MARKET end', 'TRADER PLAN', 'RISKY VIEW', 'SAFE VIEW', 'RESEARCH PLAN', 'BULL CASE']) {
    assert.ok(text.split(part).length <= 2, `${Stage.name} has ${part} once`);
  }
}
delete process.env.ANALYSIS_ADJUSTMENTS;
console.log('stage-prompts tests passed');
