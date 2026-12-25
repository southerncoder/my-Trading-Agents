import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { VERDICT_LINE, reportRules, pointInTime, withheldReport } from '../base/evidence';
import { AgentState } from '../../types/agent-states';
import { fetchSocialDigest } from '../../dataflows/service-digests';
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';

/**
 * Social Analyst Agent
 * Analyzes social media sentiment and public opinion
 */
export class SocialAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'SocialAnalyst');
  private readonly resilientLLM: BaseChatModel;
  
  constructor(llm: BaseChatModel, tools: StructuredTool[]) {
    super(
      'Social Analyst',
      'Analyzes social media sentiment and public opinion for market insights',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'SocialAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools.length > 0,
      toolCount: tools.length
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting social sentiment analysis process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasSentimentReport: !!state.sentiment_report
    });

    if (pointInTime()) {
      return { messages: state.messages, sentiment_report: withheldReport('SOCIAL', state.trade_date), sender: this.name };
    }

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context
      const digest = await fetchSocialDigest(state.company_of_interest);
      // Nothing to analyze: pass the reason on as it is (the data-quality guard reads it) instead of asking for a report.
      if (/^(NEWS|SOCIAL) DATA UNAVAILABLE/.test(digest)) {
        this.logger.warn('process', 'No data to analyze; skipping the model call', { company: state.company_of_interest, reason: digest.slice(0, 160) });
        return { messages: state.messages, sentiment_report: digest, sender: this.name };
      }
      const baseRequest = this.createAnalysisRequest(state);
      const humanMessage = new HumanMessage(baseRequest.content.toString() + '\n\n' + digest);
      
      this.logger.debug('process', 'Prepared LLM messages for social sentiment analysis', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: humanMessage.content.toString().length
      });

      // Use resilient LLM wrapper for analysis
      const response = await withLLMResilience(
        'SocialAnalyst.analyze',
        async () => {
          return await this.resilientLLM.invoke([
            new SystemMessage(systemPrompt),
            humanMessage,
          ]);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM social sentiment analysis completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract sentiment report from response
      let sentimentReport = '';
      if (typeof response.content === 'string') {
        sentimentReport = response.content;
      } else if (Array.isArray(response.content)) {
        sentimentReport = response.content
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

      this.logger.info('process', 'Social sentiment analysis extracted successfully', {
        reportLength: sentimentReport.length,
        company: state.company_of_interest
      });

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        sentiment_report: sentimentReport,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Social sentiment analysis failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the Social Sentiment Analyst. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides. Report what your data supports; another agent decides the trade.

Your job is to say how the crowd feels about this stock, how that is changing, and how far the data can be trusted.

How to work:
- Compare the latest score with the 7-day average and the 7 days before that. The change usually says more than the level.
- Weigh the evidence by its volume and reliability. A strong score from few mentions, or from a partial day, is weak evidence; say so.
- Sentiment is not the same as value. A very one-sided crowd can mean the view is already in the price; point that out when it applies.
- Do not name people, posts, platforms or price effects that the data does not show.

Write these sections:

## Social Sentiment Report
### Level and direction
### How reliable it is
### Reading
What the sentiment adds to the case, if anything.`;
  }

  canProcess(state: AgentState): boolean {
    // Social analyst can process if basic state is valid and no sentiment report exists yet
    const canProcess = super.canProcess(state) && !state.sentiment_report;
    
    this.logger.debug('canProcess', 'Evaluating if SocialAnalyst can process state', {
      basicCanProcess: super.canProcess(state),
      hasSentimentReport: !!state.sentiment_report,
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createAnalysisRequest(state: AgentState): HumanMessage {
    const { company_of_interest, trade_date } = state;
    
    this.logger.debug('createAnalysisRequest', 'Creating social sentiment analysis request prompt', {
      company: company_of_interest,
      tradeDate: trade_date
    });
    
    const prompt = `Analyze social sentiment about ${company_of_interest} as of ${trade_date}, which is "today" for this report. All the data you have is supplied below.`;

    return new HumanMessage(prompt + reportRules(200) + VERDICT_LINE);
  }
}