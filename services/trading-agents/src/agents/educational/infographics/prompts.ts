/** The teaching prompts, loaded from the plain-text pack beside this file: prompts.json is what a cloner edits. */
import pack from './prompts.json';

export const PROMPT_VERSION: string = pack.version;
export const SHARED_PROMPT: string = pack.shared.join('\n');
export const STORY_TASK: string = pack.story.join('\n');

export interface SectionPrompt { concept: string; task: string }

/** The numbered trend notes, replacing {NOTES} in the trend task. */
export const trendTask = (notes: string[]): string =>
  (pack.sections.trend.task as string).replace(
    '{NOTES}',
    `TREND NOTES (numbered, computed from history):\n${notes.map((n, i) => `${i}. ${n}`).join('\n')}`,
  );

/** Each slide's concept and task, verbatim from prompts.json. */
export const SECTION_PROMPTS: Record<string, SectionPrompt> = {
  summary: pack.sections.summary,
  timing: pack.sections.timing,
  figures: pack.sections.figures,
  buy_low: pack.sections.buy_low,
  risk: pack.sections.risk,
  portfolio: pack.sections.portfolio,
  trend: { concept: pack.sections.trend.concept, task: pack.sections.trend.task },
};
