import assert from 'node:assert/strict';
import { agentTemperature } from '../../src/config/agent-models';

process.env.ANALYSIS_ADJUSTMENTS = 'all';
assert.equal(agentTemperature('market_analyst'), undefined, "'all' leaves a measured setting out");
assert.equal(agentTemperature('portfolio_manager'), 0);

process.env.ANALYSIS_ADJUSTMENTS = 'all,coldanalysts';
for (const a of ['market_analyst', 'social_analyst', 'news_analyst', 'fundamentals_analyst'] as const) {
  assert.equal(agentTemperature(a), 0, a);
}
assert.equal(agentTemperature('risky_analyst'), undefined, 'risk analysts are not analysts');
assert.equal(agentTemperature('trader'), undefined);
delete process.env.ANALYSIS_ADJUSTMENTS;
console.log('agent-temperature: all assertions passed');
