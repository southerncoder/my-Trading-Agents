/** One entry per slide: which Professor text it explains, its task prompt and the JSON shape asked for. */
import type { EducationalReview } from '../professor';
import { ICON_NAMES, OWL_POSES, OWL_PROPS, LOCKERS, type SectionId } from './spec';
import { SECTION_PROMPTS, trendTask, type SectionPrompt } from './prompts';

export interface Section {
  id: SectionId;
  reviewKey: keyof EducationalReview | null;
  task: (notes: string[]) => string;
  example: Record<string, unknown>;
}

const ICONS = ICON_NAMES.join('|');
const PROPS = `pick from ${OWL_PROPS.join('|')}: what it holds, or none`;
const common = {
  headline: 'string, max 60 characters, playful',
  takeaway: 'string, max 90 characters: if you remember one thing',
  alt: 'string, max 200 characters: plain description of the slide for a screen reader',
  owl_pose: `pick from ${OWL_POSES.join('|')}: what the owl does in the drawn picture`,
  owl_prop: PROPS,
  terms: [{ term: 'a finance word used in the prose', plain: 'its plain meaning, at most twelve words' }],
  quiz: { question: 'string', choices: ['string', 'string', 'string'], answer_index: 'whole number: position of the right choice, counting from zero', why: 'string' },
};
const panel = (stage: string) => ({ stage, icon: ICONS, caption: 'string, max 80 characters', value_ref: 'a FACTS key or null' });
const p = (id: string): SectionPrompt => SECTION_PROMPTS[id] ?? { concept: '', task: '' };

export const SECTIONS: Section[] = [
  { id: 'summary', reviewKey: 'summary', task: () => p('summary').task,
    example: { concept: p('summary').concept, ...common, mood: 'calm|cautious|excited|worried', panels: [panel('now'), panel('watch'), panel('exit')] } },
  { id: 'timing', reviewKey: 'why_not_before_flag', task: () => p('timing').task,
    example: { concept: p('timing').concept, ...common, caption: 'string, max 160 characters', analogy: 'string, max 140 characters', must_happen: 'string, max 80 characters', levels: ['FACTS keys among price, trigger_price, walk_away, ma50, ma200'] } },
  { id: 'figures', reviewKey: 'figures_explained', task: () => p('figures').task,
    example: { concept: p('figures').concept, ...common, cards: [{ figure_key: 'a FACTS key', plain_name: 'string, max 30 characters', one_liner: 'string, max 100 characters', why_here: 'string, max 100 characters', analogy: 'string, max 90 characters', emoji: 'one emoji' }] } },
  { id: 'buy_low', reviewKey: 'buy_low_sell_high', task: () => p('buy_low').task,
    example: { concept: p('buy_low').concept, ...common, myth: 'string, max 90 characters', reality: 'string, max 140 characters', analogy: 'string, max 140 characters', verdict: 'cheap_can_get_cheaper|wait_for_proof|strength_can_continue|take_profits|fair_price' } },
  { id: 'risk', reviewKey: 'risk_temperament', task: () => p('risk').task,
    example: { concept: p('risk').concept, ...common, level: 'conservative|moderate|aggressive', score: 'whole number from one to five', reasons: [{ icon: ICONS, text: 'string, max 70 characters' }], sleep_test: 'string, max 100 characters' } },
  { id: 'portfolio', reviewKey: 'portfolio_fit', task: () => p('portfolio').task,
    example: { concept: p('portfolio').concept, ...common, locker: LOCKERS.join('|'), reason: 'string, max 140 characters', who_its_for: 'string, max 90 characters', not_for: 'string, max 90 characters' } },
  { id: 'trend', reviewKey: null, task: trendTask,
    example: { concept: SECTION_PROMPTS.trend!.concept, ...common, forecast: 'sunny|partly_cloudy|cloudy|stormy|foggy', callouts: [{ note_index: 'whole number', caption: 'string, max 70 characters' }] } },
];
