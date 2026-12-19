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
