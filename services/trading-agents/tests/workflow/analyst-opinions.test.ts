// stripAnalystOpinions: analyst opinions are removed at any depth; facts are kept.
import assert from 'node:assert';
import { stripAnalystOpinions } from '../../src/agents/base/analyst-opinions';

const input = {
  financialData: {
    currentPrice: { raw: 264.38 },
    targetMeanPrice: { raw: 327.2 },
    targetHighPrice: { raw: 405 },
    targetLowPrice: { raw: 230 },
    recommendationMean: { raw: 1.4 },
    recommendationKey: 'buy',
    numberOfAnalystOpinions: { raw: 32 },
    revenueGrowth: { raw: 0.12 },
  },
  summaryProfile: { longBusinessSummary: 'Sells everything', sector: 'Technology' },
  nested: [{ recommendationTrend: [{ strongBuy: 5 }] }, 'keep'],
};

const out: any = stripAnalystOpinions(input);
assert.equal(out.financialData.targetMeanPrice, undefined, 'targetMeanPrice removed');
assert.equal(out.financialData.targetHighPrice, undefined);
assert.equal(out.financialData.targetLowPrice, undefined);
assert.equal(out.financialData.recommendationMean, undefined);
assert.equal(out.financialData.recommendationKey, undefined);
assert.equal(out.financialData.numberOfAnalystOpinions, undefined);
assert.equal(out.financialData.currentPrice.raw, 264.38, 'price kept');
assert.equal(out.financialData.revenueGrowth.raw, 0.12, 'growth kept');
assert.equal(out.summaryProfile.sector, 'Technology', 'profile kept');
assert.equal(out.nested[0].recommendationTrend, undefined, 'nested opinion removed');
assert.equal(out.nested[1], 'keep', 'array strings kept');
assert.equal(input.financialData.targetMeanPrice.raw, 327.2, 'input object not mutated');
console.log('analyst-opinions: ok');
