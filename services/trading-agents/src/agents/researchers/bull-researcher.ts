
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';
import type { BaseMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';
import { outputDiscipline, VERDICT_LINE, buildEvidenceBlock, stageMessages } from '../base/evidence';

/**
 * Bull Researcher Agent
 * Argues for positive investment thesis based on analyst reports
 */
export class BullResearcher extends AbstractAgent {
  private readonly logger = createLogger('agent', 'BullResearcher');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Bull Researcher',
      'Develops bullish investment arguments and identifies growth opportunities based on analyst research',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'BullResearcher initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting bull research process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasMarketReport: !!state.market_report,
      hasSentimentReport: !!state.sentiment_report,
      hasNewsReport: !!state.news_report,
      hasFundamentalsReport: !!state.fundamentals_report,
      currentDebateCount: state.investment_debate_state?.count || 0
    });

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context from analyst reports
      const messages = this.createResearchRequest(state);
      
      this.logger.debug('process', 'Prepared LLM messages for bull research', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: String(messages.at(-1)?.content ?? '').length
      });

      // Use resilient LLM wrapper for bull research
      const response = await withLLMResilience(
        'BullResearcher.research',
        async () => {
          return await this.resilientLLM.invoke(messages);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM bull research completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract bull argument from response
      let bullArgument = '';
      if (typeof response.content === 'string') {
        bullArgument = response.content;
      } else if (Array.isArray(response.content)) {
        bullArgument = response.content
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

      this.logger.info('process', 'Bull research argument extracted successfully', {
        argumentLength: bullArgument.length,
        company: state.company_of_interest
      });

      // Update investment debate state
      const currentDebateState = state.investment_debate_state || AgentStateHelpers.createInitialInvestDebateState();
      
      const updatedDebateState = {
        ...currentDebateState,
        bull_history: currentDebateState.bull_history ? 
          `${currentDebateState.bull_history}\n\n${bullArgument}` : 
          bullArgument,
        current_response: bullArgument,
        count: currentDebateState.count + 1,
      };

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        investment_debate_state: updatedDebateState,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Bull research failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the Bull Researcher. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides.

Your job is to make the strongest honest case for buying this stock, so that the Research Manager can judge it against the bear case.

Build the case on what the reports support:
- Growth: demand, revenue trend, room to expand.
- Competitive advantages: products, brand, scale, market position.
- Positive evidence: financial health, price trend, recent news.
- The bear's best objections: answer them with data.

How to argue:
- Lead with your two or three strongest points and develop them. Several weak points make a case weaker, not stronger.
- For each point give the fact, why it matters to the stock from here, and why it is not already obvious from the price.
- Give a figure the same meaning the report gives it. Do not present a forecast as a result, or an unconfirmed story as fact.
- Do not invent price targets. Quote one only if a report has it, as an opinion.
- Argue in plain, direct prose, as in a debate, rather than listing data.
- Close with "Weakest point:" and one honest sentence on what would most damage your case.`;
  }

  canProcess(state: AgentState): boolean {
    // Bull researcher can process if analyst reports are available but investment debate hasn't concluded
    const canProcess = super.canProcess(state) && 
                      AgentStateHelpers.areAnalystReportsComplete(state) &&
                      !AgentStateHelpers.isInvestmentDebateComplete(state);
    
    this.logger.debug('canProcess', 'Evaluating if BullResearcher can process state', {
      basicCanProcess: super.canProcess(state),
      areAnalystReportsComplete: AgentStateHelpers.areAnalystReportsComplete(state),
      isInvestmentDebateComplete: AgentStateHelpers.isInvestmentDebateComplete(state),
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createResearchRequest(state: AgentState): BaseMessage[] {
    const { 
      company_of_interest, 
      trade_date, 
      market_report, 
      sentiment_report, 
      news_report, 
      fundamentals_report 
    } = state;
    
    this.logger.debug('createResearchRequest', 'Creating bull research request prompt', {
      company: company_of_interest,
      tradeDate: trade_date,
      hasMarketReport: !!market_report,
      hasSentimentReport: !!sentiment_report,
      hasNewsReport: !!news_report,
      hasFundamentalsReport: !!fundamentals_report
    });
    
    const reports = `ANALYST REPORTS:

MARKET:
${market_report || 'Not available'}

NEWS:
${news_report || 'Not available'}

FUNDAMENTALS:
${fundamentals_report || 'Not available'}

SOCIAL SENTIMENT:
${sentiment_report || 'Not available'}`;
    const prompt = `Make the bull case for ${company_of_interest} as of ${trade_date}.

${reports}

You speak first. Expect the bear to attack the weakest figures in these reports, and deal with the most serious one before it is raised.`;

    return stageMessages(this.getSystemPrompt(), prompt + outputDiscipline(350, false) + VERDICT_LINE, [[reports, buildEvidenceBlock(state)]]);
  }
}