import axios from 'axios';
import { TradingAgentsConfig } from '@/types/config';
import { NewsItem, InsiderSentiment, InsiderTransaction } from '@/types/dataflows';
import { createLogger } from '../utils/enhanced-logger.js';
import { TradingAgentError, ErrorType, ErrorSeverity, createErrorContext } from '../utils/error-handler';
import { 
  withDataflowResilience, 
  FINNHUB_API_CONFIG, 
  DataflowMetricsCollector 
} from '../utils/resilient-dataflow.js';

/**
 * Finnhub API wrapper for financial data
 * Enhanced with resilient patterns for robust external API integration
 */
export class FinnhubAPI {
  private config: TradingAgentsConfig;
  private apiKey: string;
  private logger = createLogger('dataflow', 'finnhub-api');
  private metrics = new DataflowMetricsCollector();

  constructor(config: TradingAgentsConfig) {
    this.config = config;
    this.apiKey = config.finnhubApiKey || '';
    
    this.logger.info('constructor', 'Initializing Finnhub API', {
      hasApiKey: !!this.apiKey
    });
  }

  /**
   * Get news for a ticker with resilient patterns and comprehensive fallbacks
   */
  async getNews(ticker: string, currDate: string, lookBackDays: number): Promise<string> {
    if (!this.apiKey) {
      this.logger.warn('api-key-missing', 'Finnhub API key not configured, attempting fallback providers', { ticker });
      return this.getFinnhubFallbackNews(ticker, currDate, lookBackDays);
    }

    return withDataflowResilience(
      `finnhub-news-${ticker}`,
      async () => {
        this.logger.info('get-news', `Fetching news for ${ticker} from Finnhub`, {
          ticker,
          currDate,
          lookBackDays
        });

        const startDate = new Date(currDate);
        const before = new Date(startDate);
        before.setDate(before.getDate() - lookBackDays);

        const startTimestamp = Math.floor(before.getTime() / 1000);
        const endTimestamp = Math.floor(startDate.getTime() / 1000);

        const url = `https://finnhub.io/api/v1/company-news?symbol=${ticker}&from=${before.toISOString().split('T')[0]}&to=${currDate}&token=${this.apiKey}`;

        const response = await axios.get(url);
        const newsData = response.data as NewsItem[];

        if (!newsData || newsData.length === 0) {
          this.logger.warn('no-news-found', `No news found for ${ticker}, attempting fallback providers`, {
            ticker,
            dateRange: { from: before.toISOString().split('T')[0], to: currDate }
          });
          // Finnhub did answer, so "nothing published" is a result here, not missing data.
          return this.getFinnhubFallbackNews(ticker, currDate, lookBackDays)
            .catch(() => `## ${ticker} News:\n\nNo news found for ${ticker} in the last ${lookBackDays} days.`);
        }

        this.logger.info('news-fetched', `News fetched successfully for ${ticker}`, {
          ticker,
          newsCount: newsData.length,
          dateRange: { from: before.toISOString().split('T')[0], to: currDate }
        });

        let combinedResult = '';
        for (const entry of newsData) {
          const currentNews = `### ${entry.headline} (${new Date(entry.date).toISOString().split('T')[0]})\n${entry.summary}`;
          combinedResult += currentNews + '\n\n';
        }

        return `## ${ticker} News, from ${before.toISOString().split('T')[0]} to ${currDate}:\n` + combinedResult;
      },
      FINNHUB_API_CONFIG
    ).catch((error) => {
      this.logger.error('news-fetch-failed', `Finnhub API failed for ${ticker}, attempting fallback providers`, {
        ticker,
        currDate,
        lookBackDays,
        error: error.message
      });
      return this.getFinnhubFallbackNews(ticker, currDate, lookBackDays);
    });
  }

  /**
   * Get insider sentiment for a ticker with resilient patterns
   */
  async getInsiderSentiment(ticker: string, currDate: string, lookBackDays: number): Promise<string> {
    if (!this.apiKey) {
      return 'Finnhub API key not configured';
    }

    try {
      const url = `https://finnhub.io/api/v1/stock/insider-sentiment?symbol=${ticker}&token=${this.apiKey}`;
      const response = await axios.get(url);
      const data = response.data.data as InsiderSentiment[];

      if (!data || data.length === 0) {
        return '';
      }

      let resultStr = '';
      const seenEntries = new Set();

      for (const entry of data) {
        const key = `${entry.year}-${entry.month}`;
        if (!seenEntries.has(key)) {
          resultStr += `### ${entry.year}-${entry.month}:\nChange: ${entry.change}\nMonthly Share Purchase Ratio: ${entry.mspr}\n\n`;
          seenEntries.add(key);
        }
      }

      const dateObj = new Date(currDate);
      const before = new Date(dateObj);
      before.setDate(before.getDate() - lookBackDays);

      return `## ${ticker} Insider Sentiment Data for ${before.toISOString().split('T')[0]} to ${currDate}:\n` +
        resultStr +
        'The change field refers to the net buying/selling from all insiders\' transactions. The mspr field refers to monthly share purchase ratio.';
    } catch (error) {
      this.logger.error('insider-sentiment-error', `Error fetching insider sentiment for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error),
        apiKey: this.apiKey ? 'present' : 'missing'
      });
      return `Error fetching insider sentiment for ${ticker}: ${error}`;
    }
  }

  /**
   * Get insider transactions
   */
  async getInsiderTransactions(ticker: string, currDate: string, lookBackDays: number): Promise<string> {
    if (!this.apiKey) {
      return 'Finnhub API key not configured';
    }

    try {
      const url = `https://finnhub.io/api/v1/stock/insider-transactions?symbol=${ticker}&token=${this.apiKey}`;
      const response = await axios.get(url);
      const data = response.data.data as InsiderTransaction[];

      if (!data || data.length === 0) {
        return '';
      }

      let resultStr = '';
      const seenEntries = new Set();

      for (const entry of data) {
        const key = `${entry.filingDate}-${entry.name}-${entry.change}`;
        if (!seenEntries.has(key)) {
          resultStr += `### Filing Date: ${entry.filingDate}, ${entry.name}:\nChange: ${entry.change}\nShares: ${entry.share}\nTransaction Price: ${entry.transactionPrice}\nTransaction Code: ${entry.transactionCode}\n\n`;
          seenEntries.add(key);
        }
      }

      const dateObj = new Date(currDate);
      const before = new Date(dateObj);
      before.setDate(before.getDate() - lookBackDays);

      return `## ${ticker} insider transactions from ${before.toISOString().split('T')[0]} to ${currDate}:\n` +
        resultStr +
        'The change field reflects the variation in share count—here a negative number indicates a reduction in holdings—while share specifies the total number of shares involved. The transactionPrice denotes the per-share price at which the trade was executed, and transactionDate marks when the transaction occurred. The name field identifies the insider making the trade, and transactionCode (e.g., S for sale) clarifies the nature of the transaction. FilingDate records when the transaction was officially reported, and the unique id links to the specific SEC filing, as indicated by the source. Additionally, the symbol ties the transaction to a particular company, isDerivative flags whether the trade involves derivative securities, and currency notes the currency context of the transaction.';
    } catch (error) {
      this.logger.error('insider-transactions-error', `Error fetching insider transactions for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error),
        apiKey: this.apiKey ? 'present' : 'missing'
      });
      return `Error fetching insider transactions for ${ticker}: ${error}`;
    }
  }

  /**
   * Comprehensive Finnhub fallback news providers
   * 
   * Provides alternative financial news sources when Finnhub is unavailable:
   * - Alternative financial news APIs
   * - SEC filings and earnings data
   * - Financial press releases
   * - Analyst reports and insights
   */
  private async getFinnhubFallbackNews(ticker: string, currDate: string, lookBackDays: number): Promise<string> {
    this.logger.warn('finnhub-fallback-triggered', `Attempting financial news fallback for ${ticker}`, {
      ticker,
      currDate,
      lookBackDays,
      reason: 'Finnhub API unavailable or returned no results'
    });

    try {
      // Try Alpha Vantage news as primary fallback
      const alphaVantageResult = await this.getAlphaVantageNews(ticker, currDate, lookBackDays);
      if (alphaVantageResult && alphaVantageResult.length > 100) {
        this.logger.info('fallback-alphavantage-success', `Alpha Vantage news fallback successful for ${ticker}`, {
          ticker,
          contentLength: alphaVantageResult.length
        });
        return alphaVantageResult;
      }

      // Try MarketWatch news as secondary fallback
      const marketWatchResult = await this.getMarketWatchNews(ticker, currDate, lookBackDays);
      if (marketWatchResult && marketWatchResult.length > 100) {
        this.logger.info('fallback-marketwatch-success', `MarketWatch news fallback successful for ${ticker}`, {
          ticker,
          contentLength: marketWatchResult.length
        });
        return marketWatchResult;
      }

      // Try SEC filings as tertiary fallback
      const secResult = await this.getSECFilings(ticker, currDate, lookBackDays);
      if (secResult && secResult.length > 100) {
        this.logger.info('fallback-sec-success', `SEC filings fallback successful for ${ticker}`, {
          ticker,
          contentLength: secResult.length
        });
        return secResult;
      }

    } catch (error) {
      this.logger.error('financial-fallback-providers-failed', `All financial news providers failed for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    // Say the news is missing; never stand in for it
    this.logger.warn('all-financial-fallbacks-exhausted', `All financial news fallbacks exhausted for ${ticker}`, {
      ticker,
      currDate,
      lookBackDays
    });

    throw new TradingAgentError(
      `News data unavailable for ${ticker}: every financial news source failed or had nothing`,
      ErrorType.MISSING_DATA,
      ErrorSeverity.MEDIUM,
      createErrorContext('FinnhubDataflow', 'getFinnhubFallbackNews', { metadata: { ticker, currDate, lookBackDays } })
    );
  }

  /**
   * Alpha Vantage news fallback provider
   */
  private async getAlphaVantageNews(ticker: string, currDate: string, lookBackDays: number): Promise<string | null> {
    try {
      this.logger.info('alphavantage-news-fallback', `Attempting Alpha Vantage news for ${ticker}`);

      const alphaVantageKey = process.env.ALPHA_VANTAGE_API_KEY;
      if (!alphaVantageKey) {
        this.logger.warn('alphavantage-key-missing', 'Alpha Vantage API key not configured');
        return null;
      }

      const url = `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=${ticker}&apikey=${alphaVantageKey}`;
      
      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          'User-Agent': 'TradingAgents/1.0 (Financial News)'
        }
      });

      if (response.data && response.data.feed && response.data.feed.length > 0) {
        const articles = response.data.feed.slice(0, 10); // Limit to 10 articles
        return this.formatFinancialNews(articles, ticker, currDate, lookBackDays, 'Alpha Vantage');
      }

      return null;
    } catch (error) {
      this.logger.warn('alphavantage-fallback-failed', `Alpha Vantage fallback failed for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  }

  /**
   * MarketWatch news fallback provider
   */
  private async getMarketWatchNews(ticker: string, currDate: string, lookBackDays: number): Promise<string | null> {
    try {
      this.logger.info('marketwatch-fallback', `Attempting MarketWatch news for ${ticker}`);

      // MarketWatch RSS feed for specific ticker
      const marketWatchUrl = `https://feeds.marketwatch.com/marketwatch/stockstowatch/`;
      
      const response = await axios.get(marketWatchUrl, {
        timeout: 10000,
        headers: {
          'User-Agent': 'TradingAgents/1.0 (Financial News)'
        }
      });

      if (response.data && response.data.length > 0) {
        // Parse RSS feed and filter for ticker mentions
        const articles = this.parseFinancialRSS(response.data, ticker, 'MarketWatch');
        if (articles.length > 0) {
          return this.formatFinancialNews(articles, ticker, currDate, lookBackDays, 'MarketWatch');
        }
      }

      return null;
    } catch (error) {
      this.logger.warn('marketwatch-fallback-failed', `MarketWatch fallback failed for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  }

  /**
   * SEC filings fallback provider
   */
  private async getSECFilings(ticker: string, currDate: string, lookBackDays: number): Promise<string | null> {
    try {
      this.logger.info('sec-filings-fallback', `Attempting SEC filings for ${ticker}`);

      // SEC EDGAR RSS feed for specific company
      const secUrl = `https://sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${ticker}&type=8-K&dateb=${currDate}&output=atom`;
      
      const response = await axios.get(secUrl, {
        timeout: 15000,
        headers: {
          'User-Agent': 'TradingAgents/1.0 (SEC Filings; contact@tradingagents.com)'
        }
      });

      if (response.data && response.data.length > 0) {
        const filings = this.parseSECFilings(response.data, ticker);
        if (filings.length > 0) {
          return this.formatSECFilings(filings, ticker, currDate, lookBackDays);
        }
      }

      return null;
    } catch (error) {
      this.logger.warn('sec-fallback-failed', `SEC filings fallback failed for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  }

  // Helper methods for financial news formatting
  private formatFinancialNews(articles: any[], ticker: string, currDate: string, lookBackDays: number, provider: string): string {
    const startDate = new Date(currDate);
    const before = new Date(startDate);
    before.setDate(before.getDate() - lookBackDays);

    let newsStr = '';
    for (const article of articles) {
      const publishedDate = article.time_published || article.publishedAt;
      const formattedDate = publishedDate ? new Date(publishedDate).toLocaleDateString() : 'date unknown';
      
      newsStr += `### ${article.title || article.headline || 'Financial Update'} (${provider}, ${formattedDate})\n\n`;
      
      if (article.summary || article.description) {
        newsStr += `${article.summary || article.description}\n\n`;
      }
      
      if (article.url) {
        newsStr += `[Read full article](${article.url})\n\n`;
      }
    }

    return `## ${ticker} Financial News (${provider})\n\n**Source**: ${provider} Fallback Service\n**Date Range**: ${before.toISOString().split('T')[0]} to ${currDate}\n**Articles Retrieved**: ${articles.length}\n\n${newsStr}`;
  }

  private parseFinancialRSS(xmlContent: string, ticker: string, source: string): any[] {
    // Simplified RSS parsing for financial news
    const articles: any[] = [];
    
    try {
      const itemMatches = xmlContent.match(/<item[^>]*>[\s\S]*?<\/item>/gi);
      
      if (itemMatches) {
        for (const item of itemMatches) {
          if (item && (item.toLowerCase().includes(ticker.toLowerCase()) || 
                       item.toLowerCase().includes(ticker.toLowerCase().replace(/[^a-z]/g, '')))) {
            const titleMatch = item.match(/<title[^>]*><!\[CDATA\[(.*?)\]\]><\/title>|<title[^>]*>(.*?)<\/title>/i);
            const descMatch = item.match(/<description[^>]*><!\[CDATA\[(.*?)\]\]><\/description>|<description[^>]*>(.*?)<\/description>/i);
            const linkMatch = item.match(/<link[^>]*><!\[CDATA\[(.*?)\]\]><\/link>|<link[^>]*>(.*?)<\/link>/i);
            const pubMatch = item.match(/<pubDate[^>]*>(.*?)<\/pubDate>/i);

            if (titleMatch) {
              articles.push({
                title: titleMatch[1] || titleMatch[2] || 'Financial News',
                description: descMatch ? (descMatch[1] || descMatch[2] || '') : '',
                url: linkMatch ? (linkMatch[1] || linkMatch[2] || '') : '',
                publishedAt: pubMatch ? pubMatch[1] : undefined,
                source: source
              });
            }
          }
        }
      }
    } catch (error) {
      this.logger.warn('financial-rss-parse-failed', `Financial RSS parsing failed for ${source}`, {
        source,
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    return articles.slice(0, 5); // Limit to 5 articles
  }

  private parseSECFilings(xmlContent: string, ticker: string): any[] {
    // Simplified SEC filings parsing
    const filings: any[] = [];
    
    try {
      // Basic parsing for SEC EDGAR feed
      const entryMatches = xmlContent.match(/<entry[^>]*>[\s\S]*?<\/entry>/gi);
      
      if (entryMatches) {
        for (const entry of entryMatches.slice(0, 3)) { // Limit to 3 filings
          if (entry) {
            const titleMatch = entry.match(/<title[^>]*>(.*?)<\/title>/i);
            const linkMatch = entry.match(/<link[^>]*href="([^"]*)"[^>]*>/i);
            const updatedMatch = entry.match(/<updated[^>]*>(.*?)<\/updated>/i);

            if (titleMatch) {
              filings.push({
                title: titleMatch[1] || 'SEC Filing',
                url: linkMatch ? linkMatch[1] : '',
                updated: updatedMatch ? updatedMatch[1] : undefined
              });
            }
          }
        }
      }
    } catch (error) {
      this.logger.warn('sec-parse-failed', `SEC filings parsing failed for ${ticker}`, {
        ticker,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    return filings;
  }

  private formatSECFilings(filings: any[], ticker: string, currDate: string, lookBackDays: number): string {
    const startDate = new Date(currDate);
    const before = new Date(startDate);
    before.setDate(before.getDate() - lookBackDays);

    let filingsStr = '';
    for (const filing of filings) {
      const filingDate = filing.updated ? new Date(filing.updated).toLocaleDateString() : 'date unknown';
      filingsStr += `### ${filing.title} (${filingDate})\n\n`;
      
      if (filing.url) {
        filingsStr += `[View SEC Filing](${filing.url})\n\n`;
      }
    }

    return `## ${ticker} SEC Filings\n\n**Source**: SEC EDGAR Database\n**Date Range**: ${before.toISOString().split('T')[0]} to ${currDate}\n**Filings Retrieved**: ${filings.length}\n\n${filingsStr}\n\n*Note: SEC filings provide official company disclosures and material events.*`;
  }
}