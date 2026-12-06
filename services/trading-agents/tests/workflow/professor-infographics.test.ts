// Professor infographics: the spec-from-model contract (parsing, clamping, digit lint, code-derived fields).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { FACT_KEYS, SECTION_IDS } from '../../src/agents/educational/infographics/spec';
import { digitFields, extractJson, validateSection, type ValidateContext } from '../../src/agents/educational/infographics/validate';

const sample = JSON.parse(readFileSync(new URL('../fixtures/professor-infographics.sample.json', import.meta.url), 'utf8'));
const ctx: ValidateContext = {
  ticker: 'ACME',
  company: 'Acme Widgets, Inc.',
  factKeys: [...FACT_KEYS],
  timing: 'trigger',
  triggerType: 'breakout',
  professorText: 'This is a moderate idea.',
  noteCount: 2,
};
const ok = (id: (typeof SECTION_IDS)[number], raw: unknown, c: ValidateContext = ctx): any => {
  const r = validateSection(id, raw, c);
  assert.ok(r.ok, `${id}: ${r.ok ? '' : r.error}`);
  return r.spec;
};

// every fixture section survives unchanged
for (const id of SECTION_IDS) assert.deepEqual(ok(id, sample.sections[id]), sample.sections[id], id);

// fenced parse, with the LaTeX-style escape models add
assert.deepEqual(extractJson('noise\n```json\n{"a": {"b": "5\\% off"}}\n```\ntail'), { a: { b: '5% off' } });
assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
assert.equal(extractJson('no json here'), null);

// over-long strings are trimmed, unknown enums clamped, unknown or absent fact keys dropped
const s = ok('summary', {
  ...sample.sections.summary,
  headline: 'x'.repeat(200),
  mood: 'ecstatic',
  panels: sample.sections.summary.panels.map((p: any) => ({ ...p, stage: 'zzz', icon: 'unicorn', value_ref: 'eps' })),
});
assert.equal(s.headline.length, 60);
assert.ok(s.headline.endsWith('…'));
assert.equal(s.mood, 'calm');
assert.deepEqual(s.panels.map((p: any) => [p.stage, p.icon, p.value_ref]), [['now', 'cap', null], ['watch', 'cap', null], ['exit', 'cap', null]]);
const f = ok('figures', sample.sections.figures, { ...ctx, factKeys: ['price', 'ma50'] });
assert.deepEqual(f.cards.map((c: any) => c.figure_key), ['price', 'ma50']);
assert.equal(validateSection('figures', sample.sections.figures, { ...ctx, factKeys: [] }).ok, false);

// code-derived overrides
const t = ok('timing', { ...sample.sections.timing, light: 'green', arrow: 'down', levels: ['ma50', 'confidence'] }, { ...ctx, timing: 'exit', triggerType: 'pullback' });
assert.deepEqual([t.light, t.arrow, t.levels], ['red', 'down', ['ma50']]);
assert.equal(ok('timing', sample.sections.timing, { ...ctx, timing: 'now', triggerType: null }).arrow, 'none');
const r = ok('risk', { ...sample.sections.risk, level: 'aggressive', score: 5 }, { ...ctx, professorText: 'A conservative idea.' });
assert.deepEqual([r.level, r.score], ['conservative', 2]);
assert.equal(ok('risk', { ...sample.sections.risk, level: 'aggressive', score: 5 }, { ...ctx, professorText: 'Not conservative, not aggressive.' }).level, 'aggressive');
assert.deepEqual(ok('trend', sample.sections.trend, { ...ctx, noteCount: 1 }).callouts.map((c: any) => c.note_index), [0]);

// ticker and company never reach the image model
const art = ok('summary', { ...sample.sections.summary, art_prompt: 'owl with an ACME crate at Acme Widgets headquarters' }).art_prompt;
assert.ok(!/acme/i.test(art), art);

// digit lint, with the allowed averages and fact-key fields exempt
assert.deepEqual(digitFields(sample.sections.figures), []);
assert.deepEqual(digitFields({ caption: 'Below the 200-day average and the 50 day average', levels: ['ma50'] }), []);
assert.deepEqual(digitFields({ headline: 'Up 5%', quiz: { choices: ['a', 'about $12'] } }), ['headline', 'quiz.choices.1']);

// a section with no quiz is rejected
assert.equal(validateSection('risk', { ...sample.sections.risk, quiz: undefined }, ctx).ok, false);

console.log('✅ Professor infographics: contract');
