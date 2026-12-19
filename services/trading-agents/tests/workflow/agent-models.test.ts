import assert from 'node:assert/strict';
import { agentModel, sharedModels, configuredModel, configuredProvider, embeddingModel } from '../../src/config/agent-models';
import { AgentFactory } from '../../src/graph/agent-factory';
import { ModelProvider } from '../../src/models/provider';
import { LLMProviderFactory } from '../../src/providers/llm-factory';

// The setting order
assert.equal(agentModel('trader', 'shared', {}), 'shared');
assert.equal(agentModel('trader', 'shared', { TRADER_LLM_MODEL: '' }), 'shared', 'a blank setting means not set');
assert.equal(agentModel('news_analyst', 'shared', { ANALYSTS_LLM_MODEL: 'group' }), 'group');
assert.equal(agentModel('news_analyst', 'shared', { ANALYSTS_LLM_MODEL: 'group', NEWS_ANALYST_LLM_MODEL: 'own' }), 'own');

assert.deepEqual(sharedModels({ DEFAULT_LLM_MODEL: 'd' }), { quick: 'd', deep: 'd' });
assert.deepEqual(sharedModels({ DEFAULT_LLM_MODEL: 'd', DEEP_THINK_LLM: 'deep' }), { quick: 'd', deep: 'deep' });
assert.throws(() => sharedModels({}), /No fast model is set/);
assert.throws(() => sharedModels({ QUICK_THINK_LLM: 'q', DEEP_THINK_LLM: '' }), /No decision model is set/);

// Every agent the pipeline creates asks for its own model, and falls back to the shared one
const AGENTS: Record<string, [string, 'fast' | 'decision']> = {
  createMarketAnalyst: ['MARKET_ANALYST', 'fast'], createSocialAnalyst: ['SOCIAL_ANALYST', 'fast'],
  createNewsAnalyst: ['NEWS_ANALYST', 'fast'], createFundamentalsAnalyst: ['FUNDAMENTALS_ANALYST', 'fast'],
  createBullResearcher: ['BULL_RESEARCHER', 'fast'], createBearResearcher: ['BEAR_RESEARCHER', 'fast'],
  createResearchManager: ['RESEARCH_MANAGER', 'decision'], createRiskyAnalyst: ['RISKY_ANALYST', 'fast'],
  createSafeAnalyst: ['SAFE_ANALYST', 'fast'], createNeutralAnalyst: ['NEUTRAL_ANALYST', 'fast'],
  createPortfolioManager: ['PORTFOLIO_MANAGER', 'decision'], createTrader: ['TRADER', 'decision'],
  createLearningTrader: ['TRADER', 'decision'], createProfessor: ['PROFESSOR', 'decision'],
  createProfessorIllustrator: ['PROFESSOR_ILLUSTRATOR', 'fast']
};
const names = [...new Set(Object.values(AGENTS).map(([n]) => `${n}_LLM_MODEL`)), 'ANALYSTS_LLM_MODEL', 'RESEARCHERS_LLM_MODEL', 'RISK_ANALYSTS_LLM_MODEL', 'MANAGERS_LLM_MODEL'];
const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
const realCreate = ModelProvider.createModelAsync;
let asked = '';
try {
  (ModelProvider as any).createModelAsync = async (c: any) => { asked = c.modelName; return {}; };
  const factory: any = new AgentFactory({ llmProvider: 'ollama', quickThinkLlm: 'fast', deepThinkLlm: 'decision' } as any);
  for (const [method, [agent, shared]] of Object.entries(AGENTS)) {
    for (const n of names) delete process.env[n];
    await factory[method]();
    assert.equal(asked, shared, `${method} without its own model`);
    process.env[`${agent}_LLM_MODEL`] = `own-${agent}`;
    await factory[method]();
    assert.equal(asked, `own-${agent}`, `${method} with its own model`);
  }
} finally {
  (ModelProvider as any).createModelAsync = realCreate;
  for (const n of names) if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n];
}
// Nothing is guessed: a missing setting is an error.
assert.equal(configuredModel('deep', {}), '');
assert.throws(() => embeddingModel({}), /EMBEDDING_MODEL/);
assert.throws(() => configuredProvider({}), /LLM_PROVIDER/);
assert.throws(() => LLMProviderFactory.createLLM({ provider: 'openai', model: '', apiKey: 'k' } as any), /No model is set/);
console.log('✅ agent-models: every agent can run on its own model');
