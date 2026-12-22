/**
 * Risk assessment from real closing prices and real news. Without them it throws, so callers
 * report the factor as unavailable.
 */

import { requiredEnv } from '../config/required-env';
import { createLogger } from './enhanced-logger';

import {
  annualVolatility, archTest, bollingerSqueeze, fetchRecentCloses, macdDivergence, returnRisk, rsi, weightedVolatility
} from './recent-prices';

const logger = createLogger('system', 'RiskManagementEngine');

/**
 * Technical indicator risk assessment result
 */
export interface TechnicalIndicatorRisk {
  rsiExtremeZones: boolean;
  macdDivergence: boolean;
  bollingerSqueeze: boolean;
  overallRiskScore: number;
  riskFactors: string[];
  confidence: number;
}

/**
 * Quantitative risk model result
 */
export interface QuantitativeRisk {
  valueAtRisk: number;
  conditionalVaR: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdown: number;
  riskScore: number;
  confidence: number;
}

/**
 * Sector sentiment analysis result
 */
export interface SectorSentiment {
  sentiment: number; // -1 to 1 scale
  correlationRisk: number;
  newsImpact: number;
  confidence: number;
}

/**
 * Volatility analysis result
 */
export interface VolatilityAnalysis {
  historicalVolatility: number;
  /** Recent days weighted more (decay 0.94), a simple stand-in for a fitted GARCH model. */
  garchVolatility: number;
  volatilityClustering: boolean;
  archTestResult: ArchTestResult;
  volatilityRegime: 'low' | 'medium' | 'high';
  confidence: number;
}

/**
 * ARCH test result for heteroscedasticity
 */
export interface ArchTestResult {
  testStatistic: number;
  pValue: number;
  isSignificant: boolean;
  lagOrder: number;
}

/**
 * Price data interface for calculations
 */
interface PriceData {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Simplified Risk Management Engine
 */
export class RiskManagementEngine {
  private config: any;
  private cache: Map<string, { data: any; timestamp: number; ttl: number }>;
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  constructor(config: any) {
    this.config = config;
    this.cache = new Map();
  }

  /** About six months of closes. `config.loadCloses` replaces the price service, for tests. */
  private async getCloses(symbol: string): Promise<number[]> {
    const cached = this.getCachedData(`closes_${symbol}`);
    if (cached) return cached;
    const closes: number[] = await (this.config?.loadCloses ?? fetchRecentCloses)(symbol, 180);
    if (closes.length > 0) this.setCachedData(`closes_${symbol}`, closes);
    return closes;
  }

  /**
   * Assess technical indicator risk with RSI extreme zones, MACD divergence, and Bollinger Band analysis
   */
  async assessTechnicalIndicatorRisk(symbol: string): Promise<TechnicalIndicatorRisk> {
    const cacheKey = `tech_risk_${symbol}`;
    const cached = this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      logger.info('assessTechnicalIndicatorRisk', `Analyzing technical indicators for ${symbol}`);

      const closes = await this.getCloses(symbol);
      const rsiValue = rsi(closes);
      if (rsiValue === null) throw new Error(`Not enough price history for ${symbol}`);
      const rsiExtremeZones = rsiValue > 70 || rsiValue < 30;
      const divergence = macdDivergence(closes) ?? false;
      const squeeze = bollingerSqueeze(closes) ?? false;

      const riskFactors: string[] = [];
      let riskScore = 0.3; // Base risk

      if (rsiExtremeZones) {
        riskScore += 0.2;
        riskFactors.push(`RSI in extreme zone: ${rsiValue.toFixed(2)}`);
      }

      if (divergence) {
        riskScore += 0.25;
        riskFactors.push('MACD divergence detected');
      }

      if (squeeze) {
        riskScore += 0.15;
        riskFactors.push('Bollinger Band squeeze - potential breakout');
      }

      if (riskFactors.length === 0) {
        riskFactors.push('Technical indicators within normal ranges');
      }

      const result: TechnicalIndicatorRisk = {
        rsiExtremeZones,
        macdDivergence: divergence,
        bollingerSqueeze: squeeze,
        overallRiskScore: Math.min(1.0, riskScore),
        riskFactors,
        confidence: 0.8
      };

      this.setCachedData(cacheKey, result);
      
      logger.info('assessTechnicalIndicatorRisk', `Technical risk assessment completed for ${symbol}`, {
        riskScore: result.overallRiskScore,
        factorCount: result.riskFactors.length
      });

      return result;

    } catch (error) {
      logger.error('assessTechnicalIndicatorRisk', `Failed to assess technical risk for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Apply quantitative fundamental risk models with VaR and CVaR calculations
   */
  async applyQuantitativeFundamentalRiskModels(symbol: string): Promise<QuantitativeRisk> {
    const cacheKey = `quant_risk_${symbol}`;
    const cached = this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      logger.info('applyQuantitativeFundamentalRiskModels', `Calculating quantitative risk models for ${symbol}`);

      const risk = returnRisk(await this.getCloses(symbol));
      if (!risk) throw new Error(`Not enough price history for ${symbol}`);
      const { valueAtRisk: var95, conditionalVaR: cvar95, sharpeRatio, sortinoRatio, maxDrawdown } = risk;

      // Calculate overall risk score
      let riskScore = 0.3;
      if (var95 > 0.03) riskScore += 0.2;
      if (cvar95 > 0.05) riskScore += 0.2;
      if (sharpeRatio < 0.5) riskScore += 0.2;
      if (maxDrawdown > 0.2) riskScore += 0.1;

      const result: QuantitativeRisk = {
        valueAtRisk: var95,
        conditionalVaR: cvar95,
        sharpeRatio,
        sortinoRatio,
        maxDrawdown,
        riskScore: Math.min(1.0, riskScore),
        confidence: 0.85
      };

      this.setCachedData(cacheKey, result);
      
      logger.info('applyQuantitativeFundamentalRiskModels', `Quantitative risk analysis completed for ${symbol}`, {
        var95: var95.toFixed(4),
        cvar95: cvar95.toFixed(4),
        sharpeRatio: sharpeRatio.toFixed(2),
        riskScore: result.riskScore.toFixed(3)
      });

      return result;

    } catch (error) {
      logger.error('applyQuantitativeFundamentalRiskModels', `Failed to calculate quantitative risk for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get sector sentiment with real news sentiment integration
   */
  async getSectorSentiment(symbol: string): Promise<SectorSentiment> {
    const cacheKey = `sector_sentiment_${symbol}`;
    const cached = this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      logger.info('getSectorSentiment', `Analyzing sector sentiment for ${symbol}`);

      const sector = this.determineSector(symbol);
      
      // Analyze real news sentiment using the news aggregator service
      const newsAnalysis = await this.analyzeSectorNewsSentiment(sector, symbol);
      
      const correlationRisk = this.getSectorCorrelationRisk(sector);
      const sentiment = newsAnalysis.sentiment;
      const newsImpact = newsAnalysis.impact;

      const result: SectorSentiment = {
        sentiment,
        correlationRisk,
        newsImpact,
        confidence: 0.7
      };

      this.setCachedData(cacheKey, result);
      
      logger.info('getSectorSentiment', `Sector sentiment analysis completed for ${symbol}`, {
        sector,
        sentiment: sentiment.toFixed(3),
        correlationRisk: correlationRisk.toFixed(3)
      });

      return result;

    } catch (error) {
      logger.error('getSectorSentiment', `Failed to analyze sector sentiment for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get recent volatility for a symbol
   */
  async getRecentVolatility(symbol: string, period: number = 30): Promise<number> {
    const cacheKey = `recent_volatility_${symbol}_${period}`;
    const cached = this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      logger.info('getRecentVolatility', `Calculating recent volatility for ${symbol}`);

      const volatility = annualVolatility((await this.getCloses(symbol)).slice(-period - 1));
      if (volatility === null) throw new Error(`Not enough price history for ${symbol}`);

      this.setCachedData(cacheKey, volatility);
      
      logger.info('getRecentVolatility', `Recent volatility calculated for ${symbol}`, {
        volatility: volatility.toFixed(4),
        period
      });

      return volatility;

    } catch (error) {
      logger.error('getRecentVolatility', `Failed to calculate recent volatility for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Detect volatility clustering using ARCH test
   */
  async detectVolatilityClustering(symbol: string): Promise<boolean> {
    const cacheKey = `volatility_clustering_${symbol}`;
    const cached = this.getCachedData(cacheKey);
    if (cached !== null) return cached;

    try {
      logger.info('detectVolatilityClustering', `Detecting volatility clustering for ${symbol}`);

      const test = archTest(await this.getCloses(symbol));
      if (!test) throw new Error(`Not enough price history for ${symbol}`);
      const hasClustering = test.isSignificant;

      this.setCachedData(cacheKey, hasClustering);
      
      logger.info('detectVolatilityClustering', `Volatility clustering analysis completed for ${symbol}`, {
        hasClustering
      });

      return hasClustering;

    } catch (error) {
      logger.error('detectVolatilityClustering', `Failed to detect volatility clustering for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Comprehensive volatility analysis with GARCH modeling and regime classification
   */
  async analyzeVolatility(symbol: string): Promise<VolatilityAnalysis> {
    const cacheKey = `volatility_analysis_${symbol}`;
    const cached = this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      logger.info('analyzeVolatility', `Performing comprehensive volatility analysis for ${symbol}`);

      const historicalVolatility = await this.getRecentVolatility(symbol);
      const closes = await this.getCloses(symbol);
      const garchVolatility = weightedVolatility(closes);
      const archTestResult = archTest(closes);
      if (garchVolatility === null || !archTestResult) throw new Error(`Not enough price history for ${symbol}`);
      const volatilityClustering = await this.detectVolatilityClustering(symbol);

      // Classify volatility regime
      let volatilityRegime: 'low' | 'medium' | 'high' = 'medium';
      if (historicalVolatility < 0.15) volatilityRegime = 'low';
      else if (historicalVolatility > 0.25) volatilityRegime = 'high';

      const result: VolatilityAnalysis = {
        historicalVolatility,
        garchVolatility,
        volatilityClustering,
        archTestResult,
        volatilityRegime,
        confidence: 0.8
      };

      this.setCachedData(cacheKey, result);
      
      logger.info('analyzeVolatility', `Volatility analysis completed for ${symbol}`, {
        historicalVol: historicalVolatility.toFixed(4),
        garchVol: garchVolatility.toFixed(4),
        regime: volatilityRegime,
        clustering: volatilityClustering
      });

      return result;

    } catch (error) {
      logger.error('analyzeVolatility', `Failed to analyze volatility for ${symbol}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Determine sector from symbol
   */
  private determineSector(symbol: string): string {
    const sectorMap: Record<string, string> = {
      // Technology
      'AAPL': 'technology', 'MSFT': 'technology', 'GOOGL': 'technology', 'GOOG': 'technology',
      'AMZN': 'technology', 'META': 'technology', 'TSLA': 'technology', 'NVDA': 'technology',
      
      // Financial Services
      'JPM': 'financials', 'BAC': 'financials', 'WFC': 'financials', 'GS': 'financials',
      
      // Healthcare
      'JNJ': 'healthcare', 'PFE': 'healthcare', 'UNH': 'healthcare', 'ABBV': 'healthcare',
      
      // Energy
      'XOM': 'energy', 'CVX': 'energy', 'COP': 'energy', 'EOG': 'energy',
      
      // Consumer Discretionary
      'HD': 'consumer_discretionary', 'MCD': 'consumer_discretionary', 'NKE': 'consumer_discretionary',
      
      // Consumer Staples
      'PG': 'consumer_staples', 'KO': 'consumer_staples', 'WMT': 'consumer_staples',
      
      // Industrials
      'BA': 'industrials', 'CAT': 'industrials', 'GE': 'industrials', 'MMM': 'industrials',
      
      // Utilities
      'NEE': 'utilities', 'SO': 'utilities', 'DUK': 'utilities', 'AEP': 'utilities',
      
      // Real Estate
      'AMT': 'real_estate', 'PLD': 'real_estate', 'CCI': 'real_estate',
      
      // Materials
      'LIN': 'materials', 'APD': 'materials', 'ECL': 'materials',
      
      // Communication Services
      'DIS': 'communication', 'VZ': 'communication', 'T': 'communication'
    };

    return sectorMap[symbol] || 'general';
  }

  /**
   * Get sector correlation risk
   */
  private getSectorCorrelationRisk(sector: string): number {
    const correlationRiskMap: Record<string, number> = {
      'technology': 0.7,
      'financials': 0.8,
      'healthcare': 0.4,
      'energy': 0.9,
      'consumer_discretionary': 0.6,
      'consumer_staples': 0.3,
      'industrials': 0.7,
      'utilities': 0.5,
      'real_estate': 0.8,
      'materials': 0.8,
      'communication': 0.6,
      'general': 0.5
    };

    return correlationRiskMap[sector] || 0.5;
  }

  /**
   * Analyze sector news sentiment using the real news aggregator service
   */
  private async analyzeSectorNewsSentiment(sector: string, symbol: string): Promise<{ sentiment: number; impact: number }> {
    try {
      logger.info('analyzeSectorNewsSentiment', `Fetching real news sentiment for ${symbol} in ${sector} sector`);

      // Construct sector-specific search queries
      const sectorQueries = this.getSectorSearchQueries(sector, symbol);
      
      let totalSentiment = 0;
      let totalImpact = 0;
      let validResults = 0;

      // Fetch news from the aggregator service for each query
      for (const query of sectorQueries) {
        try {
          const newsData = await this.fetchNewsFromAggregator(query, 5); // Limit to 5 articles per query
          
          if (newsData && newsData.articles && newsData.articles.length > 0) {
            const sentimentAnalysis = this.analyzeNewsArticlesSentiment(newsData.articles);
            totalSentiment += sentimentAnalysis.sentiment;
            totalImpact += sentimentAnalysis.impact;
            validResults++;
          }
        } catch (error) {
          logger.warn('analyzeSectorNewsSentiment', `Failed to fetch news for query: ${query}`, { error });
        }
      }

      if (validResults === 0) {
        throw new Error(`No news available for ${symbol}`);
      }

      // Average the results
      const avgSentiment = totalSentiment / validResults;
      const avgImpact = totalImpact / validResults;

      return {
        sentiment: Math.max(-1, Math.min(1, avgSentiment)),
        impact: Math.max(0, Math.min(1, avgImpact))
      };

    } catch (error) {
      logger.error('analyzeSectorNewsSentiment', `Failed to analyze news sentiment for sector ${sector}`, { 
        error: error instanceof Error ? error.message : String(error),
        symbol,
        sector
      });
      
      throw error;
    }
  }

  /**
   * Generate sector-specific search queries
   */
  private getSectorSearchQueries(sector: string, symbol: string): string[] {
    const baseQueries = [`${symbol} stock`, `${symbol} earnings`];
    
    const sectorSpecificTerms: Record<string, string[]> = {
      'technology': ['tech stocks', 'software sector'],
      'financials': ['banking sector', 'financial services'],
      'healthcare': ['pharmaceutical', 'biotech sector'],
      'energy': ['oil prices', 'energy sector'],
      'consumer_discretionary': ['retail sector', 'consumer spending'],
      'consumer_staples': ['consumer goods', 'food sector'],
      'industrials': ['manufacturing', 'industrial sector'],
      'utilities': ['utilities sector', 'power companies'],
      'real_estate': ['real estate', 'REITs'],
      'materials': ['commodities', 'materials sector'],
      'communication': ['telecom', 'media sector']
    };

    const sectorTerms = sectorSpecificTerms[sector] || [];
    const sectorQueries = sectorTerms.slice(0, 1).map(term => `${term} news`);
    
    return [...baseQueries, ...sectorQueries];
  }

  /**
   * Fetch news from the aggregator service
   */
  private async fetchNewsFromAggregator(query: string, limit: number = 5): Promise<any> {
    try {
      // Determine the news aggregator URL based on environment
      const newsAggregatorUrl = requiredEnv('NEWS_AGGREGATOR_URL');
      
      const url = `${newsAggregatorUrl}/api/news/aggregate?q=${encodeURIComponent(query)}&count=${limit}`;
      
      logger.debug('fetchNewsFromAggregator', `Fetching news from: ${url}`);
      
      // Create AbortController for timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout
      
      try {
        // Simple fetch implementation (Node.js 18+ has built-in fetch)
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'TradingAgents-RiskManagement/1.0',
            'Accept': 'application/json'
          },
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(`News aggregator responded with status: ${response.status} ${response.statusText}`);
        }

        const data = await response.json() as any;
        
        logger.debug('fetchNewsFromAggregator', `Received response for query: ${query}`, {
          status: data.status,
          hasResults: !!data.results,
          resultKeys: data.results ? Object.keys(data.results) : []
        });
        
        // The aggregator returns results in a specific format
        if (data.status === 'success' && data.results) {
          const articles = this.normalizeNewsArticles(data.results);
          logger.info('fetchNewsFromAggregator', `Successfully fetched ${articles.length} articles for query: ${query}`);
          
          return {
            articles: articles
          };
        }

        // Handle different response formats
        if (data.articles && Array.isArray(data.articles)) {
          logger.info('fetchNewsFromAggregator', `Found articles in direct format for query: ${query}`);
          return {
            articles: data.articles
          };
        }

        // Handle legacy format
        if (data.data && data.data.articles && Array.isArray(data.data.articles)) {
          logger.info('fetchNewsFromAggregator', `Found articles in legacy format for query: ${query}`);
          return {
            articles: data.data.articles
          };
        }

        logger.warn('fetchNewsFromAggregator', `No articles found in response for query: ${query}`, { 
          responseKeys: Object.keys(data) 
        });
        
        // Try fallback to legacy endpoint
        return await this.fetchNewsFromLegacyEndpoint(newsAggregatorUrl, query, limit);
        
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        logger.warn('fetchNewsFromAggregator', `Request timeout for query: ${query}`);
      } else {
        logger.warn('fetchNewsFromAggregator', `Failed to fetch news for query: ${query}`, { 
          error: error instanceof Error ? error.message : String(error) 
        });
      }
      return null;
    }
  }

  /**
   * Fallback to legacy news endpoint
   */
  private async fetchNewsFromLegacyEndpoint(baseUrl: string, query: string, limit: number): Promise<any> {
    try {
      const url = `${baseUrl}/api/news?q=${encodeURIComponent(query)}&pageSize=${limit}`;
      
      logger.debug('fetchNewsFromLegacyEndpoint', `Trying legacy endpoint: ${url}`);
      
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'TradingAgents-RiskManagement/1.0'
        }
      });

      if (!response.ok) {
        throw new Error(`Legacy endpoint responded with status: ${response.status}`);
      }

      const data = await response.json() as any;
      
      if (data.status === 'success' && data.data && data.data.articles) {
        logger.info('fetchNewsFromLegacyEndpoint', `Successfully fetched ${data.data.articles.length} articles from legacy endpoint`);
        return {
          articles: data.data.articles
        };
      }

      return null;
    } catch (error) {
      logger.warn('fetchNewsFromLegacyEndpoint', `Legacy endpoint also failed for query: ${query}`, { 
        error: error instanceof Error ? error.message : String(error) 
      });
      return null;
    }
  }

  /**
   * Normalize news articles from different providers
   */
  private normalizeNewsArticles(results: any): any[] {
    const articles: any[] = [];
    
    // The aggregator returns results grouped by provider
    for (const [provider, providerData] of Object.entries(results)) {
      if (providerData && typeof providerData === 'object' && (providerData as any).articles) {
        const providerArticles = (providerData as any).articles;
        if (Array.isArray(providerArticles)) {
          articles.push(...providerArticles.map((article: any) => ({
            title: article.title || '',
            description: article.description || article.summary || '',
            publishedAt: article.publishedAt || article.published_at || article.date,
            source: article.source?.name || article.source || provider,
            url: article.url || article.link,
            provider: provider
          })));
        }
      }
    }
    
    return articles;
  }

  /**
   * Analyze sentiment of news articles
   */
  private analyzeNewsArticlesSentiment(articles: any[]): { sentiment: number; impact: number } {
    if (!articles || articles.length === 0) {
      return { sentiment: 0, impact: 0 };
    }

    let totalSentiment = 0;
    let totalImpact = 0;
    let validArticles = 0;

    for (const article of articles) {
      const text = `${article.title || ''} ${article.description || ''}`.toLowerCase();
      
      if (text.length < 10) continue; // Skip articles with insufficient text
      
      // Simple sentiment analysis based on keywords
      const sentiment = this.calculateTextSentiment(text);
      const impact = this.calculateNewsImpact(article);
      
      totalSentiment += sentiment;
      totalImpact += impact;
      validArticles++;
    }

    if (validArticles === 0) {
      return { sentiment: 0, impact: 0 };
    }

    return {
      sentiment: totalSentiment / validArticles,
      impact: totalImpact / validArticles
    };
  }

  /**
   * Calculate sentiment from text using keyword analysis
   */
  private calculateTextSentiment(text: string): number {
    const positiveWords = [
      'growth', 'profit', 'gain', 'rise', 'increase', 'up', 'bullish', 'positive', 
      'strong', 'beat', 'exceed', 'outperform', 'success', 'boost', 'surge',
      'rally', 'advance', 'improve', 'upgrade', 'buy', 'recommend'
    ];
    
    const negativeWords = [
      'loss', 'decline', 'fall', 'drop', 'decrease', 'down', 'bearish', 'negative',
      'weak', 'miss', 'underperform', 'fail', 'concern', 'risk', 'warning', 'cut',
      'sell', 'downgrade', 'crash', 'plunge', 'slump', 'worry', 'fear'
    ];

    let positiveScore = 0;
    let negativeScore = 0;

    // Count positive words
    for (const word of positiveWords) {
      const matches = (text.match(new RegExp(word, 'g')) || []).length;
      positiveScore += matches;
    }

    // Count negative words
    for (const word of negativeWords) {
      const matches = (text.match(new RegExp(word, 'g')) || []).length;
      negativeScore += matches;
    }

    // Calculate sentiment score (-1 to 1)
    const totalWords = positiveScore + negativeScore;
    if (totalWords === 0) return 0;

    const sentiment = (positiveScore - negativeScore) / totalWords;
    return Math.max(-1, Math.min(1, sentiment));
  }

  /**
   * Calculate news impact based on article characteristics
   */
  private calculateNewsImpact(article: any): number {
    let impact = 0.5; // Base impact

    // Recent news has higher impact
    if (article.publishedAt) {
      const publishedDate = new Date(article.publishedAt);
      const hoursAgo = (Date.now() - publishedDate.getTime()) / (1000 * 60 * 60);
      
      if (hoursAgo < 24) impact += 0.3;
      else if (hoursAgo < 72) impact += 0.2;
      else if (hoursAgo < 168) impact += 0.1; // 1 week
    }

    // Source credibility (simplified)
    const highCredibilitySources = [
      'reuters', 'bloomberg', 'wsj', 'financial times', 'cnbc', 'marketwatch',
      'yahoo finance', 'seeking alpha', 'barrons', 'forbes'
    ];
    
    const sourceName = (article.source || '').toLowerCase();
    if (highCredibilitySources.some(source => sourceName.includes(source))) {
      impact += 0.2;
    }

    // Title keywords that indicate high impact
    const highImpactKeywords = [
      'breaking', 'urgent', 'alert', 'earnings', 'acquisition', 'merger',
      'fda approval', 'lawsuit', 'investigation', 'ceo', 'bankruptcy'
    ];
    
    const title = (article.title || '').toLowerCase();
    if (highImpactKeywords.some(keyword => title.includes(keyword))) {
      impact += 0.2;
    }

    return Math.max(0, Math.min(1, impact));
  }

  /**
   * Cache management methods
   */
  private getCachedData(key: string): any | null {
    const entry = this.cache.get(key);
    if (entry && Date.now() - entry.timestamp < entry.ttl) {
      return entry.data;
    }
    return null;
  }

  private setCachedData(key: string, data: any, ttl: number = this.CACHE_TTL): void {
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
      ttl
    });
  }
}