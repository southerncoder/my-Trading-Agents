import { HumanMessage, SystemMessage, AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createLogger } from '../../utils/enhanced-logger';
import { createResilientLLM, OPENAI_LLM_CONFIG } from '../../utils/resilient-llm';
import { YahooFinanceAPI } from '../../dataflows/yahoo-finance';
import type { TradingAgentsConfig } from '../../types/config';
import { AbstractAgent } from '../base';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';
import type { EducationalReview } from './professor';
import { buildCallCard, loadHistory, sectionMessage, type CallCard, type Quote } from './infographics/facts';
import { repeats } from './infographics/diversify';
import { PROMPT_VERSION, SHARED_PROMPT } from './infographics/prompts';
import { SECTIONS, type Section } from './infographics/sections';
import { STORY_SECTIONS, storyDigitFields, validateStory, type Story } from './infographics/story';
import { STORY_TASK } from './infographics/prompts';
import type { Infographics, SectionSpec } from './infographics/spec';
import type { HistoryPoint } from './infographics/trend-notes';
import { digitFields, extractJson, softProblems, validateSection } from './infographics/validate';

const CONCURRENCY = 3; // cloud rate limits
const STORY_EXAMPLE = {
  panels: [
    { who: 'ivy|cal', action: 'pick from reach|push|run|wait|point|turn_away', object: 'pick from door_closed|door_open|box_falling|box_grounded|knife|flag|clock|target|wall|ladder|wave|stoplight_red|stoplight_green|bus', scene: 'string, max 240 characters: the cartoon scene, also the panel’s image description', bubble: 'string, max 80 characters: what the character says', proof: 'a FACTS key or null' },
    { who: 'ivy|cal', action: 'pick from reach|push|run|wait|point|turn_away', object: 'pick from door_closed|door_open|box_falling|box_grounded|knife|flag|clock|target|wall|ladder|wave|stoplight_red|stoplight_green|bus', scene: 'string', bubble: 'string', proof: 'a FACTS key or null' },
    { who: 'professor', action: 'pick from reach|push|run|wait|point|turn_away', object: 'pick from door_closed|door_open|box_falling|box_grounded|knife|flag|clock|target|wall|ladder|wave|stoplight_red|stoplight_green|bus', scene: 'string', bubble: 'string', proof: 'a FACTS key (required)' },
  ],
  predict: { question: 'string, max 100 characters', choices: ['string', 'string', 'string'], answer_index: 'whole number: position of the right choice, counting from zero', why: 'string' },
};
const SECTION_TIMEOUT_MS = 60_000;

export interface IllustratorDeps {
  quote: (ticker: string, tradeDate: string) => Promise<Quote>;
  history: (ticker: string) => Promise<HistoryPoint[]>;
}

/** The live quote only describes a recent trade date (same rule as the market analyst). */
export function liveDeps(config: TradingAgentsConfig): IllustratorDeps {
  const yahoo = new YahooFinanceAPI(config);
  return {
    async quote(ticker, tradeDate) {
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      if (tradeDate < yesterday) return {};
      const q = await yahoo.getQuote(ticker);
      return { price: q?.regularMarketPrice, ma50: q?.fiftyDayAverage, ma200: q?.twoHundredDayAverage, company: q?.displayName ?? q?.shortName };
    },
    history: loadHistory,
  };
}

/** Turns the Professor's review into seven slide specs, one prompt per slide. */
export class ProfessorIllustrator extends AbstractAgent {
  private readonly logger = createLogger('agent', 'ProfessorIllustrator');
  private readonly resilientLLM: BaseChatModel;
  private readonly jsonMode: boolean;

  constructor(llm: BaseChatModel, private readonly modelName: string, private readonly deps: IllustratorDeps) {
    super('ProfessorIllustrator', "Designs infographic slides that explain the Professor's review", llm, []);
    // JSON mode on OpenAI-compatible servers (Ollama included). Not a JSON Schema: cloud models ignore it and
    // LangChain then rejects the reply. The reply is parsed and validated here either way.
    this.jsonMode = llm.constructor.name === 'ChatOpenAI';
    this.resilientLLM = createResilientLLM(llm, {
      ...OPENAI_LLM_CONFIG,
      maxRetries: 1,
      timeout: SECTION_TIMEOUT_MS,
      circuitBreakerConfig: { ...OPENAI_LLM_CONFIG.circuitBreakerConfig!, timeout: SECTION_TIMEOUT_MS, name: 'professor-infographics' },
    });
  }

  canProcess(state: AgentState): boolean {
    return (
      process.env.PROFESSOR_INFOGRAPHICS !== '0' &&
      super.canProcess(state) &&
      AgentStateHelpers.hasFinalDecision(state) &&
      !!(state.metadata?.educational_review as EducationalReview | undefined)?.summary &&
      !state.metadata?.educational_infographics
    );
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    if (!this.canProcess(state)) return { sender: this.name };
    const review = state.metadata!.educational_review as EducationalReview;
    const ticker = state.company_of_interest;
    const quote = await this.deps.quote(ticker, state.trade_date).catch((error) => {
      this.logger.warn('process', 'No quote for the slides; price facts omitted', { ticker, error: String(error) });
      return {} as Quote;
    });
    const history = await this.deps.history(ticker).catch(() => [] as HistoryPoint[]);
    const card = buildCallCard({ ticker, date: state.trade_date, pmText: String(state.risk_debate_state?.judge_decision || state.final_trade_decision || ''), quote, history });

    const result: Infographics = { schema_version: 1, prompt_version: PROMPT_VERSION, model: this.modelName, sections: {} };
    const queue = [...SECTIONS];
    const worker = async () => {
      for (let section = queue.shift(); section; section = queue.shift()) {
        const started = Date.now();
        try {
          const spec = await this.illustrate(section, card, review);
          // The storybook is a bonus: a slide whose story fails keeps its infographic.
          if (STORY_SECTIONS.includes(section.id)) {
            const story = await this.tell(spec, card, section.reviewKey ? review[section.reviewKey] : '').catch((error) => {
              this.logger.warn('process', 'Story dropped', { ticker, section: section.id, reason: String(error).slice(0, 120) });
              return null;
            });
            if (story) spec.story = story;
          }
          result.sections[section.id] = spec;
          this.logger.info('process', 'Slide ready', { ticker, section: section.id, ms: Date.now() - started });
        } catch (error) {
          const reason = (error instanceof Error ? error.message : String(error)).slice(0, 120);
          (result.errors ??= {})[section.id] = reason;
          this.logger.warn('process', 'Slide dropped', { ticker, section: section.id, ms: Date.now() - started, reason });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    // Two slides of one night must not restate the same point: repeats are asked again, in slide order.
    for (const [i, section] of SECTIONS.entries()) {
      const spec = result.sections[section.id];
      if (!spec) continue;
      const earlier = SECTIONS.slice(0, i).flatMap((s) => (result.sections[s.id] ? [result.sections[s.id]!] : []));
      const dupe = earlier.find((e) => repeats(e, spec));
      if (!dupe) continue;
      this.logger.info('process', 'Slide repeats an earlier one; asking again', { ticker, section: section.id, repeatsOf: String(dupe.headline ?? '') });
      try {
        const note = `Another slide you already wrote makes the same point: "${String(dupe.takeaway ?? '')}". `
          + 'Write this slide so it teaches only its own CONCEPT and lands on its own takeaway; do not restate the other slide’s point.';
        const again = await this.illustrate(section, card, review, note);
        if (earlier.some((e) => repeats(e, again))) {
          this.logger.info('process', 'Retry still repeats; the first slide is kept', { ticker, section: section.id });
        } else {
          // the retry is a plain slide: the story pass decides its comic as anywhere else
          result.sections[section.id] = again;
          if (STORY_SECTIONS.includes(section.id)) {
            const story = await this.tell(again, card, section.reviewKey ? review[section.reviewKey] : '').catch((error) => {
              this.logger.warn('process', 'Story dropped for the retry', { ticker, section: section.id, reason: String(error).slice(0, 120) });
              return null;
            });
            if (story) again.story = story;
          }
        }
      } catch (error) {
        this.logger.info('process', 'Retry failed; the first slide is kept', { ticker, section: section.id, reason: String(error).slice(0, 120) });
      }
    }

    return { metadata: { ...state.metadata, educational_infographics: result }, sender: this.name };
  }

  getSystemPrompt(): string {
    return SHARED_PROMPT;
  }

  private async ask(messages: BaseMessage[], options: object): Promise<string> {
    const response = await this.resilientLLM.invoke(messages, options);
    return typeof response.content === 'string'
      ? response.content
      : response.content.map((c) => ('text' in c ? String(c.text) : '')).join('\n');
  }

  /** The three-panel comic for a finished slide: digits are fatal (one retry); over-long bubbles are soft. */
  private async tell(spec: SectionSpec, card: CallCard, said: string): Promise<Story> {
    const slide = Object.fromEntries(['headline', 'takeaway', 'caption', 'analogy', 'must_happen', 'myth', 'reality', 'verdict', 'level', 'sleep_test'].flatMap((k) => (typeof spec[k] === 'string' ? [[k, spec[k]]] : [])));
    const messages: BaseMessage[] = [
      new SystemMessage(this.getSystemPrompt()),
      new HumanMessage(sectionMessage(card, said, `${STORY_TASK}\nSLIDE: ${JSON.stringify(slide)}`, STORY_EXAMPLE)),
    ];
    const options = { signal: AbortSignal.timeout(SECTION_TIMEOUT_MS), ...(this.jsonMode && { response_format: { type: 'json_object' } }) };
    for (let attempt = 1; ; attempt++) {
      const reply = await this.ask(messages, options);
      const raw = extractJson(reply) as { story?: unknown } | null;
      const checked = validateStory(raw && 'panels' in raw ? raw : raw?.story, card.factKeys, { ticker: card.ticker, company: card.company });
      if (!checked.ok) throw new Error(checked.error);
      const digits = storyDigitFields(checked.story);
      if (digits.length > 0) {
        if (attempt === 2) throw new Error(`digits in story ${digits.join(', ')}`);
        messages.push(new AIMessage(reply), new HumanMessage(`Your JSON had digits in: ${digits.join(', ')}. Rewrite those fields in words. Return the whole JSON again.`));
        continue;
      }
      if (checked.overflow.length === 0) return checked.story;
      if (attempt === 2) {
        this.logger.warn('tell', 'Speech bubbles kept over their limit', { ticker: card.ticker, overflow: checked.overflow });
        return checked.story;
      }
      messages.push(new AIMessage(reply), new HumanMessage(`These ran past their max and would be cut off: ${checked.overflow.join(', ')}. Shorten each one under its limit. Return the whole JSON again.`));
    }
  }

  /** One slide. Digits are fatal: one ask to fix them, then the slide is dropped. Over-long strict text and the
   *  soft rules (jargon left undefined, implausible quiz answers, …) only cost a second ask: what comes back is kept. */
  private async illustrate(section: Section, card: CallCard, review: EducationalReview, note = ''): Promise<SectionSpec> {
    const said = section.reviewKey ? review[section.reviewKey] : '';
    if (section.reviewKey && !said) throw new Error('the Professor wrote nothing for this part');
    if (section.id === 'trend' && card.notes.length === 0) throw new Error('no trend notes');

    const task = note ? `${section.task(card.notes)}\n${note}` : section.task(card.notes);
    const messages: BaseMessage[] = [
      new SystemMessage(this.getSystemPrompt()),
      new HumanMessage(sectionMessage(card, said, task, section.example)),
    ];
    const options = {
      signal: AbortSignal.timeout(SECTION_TIMEOUT_MS),
      ...(this.jsonMode && { response_format: { type: 'json_object' } }),
    };

    for (let attempt = 1; ; attempt++) {
      const reply = await this.ask(messages, options);
      const checked = validateSection(section.id, extractJson(reply), {
        ticker: card.ticker,
        company: card.company,
        factKeys: card.factKeys,
        timing: card.timing,
        triggerType: card.triggerType,
        professorText: said,
        noteCount: card.notes.length,
      });
      if (!checked.ok) throw new Error(checked.error);
      const digits = digitFields(checked.spec);
      if (digits.length > 0) {
        if (attempt === 2) throw new Error(`digits in ${digits.join(', ')}`);
        messages.push(new AIMessage(reply), new HumanMessage(`Your JSON has digits in: ${digits.join(', ')}. Rewrite those fields in words. Return the whole JSON again.`));
        continue;
      }
      const soft = [
        ...checked.overflow.map((path) => `The text at ${path} ran past its max and would be cut off: shorten it.`),
        ...softProblems(section.id, checked.spec, card.factKeys),
      ];
      if (soft.length === 0) return checked.spec;
      if (attempt === 2) {
        this.logger.warn('illustrate', 'Slide kept with soft problems', { ticker: card.ticker, section: section.id, problems: soft });
        return checked.spec;
      }
      messages.push(new AIMessage(reply), new HumanMessage(`${soft.join(' ')} Fix each one and return the whole JSON again.`));
    }
  }
}
