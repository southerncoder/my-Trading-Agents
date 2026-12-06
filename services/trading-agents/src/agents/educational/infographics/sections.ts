/** One entry per slide: which Professor text it explains, its task prompt and the JSON shape asked for. */
import type { EducationalReview } from '../professor';
import { ICON_NAMES, OWL_POSES, OWL_PROPS, LOCKERS, type SectionId } from './spec';
import { BUY_LOW_TASK } from './prompts/buy_low';
import { FIGURES_TASK } from './prompts/figures';
import { PORTFOLIO_TASK } from './prompts/portfolio';
import { RISK_TASK } from './prompts/risk';
import { SUMMARY_TASK } from './prompts/summary';
import { TIMING_TASK } from './prompts/timing';
import { trendTask } from './prompts/trend';

export interface Section {
  id: SectionId;
  reviewKey: keyof EducationalReview | null;
  task: (notes: string[]) => string;
  example: Record<string, unknown>;
}

const ICONS = ICON_NAMES.join('|');
const common = {
  headline: 'string, max 60 characters, playful',
  takeaway: 'string, max 90 characters: if you remember one thing',
  alt: 'string, max 200 characters: plain description of the slide for a screen reader',
  owl_pose: `pick from ${OWL_POSES.join('|')}: what the owl does in the drawn picture`,
  owl_prop: `pick from ${OWL_PROPS.join('|')}: what it holds, or none`,
  terms: [{ term: 'a finance word used in the prose', plain: 'its plain meaning, at most twelve words' }],
  quiz: { question: 'string', choices: ['string', 'string', 'string'], answer_index: 'whole number: position of the right choice, counting from zero', why: 'string' },
};
const panel = (stage: string) => ({ stage, icon: ICONS, caption: 'string, max 80 characters', value_ref: 'a FACTS key or null' });

export const SECTIONS: Section[] = [
  { id: 'summary', reviewKey: 'summary', task: () => SUMMARY_TASK,
    example: { concept: 'the parts of a trading plan', ...common, mood: 'calm|cautious|excited|worried', panels: [panel('now'), panel('watch'), panel('exit')] } },
  { id: 'timing', reviewKey: 'why_not_before_flag', task: () => TIMING_TASK,
    example: { concept: 'support and resistance, and breakouts', ...common, caption: 'string, max 160 characters', analogy: 'string, max 140 characters', must_happen: 'string, max 80 characters', levels: ['FACTS keys among price, trigger_price, walk_away, ma50, ma200'] } },
  { id: 'figures', reviewKey: 'figures_explained', task: () => FIGURES_TASK,
    example: { concept: 'moving averages and volatility', ...common, cards: [{ figure_key: 'a FACTS key', plain_name: 'string, max 30 characters', one_liner: 'string, max 100 characters', why_here: 'string, max 100 characters', analogy: 'string, max 90 characters', emoji: 'one emoji' }] } },
  { id: 'buy_low', reviewKey: 'buy_low_sell_high', task: () => BUY_LOW_TASK,
    example: { concept: 'the falling knife', ...common, myth: 'string, max 90 characters', reality: 'string, max 140 characters', analogy: 'string, max 140 characters', verdict: 'cheap_can_get_cheaper|wait_for_proof|strength_can_continue|take_profits|fair_price' } },
  { id: 'risk', reviewKey: 'risk_temperament', task: () => RISK_TASK,
    example: { concept: 'volatility and position size', ...common, level: 'conservative|moderate|aggressive', score: 'whole number from one to five', reasons: [{ icon: ICONS, text: 'string, max 70 characters' }], sleep_test: 'string, max 100 characters' } },
  { id: 'portfolio', reviewKey: 'portfolio_fit', task: () => PORTFOLIO_TASK,
    example: { concept: 'risk tolerance and diversification', ...common, locker: LOCKERS.join('|'), reason: 'string, max 140 characters', who_its_for: 'string, max 90 characters', not_for: 'string, max 90 characters' } },
  { id: 'trend', reviewKey: null, task: trendTask,
    example: { concept: 'reading a price chart', ...common, forecast: 'sunny|partly_cloudy|cloudy|stormy|foggy', callouts: [{ note_index: 'whole number', caption: 'string, max 70 characters' }] } },
];
