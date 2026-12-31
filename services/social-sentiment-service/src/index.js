import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import winston from 'winston';
import dotenv from 'dotenv';
import { RedditAPIClient } from './reddit-client.js';
import { SentimentAnalyzer } from './sentiment-analyzer.js';
import { SentiSenseClient } from './sentisense-client.js';
import { AssetFeedClient } from './assetfeed-client.js';
import { checkAssetFeedAccess, sameKey } from './assetfeed-access.js';
import { createSavedAnswers } from './saved-answers.js';
import { loadSecrets } from './utils/secrets.js';

// Load environment variables
dotenv.config();

// Load Docker secrets (overrides .env if running in container)
loadSecrets();

// Initialize Reddit client and sentiment analyzer
const redditConfig = {
  clientId: process.env.REDDIT_CLIENT_ID,
  clientSecret: process.env.REDDIT_CLIENT_SECRET,
  username: process.env.REDDIT_USERNAME,
  password: process.env.REDDIT_PASSWORD,
  userAgent: process.env.REDDIT_USER_AGENT || 'TradingAgents-SocialSentiment/1.0'
};

const redditClient = new RedditAPIClient(redditConfig);
const sentimentAnalyzer = new SentimentAnalyzer();
const SENTISENSE_CACHE_DIR = process.env.SENTISENSE_CACHE_DIR;
if (!SENTISENSE_CACHE_DIR) throw new Error('SENTISENSE_CACHE_DIR is not set. Compose sets it to a folder under logs/.');
const sentiSense = new SentiSenseClient(process.env.SENTISENSE_API_KEY, {
  saved: createSavedAnswers(SENTISENSE_CACHE_DIR, (error) => logger.warn('SentiSense cache folder problem', { error: error.message }))
});
// The AssetFeed key is optional: without one the source is off. Its answers are saved under logs/ as well, so a
// restart does not spend the key's monthly allowance a second time.
const ASSETFEED_CACHE_DIR = process.env.ASSETFEED_CACHE_DIR;
if (!ASSETFEED_CACHE_DIR) {
  throw new Error('ASSETFEED_CACHE_DIR is not set. Compose sets it to a folder under logs/.');
}
const assetFeed = new AssetFeedClient(process.env.ASSETFEED_API_KEY, globalThis.fetch, process.env.ASSETFEED_DAYS, {
  saved: createSavedAnswers(ASSETFEED_CACHE_DIR, (error) => logger.warn('AssetFeed cache folder problem', { error: error.message }))
});

// Simple in-memory cache
const cache = new Map();

// Cache middleware
function cacheMiddleware(ttlSeconds) {
  return (req, res, next) => {
    const key = req.originalUrl;
    const cached = cache.get(key);
    
    if (cached && (Date.now() - cached.timestamp) < (ttlSeconds * 1000)) {
      logger.info('Serving cached response', { key, age: Date.now() - cached.timestamp });
      return res.json(cached.data);
    }
    
    // Override res.json to cache the response
    const originalJson = res.json;
    res.json = function(data) {
      cache.set(key, { data, timestamp: Date.now() });
      return originalJson.call(this, data);
    };
    
    next();
  };
}

// Initialize logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'social-sentiment-service.log' })
  ]
});

// Initialize Express app
const app = express();
const port = process.env.PORT;
if (!port) throw new Error('PORT is not set. Compose sets it from docker/secrets/endpoints.env.');

// Security middleware
app.use(helmet());
app.use(compression());
if (!process.env.CORS_ORIGIN) throw new Error('CORS_ORIGIN is not set. Compose sets it from docker/secrets/endpoints.env.');
app.use(cors({
  origin: process.env.CORS_ORIGIN,
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));

// Rate limiting
const rateLimiter = new RateLimiterMemory({
  keyGenerator: (req) => req.ip,
  points: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  // rate-limiter-flexible takes `duration` in SECONDS; the env var is in milliseconds.
  // (Passing ms directly made the window ~16.7 hours and locked out the healthcheck.)
  duration: Math.max(1, Math.round((parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000) / 1000))
});

// Rate limiting middleware
const rateLimitMiddleware = async (req, res, next) => {
  if (req.path === '/health') return next(); // never rate-limit the container healthcheck
  try {
    await rateLimiter.consume(req.ip);
    next();
  } catch (rejRes) {
    const totalHits = rejRes.totalHits || 1;
    const remainingPoints = rejRes.remainingPoints || 0;
    const msBeforeNext = rejRes.msBeforeNext || 1000;

    res.set('Retry-After', Math.round(msBeforeNext / 1000) || 1);
    res.set('X-RateLimit-Limit', process.env.RATE_LIMIT_MAX_REQUESTS || 100);
    res.set('X-RateLimit-Remaining', remainingPoints);
    res.set('X-RateLimit-Reset', new Date(Date.now() + msBeforeNext));

    logger.warn('Rate limit exceeded', { ip: req.ip, totalHits });
    res.status(429).json({ error: 'Too Many Requests', retryAfter: msBeforeNext });
  }
};

// API key authentication middleware
let warnedNoApiKey = false;
const authenticateAPI = (req, res, next) => {
  const apiKey = req.headers['x-api-key'] || req.query.apiKey;
  const expectedKey = process.env.API_KEY;

  if (!expectedKey) {
    // This is a private service on the docker network; say so once, not on every request.
    if (!warnedNoApiKey) {
      warnedNoApiKey = true;
      logger.warn('API_KEY not configured: inbound requests are not authenticated');
    }
    return next(); // Skip auth if not configured
  }

  if (!apiKey || !sameKey(apiKey, expectedKey)) {
    logger.warn('Invalid API key', { ip: req.ip, providedKey: apiKey ? 'PROVIDED' : 'MISSING' });
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }

  next();
};

// Apply middleware
app.use(rateLimitMiddleware);

// Health check endpoint (before authentication middleware)
// Reddit is no longer supported (not checked, not called by the pipeline). Twitter is not listed: nothing calls it.
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'social-sentiment-service',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    uptime: process.uptime(),
    platforms: {
      sentisense: { configured: sentiSense.configured, ok: sentiSense.configured },
      // The route is only open when the internal service key is there, so it is reported as well.
      assetfeed: { configured: assetFeed.configured, ok: assetFeed.configured, routeOpen: !!process.env.REDDIT_SERVICE_API_KEY }
    }
  });
});

app.use(authenticateAPI);

// Get posts from specific subreddit with sentiment analysis
app.get('/api/subreddit/:subreddit/posts', cacheMiddleware(300), async (req, res) => {
  try {
    const { subreddit } = req.params;
    const {
      sort = 'hot',
      limit = 25,
      timeframe = 'day',
      analyzeSentiment = 'true'
    } = req.query;

    logger.info('Fetching subreddit posts', { subreddit, sort, limit, timeframe });

    const posts = await redditClient.getSubredditPosts(subreddit, {
      sort,
      limit: parseInt(limit),
      timeframe
    });

    const result = { subreddit, posts, count: posts.length };

    if (analyzeSentiment === 'true') {
      const texts = posts.map(post => `${post.title} ${post.selftext}`).filter(Boolean);
      const sentiment = sentimentAnalyzer.analyzeMultiple(texts);
      
      // Add sentiment to individual posts
      result.posts = posts.map((post, index) => ({
        ...post,
        sentiment: sentimentAnalyzer.analyzeSentiment(`${post.title} ${post.selftext}`),
        mentions: sentimentAnalyzer.extractTradingMentions(`${post.title} ${post.selftext}`)
      }));

      result.overallSentiment = sentiment;
    }

    res.json(result);
  } catch (error) {
    logger.error('Error fetching subreddit posts', { error: error.message, subreddit: req.params.subreddit });
    res.status(500).json({ error: 'Failed to fetch subreddit posts', details: error.message });
  }
});

// Get sentiment analysis for multiple subreddits
app.post('/api/sentiment/analyze', cacheMiddleware(180), async (req, res) => {
  try {
    const { 
      subreddits = ['wallstreetbets', 'investing', 'stocks'],
      limit = 25,
      timeframe = 'day'
    } = req.body;

    logger.info('Analyzing sentiment across subreddits', { subreddits, limit, timeframe });

    const results = await redditClient.getMultipleSubreddits(subreddits, {
      limit: parseInt(limit),
      timeframe
    });

    const analysis = results.map(({ subreddit, posts, error }) => {
      if (error) {
        return { subreddit, error, sentiment: null, posts: [] };
      }

      const texts = posts.map(post => `${post.title} ${post.selftext}`).filter(Boolean);
      const sentiment = sentimentAnalyzer.analyzeMultiple(texts);

      // Extract all trading mentions
      const allMentions = posts.flatMap(post => 
        sentimentAnalyzer.extractTradingMentions(`${post.title} ${post.selftext}`)
      );

      // Aggregate ticker mentions
      const tickerCounts = {};
      allMentions.forEach(mention => {
        mention.tickers.forEach(ticker => {
          tickerCounts[ticker] = (tickerCounts[ticker] || 0) + 1;
        });
      });

      return {
        subreddit,
        sentiment,
        postCount: posts.length,
        topTickers: Object.entries(tickerCounts)
          .sort(([,a], [,b]) => b - a)
          .slice(0, 10)
          .map(([ticker, count]) => ({ ticker, mentions: count })),
        posts: posts.slice(0, 5).map(post => ({
          id: post.id,
          title: post.title,
          score: post.score,
          sentiment: sentimentAnalyzer.analyzeSentiment(`${post.title} ${post.selftext}`)
        }))
      };
    });

    // Calculate overall sentiment across all subreddits
    const allTexts = results.flatMap(result => 
      result.posts.map(post => `${post.title} ${post.selftext}`)
    ).filter(Boolean);

    const overallSentiment = sentimentAnalyzer.analyzeMultiple(allTexts);

    res.json({
      timestamp: new Date().toISOString(),
      overallSentiment,
      subredditAnalysis: analysis,
      summary: {
        totalPosts: results.reduce((sum, result) => sum + result.posts.length, 0),
        averageSentiment: overallSentiment.score,
        sentiment: overallSentiment.classification
      }
    });
  } catch (error) {
    logger.error('Error analyzing sentiment', { error: error.message });
    res.status(500).json({ error: 'Failed to analyze sentiment', details: error.message });
  }
});

// Search posts by ticker or keyword
app.get('/api/search', cacheMiddleware(300), async (req, res) => {
  try {
    const {
      query,
      subreddit,
      sort = 'relevance',
      timeframe = 'week',
      limit = 25
    } = req.query;

    if (!query) {
      return res.status(400).json({ error: 'Query parameter is required' });
    }

    logger.info('Searching posts', { query, subreddit, sort, timeframe, limit });

    const posts = await redditClient.searchPosts(query, {
      subreddit,
      sort,
      timeframe,
      limit: parseInt(limit)
    });

    // Analyze sentiment and extract mentions
    const results = posts.map(post => ({
      ...post,
      sentiment: sentimentAnalyzer.analyzeSentiment(`${post.title} ${post.selftext}`),
      mentions: sentimentAnalyzer.extractTradingMentions(`${post.title} ${post.selftext}`)
    }));

    const texts = posts.map(post => `${post.title} ${post.selftext}`).filter(Boolean);
    const overallSentiment = sentimentAnalyzer.analyzeMultiple(texts);

    res.json({
      query,
      posts: results,
      count: results.length,
      overallSentiment
    });
  } catch (error) {
    logger.error('Error searching posts', { error: error.message, query: req.query.query });
    res.status(500).json({ error: 'Failed to search posts', details: error.message });
  }
});

// Get comments for a specific post
app.get('/api/post/:subreddit/:postId/comments', cacheMiddleware(600), async (req, res) => {
  try {
    const { subreddit, postId } = req.params;
    const { limit = 50, analyzeSentiment = 'true' } = req.query;

    logger.info('Fetching post comments', { subreddit, postId, limit });

    const comments = await redditClient.getPostComments(subreddit, postId, {
      limit: parseInt(limit)
    });

    const result = { subreddit, postId, comments, count: comments.length };

    if (analyzeSentiment === 'true') {
      const texts = comments.map(comment => comment.body).filter(Boolean);
      const sentiment = sentimentAnalyzer.analyzeMultiple(texts);

      result.comments = comments.map(comment => ({
        ...comment,
        sentiment: sentimentAnalyzer.analyzeSentiment(comment.body),
        mentions: sentimentAnalyzer.extractTradingMentions(comment.body)
      }));

      result.overallSentiment = sentiment;
    }

    res.json(result);
  } catch (error) {
    logger.error('Error fetching comments', { error: error.message, postId: req.params.postId });
    res.status(500).json({ error: 'Failed to fetch comments', details: error.message });
  }
});

// Get service statistics
// SentiSense: scored news + social sentiment per ticker (answers are saved for three days)
app.get('/api/sentisense/:symbol', async (req, res) => {
  try {
    res.json({ success: true, data: await sentiSense.getSymbol(req.params.symbol) });
  } catch (error) {
    logger.error('SentiSense request failed', { error: error.message });
    res.status(503).json({ success: false, error: error.message });
  }
});

// AssetFeed (optional, own key): daily mention counts and sentiment index per ticker.
// This route spends the key's credits, so the caller has to present the internal service key: without it nothing is
// asked of the vendor. The AssetFeed key itself stays in this service and is never sent anywhere.
app.get('/api/assetfeed/:symbol', async (req, res) => {
  const access = checkAssetFeedAccess({
    key: process.env.REDDIT_SERVICE_API_KEY,
    providedKey: req.headers['x-api-key'],
    symbol: req.params.symbol
  });
  if (access.status !== 200) {
    if (access.status === 401) {
      logger.warn('Invalid internal service key', { ip: req.ip, providedKey: req.headers['x-api-key'] ? 'PROVIDED' : 'MISSING' });
    }
    return res.status(access.status).json(access.body);
  }
  try {
    res.json({ success: true, data: await assetFeed.getSymbol(access.symbol) });
  } catch (error) {
    // Without a key every call answers 503; that is not worth an error line per request.
    if (assetFeed.configured) logger.error('AssetFeed request failed', { error: error.message });
    // `notice` is set when the user can act on the refusal (key, window, requests).
    res.status(503).json({ success: false, error: error.message, notice: error.notice });
  }
});

app.get('/api/stats', (req, res) => {
  res.json({
    cacheSize: cache.size,
    uptime: process.uptime(),
    memoryUsage: process.memoryUsage(),
    timestamp: new Date().toISOString()
  });
});

// Clear cache endpoint
app.post('/api/cache/clear', (req, res) => {
  cache.clear();
  logger.info('Cache cleared manually');
  res.json({ message: 'Cache cleared successfully' });
});

// Error handling middleware
app.use((error, req, res, next) => {
  logger.error('Unhandled error', { error: error.message, stack: error.stack });
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Start server
app.listen(port, () => {
  logger.info(`Social sentiment service running on port ${port}`);
  console.log(`🚀 Social Sentiment Service listening on port ${port}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  process.exit(0);
});