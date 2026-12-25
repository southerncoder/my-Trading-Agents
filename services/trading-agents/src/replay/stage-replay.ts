/**
 * Stage-frozen replays: run the pipeline again from one stage on, with every earlier stage's output kept exactly as it
 * was. Two runs from the same frozen state can only differ through the stages that ran again, so the flip rate between
 * repeats measures those stages' own noise, and the flip rate between two prompt settings measures the change.
 *
 * The pipeline is a straight line (see langgraph-working.ts): analysts -> bull -> bear -> research manager -> trader ->
 * risky -> safe -> neutral -> portfolio manager. Agents read only the state fields below, never the message history.
 */
import { assessDataQuality } from '../agents/base/evidence';
import { parseDecision } from '../agents/base/decision-parser';
import { AgentStateHelpers, type AgentState } from '../types/agent-states';
import { withUsageContext } from '../observability/llm-usage';

export const STAGES = [
  'bull',
  'bear',
  'research_manager',
  'trader',
  'risky',
  'safe',
  'neutral',
  'portfolio_manager'
] as const;
export type Stage = (typeof STAGES)[number];

/** The state fields a stage's input can depend on; everything an analysis writes except messages and metadata. */
const SAVED_FIELDS = [
  'company_of_interest',
  'trade_date',
  'market_report',
  'sentiment_report',
  'news_report',
  'fundamentals_report',
  'investment_debate_state',
  'investment_plan',
  'trader_investment_plan',
  'risk_debate_state',
  'final_trade_decision'
] as const;

export type SavedState = Partial<Pick<AgentState, (typeof SAVED_FIELDS)[number]>> & {
  company_of_interest: string;
  trade_date: string;
};

/** What is written to a state file: the fields above, nothing else (messages hold model objects and are never read). */
export function savedState(result: Record<string, unknown>): SavedState {
  const out: Record<string, unknown> = {};
  for (const k of SAVED_FIELDS) if (result[k] !== undefined) out[k] = result[k];
  if (typeof out.company_of_interest !== 'string' || typeof out.trade_date !== 'string') {
    throw new Error('The analysis result has no company_of_interest/trade_date to save.');
  }
  return out as SavedState;
}

export function isStage(v: string): v is Stage {
  return (STAGES as readonly string[]).includes(v);
}

const after = (from: Stage, stage: Stage) => STAGES.indexOf(stage) < STAGES.indexOf(from);

/**
 * The state as it stood just before `from` ran: the analyst reports, and the outputs of the stages before `from`.
 * Anything `from` or a later stage wrote is dropped, so a stage never sees its own earlier answer.
 */
export function frozenState(saved: SavedState, from: Stage): AgentState {
  const need = (cond: boolean, what: string, v: unknown) => {
    if (cond && !v) throw new Error(`The saved state has no ${what}, which a replay from ${from} needs.`);
  };
  const inv = saved.investment_debate_state;
  const risk = saved.risk_debate_state;
  need(after(from, 'bull'), 'bull argument', inv?.bull_history);
  need(after(from, 'bear'), 'bear argument', inv?.bear_history);
  need(after(from, 'research_manager'), 'research manager plan', saved.investment_plan);
  need(after(from, 'trader'), 'trader plan', saved.trader_investment_plan);
  need(after(from, 'risky'), 'aggressive risk view', risk?.current_risky_response);
  need(after(from, 'safe'), 'conservative risk view', risk?.current_safe_response);
  need(after(from, 'neutral'), 'neutral risk view', risk?.current_neutral_response);

  const state: AgentState = {
    messages: [],
    company_of_interest: saved.company_of_interest,
    trade_date: saved.trade_date
  };
  for (const k of ['market_report', 'sentiment_report', 'news_report', 'fundamentals_report'] as const) {
    const v = saved[k];
    if (v !== undefined) state[k] = v;
  }
  if (after(from, 'bull')) {
    const debate = AgentStateHelpers.createInitialInvestDebateState();
    debate.bull_history = inv!.bull_history;
    debate.current_response = inv!.bull_history;
    debate.count = 1;
    if (after(from, 'bear')) {
      debate.bear_history = inv!.bear_history;
      debate.current_response = inv!.bear_history;
      debate.count = 2;
      debate.history = inv!.history ?? '';
    }
    if (after(from, 'research_manager')) debate.judge_decision = inv!.judge_decision ?? saved.investment_plan!;
    state.investment_debate_state = debate;
  }
  if (after(from, 'research_manager')) state.investment_plan = saved.investment_plan!;
  if (after(from, 'trader')) state.trader_investment_plan = saved.trader_investment_plan!;
  if (after(from, 'risky')) {
    const r = AgentStateHelpers.createInitialRiskDebateState();
    r.current_risky_response = risk!.current_risky_response;
    r.risky_history = risk!.risky_history || risk!.current_risky_response;
    r.count = 1;
    if (after(from, 'safe')) {
      r.current_safe_response = risk!.current_safe_response;
      r.safe_history = risk!.safe_history || risk!.current_safe_response;
      r.count = 2;
    }
    if (after(from, 'neutral')) {
      r.current_neutral_response = risk!.current_neutral_response;
      r.neutral_history = risk!.neutral_history || risk!.current_neutral_response;
      r.count = 3;
    }
    r.history = risk!.history ?? '';
    state.risk_debate_state = r;
  }
  return state;
}

/** The text each stage wrote, in a finished state. */
export function stageTexts(state: Partial<AgentState>): Record<Stage, string> {
  const inv = state.investment_debate_state;
  const risk = state.risk_debate_state;
  return {
    bull: inv?.bull_history ?? '',
    bear: inv?.bear_history ?? '',
    research_manager: state.investment_plan ?? '',
    trader: state.trader_investment_plan ?? '',
    risky: risk?.current_risky_response ?? '',
    safe: risk?.current_safe_response ?? '',
    neutral: risk?.current_neutral_response ?? '',
    portfolio_manager: risk?.judge_decision || state.final_trade_decision || ''
  };
}

/** NOW, WAIT or NONE from a stage's last ENTRY STANCE line; null when it wrote none. */
export function entryStance(text: string): 'NOW' | 'WAIT' | 'NONE' | null {
  const all = [...text.matchAll(/ENTRY STANCE:\s*\**\s*(NOW|WAIT|NONE)\b/gi)];
  const last = all[all.length - 1];
  return last ? (last[1]!.toUpperCase() as 'NOW' | 'WAIT' | 'NONE') : null;
}

/** trigger_price and walk_away_price from the PM's last JSON object that has a decision; null when absent. */
export function pmLevels(text: string): { trigger_price: number | null; walk_away_price: number | null } {
  const objects = [...text.matchAll(/\{[^{}]*"decision"[^{}]*\}/g)];
  const last = objects[objects.length - 1];
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v)
      ? v
      : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))
        ? Number(v)
        : null;
  if (!last) return { trigger_price: null, walk_away_price: null };
  try {
    const o = JSON.parse(last[0].replace(/\\(?!["\\/bfnrtu])/g, '')) as Record<string, unknown>;
    return { trigger_price: num(o.trigger_price), walk_away_price: num(o.walk_away_price) };
  } catch {
    return { trigger_price: null, walk_away_price: null };
  }
}

export interface ReplayOutcome {
  decision: string;
  action_now: string | null;
  confidence: number;
  trigger_price: number | null;
  walk_away_price: number | null;
  /** The data-quality guard forced HOLD, as analyzeAndDecide does. */
  guard: boolean;
  stances: Partial<Record<Stage, 'NOW' | 'WAIT' | 'NONE' | null>>;
}

/** The call a finished replay ends in, read the way analyzeAndDecide reads it. Stances only for the stages that ran. */
export function replayOutcome(state: Partial<AgentState>, from: Stage): ReplayOutcome {
  const texts = stageTexts(state);
  const parsed = parseDecision(texts.portfolio_manager);
  const guard = assessDataQuality(state).criticalMissing;
  const stances: ReplayOutcome['stances'] = {};
  for (const s of STAGES.slice(STAGES.indexOf(from))) stances[s] = entryStance(texts[s]);
  // The PM writes no stance line: its JSON action_now says the same thing.
  stances.portfolio_manager ??=
    parsed.actionNow === 'enter_now'
      ? 'NOW'
      : parsed.actionNow === 'wait_for_trigger'
        ? 'WAIT'
        : parsed.actionNow
          ? 'NONE'
          : null;
  return {
    decision: guard ? 'HOLD' : parsed.decision,
    action_now: parsed.actionNow ?? null,
    confidence: guard ? Math.min(parsed.confidence, 0.3) : parsed.confidence,
    ...pmLevels(texts.portfolio_manager),
    guard,
    stances
  };
}

export interface StageAgent {
  process(state: AgentState): Promise<Partial<AgentState>>;
}

/** Runs `from` and every later stage on a frozen state; returns the finished state. */
export async function replayFrom(
  saved: SavedState,
  from: Stage,
  agentFor: (stage: Stage) => Promise<StageAgent>
): Promise<AgentState> {
  let state = frozenState(saved, from);
  for (const stage of STAGES.slice(STAGES.indexOf(from))) {
    const agent = await agentFor(stage);
    const input = state;
    const result = await withUsageContext({ stage }, () => agent.process(input));
    state = { ...state, ...result, messages: [] };
  }
  return state;
}
