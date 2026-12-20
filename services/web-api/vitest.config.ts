import { defineConfig } from 'vitest/config'

// Made-up addresses: the code has no defaults, and no test may reach a real service.
export default defineConfig({
  test: {
    env: {
      PUBLIC_API_HOST: 'api.test',
      FRONTEND_URL: 'http://app.test',
      NEWS_URL: 'http://news.test',
      SOCIAL_URL: 'http://social.test',
      GOVERNMENT_DATA_URL: 'http://government.test',
      YAHOO_URL: 'http://yahoo.test',
      PORTFOLIO_URL: 'http://portfolio.test/api/portfolio',
      FINRA_URL: 'http://finra.test',
      STOCKTWITS_URL: 'http://stocktwits.test',
      POLYMARKET_URL: 'http://polymarket.test',
    },
  },
})
