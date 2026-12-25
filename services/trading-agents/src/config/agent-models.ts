import type { LLMProvider } from '../types/config';
import { adjustmentOn } from '../agents/base/evidence';
/**
 * Which model an agent runs on. `<AGENT>_LLM_MODEL` wins, then the agent's group setting, then the shared model the
 * caller falls back to (QUICK_THINK_LLM or DEEP_THINK_LLM). tools/model-profile.ps1 fills these from the model profiles.
 */
const GROUP: Record<string, string> = {
  market_analyst: 'ANALYSTS', social_analyst: 'ANALYSTS', news_analyst: 'ANALYSTS', fundamentals_analyst: 'ANALYSTS',
  bull_researcher: 'RESEARCHERS', bear_researcher: 'RESEARCHERS',
  risky_analyst: 'RISK_ANALYSTS', safe_analyst: 'RISK_ANALYSTS', neutral_analyst: 'RISK_ANALYSTS',
  research_manager: 'MANAGERS', portfolio_manager: 'MANAGERS',
  trader: '', professor: '', professor_illustrator: ''
};

export type AgentName =
  | 'market_analyst' | 'social_analyst' | 'news_analyst' | 'fundamentals_analyst'
  | 'bull_researcher' | 'bear_researcher' | 'research_manager'
  | 'risky_analyst' | 'safe_analyst' | 'neutral_analyst' | 'portfolio_manager'
  | 'trader' | 'professor' | 'professor_illustrator';

export function agentModel(agent: AgentName, shared: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const own = env[`${agent.toUpperCase()}_LLM_MODEL`]?.trim();
  const group = GROUP[agent] ? env[`${GROUP[agent]}_LLM_MODEL`]?.trim() : '';
  return own || group || shared;
}

/**
 * Agents that run at a fixed temperature. The Portfolio Manager turns finished reports into one decision, so the same
 * reports should give the same answer.
 */
export const AGENT_TEMPERATURE: Partial<Record<AgentName, number>> = { portfolio_manager: 0 };

/** An agent's fixed temperature, or undefined to leave it to the provider. */
export function agentTemperature(agent: AgentName): number | undefined {
  // Their reports are where most repeat-to-repeat noise starts; measured before it becomes the default.
  if (GROUP[agent] === 'ANALYSTS' && adjustmentOn('coldanalysts')) return 0;
  return AGENT_TEMPERATURE[agent];
}

/** The fast or the decision model from the settings; blank when none is set. No model is built in. */
export function configuredModel(kind: 'quick' | 'deep' = 'quick', env: NodeJS.ProcessEnv = process.env): string {
  return (kind === 'deep' ? env.DEEP_THINK_LLM : env.QUICK_THINK_LLM)?.trim() || env.DEFAULT_LLM_MODEL?.trim() || '';
}

/** The two shared models, or an error that says what to set. */
export function sharedModels(env: NodeJS.ProcessEnv = process.env): { quick: string; deep: string } {
  const quick = configuredModel('quick', env);
  const deep = configuredModel('deep', env);
  if (!quick || !deep) {
    throw new Error(`No ${quick ? 'decision' : 'fast'} model is set. With Docker, start the stack through tools/compose.ps1; otherwise set DEFAULT_LLM_MODEL, or both QUICK_THINK_LLM and DEEP_THINK_LLM.`);
  }
  return { quick, deep };
}

/** The embedding model for memory, or an error: vectors from a guessed model would not match the stored ones. */
export function embeddingModel(env: NodeJS.ProcessEnv = process.env): string {
  const model = env.EMBEDDING_MODEL?.trim();
  if (!model) throw new Error('No embedding model is set: set EMBEDDING_MODEL.');
  return model;
}

/** The LLM provider from the settings, or an error. */
export function configuredProvider(env: NodeJS.ProcessEnv = process.env): LLMProvider {
  const provider = env.LLM_PROVIDER?.trim();
  if (!provider) throw new Error('No LLM provider is set: set LLM_PROVIDER.');
  return provider as LLMProvider;
}
