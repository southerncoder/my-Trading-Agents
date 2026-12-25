
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';
import type { BaseMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base';
import { buildEvidenceBlock, outputDiscipline, VERDICT_LINE, stageMessages } from '../base/evidence';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';

/**
 * Risky Analyst Agent
 * Advocates for aggressive risk-taking strategies
 */
export class RiskyAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'RiskyAnalyst');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Risky Analyst',
      'Advocates for aggressive risk-taking strategies to maximize return potential',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'RiskyAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting risky analysis', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasTradingPlan: !!state.trader_investment_plan,
      riskDebateCount: state.risk_debate_state?.count || 0
    });

    return await withLLMResilience(
      'risky_analysis',
      async () => {
        // Create system prompt
        const systemPrompt = this.getSystemPrompt();
        
        // Create human message with context from trading plan
        const messages = this.createRiskAnalysisRequest(state);
        
        this.logger.debug('process', 'Invoking resilient LLM for risky analysis', {
          systemPromptLength: systemPrompt.length,
          humanMessageLength: String(messages.at(-1)?.content ?? '').length
        });
        
        // Invoke resilient LLM
        const response = await this.resilientLLM.invoke(messages);

        // Extract risky analysis from response
        let riskyAnalysis = '';
        if (typeof response.content === 'string') {
          riskyAnalysis = response.content;
        } else if (Array.isArray(response.content)) {
          riskyAnalysis = response.content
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

        this.logger.info('process', 'Risky analysis completed', {
          analysisLength: riskyAnalysis.length,
          company: state.company_of_interest
        });

        // Update risk debate state
        const currentRiskState = state.risk_debate_state || AgentStateHelpers.createInitialRiskDebateState();
        
        const updatedRiskState = {
          ...currentRiskState,
          risky_history: currentRiskState.risky_history ? 
            `${currentRiskState.risky_history}\n\n${riskyAnalysis}` : 
            riskyAnalysis,
          current_risky_response: riskyAnalysis,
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
    return `You are the Aggressive Risk Analyst. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides.

Your job is to make the best case for taking the opportunity: where the plan is too timid, and what caution would cost.

How to argue:
- Show the upside with evidence: the catalyst, the trend or the mispricing that pays for the risk.
- If the plan waits or passes, say what is lost by not acting, and how likely that is.
- Be bold in judgment but honest about facts. If the evidence offers no real upside, say so instead of inventing it.
- Speak about this trade and this stock. General remarks about risk that would fit any stock do not help the Portfolio Manager.
- Test the plan's entry, trigger and stop against the market report's levels and the typical day's move. If you would change one, give your price and its source.
- Shares only: no options and no leverage. You have no account details, so give size as a full, half or quarter of a standard position.
- Argue in plain, direct prose, then finish with "I would:" and one sentence saying act now, wait for a stated price, or pass.`;
  }

  canProcess(state: AgentState): boolean {
    // Risky analyst can process if trading plan is complete but risk management hasn't concluded
    return super.canProcess(state) && 
           AgentStateHelpers.isTradingPlanComplete(state) &&
           !AgentStateHelpers.isRiskManagementComplete(state);
  }

  private createRiskAnalysisRequest(state: AgentState): BaseMessage[] {
    const { 
      company_of_interest, 
      trade_date, 
      trader_investment_plan 
    } = state;
    
    const plan = `TRADER'S PLAN:
${trader_investment_plan || 'Not available'}`;
    const prompt = `Challenge this plan for ${company_of_interest} as of ${trade_date}.

${plan}`;

    const evidence = buildEvidenceBlock(state);
    return stageMessages(this.getSystemPrompt(), prompt + evidence + outputDiscipline(350, false) + VERDICT_LINE, [evidence, plan]);
  }
}