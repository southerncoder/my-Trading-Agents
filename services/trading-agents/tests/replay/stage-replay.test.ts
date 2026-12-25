/** Stage-frozen replays: hand-written states and fake agents, no model calls.  npx vite-node tests/replay/stage-replay.test.ts */
import assert from 'node:assert/strict';
import {
  entryStance,
  frozenState,
  replayFrom,
  replayOutcome,
  savedState,
  STAGES,
  type SavedState,
  type Stage
} from '../../src/replay/stage-replay';
import { AgentStateHelpers, type AgentState } from '../../src/types/agent-states';

const reports = {
  market_report: 'MARKET: price 100, trend up. ' + 'x'.repeat(200),
  news_report: 'NEWS: nothing new. ' + 'x'.repeat(200),
  fundamentals_report: 'FUNDAMENTALS: steady. ' + 'x'.repeat(200),
  sentiment_report: 'SOCIAL: quiet. ' + 'x'.repeat(200)
};
const full: SavedState = {
  company_of_interest: 'AAA',
  trade_date: '2030-01-02',
  ...reports,
  investment_debate_state: {
    ...AgentStateHelpers.createInitialInvestDebateState(),
    bull_history: 'BULL',
    bear_history: 'BEAR',
    history: 'H',
    judge_decision: 'RM PLAN',
    count: 2
  },
  investment_plan: 'RM PLAN',
  trader_investment_plan: 'TRADER PLAN\nENTRY STANCE: WAIT',
  risk_debate_state: {
    ...AgentStateHelpers.createInitialRiskDebateState(),
    current_risky_response: 'RISKY',
    current_safe_response: 'SAFE',
    current_neutral_response: 'NEUTRAL',
    judge_decision: 'OLD PM',
    count: 3
  },
  final_trade_decision: 'OLD PM'
};

// savedState keeps the stage fields and drops messages and metadata
const saved = savedState({ ...full, messages: [{ huge: true }], metadata: { educational_review: {} }, sender: 'pm' });
assert.equal('messages' in saved, false);
assert.equal('metadata' in saved, false);
assert.equal(saved.trader_investment_plan, full.trader_investment_plan);
assert.throws(() => savedState({ market_report: 'x' }), /company_of_interest/);

// A replay from the trader keeps everything before it and nothing it or later stages wrote
const t = frozenState(full, 'trader');
assert.equal(t.investment_plan, 'RM PLAN');
assert.equal(t.trader_investment_plan, undefined);
assert.equal(t.risk_debate_state, undefined);
assert.equal(t.final_trade_decision, undefined);
assert.equal(t.market_report, reports.market_report);

// From the PM: all three risk views, but not the old PM answer
const p = frozenState(full, 'portfolio_manager');
assert.equal(p.risk_debate_state!.current_neutral_response, 'NEUTRAL');
assert.equal(p.risk_debate_state!.judge_decision, '');
assert.equal(p.final_trade_decision, undefined);

// From the safe analyst: the risky view stays, safe and neutral are gone
const s = frozenState(full, 'safe');
assert.equal(s.risk_debate_state!.current_risky_response, 'RISKY');
assert.equal(s.risk_debate_state!.current_safe_response, '');
assert.equal(s.risk_debate_state!.current_neutral_response, '');

// From the bull: no debate at all; from the research manager: both arguments, no judge decision
assert.equal(frozenState(full, 'bull').investment_debate_state, undefined);
const rm = frozenState(full, 'research_manager');
assert.equal(rm.investment_debate_state!.bear_history, 'BEAR');
assert.equal(rm.investment_debate_state!.judge_decision, '');
assert.equal(rm.investment_plan, undefined);

// A stage's missing input stops the replay instead of running on a blank
assert.throws(() => frozenState({ ...full, trader_investment_plan: undefined }, 'risky'), /trader plan/);
assert.doesNotThrow(() => frozenState({ ...full, trader_investment_plan: undefined }, 'trader'));

// Stance lines: the last one counts; markdown bold is tolerated
assert.equal(entryStance('ENTRY STANCE: WAIT\n...\n**ENTRY STANCE: NOW**'), 'NOW');
assert.equal(entryStance('no line here'), null);

// replayFrom runs exactly the stages from `from` on, in order, each seeing the one before it
const ran: Stage[] = [];
const pm =
  '{"decision":"BUY","action_now":"enter_now","confidence":0.7,"trigger_price":null,"walk_away_price":"95.5"}\nFINAL DECISION: BUY\nCONFIDENCE: 0.7';
const fake = (stage: Stage) => ({
  async process(state: AgentState): Promise<Partial<AgentState>> {
    ran.push(stage);
    if (stage === 'trader') return { trader_investment_plan: 'NEW PLAN\nENTRY STANCE: NOW' };
    const r = state.risk_debate_state ?? AgentStateHelpers.createInitialRiskDebateState();
    if (stage === 'risky') {
      assert.equal(state.trader_investment_plan, 'NEW PLAN\nENTRY STANCE: NOW');
      return { risk_debate_state: { ...r, current_risky_response: 'R2' } };
    }
    if (stage === 'safe') return { risk_debate_state: { ...r, current_safe_response: 'S2' } };
    if (stage === 'neutral') return { risk_debate_state: { ...r, current_neutral_response: 'N2' } };
    if (stage === 'portfolio_manager') {
      assert.equal(r.current_neutral_response, 'N2');
      return { risk_debate_state: { ...r, judge_decision: pm }, final_trade_decision: pm };
    }
    throw new Error(`${stage} should not run`);
  }
});
const done = await replayFrom(full, 'trader', async stage => fake(stage));
assert.deepEqual(ran, STAGES.slice(STAGES.indexOf('trader')));
const out = replayOutcome(done, 'trader');
assert.equal(out.decision, 'BUY');
assert.equal(out.action_now, 'enter_now');
assert.equal(out.guard, false);
assert.equal(out.trigger_price, null);
assert.equal(out.walk_away_price, 95.5);
assert.equal(out.stances.trader, 'NOW');
assert.equal(out.stances.portfolio_manager, 'NOW', 'from the PM action_now');
assert.equal('research_manager' in out.stances, false);

// The data-quality guard forces HOLD when a core report is missing, as in analyzeAndDecide
const guarded = replayOutcome({ ...done, market_report: '' }, 'trader');
assert.equal(guarded.decision, 'HOLD');
assert.equal(guarded.guard, true);

console.log('stage-replay tests passed');
