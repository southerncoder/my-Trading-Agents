// Professor infographics: the spec-from-model contract (parsing, clamping, digit lint, code-derived fields).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { FACT_KEYS, SECTION_IDS, LOCKERS, OWL_POSES, OWL_PROPS, placeAnswer } from '../../src/agents/educational/infographics/spec';
import { AIMessage } from '@langchain/core/messages';
import { ProfessorIllustrator } from '../../src/agents/educational/professor-illustrator';
import { buildCallCard, confidenceBucket, sectionMessage } from '../../src/agents/educational/infographics/facts';
import { trendNotes } from '../../src/agents/educational/infographics/trend-notes';
import { ACTIONS, OBJECTS, STORY_SECTIONS, storyDigitFields, validateStory } from '../../src/agents/educational/infographics/story';
import { repeats, words } from '../../src/agents/educational/infographics/diversify';
import { digitFields, extractJson, softProblems, undefinedTerms, validateSection, type ValidateContext } from '../../src/agents/educational/infographics/validate';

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

// every fixture section survives unchanged (the sample is stored in post-validation form)
const bare = (spec: any) => { const { story, ...rest } = spec; return rest; };
for (const id of SECTION_IDS) assert.deepEqual(ok(id, bare(sample.sections[id])), bare(sample.sections[id]), id);

// the enums the contract is built from
assert.deepEqual(OWL_POSES, ['stand', 'point', 'lean', 'hold']);
assert.ok(OWL_PROPS.includes('magnifying_glass') && OWL_PROPS.includes('none'));
assert.deepEqual(LOCKERS, ['conservative', 'moderate', 'aggressive', 'none']);
assert.ok(ACTIONS.length >= 6 && OBJECTS.includes('box_falling') && OBJECTS.includes('stoplight_red'));

// the right answer is spread over the three slots by question, and placing it twice changes nothing
const q = { question: 'Why wait?', choices: ['right', 'wrong a', 'wrong b'], answer_index: 0 };
const placed = placeAnswer(q);
assert.equal(placed.choices[placed.answer_index], 'right');
assert.deepEqual([...placed.choices].sort(), ['right', 'wrong a', 'wrong b']);
assert.deepEqual(placeAnswer(placed), placed);
assert.ok(new Set(['Why wait?', 'What is a floor?', 'Who is Ivy?', 'Is it cheap?', 'When to exit?', 'What does Cal do?'].map((question) => placeAnswer({ ...q, question }).answer_index)).size > 1);

// the storybook: three panels, one owl each acting from action + object, the Professor closes on a real figure
const story = sample.sections.timing.story;
for (const p of story.panels) {
  assert.ok(ACTIONS.includes(p.action as never) && OBJECTS.includes(p.object as never), 'action and object are from the enums');
  assert.ok(p.scene.length > 10 && p.scene.length <= 240, 'the scene is the panel’s image description');
}
const told = (raw: unknown, keys: any = ctx.factKeys, names = { ticker: 'ACME', company: 'Acme Widgets, Inc.' }) => validateStory(raw, keys, names);
assert.ok(told(story).ok);
assert.deepEqual((told(story) as any).story, story);
assert.equal(told({ ...story, panels: story.panels.slice(0, 2) }).ok, false, 'three panels exactly');
assert.equal(told({ ...story, panels: story.panels.map((p: any, i: number) => (i === 2 ? { ...p, proof: null } : p)) }).ok, false, 'last panel names a figure');
assert.equal(told(story, ['price']).ok, false, 'its figure must exist for this call');
const closing = told({ ...story, panels: story.panels.map((p: any, i: number) => (i === 2 ? { ...p, who: 'ivy', scene: 'ACME owl at Acme Widgets' } : p)) }) as any;
assert.equal(closing.story.panels[2].who, 'professor', 'the Professor closes every story');
assert.ok(!/acme/i.test(closing.story.panels[2].scene));
assert.equal(told({ ...story, predict: { ...story.predict, answer_index: 3 } }).ok, false);
assert.equal(told({ ...story, panels: [{ ...story.panels[0], action: 'juggle' }, ...story.panels.slice(1)] }).ok, false, 'actions are from the enum');
assert.equal(told({ ...story, panels: [{ ...story.panels[0], object: 'dragon' }, ...story.panels.slice(1)] }).ok, false, 'objects are from the enum');
assert.deepEqual(storyDigitFields(story), []);
assert.deepEqual(storyDigitFields({ ...story, panels: [{ ...story.panels[0], bubble: 'Up 5%' }] }), ['panels.0.bubble']);

// a speech bubble past its max is not cut off silently: the story parses, but the overflow is reported so the model is asked again
const longBubble = told({ ...story, panels: [{ ...story.panels[0], bubble: 'word '.repeat(20) }, ...story.panels.slice(1)] }) as any;
assert.ok(longBubble.ok);
assert.deepEqual(longBubble.overflow, ['panels.0.bubble']);
assert.ok(longBubble.story.panels[0].bubble.length <= 80, 'the lenient parse cuts it with an ellipsis');

// fenced parse, with the LaTeX-style escape models add
assert.deepEqual(extractJson('noise\n```json\n{"a": {"b": "5\\% off"}}\n```\ntail'), { a: { b: '5% off' } });
assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
assert.equal(extractJson('no json here'), null);

// over-long strings: non-strict fields are cut, strict fields overflow and unknown enums clamp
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
// a quiz answer is strict: the strict parse fails, the lenient one is the fallback, and the overflow names the field
const overAsk = validateSection('summary', {
  ...sample.sections.summary,
  quiz: { ...sample.sections.summary.quiz, why: 'w'.repeat(200) },
}, ctx);
assert.ok(overAsk.ok);
assert.deepEqual(overAsk.overflow, ['quiz.why']);
assert.equal((overAsk.spec as any).quiz.why.length, 160);
// strict parse passes when nothing runs over: no overflow
assert.deepEqual(validateSection('summary', sample.sections.summary, ctx).overflow, []);

// fact slots: unknown keys are stripped, so the sentence still reads; inline slots stay for the app to fill
const slotted = ok('risk', { ...sample.sections.risk, sleep_test: 'At {atr_pct} typical swings, and a made-up {eps} on top, could you watch it nightly?' });
assert.equal(slotted.sleep_test, 'At {atr_pct} typical swings, and a made-up on top, could you watch it nightly?');

// owl_pose and owl_prop replace the free-text art prompt: the art prompt is derived, so a setting cannot sneak in
assert.equal(ok('summary', { ...sample.sections.summary, owl_pose: 'point', owl_prop: 'umbrella' }).art_prompt, 'pointing with one wing, holding an umbrella');
const clamped = ok('summary', { ...sample.sections.summary, owl_pose: 'juggle', owl_prop: 'dragon' });
assert.equal(clamped.owl_pose, 'stand');
assert.equal(clamped.owl_prop, 'none');
assert.equal(clamped.art_prompt, 'standing still');

// locker vocabulary: old names are aliases of the three levels plus none
assert.equal(ok('portfolio', { ...sample.sections.portfolio, locker: 'growth' }).locker, 'aggressive');
assert.equal(ok('portfolio', { ...sample.sections.portfolio, locker: 'balanced' }).locker, 'moderate');
assert.equal(ok('portfolio', { ...sample.sections.portfolio, locker: 'speculative' }).locker, 'none');
assert.equal(ok('portfolio', { ...sample.sections.portfolio, locker: 'zzz' }).locker, 'none');

// terms: jargon used in prose must be defined; defined words that appear nowhere are dropped
assert.ok(undefinedTerms({ ...sample.sections.buy_low, terms: [] }).includes('falling knife'), 'the term the prose uses');
assert.deepEqual(undefinedTerms(ok('buy_low', sample.sections.buy_low)), []);
const jargonSpec = ok('figures', {
  ...sample.sections.figures,
  cards: sample.sections.figures.cards.map((c: any) => (c.figure_key === 'price' ? { ...c, one_liner: 'What momentum in the price is doing.' } : c)),
});
assert.deepEqual(undefinedTerms(jargonSpec), ['momentum']);
assert.ok(softProblems('figures', jargonSpec, ctx).join(' ').includes('momentum'), 'undefined jargon is a soft problem, not a drop');

// the portfolio rule: money that belongs in no locker can never be the quiz's right answer
const essential = validateSection('portfolio', {
  ...sample.sections.portfolio,
  quiz: { ...sample.sections.portfolio.quiz, choices: ['Money for rent', 'Job earnings', 'Scholarship refund'], answer_index: 0 },
}, ctx);
assert.equal(essential.ok, false);
assert.match((essential as { error: string }).error, /rent/);

// the soft rules: implausible wrong choices and the risk slide's sleep test without the stock's typical move
assert.match(softProblems('risk', { ...sample.sections.risk, sleep_test: 'Could you sleep at night?' }, ctx.factKeys).join(' '), /atr_pct/);
const strawquiz = ok('summary', {
  ...sample.sections.summary,
  quiz: { ...sample.sections.summary.quiz, choices: ['Buy today, it cannot lose', 'Wait for the signal', 'Sell everything'], answer_index: 1 },
});
assert.match(softProblems('summary', strawquiz, ctx.factKeys).join(' '), /cannot lose/);
assert.deepEqual(softProblems('summary', sample.sections.summary, ctx), []);

// code-derived overrides
const t = ok('timing', { ...sample.sections.timing, light: 'green', arrow: 'down', levels: ['ma50', 'confidence'] }, { ...ctx, timing: 'exit', triggerType: 'pullback' });
assert.deepEqual([t.light, t.arrow, t.levels], ['red', 'down', ['ma50']]);
assert.equal(ok('timing', sample.sections.timing, { ...ctx, timing: 'now', triggerType: null }).arrow, 'none');
const r = ok('risk', { ...sample.sections.risk, level: 'aggressive', score: 5 }, { ...ctx, professorText: 'A conservative idea.' });
assert.deepEqual([r.level, r.score], ['conservative', 2]);
assert.equal(ok('risk', { ...sample.sections.risk, level: 'aggressive', score: 5 }, { ...ctx, professorText: 'Not conservative, not aggressive.' }).level, 'aggressive');
assert.deepEqual(ok('trend', sample.sections.trend, { ...ctx, noteCount: 1 }).callouts.map((c: any) => c.note_index), [0]);

// ticker and company never reach the image model
assert.ok(!/acme/i.test(String(sample.sections.summary.art_prompt)), 'the art prompt came from the pose, not any scene');

// digit lint, with the allowed averages and fact-key slots exempt
assert.deepEqual(digitFields(sample.sections.figures), []);
assert.deepEqual(digitFields({ caption: 'Below the 200-day average and the 50 day average, the trigger sits {trigger_gap_pct} away', levels: ['ma50'] }), []);
assert.deepEqual(digitFields({ headline: 'Up 5%', quiz: { choices: ['a', 'about $12'] } }), ['headline', 'quiz.choices.1']);

// a section with no quiz is rejected
assert.equal(validateSection('risk', { ...sample.sections.risk, quiz: undefined }, ctx).ok, false);

// two slides of one night must not restate the same point (word overlap, pure)
assert.deepEqual(words('The trigger sits, waiting!'), new Set(['trigger', 'sits', 'waiting']));
assert.equal(repeats({ headline: 'Let the bus arrive first', takeaway: 'Waiting for proof is a choice, not a delay.' },
  { headline: 'Let the bus arrive!', takeaway: 'Waiting for proof is chosen, not a delay.' }), true, 'point words mostly shared');
assert.equal(repeats({ headline: 'File it under aggressive', takeaway: 'Match money to years.' },
  { headline: 'Let the bus arrive first', takeaway: 'Waiting for proof is a choice, not a delay.' }), false);
assert.equal(repeats({ headline: 'a', takeaway: 'b', story: sample.sections.timing.story },
  { headline: 'c', takeaway: 'd', story: sample.sections.timing.story }), true, 'the same story twice is a repeat');
assert.equal(repeats({ headline: 'a', takeaway: 'b', story: sample.sections.timing.story }, { headline: 'c', takeaway: 'd' }), false, 'no story on either side');

console.log('✅ Professor infographics: contract');

// FACTS and RELATIONS for the three kinds of call
const pm = (o: object) => '```json\n' + JSON.stringify(o) + '\n```';
const quote = { price: 100, ma50: 110, ma200: 120, company: 'Acme Widgets' };
const history = [{ date: '2026-12-01', price: 104, label: 'Wait', confidence: 0.4 }];
const cardFor = (o: object, h = history) => buildCallCard({ ticker: 'ACME', date: '2026-12-02', pmText: pm(o), quote, history: h });

const buy = cardFor({ decision: 'BUY', action_now: 'enter_now', confidence: 0.8, walk_away_price: 90 }, []);
assert.deepEqual([buy.label, buy.timing, buy.confidence, buy.triggerType], ['Buy now', 'now', 'high', null]);
assert.deepEqual(buy.factKeys, ['price', 'walk_away', 'ma50', 'ma200', 'atr', 'atr_pct', 'confidence', 'downside_pct']);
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

// the agent: digits are fatal (one ask to fix, then the slide is dropped); soft problems cost a second ask only;
// a slide that restates an earlier one is asked again and kept only when it stops repeating
const asked: string[] = [];
const marks = {
  summary: '3-panel comic', timing: 'Explain why THIS timing', figures: 'trading cards', buy_low: "'buy low, sell high'",
  risk: 'three-level scale', portfolio: 'one locker', trend: 'TREND NOTES',
};
const repeatedTrend = { ...sample.sections.trend, headline: sample.sections.summary.headline, takeaway: sample.sections.summary.takeaway };
const llm: any = {
  async invoke(messages: any[]) {
    const first = String(messages[1].content);
    if (first.includes('3-panel comic that PROVES')) {
      asked.push('story');
      const slide = JSON.parse(first.match(/SLIDE: (.*)/)![1]!);
      const story = sample.sections.timing.story;
      if (slide.headline === sample.sections.risk.headline) {
        // the risk story never shortens: both asks return the over-long bubble, which the lenient parse cuts
        const risk = sample.sections.risk.story;
        const over = { ...risk, panels: risk.panels.map((p: any, i: number) => (i === 0 ? { ...p, bubble: 'word '.repeat(20) } : p)) };
        return new AIMessage(JSON.stringify({ story: over }));
      }
      return new AIMessage('```json\n' + JSON.stringify(story) + '\n```');
    }
    const id = SECTION_IDS.find((k) => first.includes(marks[k]))!;
    asked.push(id);
    if (id === 'buy_low') return new AIMessage('Sorry, I cannot write that.'); // no JSON: dropped, and no circuit breaker opens
    const spec = id === 'trend' && first.includes('Another slide you already wrote')
      ? sample.sections.trend
      : id === 'trend'
        ? repeatedTrend
        : sample.sections[id];
    // timing (first ask) answers with a digit; portfolio answers with a digit both times; summary (first ask) uses undefined jargon
    const bad =
      (id === 'timing' && messages.length === 2) ||
      id === 'portfolio' ||
      (id === 'summary' && messages.length === 2);
    const wrong = id === 'summary' ? { headline: 'Volatile nights' } : { headline: 'Up 5%' };
    return new AIMessage(`\`\`\`json\n${JSON.stringify(bad ? { ...spec, ...wrong } : spec)}\n\`\`\``);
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
assert.equal(out.sections.summary.headline, sample.sections.summary.headline, 'undefined jargon is only a soft problem');
assert.equal(asked.filter((a) => a === 'summary').length, 2);
assert.equal(asked.filter((a) => a === 'timing').length, 2);
assert.equal(asked.filter((a) => a === 'trend').length, 2, 'a slide that restates an earlier one is asked again');
assert.equal(out.sections.trend.headline, sample.sections.trend.headline, 'and the retry’s own slide is kept');
assert.equal(out.sections.summary.headline.length <= 60, true);
assert.equal(out.model, 'mock-model');
// stories ride on the slides that have one; a failing story costs only itself
assert.deepEqual(out.sections.timing.story, sample.sections.timing.story);
const riskStory = out.sections.risk.story as { panels: { bubble: string }[] } | undefined;
console.log('DEBUG', JSON.stringify(asked), JSON.stringify(Object.keys(out.sections)), JSON.stringify(out.sections.risk).slice(0, 400));
assert.ok(riskStory, 'the risk slide survives its story');
assert.ok(riskStory.panels[0].bubble.endsWith('…'), 'an over-long bubble is kept over its limit, not dropped');
assert.equal(out.sections.timing.story.panels[0].bubble.endsWith('…'), false);
assert.equal(out.sections.summary.story, undefined);
assert.equal(agent.canProcess({ ...state, metadata: { ...state.metadata, educational_infographics: out } }), false);
process.env.PROFESSOR_INFOGRAPHICS = '0';
assert.equal(agent.canProcess(state), false);
delete process.env.PROFESSOR_INFOGRAPHICS;

console.log('✅ Professor infographics: facts and agent');
