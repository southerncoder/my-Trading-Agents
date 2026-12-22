/**
 * Deexport interface DecisionFeatures {
  riskScore?: number;
  confidence?: number;
  riskLevel?: number;
  traderSentiment?: number;
  marketSentiment?: number;
  sectorSentiment?: number;
  volatility?: number;
  momentum?: number;
  trendStrength?: number;
  valuation?: number;
  quality?: number;
  growth?: number;
  marketHours?: number;
  volume?: number;
  liquidity?: number;
  winRate?: number;
  avgReturn?: number;
  maxDrawdown?: number;
  [key: string]: number | undefined;
}ies
 *
 * This module provides ML-based decision making capabilities for trading agents,
 * including feature extraction, adaptive weighting, confidence-based thresholds,
 * and weighted decision scoring.
 */

import { createLogger } from './enhanced-logger';
import { fetchRecentCloses } from './recent-prices';

export interface DecisionFeatures {
  riskScore: number;
  confidence: number;
  riskLevel: number;
  traderSentiment: number;
  marketSentiment: number;
  sectorSentiment: number;
  volatility: number;
  momentum: number;
  trendStrength: number;
  valuation: number;
  quality: number;
  growth: number;
  marketHours: number;
  volume: number;
  liquidity: number;
}

export interface DecisionWeights {
  riskScore?: number;
  confidence?: number;
  riskLevel?: number;
  traderSentiment?: number;
  marketSentiment?: number;
  sectorSentiment?: number;
  volatility?: number;
  momentum?: number;
  trendStrength?: number;
  valuation?: number;
  quality?: number;
  growth?: number;
  marketHours?: number;
  volume?: number;
  liquidity?: number;
  winRate?: number;
  avgReturn?: number;
  maxDrawdown?: number;
  [key: string]: number | undefined;
}

export interface DecisionThresholds {
  buy: number;
  sell: number;
  hold: number;
}

export interface DecisionContext {
  score: number;
  thresholds: DecisionThresholds;
  sentiment: string;
  riskLevel: string;
  timestamp: Date;
}

export class DecisionEngineUtils {
  private logger: any;

  constructor() {
    this.logger = createLogger('system', 'DecisionEngineUtils');
  }

  /**
   * Extract features for ML-based decision making
   */
  async extractDecisionFeatures(
    state: any,
    riskAssessment: any,
    traderSentiment: string
  ): Promise<DecisionFeatures> {
    const features: DecisionFeatures = {
      // Risk-based features
      riskScore: riskAssessment.overallScore || 0.5,
      confidence: riskAssessment.confidence || 0.5,
      riskLevel: this.riskLevelToNumeric(riskAssessment.overallRisk || 'MEDIUM'),

      // Sentiment features
      traderSentiment: this.sentimentToNumeric(traderSentiment),
      marketSentiment: this.extractMarketSentiment(state),
      sectorSentiment: 0, // Will be calculated from available data

      // Technical features
      volatility: 0,
      momentum: 0,
      trendStrength: 0,

      // Fundamental features
      valuation: 0,
      quality: 0,
      growth: 0,

      // Market condition features
      marketHours: this.isMarketHours() ? 1 : 0,
      volume: 0,
      liquidity: 0
    };

    // Extract additional features from available data
    if (state.company_of_interest) {
      // getSectorSentiment is async, so we'll handle this separately
      try {
        features.sectorSentiment = await this.getSectorSentiment(state.company_of_interest);
      } catch (error) {
        features.sectorSentiment = 0; // Default to neutral on error
      }
    }

    // Extract technical features if available
    if (riskAssessment.technicalRisk) {
      features.volatility = riskAssessment.technicalRisk.score || 0.2;
      features.trendStrength = this.extractTrendStrength(riskAssessment.technicalRisk.factors || []);
    }

    // Extract fundamental features if available
    if (riskAssessment.fundamentalRisk) {
      features.valuation = this.extractValuationScore(riskAssessment.fundamentalRisk.factors || []);
      features.quality = this.extractQualityScore(riskAssessment.fundamentalRisk.factors || []);
    }

    return features;
  }

  /**
   * Calculate decision weights using adaptive learning approach
   */
  calculateDecisionWeights(features: DecisionFeatures): DecisionWeights {
    // Base weights for different feature categories
    const baseWeights: DecisionWeights = {
      riskScore: 0.25,
      confidence: 0.20,
      riskLevel: 0.15,
      traderSentiment: 0.15,
      marketSentiment: 0.10,
      sectorSentiment: 0.08,
      volatility: 0.12,
      momentum: 0.10,
      trendStrength: 0.08,
      valuation: 0.12,
      quality: 0.10,
      growth: 0.08,
      marketHours: 0.05,
      volume: 0.05,
      liquidity: 0.05
    };

    // Adaptive weight adjustment based on feature reliability
    const adaptiveWeights: DecisionWeights = { ...baseWeights };

    // Increase weight for high-confidence features
    if (features.confidence && features.confidence > 0.8) {
      if (adaptiveWeights.confidence !== undefined) {
        adaptiveWeights.confidence *= 1.2;
      }
      if (adaptiveWeights.riskScore !== undefined) {
        adaptiveWeights.riskScore *= 1.1;
      }
    }

    // Adjust weights based on market conditions
    if (features.marketHours === 0) {
      if (adaptiveWeights.volatility !== undefined) {
        adaptiveWeights.volatility *= 1.3; // Higher weight for after-hours volatility
      }
      if (adaptiveWeights.liquidity !== undefined) {
        adaptiveWeights.liquidity *= 0.7; // Lower weight for liquidity in after-hours
      }
    }

    // Adjust weights based on risk level
    if (features.riskLevel && features.riskLevel > 0.7) {
      if (adaptiveWeights.riskScore !== undefined) {
        adaptiveWeights.riskScore *= 1.2;
      }
      if (adaptiveWeights.traderSentiment !== undefined) {
        adaptiveWeights.traderSentiment *= 0.8; // Reduce sentiment weight in high risk
      }
    }

    // Normalize weights to sum to 1.0
    const totalWeight = Object.values(adaptiveWeights).reduce((sum: number, weight) => {
      return sum + (weight || 0);
    }, 0);

    if (totalWeight > 0) {
      Object.keys(adaptiveWeights).forEach(key => {
        const currentWeight = adaptiveWeights[key];
        if (currentWeight !== undefined) {
          adaptiveWeights[key] = currentWeight / totalWeight;
        }
      });
    }

    return adaptiveWeights;
  }

  /**
   * Compute decision score using weighted features
   */
  computeDecisionScore(features: DecisionFeatures, weights: DecisionWeights): number {
    let score = 0;

    // Calculate weighted sum of features
    Object.keys(weights).forEach(feature => {
      const weight = weights[feature as keyof DecisionWeights];
      const value = features[feature as keyof DecisionFeatures] || 0;
      if (weight !== undefined) {
        score += weight * value;
      }
    });

    // Apply non-linear transformation for better decision boundaries
    // Sigmoid-like function to create decision zones
    const transformedScore = 1 / (1 + Math.exp(-3 * (score - 0.5)));

    return Math.max(0, Math.min(1, transformedScore));
  }

  /**
   * Get adaptive decision thresholds based on confidence and risk
   */
  getAdaptiveThresholds(confidence: number, riskLevel: string): DecisionThresholds {
    const baseThresholds: DecisionThresholds = {
      buy: 0.7,
      sell: 0.3,
      hold: 0.5
    };

    // Adjust thresholds based on confidence
    const confidenceMultiplier = Math.max(0.5, Math.min(1.5, confidence));

    // Adjust thresholds based on risk level
    let riskMultiplier = 1.0;
    switch (riskLevel) {
      case 'LOW':
        riskMultiplier = 0.8; // Lower threshold for buying in low risk
        break;
      case 'HIGH':
        riskMultiplier = 1.3; // Higher threshold for buying in high risk
        break;
      case 'MEDIUM':
      default:
        riskMultiplier = 1.0;
        break;
    }

    return {
      buy: Math.min(0.9, baseThresholds.buy * confidenceMultiplier * riskMultiplier),
      sell: Math.max(0.1, baseThresholds.sell / confidenceMultiplier / riskMultiplier),
      hold: baseThresholds.hold
    };
  }

  /**
   * Make final decision using weighted scoring and adaptive thresholds
   */
  makeWeightedDecision(
    decisionScore: number,
    thresholds: DecisionThresholds,
    traderSentiment: string,
    riskLevel: string
  ): string {
    const decisionContext: DecisionContext = {
      score: decisionScore,
      thresholds,
      sentiment: traderSentiment,
      riskLevel,
      timestamp: new Date()
    };

    this.logger.debug('makeWeightedDecision', 'ML-based decision analysis', decisionContext);

    // Decision logic based on ML-weighted score and adaptive thresholds
    if (decisionScore >= thresholds.buy) {
      if (traderSentiment === 'BULLISH') {
        return 'BUY - Strong ML-weighted signal with bullish sentiment alignment';
      } else if (traderSentiment === 'BEARISH') {
        return 'HOLD - ML signal suggests buy but sentiment is bearish - conflicting signals';
      } else {
        return 'BUY - ML-weighted analysis indicates strong buying opportunity';
      }
    } else if (decisionScore <= thresholds.sell) {
      if (traderSentiment === 'BEARISH') {
        return 'SELL - Strong ML-weighted signal with bearish sentiment alignment';
      } else if (traderSentiment === 'BULLISH') {
        return 'HOLD - ML signal suggests sell but sentiment is bullish - conflicting signals';
      } else {
        return 'SELL - ML-weighted analysis indicates selling opportunity';
      }
    } else {
      // Hold zone - provide specific reasoning
      if (riskLevel === 'HIGH') {
        return 'HOLD - High risk environment despite neutral ML signal';
      } else if (decisionScore > 0.6) {
        return 'HOLD - Approaching buy threshold, monitoring for confirmation';
      } else if (decisionScore < 0.4) {
        return 'HOLD - Approaching sell threshold, monitoring for confirmation';
      } else {
        return 'HOLD - ML-weighted analysis indicates neutral position with balanced risk-reward';
      }
    }
  }

  /**
   * Helper methods for ML-based decision system
   */
  public riskLevelToNumeric(riskLevel: string): number {
    switch (riskLevel) {
      case 'LOW': return 0.2;
      case 'MEDIUM': return 0.5;
      case 'HIGH': return 0.8;
      default: return 0.5;
    }
  }

  public sentimentToNumeric(sentiment: string): number {
    switch (sentiment) {
      case 'BULLISH': return 0.8;
      case 'BEARISH': return 0.2;
      case 'NEUTRAL':
      default: return 0.5;
    }
  }

  public extractMarketSentiment(state: any): number {
    // Extract market sentiment from available reports
    const reports = [
      state.market_report,
      state.news_report,
      state.sentiment_report
    ].filter(Boolean);

    if (reports.length === 0) return 0.5;

    let sentimentScore = 0;
    let reportCount = 0;

    for (const report of reports) {
      const lowerReport = report.toLowerCase();
      if (lowerReport.includes('bullish') || lowerReport.includes('positive')) {
        sentimentScore += 0.7;
      } else if (lowerReport.includes('bearish') || lowerReport.includes('negative')) {
        sentimentScore += 0.3;
      } else {
        sentimentScore += 0.5;
      }
      reportCount++;
    }

    return sentimentScore / reportCount;
  }

  public extractTrendStrength(factors: string[]): number {
    let trendScore = 0.5;

    for (const factor of factors) {
      const lowerFactor = factor.toLowerCase();
      if (lowerFactor.includes('bullish trend') || lowerFactor.includes('strong uptrend')) {
        trendScore += 0.2;
      } else if (lowerFactor.includes('bearish trend') || lowerFactor.includes('strong downtrend')) {
        trendScore -= 0.2;
      }
    }

    return Math.max(0, Math.min(1, trendScore));
  }

  public extractValuationScore(factors: string[]): number {
    let valuationScore = 0.5;

    for (const factor of factors) {
      const lowerFactor = factor.toLowerCase();
      if (lowerFactor.includes('undervaluation') || lowerFactor.includes('cheap')) {
        valuationScore += 0.2;
      } else if (lowerFactor.includes('overvaluation') || lowerFactor.includes('expensive')) {
        valuationScore -= 0.2;
      }
    }

    return Math.max(0, Math.min(1, valuationScore));
  }

  public extractQualityScore(factors: string[]): number {
    let qualityScore = 0.5;

    for (const factor of factors) {
      const lowerFactor = factor.toLowerCase();
      if (lowerFactor.includes('strong') || lowerFactor.includes('good') || lowerFactor.includes('profitable')) {
        qualityScore += 0.15;
      } else if (lowerFactor.includes('weak') || lowerFactor.includes('poor') || lowerFactor.includes('concern')) {
        qualityScore -= 0.15;
      }
    }

    return Math.max(0, Math.min(1, qualityScore));
  }

  private isMarketHours(): boolean {
    const now = new Date();
    const hour = now.getUTCHours();
    // NYSE trading hours: 9:30 AM - 4:00 PM EST (14:30 - 21:00 UTC)
    return hour >= 14 && hour < 21;
  }

  private async getSectorSentiment(symbol: string): Promise<number> {
    try {
      // Get sector for the symbol
      const sector = this.determineSector(symbol);

      // Get recent price data for sector analysis
      const recentPrices = await this.getRecentPriceData(symbol, 30);

      if (recentPrices.length < 10) {
        return 0; // Neutral sentiment if insufficient data
      }

      // Calculate sector-specific sentiment based on price momentum and volatility
      const currentPrice = recentPrices[recentPrices.length - 1];
      if (currentPrice === undefined) {
        return 0; // Neutral sentiment if no current price
      }

      const avgPrice = recentPrices.reduce((sum, price) => sum + price, 0) / recentPrices.length;
      const priceMomentum = (currentPrice - avgPrice) / avgPrice;

      // Calculate recent volatility
      const returns = recentPrices.slice(1).map((price, idx) => {
        const prevPrice = recentPrices[idx];
        if (prevPrice === undefined) return 0;
        return (price - prevPrice) / prevPrice;
      });
      const volatility = this.calculateStandardDeviation(returns);

      // Sector-specific sentiment adjustments
      let sectorMultiplier = 1.0;

      switch (sector) {
        case 'technology':
          // Tech stocks are more sensitive to momentum
          sectorMultiplier = 1.2;
          break;
        case 'energy':
          // Energy stocks are commodity-driven
          sectorMultiplier = 0.8;
          break;
        case 'finance':
          // Financial stocks are interest rate sensitive
          sectorMultiplier = 1.1;
          break;
        case 'healthcare':
          // Healthcare is more stable
          sectorMultiplier = 0.9;
          break;
        case 'consumer_defensive':
          // Defensive stocks are less volatile
          sectorMultiplier = 0.7;
          break;
        default:
          sectorMultiplier = 1.0;
      }

      // Calculate sentiment score based on momentum and volatility
      let sentimentScore = priceMomentum * sectorMultiplier;

      // Adjust for volatility (high volatility can indicate uncertainty)
      if (volatility > 0.04) { // High volatility > 4%
        sentimentScore *= 0.8; // Reduce sentiment confidence
      } else if (volatility < 0.02) { // Low volatility < 2%
        sentimentScore *= 1.1; // Increase sentiment confidence
      }

      // Normalize to -1 to 1 range
      sentimentScore = Math.max(-1, Math.min(1, sentimentScore));

      this.logger.debug('getSectorSentiment', 'Sector sentiment analysis completed', {
        symbol,
        sector,
        priceMomentum: priceMomentum.toFixed(4),
        volatility: (volatility * 100).toFixed(2) + '%',
        sectorMultiplier,
        sentimentScore: sentimentScore.toFixed(3)
      });

      return sentimentScore;
    } catch (error) {
      this.logger.warn('getSectorSentiment', 'Failed to calculate sector sentiment, using neutral', {
        symbol,
        error: error instanceof Error ? error.message : String(error)
      });
      return 0; // Neutral sentiment on error
    }
  }

  private determineSector(symbol: string): string {
    // Simplified sector mapping based on common symbols
    const sectorMap: { [key: string]: string } = {
      'AAPL': 'technology', 'MSFT': 'technology', 'GOOGL': 'technology', 'AMZN': 'technology',
      'XOM': 'energy', 'CVX': 'energy', 'COP': 'energy',
      'JPM': 'finance', 'BAC': 'finance', 'WFC': 'finance',
      'JNJ': 'healthcare', 'PFE': 'healthcare', 'UNH': 'healthcare',
      'NEE': 'utilities', 'SO': 'utilities', 'DUK': 'utilities',
      'PG': 'consumer_defensive', 'KO': 'consumer_defensive', 'WMT': 'consumer_defensive'
    };

    return sectorMap[symbol] || 'general';
  }

  /** Recent closes, or an empty list when the price service has none. */
  private async getRecentPriceData(symbol: string, days: number): Promise<number[]> {
    try {
      return await fetchRecentCloses(symbol, days);
    } catch (error) {
      this.logger.warn('getRecentPriceData', `No price data for ${symbol}`, {
        symbol,
        error: error instanceof Error ? error.message : String(error)
      });
      return [];
    }
  }

  private calculateStandardDeviation(values: number[]): number {
    if (values.length === 0) {
      return 0;
    }

    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const squaredDifferences = values.map(value => Math.pow(value - mean, 2));
    const variance = squaredDifferences.reduce((sum, sq) => sum + sq, 0) / values.length;

    return Math.sqrt(variance);
  }
}