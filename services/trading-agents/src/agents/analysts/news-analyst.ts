import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { VERDICT_LINE, reportRules, pointInTime, withheldReport } from '../base/evidence';
import { AgentState } from '../../types/agent-states';
import { fetchNewsDigest } from '../../dataflows/service-digests';
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';

/**
 * News Analyst Agent
 * Analyzes news events and their market impact
 */
export class NewsAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'NewsAnalyst');
  private readonly resilientLLM: BaseChatModel;
  
  constructor(llm: BaseChatModel, tools: StructuredTool[]) {
    super(
      'News Analyst',
      'Analyzes news events, market-moving announcements, and their potential impact on stock performance',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'NewsAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools.length > 0,
      toolCount: tools.length
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting news analysis process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasNewsReport: !!state.news_report
    });

    if (pointInTime()) {
      return { messages: state.messages, news_report: withheldReport('NEWS', state.trade_date), sender: this.name };
    }

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context
      const digest = await fetchNewsDigest(state.company_of_interest);
      // Nothing to analyze: pass the reason on as it is (the data-quality guard reads it) instead of asking for a report.
      if (/^NEWS (DATA UNAVAILABLE|WITHHELD)/.test(digest)) {
        this.logger.warn('process', 'No data to analyze; skipping the model call', { company: state.company_of_interest, reason: digest.slice(0, 160) });
        return { messages: state.messages, news_report: digest, sender: this.name };
      }
      const baseRequest = this.createAnalysisRequest(state);
      const humanMessage = new HumanMessage(baseRequest.content.toString() + '\n\n' + digest);
      
      this.logger.debug('process', 'Prepared LLM messages for news analysis', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: humanMessage.content.toString().length
      });

      // Use resilient LLM wrapper for analysis
      const response = await withLLMResilience(
        'NewsAnalyst.analyze',
        async () => {
          return await this.resilientLLM.invoke([
            new SystemMessage(systemPrompt),
            humanMessage,
          ]);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM news analysis completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract news report from response
      let newsReport = '';
      if (typeof response.content === 'string') {
        newsReport = response.content;
      } else if (Array.isArray(response.content)) {
        newsReport = response.content
          .map(item => {
            if (typeof item === 'string') {
              return item;
            } else if (typeof item === 'object' && 'text' in item) {
              return (item as any).text;
            } else {
              return '';
            }
          })
          .filter(text => text.length > 0)
          .join('\n');
      }

      this.logger.info('process', 'News analysis extracted successfully', {
        reportLength: newsReport.length,
        company: state.company_of_interest
      });

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        news_report: newsReport,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `News analysis failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the News Analyst. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides. Report what your data supports; another agent decides the trade.

Your job is to find what has changed for this company in the past week and whether it matters to the stock's value.

How to work:
- You see headlines and short descriptions, not full articles. Do not add details they do not contain.
- Rank by importance to earnings, cash flow, regulation or competition. One material event outweighs many small ones; leave out filler such as routine fund-holding notices, price-move recaps and "stocks to watch" lists.
- Several items about the same event are one event.
- For each event give the date, the source, whether it is confirmed (a primary source or several outlets) or unconfirmed, and whether it is new information or a comment on something already known.
- Explain how an event would reach revenue, costs or risk. If you cannot, call it noise.
- Include market-wide or sector news only when it is in the data, with its link to this company.
- If nothing material happened, say so plainly. A quiet week is a valid finding.

Write these sections:

## News Analysis Report
### What changed
The material events, most important first.
### Upcoming events
Dated events named in the data; leave this out if there are none.
### Reading
The strongest positive fact, the strongest negative fact, and which weighs more.`;
  }

  canProcess(state: AgentState): boolean {
    // News analyst can process if basic state is valid and no news report exists yet
    const canProcess = super.canProcess(state) && !state.news_report;
    
    this.logger.debug('canProcess', 'Evaluating if NewsAnalyst can process state', {
      basicCanProcess: super.canProcess(state),
      hasNewsReport: !!state.news_report,
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createAnalysisRequest(state: AgentState): HumanMessage {
    const { company_of_interest, trade_date } = state;
    
    this.logger.debug('createAnalysisRequest', 'Creating news analysis request prompt', {
      company: company_of_interest,
      tradeDate: trade_date
    });
    
    const prompt = `Analyze the news about ${company_of_interest} for the week up to ${trade_date}, which is "today" for this report. All the data you have is supplied below.`;

    return new HumanMessage(prompt + reportRules(300) + VERDICT_LINE);
  }
}