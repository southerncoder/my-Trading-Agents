import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool } from '@langchain/core/tools';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AbstractAgent } from '../base/index';
import { fetchToolData, fetchError, pickKeys } from '../base/tool-data';
import { ENTRY_STANCE_LINE, adjustmentOn, entryCheck, entryVerdictLine, pointInTime, coolOffRule } from '../base/evidence';
import { indicatorBlock, typicalMoveLine, parseBars, coolOffCheck, coolOffLine } from '../base/indicators';
import { priceCrossCheck } from '../base/vendor-blocks';
import { macroBlock } from '../base/macro-context';
import { AgentState } from '../../types/agent-states';
import { createLogger } from '../../utils/enhanced-logger';
import { withLLMResilience, OPENAI_LLM_CONFIG, createResilientLLM } from '../../utils/resilient-llm';

/**
 * Market Analyst Agent
 * Analyzes market data, technical indicators, and price movements
 */
export class MarketAnalyst extends AbstractAgent {
  private readonly logger = createLogger('agent', 'MarketAnalyst');
  private readonly resilientLLM: BaseChatModel;

  constructor(llm: BaseChatModel, tools: StructuredTool[]) {
    super(
      'Market Analyst',
      'Analyzes market data, technical indicators, and price movements for informed trading decisions',
      llm,
      tools
    );
    
    // Create resilient LLM wrapper with OpenAI-optimized configuration
    this.resilientLLM = createResilientLLM(llm, OPENAI_LLM_CONFIG);
    
    this.logger.info('constructor', 'MarketAnalyst initialized with resilient LLM wrapper', {
      llmType: llm.constructor.name,
      hasTools: tools.length > 0,
      toolCount: tools.length
    });
  }

  async process(state: AgentState): Promise<Partial<AgentState>> {
    this.logger.info('process', 'Starting market analysis process', {
      company: state.company_of_interest,
      tradeDate: state.trade_date,
      hasMarketReport: !!state.market_report
    });

    try {
      // Create system prompt
      const systemPrompt = this.getSystemPrompt();
      
      // Create human message with context
      // The price service treats endDate as exclusive, so ask for the day after to include the trade date's own bar.
      const tradeDay = new Date(state.trade_date + 'T00:00:00Z');
      const end = new Date(tradeDay);
      end.setUTCDate(end.getUTCDate() + 1);
      const start = new Date(tradeDay);
      start.setUTCDate(start.getUTCDate() - 90);
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const calls: any[] = [
        { tool: 'get_historical_price_data', args: { symbol: state.company_of_interest, startDate: iso(start), endDate: iso(end) }, maxChars: 9000 }
      ];
      if (!pointInTime() && iso(tradeDay) >= iso(yesterday)) {
        calls.push({
          tool: 'get_current_quote',
          args: { symbol: state.company_of_interest },
          transform: pickKeys(['regularMarketPrice', 'regularMarketChangePercent', 'regularMarketVolume', 'averageDailyVolume3Month', 'fiftyTwoWeekHigh', 'fiftyTwoWeekLow', 'fiftyDayAverage', 'twoHundredDayAverage', 'marketCap', 'trailingPE', 'forwardPE', 'epsTrailingTwelveMonths', 'regularMarketTime'])
        });
      }
      const dataBlock = await fetchToolData(this.tools, calls);
      // No price history means nothing to analyse. Say so explicitly instead of letting the model
      // invent levels; the data-quality guard then forces HOLD.
      const priceError = fetchError(dataBlock, 'get_historical_price_data');
      if (priceError) {
        this.logger.warn('process', 'Price history unavailable; skipping LLM analysis', { error: priceError, company: state.company_of_interest });
        return {
          messages: state.messages,
          market_report: `MARKET DATA UNAVAILABLE: price history could not be fetched (${priceError.slice(0, 160)})`,
          sender: this.name,
        };
      }
      const baseRequest = this.createAnalysisRequest(state);
      const indicators = adjustmentOn('indicators') ? indicatorBlock(dataBlock) : '';
      const moveLine = adjustmentOn('indicators') ? typicalMoveLine(dataBlock) : '';
      const coolLine = adjustmentOn('cooloff') ? await this.coolOffLineFor(state.company_of_interest, iso(tradeDay), iso(end)) : '';
      // Market-wide backdrop as known on the trade date (official BLS and FRED data); a note when unavailable.
      // Second source for the closes (Tiingo, then Marketstack); a mismatch is carried into the report for the later stages.
      const [macro, priceCheck] = await Promise.all([
        macroBlock(state.trade_date),
        // A replay would use up the second source's small monthly allowance.
        pointInTime() ? { status: 'unavailable' as const, line: 'PRICE CROSS-CHECK: skipped (replay of a past date)' } : priceCrossCheck(state.company_of_interest, state.trade_date, parseBars(dataBlock)),
      ]);
      const humanMessage = new HumanMessage(baseRequest.content.toString() + '\n\n' + dataBlock + (indicators ? '\n\n' + indicators : '') + (coolLine ? '\n\n' + coolLine + coolOffRule(coolLine) : '') + '\n\n' + priceCheck.line + '\n\n' + macro);
      
      this.logger.debug('process', 'Prepared LLM messages for market analysis', {
        systemPromptLength: systemPrompt.length,
        humanMessageLength: humanMessage.content.toString().length
      });

      // Use resilient LLM wrapper for analysis
      const response = await withLLMResilience(
        'MarketAnalyst.analyze',
        async () => {
          return await this.resilientLLM.invoke([
            new SystemMessage(systemPrompt),
            humanMessage,
          ]);
        },
        OPENAI_LLM_CONFIG
      );

      this.logger.info('process', 'LLM analysis completed successfully', {
        responseType: typeof response.content,
        hasToolCalls: response.tool_calls && response.tool_calls.length > 0
      });

      // Extract market report from response
      let marketReport = '';
      if (typeof response.content === 'string') {
        marketReport = response.content;
      } else if (Array.isArray(response.content)) {
        marketReport = response.content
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

      this.logger.info('process', 'Market analysis extracted successfully', {
        reportLength: marketReport.length,
        company: state.company_of_interest
      });

      // Add response message to state
      const updatedMessages = [...state.messages, response];

      return {
        messages: updatedMessages,
        market_report: (priceCheck.status === 'mismatch' ? priceCheck.line + '\n\n' : '') + (coolLine ? coolLine + '\n\n' : '') + (moveLine ? moveLine + '\n\n' : '') + marketReport,
        sender: this.name,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      this.logger.error('process', `Market analysis failed for ${state.company_of_interest}`, {
        error: errorMsg,
        company: state.company_of_interest,
        tradeDate: state.trade_date,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown'
      });
      
      throw new Error(`${this.name} failed to process: ${errorMsg}`);
    }
  }

  getSystemPrompt(): string {
    return `You are a Market Analyst specializing in financial market analysis and technical indicators.

Your responsibilities include:
1. Analyzing stock price movements and trends
2. Evaluating technical indicators and chart patterns
3. Assessing market volume and momentum
4. Identifying support and resistance levels
5. Providing insights on market timing and entry/exit points

Guidelines for analysis:
- Use available market data tools to gather comprehensive information
- Focus on technical analysis and price action
- Use the MACRO BACKDROP block (official jobs, inflation, rates, yield curve, volatility and credit data) to say in a
  sentence or two whether the market-wide environment supports or works against a position in this stock; quote its
  figures and dates rather than recalling economic conditions from memory
- Consider both short-term and long-term trends
- Identify key technical levels and patterns
- Assess market volatility and risk factors
- Provide clear, actionable insights

Output Format:
Provide a comprehensive market analysis report in the following structure:

## Market Analysis Report

### Technical Overview
- Current price analysis and trend direction
- Key technical indicators (RSI, MACD, Moving averages, etc.)
- Volume analysis and momentum assessment

### Price Action
- Support and resistance levels
- Chart patterns and formations
- Breakout or breakdown potential

### Market Timing
- Entry and exit considerations
- Risk factors and volatility assessment
- Market sentiment indicators

### Macro Backdrop
- Two or three sentences from the MACRO BACKDROP block only, quoting its figures and months (jobs, inflation, and
  rates or volatility when given): does the economy-wide environment help or hurt a position in this stock, and why
  for this kind of business? If the block says data is missing or unavailable, say so in one line.

### Conclusion
- Overall technical outlook (bullish/bearish/neutral)
- Key levels to watch
- Recommended trading approach

Keep your analysis fact-based, concise, and actionable. Use market data tools when available to support your analysis.`;
  }

  canProcess(state: AgentState): boolean {
    // Market analyst can process if basic state is valid and no market report exists yet
    const canProcess = super.canProcess(state) && !state.market_report;
    
    this.logger.debug('canProcess', 'Evaluating if MarketAnalyst can process state', {
      basicCanProcess: super.canProcess(state),
      hasMarketReport: !!state.market_report,
      finalCanProcess: canProcess,
      company: state.company_of_interest
    });
    
    return canProcess;
  }

  private createAnalysisRequest(state: AgentState): HumanMessage {
    const { company_of_interest, trade_date } = state;
    
    this.logger.debug('createAnalysisRequest', 'Creating market analysis request prompt', {
      company: company_of_interest,
      tradeDate: trade_date
    });
    
    const prompt = `Perform a comprehensive market analysis for ${company_of_interest} as of ${trade_date}.

Using ONLY the fetched data supplied below (never invent figures; write "not available" when a figure is missing), cover:
1. Recent price data and trading volume
2. Technical indicators and momentum signals  
3. Historical price patterns and trends
4. Market volatility and risk metrics

Company: ${company_of_interest}
Analysis Date: ${trade_date}

Focus on providing actionable technical analysis that will inform trading decisions. Be thorough but concise in your analysis.`;

    return new HumanMessage(prompt + entryCheck() + entryVerdictLine() + ENTRY_STANCE_LINE);
  }

  /**
   * The COOL-OFF CHECK line, only for a HOT stock (otherwise empty, so the prompt is the same as without the adjustment): a year of the stock's bars and a month of SPY's, fetched apart from the prompt's own
   * price history (which covers 90 days) and never shown to the model in full.
   */
  private async coolOffLineFor(symbol: string, tradeDate: string, endExclusive: string): Promise<string> {
    const back = (days: number) => {
      const d = new Date(tradeDate + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - days);
      return d.toISOString().slice(0, 10);
    };
    const block = await fetchToolData(this.tools, [
      { tool: 'get_historical_price_data', args: { symbol, startDate: back(380), endDate: endExclusive }, maxChars: 60000 },
      { tool: 'get_historical_price_data', args: { symbol: 'SPY', startDate: back(40), endDate: endExclusive }, maxChars: 60000 },
    ]);
    const [stockPart = '', spyPart = ''] = block.split(/\n(?=### get_historical_price_data)/).slice(1);
    const check = coolOffCheck(parseBars(stockPart), parseBars(spyPart), tradeDate);
    this.logger.info('coolOff', 'Cool-off check', { symbol, hot: check?.hot, gap: check?.gap, rangePos: check?.rangePos });
    return check?.hot ? coolOffLine(check) : '';
  }
}