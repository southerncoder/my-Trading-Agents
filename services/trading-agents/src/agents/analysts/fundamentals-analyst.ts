import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { VERDICT_LINE, reportRules, pointInTime } from '../base/evidence';
import { fetchToolData, fetchError, compactFundamentals } from '../base/tool-data';
import { secFundamentalsBlock } from '../base/sec-fundamentals';
import { regulatoryFlagsBlock } from '../base/regulatory-flags';
import { vendorFundamentalsBlock } from '../base/vendor-blocks';
import { AgentState } from '../../types/agent-states';
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';

/**
 * Fundamentals Analyst Agent
 * Analyzes company fundamentals and financial metrics
 */
export class FundamentalsAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'FundamentalsAnalyst');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools: StructuredTool[]) {
    super(
      'Fundamentals Analyst',
      'Analyzes company fundamentals, financial statements, and valuation metrics for investment decisions',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'FundamentalsAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools.length > 0,
      toolCount: tools.length
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting fundamentals analysis process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasFundamentalsReport: !!state.fundamentals_report
    });

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context
      // Vendor figures are today's, so a replay rests on the SEC filings alone (and cannot go on without them).
      const replay = pointInTime();
      const dataBlock = replay ? '' : await fetchToolData(this.tools, [
        { tool: 'get_fundamentals', args: { symbol: state.company_of_interest, startDate: state.trade_date }, transform: compactFundamentals, maxChars: 9000 }
      ]);
      const fundError = replay ? undefined : fetchError(dataBlock, 'get_fundamentals');
      if (fundError) {
        this.logger.warn('process', 'Fundamentals unavailable; skipping LLM analysis', { error: fundError, company: state.company_of_interest });
        return {
          messages: state.messages,
          fundamentals_report: `FUNDAMENTALS DATA UNAVAILABLE: fundamentals could not be fetched (${fundError.slice(0, 160)})`,
          sender: this.name,
        };
      }
      // Official figures from SEC filings, point-in-time to the trade date; a note instead when unavailable.
      // Analyst consensus, earnings record and insider trades (Finnhub) and a valuation overview (Alpha Vantage).
      // Regulatory flags (8-K events, insider trading, FDA recalls, CFPB complaints) come with the reason each matters.
      const [secBlock, vendorBlock, regulatoryBlock] = await Promise.all([
        secFundamentalsBlock(state.company_of_interest, state.trade_date),
        replay ? '' : vendorFundamentalsBlock(state.company_of_interest, state.trade_date),
        regulatoryFlagsBlock(state.company_of_interest, state.trade_date),
      ]);
      if (replay && /^SEC EDGAR FILINGS for \S+: unavailable/.test(secBlock)) {
        return { messages: state.messages, fundamentals_report: `FUNDAMENTALS DATA UNAVAILABLE: ${secBlock}`, sender: this.name };
      }
      const baseRequest = this.createAnalysisRequest(state);
      const humanMessage = new HumanMessage(
        [baseRequest.content.toString(), dataBlock, secBlock, regulatoryBlock, vendorBlock].filter(Boolean).join('\n\n'),
      );
      
      this.logger.debug('process', 'Prepared LLM messages for fundamentals analysis', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: humanMessage.content.toString().length
      });

      // Use resilient LLM wrapper for analysis
      const response = await withLLMResilience(
        'FundamentalsAnalyst.analyze',
        async () => {
          return await this.resilientLLM.invoke([
            new SystemMessage(systemPrompt),
            humanMessage,
          ]);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM fundamentals analysis completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract fundamentals report from response
      let fundamentalsReport = '';
      if (typeof response.content === 'string') {
        fundamentalsReport = response.content;
      } else if (Array.isArray(response.content)) {
        fundamentalsReport = response.content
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

      this.logger.info('process', 'Fundamentals analysis extracted successfully', {
        reportLength: fundamentalsReport.length,
        company: state.company_of_interest
      });

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        fundamentals_report: fundamentalsReport,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Fundamentals analysis failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are the Fundamentals Analyst. You work in a team of agents: four analysts report, a bull and a bear researcher debate, a Research Manager judges the debate, a Trader writes the plan, three risk analysts challenge it, and a Portfolio Manager decides. Report what your data supports; another agent decides the trade.

Your job is to say how healthy the business is, which way it is heading, and what the current price already assumes.

How to work:
- The SEC EDGAR block holds the official figures. Prefer it when vendor data disagrees, and point out the disagreement. Give the period for every figure, and the filing date for the latest ones.
- Compare like with like: a quarter with the same quarter a year earlier, a full year with a full year. Never compare a trailing-twelve-month figure with one quarter.
- Look at direction as well as level: revenue growth, margins, cash flow and debt, and whether each is getting better or worse.
- Check that profits turn into cash. A gap between net income and operating or free cash flow needs a sentence.
- Judge a ratio in the context of this kind of business; negative equity or a low current ratio is normal in some industries. Do not compare with peers unless peer figures are supplied, and do not work out a fair value or a DCF.
- Forecasts and analyst targets are opinions. Label them as such and keep them apart from reported results.
- Report a regulatory flag only with the reason it matters.

Write these sections:

## Fundamentals Report
### Growth and profitability
### Cash flow and balance sheet
### Valuation
What the multiples assume about the future, given the trend above.
### Flags
Insider trades, earnings surprises and regulatory items that matter; leave this out if there are none.
### Reading
The strongest positive fact, the strongest negative fact, and which weighs more.`;
  }

  canProcess(state: AgentState): boolean {
    // Fundamentals analyst can process if basic state is valid and no fundamentals report exists yet
    const canProcess = super.canProcess(state) && !state.fundamentals_report;
    
    this.logger.debug('canProcess', 'Evaluating if FundamentalsAnalyst can process state', {
      basicCanProcess: super.canProcess(state),
      hasFundamentalsReport: !!state.fundamentals_report,
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createAnalysisRequest(state: AgentState): HumanMessage {
    const { company_of_interest, trade_date } = state;
    
    this.logger.debug('createAnalysisRequest', 'Creating fundamentals analysis request prompt', {
      company: company_of_interest,
      tradeDate: trade_date
    });
    
    const prompt = `Analyze the fundamentals of ${company_of_interest} as of ${trade_date}, which is "today" for this report. All the data you have is supplied below.`;

    return new HumanMessage(prompt + reportRules(400) + VERDICT_LINE);
  }
}