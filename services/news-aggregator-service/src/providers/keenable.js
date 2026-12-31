import winston from 'winston';

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'keenable-provider' },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

const KEENABLE_SEARCH_URL = 'https://api.keenable.ai/v1/search';
const KEENABLE_MAX_RESULTS = 50;

/**
 * Keenable Search Provider
 * Opt-in: used only when KEENABLE_API_KEY is set, and only after the existing
 * providers, so their order does not change.
 */
class KeenableProvider {
  constructor() {
    this.apiKey = process.env.KEENABLE_API_KEY;
    this.http = fetch;

    if (!this.apiKey) {
      logger.warn('Keenable API key not configured - provider will be unavailable');
    }
  }

  isConfigured() {
    return !!this.apiKey;
  }

  /**
   * Search for news articles using the keyed Keenable Search API
   */
  async searchNews(params = {}) {
    if (!this.isConfigured()) {
      throw new Error('Keenable API key not configured');
    }

    const {
      query,
      maxResults = 10,
      pageSize
    } = params;

    if (!query) {
      throw new Error('Query parameter is required');
    }

    const limit = Math.min(Math.max(1, Number(pageSize || maxResults) || 10), KEENABLE_MAX_RESULTS);

    logger.info('Searching Keenable', { query, maxResults: limit });

    let response;
    try {
      response = await this.http(KEENABLE_SEARCH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey
        },
        body: JSON.stringify({ query, max_results: limit }),
        signal: AbortSignal.timeout(15000)
      });
    } catch (error) {
      logger.error('Keenable search failed', { query, error: error.message });
      throw new Error(`Keenable API error: ${error.message}`, { cause: error });
    }

    if (!response.ok) {
      logger.error('Keenable search failed', { query, status: response.status });
      if (response.status === 401 || response.status === 403) {
        throw new Error('Keenable API authentication failed - check API key');
      }
      if (response.status === 429) {
        throw new Error('Keenable API rate limit exceeded');
      }
      if (response.status === 402) {
        throw new Error('Keenable API credits exhausted');
      }
      throw new Error(`Keenable API error: HTTP ${response.status}`);
    }

    const data = await response.json();
    const articles = (data.results || []).map(result => ({
      title: result.title,
      description: result.snippet,
      content: result.snippet,
      url: result.url,
      urlToImage: result.image || null,
      publishedAt: result.published_at || null,
      source: {
        id: null,
        name: this.extractDomain(result.url)
      },
      author: null,
      score: null
    }));

    logger.info('Keenable search completed', { query, articlesFound: articles.length });

    return {
      status: 'ok',
      totalResults: articles.length,
      articles,
      provider: 'keenable',
      query,
      searchMetadata: {
        maxResults: limit
      }
    };
  }

  extractDomain(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.replace('www.', '');
    } catch {
      return 'Unknown';
    }
  }
}

export default KeenableProvider;
