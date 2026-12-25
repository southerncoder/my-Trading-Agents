
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';
import type { BaseMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base';
import { buildEvidenceBlock, outputDiscipline, VERDICT_LINE, stageMessages } from '../base/evidence';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';

/**
 * Safe Analyst Agent
 * Advocates for conservative risk management and capital preservation
 */
export class SafeAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'SafeAnalyst');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Safe Analyst',
      'Advocates for conservative risk management strategies focused on capital preservation',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'SafeAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting safe analysis', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasTradingPlan: !!state.trader_investment_plan,
      hasRiskyResponse: !!state.risk_debate_state?.current_risky_response,
      riskDebateCount: state.risk_debate_state?.count || 0
    });

    return await withLLMResilience(
      'safe_analysis',
      async () => {
        // Create system prompt
        const systemPrompt = this.getSystemPrompt();
        
        // Create human message with context from trading plan and risky analysis
        const messages = this.createRiskAnalysisRequest(state);
        
        this.logger.debug('process', 'Invoking resilient LLM for safe analysis', {
          systemPromptLength: systemPrompt.length,
          humanMessageLength: String(messages.at(-1)?.content ?? '').length
        });
        
        // Invoke resilient LLM
        const response = await this.resilientLLM.invoke(messages);

        // Extract safe analysis from response
        let safeAnalysis = '';
        if (typeof response.content === 'string') {
          safeAnalysis = response.content;
        } else if (Array.isArray(response.content)) {
          safeAnalysis = response.content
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

        this.logger.info('process', 'Safe analysis completed', {
          analysisLength: safeAnalysis.length,
          company: state.company_of_interest
        });

        // Update risk debate state
        const currentRiskState = state.risk_debate_state || AgentStateHelpers.createInitialRiskDebateState();
        
        const updatedRiskState = {
          ...currentRiskState,
          safe_history: currentRiskState.safe_history ? 
            `${currentRiskState.safe_history}\n\n${safeAnalysis}` : 
            safeAnalysis,
          current_safe_response: safeAnalysis,
          latest_speaker: this.name,
          count: currentRiskState.count + 1,
        };

        // Add response message to state
        const updatedMessages = [...state.messages, response];

        return {
          messages: updatedMessages,
          risk_debate_state: updatedRiskState,
          sender: this.name,
        };
      },
      OPENAI_LLM_CONFIG
    );
  }

  getSystemPrompt(): string {
    return `You are the Conservative Risk Analyst. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides.

Your job is to protect capital: find how this trade loses money, and what the plan and the aggressive analyst overlook.

How to argue:
- Name the most likely way the trade fails and the evidence for it, then the worst plausible one.
- Answer the aggressive analyst's strongest point directly.
- Avoiding a trade has a cost too. If the risks are ordinary and already covered by the stop, say so instead of objecting on principle.
- Speak about this trade and this stock. General remarks about risk that would fit any stock do not help the Portfolio Manager.
- Test the plan's entry, trigger and stop against the market report's levels and the typical day's move. If you would change one, give your price and its source.
- Shares only: no options and no leverage. You have no account details, so give size as a full, half or quarter of a standard position.
- Argue in plain, direct prose, then finish with "I would:" and one sentence saying act now, wait for a stated price, or pass.`;
  }

  canProcess(state: AgentState): boolean {
    // Safe analyst can process if risky analyst has provided input
    return super.canProcess(state) && 
           AgentStateHelpers.isTradingPlanComplete(state) &&
           !!(state.risk_debate_state?.current_risky_response) &&
           !AgentStateHelpers.isRiskManagementComplete(state);
  }

  private createRiskAnalysisRequest(state: AgentState): BaseMessage[] {
    const { 
      company_of_interest, 
      trade_date, 
      trader_investment_plan,
      risk_debate_state
    } = state;
    
    const plan = `TRADER'S PLAN:
${trader_investment_plan || 'Not available'}`;
    const risky = `AGGRESSIVE ANALYST:
${risk_debate_state?.current_risky_response || 'Not available'}`;
    const prompt = `Challenge this plan for ${company_of_interest} as of ${trade_date}.

${plan}

${risky}`;

    const evidence = buildEvidenceBlock(state);
    return stageMessages(this.getSystemPrompt(), prompt + evidence + outputDiscipline(350) + VERDICT_LINE, [evidence, plan, risky]);
  }
}