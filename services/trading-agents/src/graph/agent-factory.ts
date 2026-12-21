/**
 * Agent Factory for LangGraph Integration
 * 
 * Creates and configures trading agents for use in LangGraph workflows
 */

import { MarketAnalyst } from '../agents/analysts/market-analyst';
import { SocialAnalyst } from '../agents/analysts/social-analyst';
import { NewsAnalyst } from '../agents/analysts/news-analyst';
import { FundamentalsAnalyst } from '../agents/analysts/fundamentals-analyst';
import { BullResearcher } from '../agents/researchers/bull-researcher';
import { BearResearcher } from '../agents/researchers/bear-researcher';
import { ResearchManager } from '../agents/managers/research-manager';
import { RiskyAnalyst } from '../agents/risk-mgmt/risky-analyst';
import { SafeAnalyst } from '../agents/risk-mgmt/safe-analyst';
import { NeutralAnalyst } from '../agents/risk-mgmt/neutral-analyst';
import { PortfolioManager } from '../agents/risk-mgmt/portfolio-manager';
import { Professor } from '../agents/educational/professor';
import { ProfessorIllustrator, liveDeps } from '../agents/educational/professor-illustrator';
import { LearningTrader } from '../agents/traders/learning-trader';
import { Trader } from '../agents/trader/trader';
import { ModelProvider, LLMProvider } from '../models/provider';
import { createLogger } from '../utils/enhanced-logger';
import { YahooFinanceAPI } from '../dataflows/yahoo-finance';
import { TradingAgentsConfig } from '../types/config';
import { AGENT_TEMPERATURE, agentModel, AgentName, configuredProvider } from '../config/agent-models';
import { VercelAISDKProviderFactory } from '../providers/vercel-ai-sdk-provider-factory';
import { AnalystType } from './langgraph-working';
import { adjustmentOn } from '../agents/base/evidence';
import { stripAnalystOpinions } from '../agents/base/analyst-opinions';

const logger = createLogger('graph', 'agent-factory');

/**
 * Factory for creating configured trading agents
 */
export class AgentFactory {
  private config: TradingAgentsConfig;
  private yahooFinance: YahooFinanceAPI;

  constructor(config: TradingAgentsConfig) {
    this.config = config;
    this.yahooFinance = new YahooFinanceAPI(config);
    
    logger.info('constructor', 'AgentFactory initialized', {
      dataDir: config.dataDir,
      resultsDir: config.resultsDir
    });
  }

  /**
   * Create a Market Analyst with real data provider and LLM
   */
  async createMarketAnalyst(): Promise<MarketAnalyst> {
    try {
      logger.info('createMarketAnalyst', 'Creating Market Analyst instance');

      // Create LLM for market analysis
      const llm = await this.createLLM('market_analyst');

      // Create tools for market analyst
      const tools = await this.createMarketAnalystTools();

      // Create and return the market analyst
      const analyst = new MarketAnalyst(llm, tools);
      
      logger.info('createMarketAnalyst', 'Market Analyst created successfully', {
        hasTools: tools.length > 0,
        toolCount: tools.length
      });

      return analyst;
    } catch (error) {
      logger.error('createMarketAnalyst', 'Error creating Market Analyst', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Create tools for Market Analyst
   */
  private async createMarketAnalystTools(): Promise<any[]> {
    const { DynamicStructuredTool } = await import('@langchain/core/tools');
    const { z } = await import('zod');

    return [
      new DynamicStructuredTool({
        name: 'get_historical_price_data',
        description: 'Get historical stock price data for technical analysis. Returns OHLCV (Open, High, Low, Close, Volume) data.',
        schema: z.object({
          symbol: z.string().describe('Stock ticker symbol (e.g., AAPL, MSFT)'),
          startDate: z.string().describe('Start date in YYYY-MM-DD format'),
          endDate: z.string().describe('End date in YYYY-MM-DD format')
        }),
        func: async (input: { symbol: string; startDate: string; endDate: string }) => {
          try {
            const data = await this.yahooFinance.getData(input.symbol, input.startDate, input.endDate, true);
            return data;
          } catch (error) {
            return `Error fetching data: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
      }),
      
      new DynamicStructuredTool({
        name: 'get_current_quote',
        description: 'Get current real-time quote for a stock including price, volume, and basic metrics.',
        schema: z.object({
          symbol: z.string().describe('Stock ticker symbol (e.g., AAPL, MSFT)')
        }),
        func: async (input: { symbol: string }) => {
          try {
            const quote = await this.yahooFinance.getQuote(input.symbol);
            return JSON.stringify(quote, null, 2);
          } catch (error) {
            return `Error fetching quote: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
      }),
      
      new DynamicStructuredTool({
        name: 'get_quote_summary',
        description: 'Get comprehensive quote summary including key statistics, price details, and financial metrics.',
        schema: z.object({
          symbol: z.string().describe('Stock ticker symbol (e.g., AAPL, MSFT)'),
          modules: z.array(z.string()).optional().describe('Specific data modules to fetch (e.g., price, summaryDetail, defaultKeyStatistics)')
        }),
        func: async (input: { symbol: string; modules?: string[] }) => {
          try {
            const summary = await this.yahooFinance.getQuoteSummary(
              input.symbol,
              input.modules || ['price', 'summaryDetail', 'defaultKeyStatistics']
            );
            return JSON.stringify(summary, null, 2);
          } catch (error) {
            return `Error fetching summary: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
      })
    ];
  }

  /**
   * Create a Social Analyst
   */
  async createSocialAnalyst(): Promise<SocialAnalyst> {
    logger.info('createSocialAnalyst', 'Creating Social Analyst instance');
    
    const llm = await this.createLLM('social_analyst');
    return new SocialAnalyst(llm, []);
  }

  /**
   * Create a News Analyst
   */
  async createNewsAnalyst(): Promise<NewsAnalyst> {
    logger.info('createNewsAnalyst', 'Creating News Analyst instance');
    
    const llm = await this.createLLM('news_analyst');
    return new NewsAnalyst(llm, []);
  }

  /**
   * Create a Fundamentals Analyst
   */
  async createFundamentalsAnalyst(): Promise<FundamentalsAnalyst> {
    logger.info('createFundamentalsAnalyst', 'Creating Fundamentals Analyst instance');
    
    const llm = await this.createLLM('fundamentals_analyst');
    const tools = await this.createFundamentalsAnalystTools();
    return new FundamentalsAnalyst(llm, tools);
  }

  /**
   * Create tools for Fundamentals Analyst
   */
  private async createFundamentalsAnalystTools(): Promise<any[]> {
    const { DynamicStructuredTool } = await import('@langchain/core/tools');
    const { z } = await import('zod');

    return [
      new DynamicStructuredTool({
        name: 'get_fundamentals',
        description: 'Get fundamental financial data including key statistics, financial ratios, and company profile.',
        schema: z.object({
          symbol: z.string().describe('Stock ticker symbol (e.g., AAPL, MSFT)'),
          startDate: z.string().describe('Start date for analysis in YYYY-MM-DD format')
        }),
        func: async (input: { symbol: string; startDate: string }) => {
          try {
            const fundamentals = await this.yahooFinance.getFundamentals(input.symbol, input.startDate);
            const payload = adjustmentOn('noconsensus') ? stripAnalystOpinions(fundamentals) : fundamentals;
            return JSON.stringify(payload, null, 2);
          } catch (error) {
            return `Error fetching fundamentals: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
      })
    ];
  }

  /**
   * Create Bull Researcher
   */
  async createBullResearcher(): Promise<BullResearcher> {
    logger.info('createBullResearcher', 'Creating Bull Researcher instance');
    
    const llm = await this.createLLM('bull_researcher');
    return new BullResearcher(llm, []);
  }

  /**
   * Create Bear Researcher
   */
  async createBearResearcher(): Promise<BearResearcher> {
    logger.info('createBearResearcher', 'Creating Bear Researcher instance');
    
    const llm = await this.createLLM('bear_researcher');
    return new BearResearcher(llm, []);
  }

  /**
   * Create Research Manager
   */
  async createResearchManager(): Promise<ResearchManager> {
    logger.info('createResearchManager', 'Creating Research Manager instance');
    
    const llm = await this.createLLM('research_manager', 'deepThinkLlm'); // Use deep thinking model
    return new ResearchManager(llm, []);
  }

  /**
   * Create Risky Analyst
   */
  async createRiskyAnalyst(): Promise<RiskyAnalyst> {
    logger.info('createRiskyAnalyst', 'Creating Risky Analyst instance');
    
    const llm = await this.createLLM('risky_analyst');
    return new RiskyAnalyst(llm, []);
  }

  /**
   * Create Safe Analyst
   */
  async createSafeAnalyst(): Promise<SafeAnalyst> {
    logger.info('createSafeAnalyst', 'Creating Safe Analyst instance');
    
    const llm = await this.createLLM('safe_analyst');
    return new SafeAnalyst(llm, []);
  }

  /**
   * Create Neutral Analyst
   */
  async createNeutralAnalyst(): Promise<NeutralAnalyst> {
    logger.info('createNeutralAnalyst', 'Creating Neutral Analyst instance');
    
    const llm = await this.createLLM('neutral_analyst');
    return new NeutralAnalyst(llm, []);
  }

  /**
   * Create Portfolio Manager
   */
  async createPortfolioManager(): Promise<PortfolioManager> {
    logger.info('createPortfolioManager', 'Creating Portfolio Manager instance');

    const llm = await this.createLLM('portfolio_manager', 'deepThinkLlm'); // Use deep thinking model
    return new PortfolioManager(llm, []);
  }

  /**
   * Create Professor (educational reviewer)
   */
  async createProfessor(): Promise<Professor> {
    logger.info('createProfessor', 'Creating Professor instance');

    const llm = await this.createLLM('professor', 'deepThinkLlm'); // Use deep thinking model
    return new Professor(llm, []);
  }

  /**
   * Create the agent that turns the Professor's review into slide specs (the profile's fast model).
   */
  async createProfessorIllustrator(): Promise<ProfessorIllustrator> {
    logger.info('createProfessorIllustrator', 'Creating Professor Illustrator instance');

    const llm = await this.createLLM('professor_illustrator', 'quickThinkLlm');
    return new ProfessorIllustrator(llm, agentModel('professor_illustrator', this.config.quickThinkLlm) || 'unknown', liveDeps(this.config));
  }

  /**
   * Create Trader (drafts the trading plan the risk team reviews)
   */
  async createTrader(): Promise<Trader> {
    logger.info('createTrader', 'Creating Trader instance');

    const llm = await this.createLLM('trader', 'deepThinkLlm'); // the profile puts Trader with the decision models
    return new Trader(llm, []);
  }

  /**
   * Create Learning Trader
   */
  async createLearningTrader(): Promise<LearningTrader> {
    logger.info('createLearningTrader', 'Creating Learning Trader instance');
    
    const llm = await this.createLLM('trader', 'deepThinkLlm'); // Use deep thinking model
    return new LearningTrader(llm, []);
  }

  /**
   * Helper method to create LLM with API key
   */
  private async createLLM(agent: AgentName, modelKey: 'quickThinkLlm' | 'deepThinkLlm' = 'quickThinkLlm'): Promise<any> {
    const provider = (this.config.llmProvider || configuredProvider()) as LLMProvider;
    let apiKey: string | undefined;
    
    if (provider === 'openai') {
      apiKey = process.env.OPENAI_API_KEY;
    } else if (provider === 'anthropic') {
      apiKey = process.env.ANTHROPIC_API_KEY;
    } else if (provider === 'google') {
      apiKey = process.env.GOOGLE_API_KEY;
    }

    const modelName = agentModel(agent, this.config[modelKey]);
    if (!modelName) {
      throw new Error(`No model is set for ${agent}: set ${agent.toUpperCase()}_LLM_MODEL or DEFAULT_LLM_MODEL`);
    }

    const modelConfig: any = {
      provider,
      modelName,
      maxTokens: 256000
    };

    // Ollama and LM Studio never received the 0.3 that hosted providers get; agents without a setting of their own keep
    // the model's default there, so their answers do not change unmeasured.
    const temperature = AGENT_TEMPERATURE[agent] ?? (VercelAISDKProviderFactory.isProviderSupported(provider) ? undefined : 0.3);
    if (temperature !== undefined) modelConfig.temperature = temperature;

    if (apiKey) {
      modelConfig.apiKey = apiKey;
    }
    
    logger.info('createLLM', 'Agent model', { agent, model: modelConfig.modelName });
    return ModelProvider.createModelAsync(modelConfig);
  }

  /**
   * Create an analyst by type
   */
  async createAnalyst(type: AnalystType): Promise<any> {
    switch (type) {
      case 'market':
        return this.createMarketAnalyst();
      case 'social':
        return this.createSocialAnalyst();
      case 'news':
        return this.createNewsAnalyst();
      case 'fundamentals':
        return this.createFundamentalsAnalyst();
      default:
        throw new Error(`Unknown analyst type: ${type}`);
    }
  }
}

/**
 * Factory function to create AgentFactory instance
 */
export function createAgentFactory(config: TradingAgentsConfig): AgentFactory {
  return new AgentFactory(config);
}
