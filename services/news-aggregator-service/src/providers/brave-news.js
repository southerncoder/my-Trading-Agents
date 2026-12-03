import { braveDate } from '../utils/relative-age.js';
import axios from 'axios';
import winston from 'winston';

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'brave-news-provider' },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

class BraveNewsProvider {
  constructor() {
    this.apiKey = process.env.BRAVE_NEWS_API_KEY;
    this.baseUrl = 'https://api.search.brave.com/res/v1/news/search';
    this.http = axios;
    // Free plan: 1 request per second and 2000 a month. Brave's one-second window runs from the END of the previous
    // response (its headers say "remaining: 0, reset: 1" after every request), so the gap is counted from there.
    this.minGapMs = 1100;
    this.nextAllowedAt = 0;
    this.queue = Promise.resolve();
    this.quota = null;
    this.quotaExhaustedUntil = 0;

    if (!this.apiKey) {
      logger.warn('Brave News API key not configured - provider will be unavailable');
    }
  }

  /**
   * Check if the provider is configured and ready
   */
  isConfigured() {
    return !!this.apiKey;
  }

  /**
   * Run `task` alone: callers queue, and each waits until the previous request has finished AND the window Brave
   * reported has passed. Measuring from when a request started (the old way) let a slow response leave the next
   * request inside the window.
   */
  schedule(task) {
    const turn = this.queue.then(async () => {
      const wait = this.nextAllowedAt - Date.now();
      if (wait > 0) {
        logger.debug('Waiting for the Brave News rate-limit window', { waitMs: wait });
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      try {
        return await task();
      } finally {
        this.nextAllowedAt = Math.max(this.nextAllowedAt, Date.now() + this.minGapMs);
      }
    });
    this.queue = turn.catch(() => {});
    return turn;
  }

  /** Read Brave's rate-limit headers ("1, 2000" = per second, per month) after any response. */
  noteRateLimit(headers = {}) {
    const nums = (name) => String(headers[name] ?? '').split(',').map((s) => Number(s.trim()));
    const [remainingSec, remainingMonth] = nums('x-ratelimit-remaining');
    const [resetSec, resetMonth] = nums('x-ratelimit-reset');
    const [, limitMonth] = nums('x-ratelimit-limit');
    if (Number.isFinite(remainingSec) && remainingSec <= 0 && Number.isFinite(resetSec)) {
      this.nextAllowedAt = Math.max(this.nextAllowedAt, Date.now() + Math.ceil(resetSec * 1000) + 50);
    }
    if (Number.isFinite(remainingMonth)) {
      this.quota = { remaining: remainingMonth, limit: Number.isFinite(limitMonth) ? limitMonth : this.quota?.limit ?? null, at: new Date().toISOString() };
      if (remainingMonth <= 0) {
        // Look again at the reset, but no later than six hours from now.
        this.quotaExhaustedUntil = Date.now() + Math.min(Number.isFinite(resetMonth) ? resetMonth * 1000 : 6 * 3600_000, 6 * 3600_000);
      } else if (this.quota.limit && remainingMonth <= this.quota.limit * 0.1) {
        logger.warn('Brave News monthly quota is nearly used up', this.quota);
      }
    }
  }

  /** Monthly quota as last reported by Brave, or null before the first answer. */
  getQuota() {
    return this.quota;
  }

  quotaError() {
    return Object.assign(new Error('Brave News API monthly quota exhausted'), { hard: true });
  }

  /** One HTTP call, alone in the queue; a per-second 429 is retried once after the window, a spent quota never. */
  async request(config) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.schedule(async () => {
          if (Date.now() < this.quotaExhaustedUntil) throw this.quotaError();
          try {
            const response = await this.http.get(this.baseUrl, config);
            this.noteRateLimit(response.headers);
            return response;
          } catch (error) {
            if (error.response) this.noteRateLimit(error.response.headers);
            if (error.response?.status === 429 && Date.now() < this.quotaExhaustedUntil) throw this.quotaError();
            throw error;
          }
        });
      } catch (error) {
        if (error.response?.status === 429 && attempt === 1) continue;
        throw error;
      }
    }
  }

  /**
   * Search for news articles
   */
  async searchNews(params = {}) {
    if (!this.isConfigured()) {
      throw new Error('Brave News API key not configured');
    }

    try {
      const {
        query,
        count = 10,
        offset = 0,
        freshness = 'pd', // pd=24h, pw=7d, pm=31d, py=365d
        country = 'US',
        language = 'en'
      } = params;

      if (!query) {
        throw new Error('Query parameter is required');
      }

      const requestParams = {
        q: query,
        count: Math.min(count, 50), // Brave API max is 50
        offset: Math.min(offset, 9), // Brave API max offset is 9
        country,
        search_lang: language,
        safesearch: 'moderate',
        spellcheck: true
      };

      // Map freshness parameter to Brave API format
      if (freshness) {
        switch (freshness.toLowerCase()) {
          case 'day':
            requestParams.freshness = 'pd';
            break;
          case 'week':
            requestParams.freshness = 'pw';
            break;
          case 'month':
            requestParams.freshness = 'pm';
            break;
          default:
            requestParams.freshness = freshness;
        }
      }

      logger.info('Searching Brave News', { query, count, offset, country, language });

      const response = await this.request({
        headers: {
          'X-Subscription-Token': this.apiKey,
          'Accept': 'application/json',
          'Accept-Encoding': 'gzip',
          'User-Agent': 'TradingAgents-NewsAggregator/1.0'
        },
        params: requestParams,
        timeout: 10000 // 10 second timeout
      });

      if (response.status !== 200) {
        throw new Error(`Brave News API returned status ${response.status}`);
      }

      const data = response.data;

      // Transform Brave News response to standardized format
      const articles = (data.results || []).map(article => ({
        title: article.title,
        description: article.description,
        content: article.description, // Brave doesn't provide full content
        url: article.url,
        urlToImage: article.thumbnail?.src,
        publishedAt: braveDate(article),
        source: {
          id: null,
          name: article.meta_url?.hostname || article.source || 'Brave News'
        },
        author: article.source || null,
        category: null, // Brave doesn't provide categories
        age: article.age,
        breaking: article.breaking,
        is_live: article.is_live,
        extra_snippets: article.extra_snippets
      }));

      const result = {
        status: 'ok',
        totalResults: articles.length, // Brave doesn't provide total count
        articles,
        provider: 'brave-news',
        query,
        searchMetadata: {
          freshness: requestParams.freshness,
          country,
          language,
          offset,
          count: requestParams.count
        }
      };

      logger.info('Brave News search completed', {
        query,
        articlesFound: articles.length
      });

      return result;

    } catch (error) {
      if (error.hard) {
        logger.warn('Brave News search skipped', { query: params.query, reason: error.message });
        throw error;
      }
      logger.error('Brave News search failed', {
        query: params.query,
        error: error.message,
        status: error.response?.status,
        data: error.response?.data
      });

      if (error.response?.status === 401) {
        throw Object.assign(new Error('Brave News API authentication failed - check API key'), { hard: true });
      } else if (error.response?.status === 429) {
        throw Object.assign(new Error('Brave News API rate limit exceeded'), { rateLimited: true });
      } else if (error.response?.status === 403) {
        throw Object.assign(new Error('Brave News API access forbidden - check subscription'), { hard: true });
      }

      throw new Error(`Brave News API error: ${error.message}`);
    }
  }

  /**
   * Search for trending news topics
   * Note: Brave API doesn't have a direct trending topics endpoint,
   * so we'll simulate this by searching for popular current news
   */
  async getTrendingTopics(params = {}) {
    if (!this.isConfigured()) {
      throw new Error('Brave News API key not configured');
    }

    await this.enforceRateLimit();

    try {
      const { count = 10 } = params;

      // Brave doesn't have a trending topics endpoint, so we'll search for recent news
      // and extract the most common topics/themes
      const searchResult = await this.searchNews({
        query: 'news OR breaking OR latest',
        count: Math.min(count * 3, 50), // Get more results to find trends
        freshness: 'pd', // Last 24 hours
        country: 'US'
      });

      // Extract trending topics from article titles and descriptions
      const topicCounts = {};
      const articles = searchResult.articles || [];

      articles.forEach(article => {
        const text = `${article.title} ${article.description || ''}`.toLowerCase();

        // Simple keyword extraction (could be enhanced with NLP)
        const keywords = text.match(/\b(breaking|market|economy|politics|technology|health|world|business|finance|sports)\b/g) || [];

        keywords.forEach(keyword => {
          topicCounts[keyword] = (topicCounts[keyword] || 0) + 1;
        });
      });

      // Convert to trending topics format
      const topics = Object.entries(topicCounts)
        .sort(([,a], [,b]) => b - a)
        .slice(0, count)
        .map(([name, count]) => ({
          name: name.charAt(0).toUpperCase() + name.slice(1),
          query: name,
          isBreakingNews: name === 'breaking',
          articleCount: count
        }));

      const result = {
        status: 'ok',
        topics,
        provider: 'brave-news',
        searchMetadata: {
          totalTopics: topics.length,
          basedOnArticles: articles.length
        }
      };

      logger.info('Brave News trending topics simulated', {
        topicsFound: topics.length,
        basedOnArticles: articles.length
      });

      return result;

    } catch (error) {
      logger.error('Brave News trending topics failed', {
        error: error.message,
        status: error.response?.status
      });

      throw new Error(`Brave News trending topics error: ${error.message}`);
    }
  }

  /**
   * Get news by category
   */
  async getNewsByCategory(category, params = {}) {
    if (!this.isConfigured()) {
      throw new Error('Brave News API key not configured');
    }

    const { count = 10, offset = 0 } = params;

    // Map common categories to search terms
    const categoryMap = {
      'business': 'business OR finance OR economy OR market',
      'technology': 'technology OR tech OR AI OR software OR hardware',
      'sports': 'sports OR football OR basketball OR soccer OR tennis',
      'health': 'health OR medical OR medicine OR disease OR pandemic',
      'politics': 'politics OR government OR election OR policy',
      'entertainment': 'entertainment OR celebrity OR movie OR music OR TV',
      'science': 'science OR research OR discovery OR innovation',
      'world': 'world OR international OR global OR foreign'
    };

    const searchQuery = categoryMap[category.toLowerCase()] || category;

    // Use category-specific search
    return this.searchNews({
      query: searchQuery,
      count,
      offset,
      freshness: 'pd' // Last 24 hours for category news
    });
  }

  /**
   * Health check for the provider
   */
  async healthCheck() {
    try {
      if (!this.isConfigured()) {
        return { healthy: false, message: 'API key not configured' };
      }

      // No test search: every call spends monthly quota. Report what real requests have shown.
      if (Date.now() < this.quotaExhaustedUntil) {
        return { healthy: false, message: 'Brave News monthly quota exhausted', quota: this.quota, timestamp: new Date().toISOString() };
      }

      return {
        healthy: true,
        message: 'Brave News API key configured',
        quota: this.quota,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      return {
        healthy: false,
        message: `Brave News API health check failed: ${error.message}`,
        timestamp: new Date().toISOString(),
        error: error.message
      };
    }
  }
}

export default BraveNewsProvider;