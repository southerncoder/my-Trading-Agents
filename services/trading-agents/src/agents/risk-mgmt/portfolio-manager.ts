
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';
import type { BaseMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base';
import { buildEvidenceBlock, positionContext, noiseRule, coolOffRule, reordered, stageMessages } from '../base/evidence';
import { AgentState, AgentStateHelpers } from '../../types/agent-states';
import { entryLevelsBlock } from '../base/entry-levels';

/**
 * Portfolio Manager Agent
 * Makes final trading decisions with comprehensive risk considerations
 */
export class PortfolioManager extends AbstractAgent {
  private readonly logger = createLogger('agent', 'PortfolioManager');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools?: StructuredTool[]) {
    super(
      'Portfolio Manager',
      'Makes final trading decisions by synthesizing all risk management perspectives and portfolio considerations',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'PortfolioManager initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools ? tools.length > 0 : false,
      toolCount: tools ? tools.length : 0
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting portfolio management decision', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasTradingPlan: !!state.trader_investment_plan,
      hasRiskyAnalysis: !!state.risk_debate_state?.current_risky_response,
      hasSafeAnalysis: !!state.risk_debate_state?.current_safe_response,
      hasNeutralAnalysis: !!state.risk_debate_state?.current_neutral_response,
      riskDebateCount: state.risk_debate_state?.count || 0
    });

    return await withLLMResilience(
      'portfolio_management',
      async () => {
        // Create system prompt
        const systemPrompt = this.getSystemPrompt();
        
        // Create human message with context from all risk analyses
        const messages = this.createPortfolioManagementRequest(state, await entryLevelsBlock(state.company_of_interest, state.trade_date));
        
        this.logger.debug('process', 'Invoking resilient LLM for portfolio decision', {
          systemPromptLength: systemPrompt.length,
          humanMessageLength: String(messages.at(-1)?.content ?? '').length
        });
        
        // Invoke resilient LLM
        const response = await this.resilientLLM.invoke(messages);

        // Extract portfolio decision from response
        let portfolioDecision = '';
        if (typeof response.content === 'string') {
          portfolioDecision = response.content;
        } else if (Array.isArray(response.content)) {
          portfolioDecision = response.content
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

        this.logger.info('process', 'Portfolio management decision completed', {
          decisionLength: portfolioDecision.length,
          company: state.company_of_interest
        });

        // Update risk debate state with final portfolio decision
        const currentRiskState = state.risk_debate_state || AgentStateHelpers.createInitialRiskDebateState();
        
        const updatedRiskState = {
          ...currentRiskState,
          judge_decision: portfolioDecision,
          history: `${currentRiskState.history}\n\nPORTFOLIO MANAGER DECISION:\n${portfolioDecision}`,
        };

        // Add response message to state
        const updatedMessages = [...state.messages, response];

        return {
          messages: updatedMessages,
          risk_debate_state: updatedRiskState,
          final_trade_decision: portfolioDecision,
          sender: this.name,
        };
      },
      OPENAI_LLM_CONFIG
    );
  }

  getSystemPrompt(): string {
    return `You are the Portfolio Manager. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides. You make the final decision.

How to decide:
- Start from the evidence, not from the number of voices. The three risk analysts are assigned their viewpoints, so two of them agreeing is not by itself evidence.
- Check the Trader's plan against the research plan and the analyst reports. If a figure or price level in the plan is not in the reports, do not rely on it.
- The two sides will always conflict; deciding which is stronger is your job, so conflict alone is not a reason to choose HOLD. Commit to the side with the stronger case. Choose HOLD only when the evidence is still balanced after that weighing, or too thin to support a call. Do not manufacture a direction to appear decisive. Judge the arguments on their merits, regardless of who spoke first or last, how long they are or how confident they sound.
- Decide on the business and the price first, then on timing: act now, wait for a stated price, or pass.
- You have no account details. Do not discuss correlation, diversification or existing holdings.

Write at most 300 words before the JSON block, in these sections:

## Portfolio Decision
### Decision
### Evidence that decided it
### Strongest argument against it
And why it does not change the decision.
### What would change it`;
  }

  canProcess(state: AgentState): boolean {
    // Portfolio manager can process if all risk analysts have provided input
    return super.canProcess(state) && 
           AgentStateHelpers.isTradingPlanComplete(state) &&
           !!(state.risk_debate_state?.current_risky_response) &&
           !!(state.risk_debate_state?.current_safe_response) &&
           !!(state.risk_debate_state?.current_neutral_response) &&
           !AgentStateHelpers.isRiskManagementComplete(state);
  }

  private createPortfolioManagementRequest(state: AgentState, levels: string): BaseMessage[] {
    const { 
      company_of_interest, 
      trade_date, 
      investment_plan,
      trader_investment_plan,
      risk_debate_state
    } = state;
    
    const research = `RESEARCH MANAGER'S PLAN:
${investment_plan || 'Not available'}`;
    const prompt = `Make the final decision on ${company_of_interest} as of ${trade_date}.

${research}

TRADER'S PLAN:
${trader_investment_plan || 'Not available'}

RISK ANALYSTS:

${reordered([
  `AGGRESSIVE ANALYST:\n${risk_debate_state?.current_risky_response || 'Not available'}`,
  `CONSERVATIVE ANALYST:\n${risk_debate_state?.current_safe_response || 'Not available'}`,
  `NEUTRAL ANALYST:\n${risk_debate_state?.current_neutral_response || 'Not available'}`,
]).join('\n\n')}

Your final action must be exactly one of BUY, HOLD or SELL.

CONFIDENCE RUBRIC (be honest; most real decisions fall between 0.40 and 0.70):
- 0.75 or higher: market, news and fundamentals independently agree, and a concrete near-term catalyst or trigger exists.
- 0.55 to 0.74: evidence mostly agrees but one report is weak, or key figures are missing.
- 0.35 to 0.54: signals conflict, or the main driver is unverified (for example, an unconfirmed headline).
- below 0.35: core data is missing. Any report marked UNAVAILABLE caps confidence at 0.60.

EVIDENCE RULES: use only the supplied evidence; tag each figure with its source in brackets, e.g. [market], [news], [fundamentals]; label news items you rely on as confirmed (primary source or several outlets) or unconfirmed. Never present an unconfirmed item as fact.

End your response with a single fenced JSON block, then these two lines, and nothing after them:
\`\`\`json
{"decision": "BUY|HOLD|SELL", "confidence": 0.00, "action_now": "enter_now|wait_for_trigger|hold_existing|reduce|exit", "trigger_price": null, "trigger_type": null, "trigger_reason": null, "walk_away_price": null, "rationale": "<=60 words", "key_risks": ["..."], "data_gaps": ["..."], "what_would_change_my_mind": "..."}
\`\`\`
FINAL DECISION: <exactly one word: BUY or HOLD or SELL>
CONFIDENCE: <a decimal between 0.00 and 1.00>
In the JSON, choose exactly one value for decision and for action_now (BUY means you would enter now; if you would wait for a trigger, the decision is HOLD with action_now=wait_for_trigger). SELL means reduce or exit an existing position, or open a short now (action_now=enter_now; a short is a bet the price falls). If you would short only after a trigger, the decision is HOLD with action_now=wait_for_trigger and the trigger stated in the rationale. trigger_price is a single number: the price at which you would act when action_now is wait_for_trigger (the nearest trigger if there are several); otherwise null. trigger_type is "breakout" (act only after the price RISES to trigger_price), "pullback" (act only after it FALLS to trigger_price) or "event" (a non-price trigger); null when not waiting. trigger_reason says in 15 words or fewer why that exact level matters (for example: the recent high, the 50-day average, last month's low); null when not waiting. walk_away_price is the single price at which the idea is abandoned (the stop level) for any buy, short or pending entry; otherwise null. Write plain numbers and plain text in the JSON: no backslashes, no dollar signs around numbers. Replace all placeholders with real values; do not repeat the placeholder text.`;

    const evidence = buildEvidenceBlock(state);
    return stageMessages(this.getSystemPrompt(), prompt + positionContext() + noiseRule() + coolOffRule(state.market_report) + levels + evidence, [evidence, research]);
  }
}