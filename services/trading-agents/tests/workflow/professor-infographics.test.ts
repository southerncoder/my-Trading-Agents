// Professor infographics: the spec-from-model contract (parsing, clamping, digit lint, code-derived fields).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { FACT_KEYS, SECTION_IDS, placeAnswer } from '../../src/agents/educational/infographics/spec';
import { AIMessage } from '@langchain/core/messages';
import { ProfessorIllustrator } from '../../src/agents/educational/professor-illustrator';
import { buildCallCard, confidenceBucket, sectionMessage } from '../../src/agents/educational/infographics/facts';
import { trendNotes } from '../../src/agents/educational/infographics/trend-notes';
import { STORY_SECTIONS, storyDigitFields, validateStory } from '../../src/agents/educational/infographics/story';
import { digitFields, extractJson, settingWords, validateSection, type ValidateContext } from '../../src/agents/educational/infographics/validate';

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
const bare = (spec: any) => { const { story, ...rest } = spec; return rest; };
for (const id of SECTION_IDS) assert.deepEqual(ok(id, bare(sample.sections[id])), bare(sample.sections[id]), id);

// the right answer is spread over the three slots by question, and placing it twice changes nothing
const q = { question: 'Why wait?', choices: ['right', 'wrong a', 'wrong b'], answer_index: 0 };
const placed = placeAnswer(q);
assert.equal(placed.choices[placed.answer_index], 'right');
assert.deepEqual([...placed.choices].sort(), ['right', 'wrong a', 'wrong b']);
assert.deepEqual(placeAnswer(placed), placed);
assert.ok(new Set(['Why wait?', 'What is a floor?', 'Who is Ivy?', 'Is it cheap?', 'When to exit?', 'What does Cal do?'].map((question) => placeAnswer({ ...q, question }).answer_index)).size > 1);

// the storybook: three panels, the Professor closes on a real figure, no digits, names scrubbed
assert.deepEqual([...STORY_SECTIONS].sort(), Object.keys(sample.sections).filter((k) => sample.sections[k].story).sort());
const story = sample.sections.timing.story;
const told = (raw: unknown, keys: any = ctx.factKeys, names = { ticker: 'ACME', company: 'Acme Widgets, Inc.' }) => validateStory(raw, keys, names);
assert.ok(told(story).ok);
assert.deepEqual((told(story) as any).story, story);
assert.equal(told({ ...story, panels: story.panels.slice(0, 2) }).ok, false, 'three panels exactly');
assert.equal(told({ ...story, panels: story.panels.map((p: any, i: number) => (i === 2 ? { ...p, proof: null } : p)) }).ok, false, 'last panel names a figure');
assert.equal(told(story, ['price']).ok, false, 'its figure must exist for this call');
const closing = told({ ...story, panels: story.panels.map((p: any, i: number) => (i === 2 ? { ...p, who: 'ivy', scene: 'ACME owl at Acme Widgets' } : p)) }) as any;
assert.equal(closing.story.panels[2].who, 'professor');
assert.ok(!/acme/i.test(closing.story.panels[2].scene));
assert.equal(told({ ...story, predict: { ...story.predict, answer_index: 3 } }).ok, false);
assert.deepEqual(storyDigitFields(story), []);
assert.deepEqual(storyDigitFields({ ...story, panels: [{ ...story.panels[0], bubble: 'Up 5%' }] }), ['panels.0.bubble']);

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

// the art prompt says what the owl does; a description of the setting (which the software draws) is sent back
assert.deepEqual(settingWords('holding a stopwatch, calmly watching the orange ball'), []);
assert.deepEqual(settingWords('The owl waits at a campus bus stop in light rain'), ['campus', 'bus stop', 'rain']);
assert.deepEqual(settingWords('waving goodbye with a small suitcase'), ['suitcase'], 'a large prop would redraw the lockers');

// digit lint, with the allowed averages and fact-key fields exempt
assert.deepEqual(digitFields(sample.sections.figures), []);
assert.deepEqual(digitFields({ caption: 'Below the 200-day average and the 50 day average', levels: ['ma50'] }), []);
assert.deepEqual(digitFields({ headline: 'Up 5%', quiz: { choices: ['a', 'about $12'] } }), ['headline', 'quiz.choices.1']);

// a section with no quiz is rejected
assert.equal(validateSection('risk', { ...sample.sections.risk, quiz: undefined }, ctx).ok, false);

console.log('✅ Professor infographics: contract');

// FACTS and RELATIONS for the three kinds of call
const pm = (o: object) => '```json\n' + JSON.stringify(o) + '\n```';
const quote = { price: 100, ma50: 110, ma200: 120, company: 'Acme Widgets' };
const history = [{ date: '2026-12-01', price: 104, label: 'Wait', confidence: 0.4 }];
const cardFor = (o: object, h = history) => buildCallCard({ ticker: 'ACME', date: '2026-12-02', pmText: pm(o), quote, history: h });

const buy = cardFor({ decision: 'BUY', action_now: 'enter_now', confidence: 0.8, walk_away_price: 90 }, []);
assert.deepEqual([buy.label, buy.timing, buy.confidence, buy.triggerType], ['Buy now', 'now', 'high', null]);
assert.deepEqual(buy.factKeys, ['price', 'walk_away', 'ma50', 'ma200', 'atr', 'confidence', 'downside_pct']);
assert.deepEqual(buy.relations, ['price is BELOW ma50', 'price is BELOW ma200', 'ma50 is BELOW ma200 (longer-term downtrend)', 'price is ABOVE walk_away']);

const wait = cardFor({ decision: 'HOLD', action_now: 'wait_for_trigger', confidence: 0.5, trigger_price: 108, trigger_type: 'pullback', walk_away_price: 92 });
assert.deepEqual([wait.label, wait.timing, wait.triggerType], ['Buy if price reaches trigger', 'trigger', 'breakout']);
assert.ok(wait.relations.includes('trigger_type is breakout: price must RISE to trigger_price'));
assert.ok((['trigger_price', 'trigger_gap_pct', 'price_change_pct', 'nights_tracked'] as const).every((k) => wait.factKeys.includes(k)));

const exit = cardFor({ decision: 'SELL', action_now: 'exit', confidence: 0.3, walk_away_price: 5000, trigger_price: 99 });
assert.deepEqual([exit.label, exit.timing, exit.confidence], ['Exit', 'exit', 'low']);
assert.ok(!exit.factKeys.includes('walk_away') && !exit.factKeys.includes('trigger_price'), 'far or unused levels are dropped');
assert.equal(confidenceBucket(0.45), 'medium');

// the header the model reads carries no price
const header = sectionMessage(wait, 'Wait for proof.', 'TASK', {}).replace(/2026-12-02|ma50|ma200/g, '');
assert.ok(!/\b(100|108|92|110|120)\b/.test(header), header);

// the trend notes match the stock page's, so a callout's note_index points at the same note
const webTrend = new URL('../../../web-frontend/src/components/stock/trend.ts', import.meta.url).href;
const web = await import(/* @vite-ignore */ webTrend);
const nights = [
  { date: '2026-11-01', price: 100, label: 'Wait', confidence: 0.3, trigger_price: 105 },
  { date: '2026-11-02', price: 103, label: 'Buy now', confidence: 0.6, trigger_price: 110 },
  { date: '2026-11-03', price: 99, label: 'Wait', confidence: 0.7, trigger_price: 120 },
  { date: '2026-11-04', price: 112, label: 'Keep', confidence: 0.7, ma50: 104, ma200: 108, walk_away: 95 },
];
for (let n = 1; n <= nights.length; n++) assert.deepEqual(trendNotes(nights.slice(0, n), '2026-12-31'), web.trendNotes(nights.slice(0, n), '2026-12-31'));

// the agent: a digit reply is retried once, one failing slide does not take the others with it
const asked: string[] = [];
const marks = {
  summary: '3-panel comic', timing: 'Explain why THIS timing', figures: 'trading cards', buy_low: "'buy low, sell high'",
  risk: 'three-level scale', portfolio: 'one locker', trend: 'TREND NOTES',
};
const llm: any = {
  async invoke(messages: any[]) {
    const first = String(messages[1].content);
    if (first.includes('3-panel comic that PROVES')) {
      asked.push('story');
      const slide = JSON.parse(first.match(/SLIDE: (.*)/)![1]!);
      if (slide.headline === sample.sections.risk.headline) throw new Error('story model unavailable');
      return new AIMessage('```json\n' + JSON.stringify(sample.sections.timing.story) + '\n```');
    }
    const id = SECTION_IDS.find((k) => first.includes(marks[k]))!;
    asked.push(id);
    if (id === 'buy_low') throw new Error('model unavailable');
    const spec = sample.sections[id];
    // timing (first ask) and portfolio answer with a digit; summary (first ask) describes the setting instead of the owl
    const bad = (id === 'timing' && messages.length === 2) || id === 'portfolio' || (id === 'summary' && messages.length === 2);
    const wrong = id === 'summary' ? { art_prompt: 'the owl on a mountain top' } : { headline: 'Up 5%' };
    return new AIMessage('```json\n' + JSON.stringify(bad ? { ...spec, ...wrong } : spec) + '\n```');
  },
};
const agent = new ProfessorIllustrator(llm, 'mock-model', { quote: async () => quote, history: async () => history });
const review = { summary: 's', why_not_before_flag: 't', figures_explained: 'f', buy_low_sell_high: 'b', risk_temperament: 'moderate', portfolio_fit: 'p' };
const state: any = { company_of_interest: 'ACME', trade_date: '2026-12-02', messages: [], final_trade_decision: pm({ decision: 'HOLD', action_now: 'wait_for_trigger', trigger_price: 108, walk_away_price: 92 }), metadata: { educational_review: review } };
assert.equal(agent.canProcess(state), true);
const out: any = (await agent.process(state)).metadata?.educational_infographics;
assert.deepEqual(Object.keys(out.sections).sort(), ['figures', 'risk', 'summary', 'timing', 'trend']);
assert.deepEqual(Object.keys(out.errors).sort(), ['buy_low', 'portfolio']);
assert.match(out.errors.portfolio, /digits in headline/);
assert.equal(out.sections.timing.headline, sample.sections.timing.headline);
assert.equal(out.sections.summary.art_prompt, sample.sections.summary.art_prompt, 'a setting description is asked again');
assert.equal(asked.filter((a) => a === 'summary').length, 2);
assert.equal(asked.filter((a) => a === 'timing').length, 2);
assert.equal(out.model, 'mock-model');
// stories ride on the slides that have one; a failing story costs only itself
assert.deepEqual(out.sections.timing.story, sample.sections.timing.story);
assert.equal(out.sections.risk.story, undefined);
assert.ok(out.sections.risk.headline, 'the slide survives its story');
assert.equal(out.sections.summary.story, undefined);
assert.equal(agent.canProcess({ ...state, metadata: { ...state.metadata, educational_infographics: out } }), false);
process.env.PROFESSOR_INFOGRAPHICS = '0';
assert.equal(agent.canProcess(state), false);
delete process.env.PROFESSOR_INFOGRAPHICS;

console.log('✅ Professor infographics: facts and agent');
