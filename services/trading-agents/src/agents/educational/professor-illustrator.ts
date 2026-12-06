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
import { PROMPT_VERSION, SHARED_PROMPT } from './infographics/prompts/shared';
import { SECTIONS, type Section } from './infographics/sections';
import { STORY_SECTIONS, storyDigitFields, validateStory, type Story } from './infographics/story';
import { STORY_TASK } from './infographics/prompts/story';
import type { Infographics, SectionSpec } from './infographics/spec';
import type { HistoryPoint } from './infographics/trend-notes';
import { digitFields, extractJson, settingWords, validateSection } from './infographics/validate';

const CONCURRENCY = 3; // cloud rate limits
const STORY_EXAMPLE = {
  panels: [
    { who: 'ivy|cal', scene: 'string, max 240 characters: the cartoon scene', bubble: 'string, max 80 characters: what the character says', proof: 'a FACTS key or null' },
    { who: 'ivy|cal', scene: 'string', bubble: 'string', proof: 'a FACTS key or null' },
    { who: 'professor', scene: 'string', bubble: 'string', proof: 'a FACTS key (required)' },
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
    const card = buildCallCard({ ticker, date: state.trade_date, pmText: String(state.final_trade_decision ?? ''), quote, history });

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

  /** The three-panel comic for a finished slide: ask, validate, and ask once more if the words contain digits. */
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
      if (digits.length === 0) return checked.story;
      if (attempt === 2) throw new Error(`digits in story ${digits.join(', ')}`);
      messages.push(new AIMessage(reply), new HumanMessage(`Your JSON had digits in: ${digits.join(', ')}. Rewrite those fields in words. Return the whole JSON again.`));
    }
  }

  /** One slide: ask, validate, and ask once more if the words contain digits or the art prompt describes the setting. */
  private async illustrate(section: Section, card: CallCard, review: EducationalReview): Promise<SectionSpec> {
    const said = section.reviewKey ? review[section.reviewKey] : '';
    if (section.reviewKey && !said) throw new Error('the Professor wrote nothing for this part');
    if (section.id === 'trend' && card.notes.length === 0) throw new Error('no trend notes');

    const messages: BaseMessage[] = [
      new SystemMessage(this.getSystemPrompt()),
      new HumanMessage(sectionMessage(card, said, section.task(card.notes), section.example)),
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
      const setting = settingWords(String(checked.spec.art_prompt ?? ''));
      if (digits.length === 0 && setting.length === 0) return checked.spec;
      if (attempt === 2) {
        throw new Error(digits.length > 0 ? `digits in ${digits.join(', ')}` : `art_prompt describes the setting: ${setting.join(', ')}`);
      }
      const fixes = [
        digits.length > 0 ? `Your JSON has digits in: ${digits.join(', ')}. Rewrite those fields in words.` : '',
        setting.length > 0 ? `Your art_prompt describes the setting (${setting.join(', ')}). The software draws the setting. Write only what the small owl professor does: his action, one prop, his mood.` : '',
      ].filter(Boolean);
      messages.push(new AIMessage(reply), new HumanMessage(`${fixes.join(' ')} Return the whole JSON again.`));
    }
  }
}
