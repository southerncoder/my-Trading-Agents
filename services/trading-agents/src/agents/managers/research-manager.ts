
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';
import { outputDiscipline, ENTRY_STANCE_LINE, VERDICT_LINE, positionContext } from '../base/evidence';

/**
 * Research Manager Agent
 * Synthesizes research from bull and bear researchers and makes final investment decisions
 */
export class ResearchManager extends AbstractAgent {
  private readonly logger = createLogger('agent', 'ResearchManager');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Research Manager',
      'Synthesizes bull and bear research arguments to make balanced investment recommendations',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'ResearchManager initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting research management synthesis process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasBullHistory: !!(state.investment_debate_state?.bull_history),
      hasBearHistory: !!(state.investment_debate_state?.bear_history),
      hasJudgeDecision: !!(state.investment_debate_state?.judge_decision)
    });

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context from research debate
      const humanMessage = this.createManagementRequest(state);
      
      this.logger.debug('process', 'Prepared LLM messages for research synthesis', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: humanMessage.content.toString().length
      });

      // Use resilient LLM wrapper for research synthesis
      const response = await withLLMResilience(
        'ResearchManager.synthesize',
        async () => {
          return await this.resilientLLM.invoke([
            new SystemMessage(systemPrompt),
            humanMessage,
          ]);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM research synthesis completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract management decision from response
      let managementDecision = '';
      if (typeof response.content === 'string') {
        managementDecision = response.content;
      } else if (Array.isArray(response.content)) {
        managementDecision = response.content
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

      this.logger.info('process', 'Research management decision extracted successfully', {
        decisionLength: managementDecision.length,
        company: state.company_of_interest
      });

      // Update investment debate state with final decision
      const currentDebateState = state.investment_debate_state || AgentStateHelpers.createInitialInvestDebateState();
      
      const updatedDebateState = {
        ...currentDebateState,
        judge_decision: managementDecision,
        history: `${currentDebateState.history}\n\nRESEARCH MANAGER DECISION:\n${managementDecision}`,
      };

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        investment_debate_state: updatedDebateState,
        investment_plan: managementDecision,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Research synthesis failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the Research Manager. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides.

Your job is to judge the bull and bear cases and give the Trader a clear plan.

How to judge:
- Find the one or two questions on which the case turns, and say who has the better evidence on each.
- Reported results outweigh forecasts, confirmed news outweighs unconfirmed, and recent facts outweigh old ones.
- A point the other side left unanswered is not automatically true; check that it matters.
- The two sides will always conflict; deciding which is stronger is your job, so conflict alone is not a reason to choose HOLD. Commit to the side with the stronger case. Choose HOLD only when the evidence is still balanced after that weighing, or too thin to support a call. Do not manufacture a direction to appear decisive. Judge the arguments on their merits, regardless of who spoke first or last, how long they are or how confident they sound.

Rating scale (use exactly one):
- STRONG BUY: the bull case wins clearly on the questions that matter.
- BUY: the bull case is stronger, with real doubts.
- HOLD: balanced, or too little evidence.
- SELL: the bear case is stronger, with real doubts.
- STRONG SELL: the bear case wins clearly on the questions that matter.

Write these sections:

## Research Decision
### Recommendation
The rating on its own line.
### What decided it
The deciding questions, and the evidence on each.
### What the losing side got right
### Plan for the Trader
Direction, how urgent it is, what to wait for if anything, and the facts that would reverse this call.`;
  }

  canProcess(state: AgentState): boolean {
    // Research manager can process if both bull and bear researchers have provided input
    const canProcess = super.canProcess(state) && 
                      !!(state.investment_debate_state?.bull_history) &&
                      !!(state.investment_debate_state?.bear_history) &&
                      !AgentStateHelpers.isInvestmentDebateComplete(state);
    
    this.logger.debug('canProcess', 'Evaluating if ResearchManager can process state', {
      basicCanProcess: super.canProcess(state),
      hasBullHistory: !!(state.investment_debate_state?.bull_history),
      hasBearHistory: !!(state.investment_debate_state?.bear_history),
      isInvestmentDebateComplete: AgentStateHelpers.isInvestmentDebateComplete(state),
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createManagementRequest(state: AgentState): HumanMessage {
    const { 
      company_of_interest, 
      trade_date, 
      investment_debate_state 
    } = state;
    
    this.logger.debug('createManagementRequest', 'Creating research synthesis request prompt', {
      company: company_of_interest,
      tradeDate: trade_date,
      hasBullHistory: !!(investment_debate_state?.bull_history),
      hasBearHistory: !!(investment_debate_state?.bear_history)
    });
    
    const prompt = `Judge this debate about ${company_of_interest} as of ${trade_date}.

BULL RESEARCHER:
${investment_debate_state?.bull_history || 'Not available'}

BEAR RESEARCHER:
${investment_debate_state?.bear_history || 'Not available'}`;

    return new HumanMessage(prompt + positionContext() + outputDiscipline(450, false) + VERDICT_LINE + ENTRY_STANCE_LINE);
  }
}