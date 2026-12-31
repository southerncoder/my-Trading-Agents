import type { BaseMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base';
import { buildEvidenceBlock, outputDiscipline, ENTRY_STANCE_LINE, entryCheck, entryVerdictLine, tradePlanRequest, positionContext, noiseRule, coolOffRule, stageMessages } from '../base/evidence';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';
import { entryLevelsBlock } from '../base/entry-levels';
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';

/**
 * Trader Agent
 * Creates concrete trading plans and strategies based on research recommendations
 */
export class Trader extends AbstractAgent {
  private readonly logger = createLogger('agent', 'Trader');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Trader',
      'Creates specific trading strategies, entry/exit points, and position sizing based on research decisions',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'Trader initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting trading strategy planning process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasInvestmentPlan: !!state.investment_plan,
      hasTradingPlan: !!state.trader_investment_plan
    });

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context from research decision
      const messages = this.createTradingRequest(state, await entryLevelsBlock(state.company_of_interest, state.trade_date));
      
      this.logger.debug('process', 'Prepared LLM messages for trading strategy planning', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: String(messages.at(-1)?.content ?? '').length
      });

      // Use resilient LLM wrapper for trading strategy creation
      const response = await withLLMResilience(
        'Trader.createStrategy',
        async () => {
          return await this.resilientLLM.invoke(messages);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM trading strategy planning completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract trading plan from response
      let tradingPlan = '';
      if (typeof response.content === 'string') {
        tradingPlan = response.content;
      } else if (Array.isArray(response.content)) {
        tradingPlan = response.content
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

      this.logger.info('process', 'Trading strategy plan extracted successfully', {
        planLength: tradingPlan.length,
        company: state.company_of_interest
      });

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        trader_investment_plan: tradingPlan,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Trading strategy planning failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the Trader. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides.

Your job is to turn the Research Manager's plan into one concrete trade, or to say that there is no good trade.

How to work:
- Take the direction from the research plan and the price levels from the market report. If the price structure argues against the plan, say so and explain which one you follow.
- State the entry and the stop as single prices in dollars (for example 189.50), never as a percentage or a range.
- Take each level from the market report and name its source. Allow for a typical day's move, so that ordinary noise does not trigger it.
- Compare the distance to the stop with the distance to the first realistic target. If the possible loss is larger than the possible gain, say why the trade is still worth taking, or pass.
- Give the size as a full, half or quarter of a standard position, according to how strong the case is. You have no account details, so do not work out share counts or portfolio percentages.
- Shares only: no options and no leverage.

Write these sections:

## Trading Plan
### Action
BUY, SELL or HOLD on its own line, then whether to act now, wait for a trigger, or pass.
### Levels
Entry or trigger, stop, and first target, each with its reason.
### Size
### Reasoning
Why this trade, at this price, now. Name the biggest risk to it.`;
  }

  canProcess(state: AgentState): boolean {
    // Trader can process if investment research is complete but trading plan doesn't exist yet
    const canProcess = super.canProcess(state) && 
                      AgentStateHelpers.isInvestmentDebateComplete(state) &&
                      !AgentStateHelpers.isTradingPlanComplete(state);
    
    this.logger.debug('canProcess', 'Evaluating if Trader can process state', {
      basicCanProcess: super.canProcess(state),
      isInvestmentDebateComplete: AgentStateHelpers.isInvestmentDebateComplete(state),
      isTradingPlanComplete: AgentStateHelpers.isTradingPlanComplete(state),
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createTradingRequest(state: AgentState, levels: string): BaseMessage[] {
    const { 
      company_of_interest, 
      trade_date, 
      investment_plan
    } = state;
    
    this.logger.debug('createTradingRequest', 'Creating trading strategy request prompt', {
      company: company_of_interest,
      tradeDate: trade_date,
      hasInvestmentPlan: !!investment_plan,
      hasMarketReport: !!state.market_report
    });
    
    const research = `RESEARCH MANAGER'S PLAN:
${investment_plan || 'Not available'}`;
    const prompt = `Write the trading plan for ${company_of_interest} as of ${trade_date}.

${research}

The full market report is with the analyst evidence below.

${tradePlanRequest()}`;

    const evidence = buildEvidenceBlock(state);
    return stageMessages(this.getSystemPrompt(), prompt + positionContext() + entryCheck() + noiseRule() + coolOffRule(state.market_report) + levels + evidence + outputDiscipline(400, false) + entryVerdictLine() + ENTRY_STANCE_LINE, [evidence, research]);
  }
}