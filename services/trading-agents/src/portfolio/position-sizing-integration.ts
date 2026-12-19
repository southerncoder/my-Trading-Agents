/**
 * Position Sizing Integration with Trading Workflow
 * 
 * This module integrates the position sizing system with the existing
 * 4-phase trading workflow (Intelligence → Research → Risk → Trading).
 * 
 * Integration points:
 * - Phase 3 (Risk Management): Portfolio risk assessment and constraints
 * - Phase 4 (Trading): Position sizing recommendations for trading signals
 * - Portfolio Manager: Position approval and portfolio-level risk management
 * 
 * Requirements: 6.3
 */

import { TradingSignal, StrategyPerformance } from '../strategies/base-strategy';
import { AgentState } from '../types/agent-states';
import { 
  PositionSizer, 
  PortfolioRiskManager, 
  PositionSize, 
  Portfolio, 
  KellyParameters, 
  RiskParityParameters,
  PositionSizingConfig,
  PortfolioRiskLimits,
  RebalanceSignal,
  CorrelationAdjustment
} from './position-sizer';
import { Asset, PortfolioHolding } from './modern-portfolio-theory';
import { createLogger } from '../utils/enhanced-logger.js';
import { loadPaperPortfolio } from './paper-portfolio';

/**
 * Enhanced trading signal with position sizing recommendations
 */
export interface EnhancedTradingSignal extends TradingSignal {
  positionSizeRecommendation?: PositionSize;
  riskAdjustment?: number;
  portfolioImpact?: {
    // null: too little price history to measure
    projectedVolatility: number | null;
    correlationRisk: number | null;
    concentrationRisk: number;
  };
}

/**
 * Position sizing context for workflow integration
 */
export interface PositionSizingContext {
  portfolio: Portfolio;
  availableCash: number;
  riskTolerance: 'conservative' | 'moderate' | 'aggressive';
  investmentHorizon?: 'short' | 'medium' | 'long';
  marketConditions?: 'bull' | 'bear' | 'sideways' | 'volatile';
}

/**
 * Position sizing recommendation with workflow context
 */
export interface PositionSizingRecommendation {
  signal: EnhancedTradingSignal;
  positionSize: PositionSize;
  riskAssessment: {
    // null: too little price history to measure
    portfolioRisk: number | null;
    concentrationRisk: number;
    correlationRisk: number | null;
  };
  approvalRequired: boolean;
  reasoning: string;
  alternatives?: PositionSize[];
}

/**
 * Portfolio update result from position sizing
 */
export interface PortfolioUpdateResult {
  success: boolean;
  updatedPortfolio: Portfolio;
  rebalanceSignals: RebalanceSignal[];
  riskMetrics: {
    totalRisk: number | null;
    diversificationRatio: number | null;
  };
  warnings: string[];
  errors: string[];
}

/**
 * Position Sizing Workflow Integration
 * 
 * Integrates position sizing algorithms with the existing trading workflow
 */
export class PositionSizingWorkflowIntegration {
  private positionSizer: PositionSizer;
  private riskManager: PortfolioRiskManager;
  private logger = createLogger('agent', 'position-sizing-integration');

  constructor(
    config?: Partial<PositionSizingConfig>,
    riskLimits?: Partial<PortfolioRiskLimits>
  ) {
    this.positionSizer = new PositionSizer(config);
    this.riskManager = new PortfolioRiskManager(config, riskLimits);
    
    this.logger.info('PositionSizingWorkflowIntegration initialized', {
      hasPositionSizer: !!this.positionSizer,
      hasRiskManager: !!this.riskManager
    });
  }

  /**
   * Enhance trading signal with position sizing recommendation
   * Called during Phase 4 (Trading) to add position sizing to signals
   */
  async enhanceTradingSignal(
    signal: TradingSignal,
    context: PositionSizingContext,
    historicalPerformance?: StrategyPerformance
  ): Promise<EnhancedTradingSignal> {
    
    this.logger.info('Enhancing trading signal with position sizing', {
      symbol: signal.symbol,
      signalType: signal.signal,
      confidence: signal.confidence,
      riskTolerance: context.riskTolerance
    });

    try {
      // Calculate position size using appropriate algorithm based on context
      const positionSize = await this.calculateOptimalPositionSize(
        signal,
        context,
        historicalPerformance
      );

      // Calculate portfolio impact
      const portfolioImpact = await this.calculatePortfolioImpact(signal, context.portfolio, positionSize);

      // Create enhanced signal
      const enhancedSignal: EnhancedTradingSignal = {
        ...signal,
        positionSizeRecommendation: positionSize,
        riskAdjustment: positionSize.riskAdjustment,
        portfolioImpact
      };

      this.logger.info('Trading signal enhanced successfully', {
        symbol: signal.symbol,
        recommendedSize: positionSize.portfolioPercentage,
        algorithm: positionSize.algorithm,
        confidence: positionSize.confidence
      });

      return enhancedSignal;

    } catch (error) {
      this.logger.error('Failed to enhance trading signal', {
        symbol: signal.symbol,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      throw error;
    }
  }

  /**
   * Generate position sizing recommendation for Portfolio Manager approval
   * Called during Phase 3 (Risk Management) for portfolio-level decisions
   */
  async generatePositionRecommendation(
    signal: TradingSignal,
    context: PositionSizingContext,
    historicalPerformance?: StrategyPerformance
  ): Promise<PositionSizingRecommendation> {
    
    this.logger.info('Generating position sizing recommendation', {
      symbol: signal.symbol,
      portfolioValue: context.portfolio.totalValue,
      availableCash: context.availableCash
    });

    try {
      // Enhance the signal first
      const enhancedSignal = await this.enhanceTradingSignal(signal, context, historicalPerformance);
      
      if (!enhancedSignal.positionSizeRecommendation) {
        throw new Error('Failed to generate position size recommendation');
      }

      // Apply portfolio-level risk constraints
      const constrainedPosition = await this.riskManager.enforceRiskLimits(
        { ...enhancedSignal.positionSizeRecommendation, symbol: signal.symbol },
        context.portfolio
      );

      // Calculate risk assessment
      const riskAssessment = await this.calculateRiskAssessment(
        signal,
        constrainedPosition,
        context.portfolio
      );

      // Determine if approval is required
      const approvalRequired = this.requiresApproval(constrainedPosition, riskAssessment, context);

      // Generate alternative position sizes
      const alternatives = await this.generateAlternatives(constrainedPosition, context);

      const recommendation: PositionSizingRecommendation = {
        signal: enhancedSignal,
        positionSize: constrainedPosition,
        riskAssessment,
        approvalRequired,
        reasoning: this.generateRecommendationReasoning(constrainedPosition, riskAssessment, context),
        alternatives
      };

      this.logger.info('Position sizing recommendation generated', {
        symbol: signal.symbol,
        recommendedPercentage: (constrainedPosition.portfolioPercentage * 100).toFixed(2) + '%',
        approvalRequired,
        alternativesCount: alternatives.length
      });

      return recommendation;

    } catch (error) {
      this.logger.error('Failed to generate position recommendation', {
        symbol: signal.symbol,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      throw error;
    }
  }

  /**
   * Update portfolio with new position and generate rebalancing signals
   * Called after position approval to update portfolio state
   */
  async updatePortfolioWithPosition(
    recommendation: PositionSizingRecommendation,
    currentPortfolio: Portfolio
  ): Promise<PortfolioUpdateResult> {
    
    this.logger.info('Updating portfolio with new position', {
      symbol: recommendation.signal.symbol,
      positionSize: recommendation.positionSize.portfolioPercentage,
      currentHoldings: currentPortfolio.holdings.length
    });

    try {
      const warnings: string[] = [];
      const errors: string[] = [];

      // Create new holding
      const newHolding: PortfolioHolding = {
        symbol: recommendation.signal.symbol,
        quantity: recommendation.positionSize.shares,
        average_cost: recommendation.signal.price,
        current_price: recommendation.signal.price,
        weight: recommendation.positionSize.portfolioPercentage,
        sector: (recommendation.signal.metadata as any)?.sector,
        country: (recommendation.signal.metadata as any)?.country
      };

      // Update portfolio
      const updatedHoldings = [...currentPortfolio.holdings, newHolding];
      
      // Recalculate weights to ensure they sum to 1
      const totalValue = updatedHoldings.reduce((sum, holding) => 
        sum + (holding.quantity * holding.current_price), 0
      );
      
      updatedHoldings.forEach(holding => {
        holding.weight = (holding.quantity * holding.current_price) / totalValue;
      });

      const updatedPortfolio: Portfolio = {
        ...currentPortfolio,
        holdings: updatedHoldings,
        totalValue: totalValue,
        availableCash: currentPortfolio.availableCash - recommendation.positionSize.dollarAmount
      };

      // Check if rebalancing is needed
      const targetWeights = this.calculateTargetWeights(updatedPortfolio);
      const rebalanceSignals = await this.riskManager.generateRebalancingSignals(
        updatedPortfolio,
        targetWeights
      );

      // Calculate updated risk metrics
      const riskMetrics = await this.calculatePortfolioRiskMetrics(updatedPortfolio);

      // Check for warnings
      if (rebalanceSignals.length > 0) {
        warnings.push(`${rebalanceSignals.length} rebalancing signals generated`);
      }

      if (riskMetrics.totalRisk !== null && riskMetrics.totalRisk > 0.15) {
        warnings.push('Portfolio risk exceeds 15% threshold');
      }

      const result: PortfolioUpdateResult = {
        success: true,
        updatedPortfolio,
        rebalanceSignals,
        riskMetrics,
        warnings,
        errors
      };

      this.logger.info('Portfolio updated successfully', {
        symbol: recommendation.signal.symbol,
        newTotalValue: totalValue.toFixed(2),
        newHoldingsCount: updatedHoldings.length,
        rebalanceSignals: rebalanceSignals.length,
        warnings: warnings.length
      });

      return result;

    } catch (error) {
      this.logger.error('Failed to update portfolio', {
        symbol: recommendation.signal.symbol,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      return {
        success: false,
        updatedPortfolio: currentPortfolio,
        rebalanceSignals: [],
        riskMetrics: {
          totalRisk: null,
          diversificationRatio: null
        },
        warnings: [],
        errors: [error instanceof Error ? error.message : 'Unknown error']
      };
    }
  }

  /**
   * Integration with Agent State for workflow compatibility
   */
  async integrateWithAgentState(
    state: AgentState,
    signals: TradingSignal[]
  ): Promise<Partial<AgentState>> {
    
    this.logger.info('Integrating position sizing with agent state', {
      company: state.company_of_interest,
      signalsCount: signals.length
    });

    try {
      // Extract portfolio context from state
      const context = await this.loadPortfolioContext();
      
      // Enhance all signals with position sizing
      const enhancedSignals: EnhancedTradingSignal[] = [];
      const recommendations: PositionSizingRecommendation[] = [];

      for (const signal of signals) {
        const enhancedSignal = await this.enhanceTradingSignal(signal, context);
        const recommendation = await this.generatePositionRecommendation(signal, context);
        
        enhancedSignals.push(enhancedSignal);
        recommendations.push(recommendation);
      }

      // Update state with position sizing information
      const positionSizingData = {
        enhancedSignals,
        recommendations,
        portfolioContext: context,
        riskAssessment: await this.generatePortfolioRiskAssessment(context.portfolio)
      };

      this.logger.info('Position sizing integrated with agent state', {
        enhancedSignals: enhancedSignals.length,
        recommendations: recommendations.length,
        approvalRequired: recommendations.filter(r => r.approvalRequired).length
      });

      return {
        // Add position sizing data to state metadata
        metadata: {
          ...state.metadata,
          positionSizing: positionSizingData
        }
      };

    } catch (error) {
      this.logger.error('Failed to integrate with agent state', {
        company: state.company_of_interest,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      return {};
    }
  }

  // Private helper methods

  private async calculateOptimalPositionSize(
    signal: TradingSignal,
    context: PositionSizingContext,
    historicalPerformance?: StrategyPerformance
  ): Promise<PositionSize> {
    
    // Choose algorithm based on context and available data
    if (historicalPerformance && historicalPerformance.totalTrades > 20) {
      // Use Kelly Criterion if we have sufficient historical data
      const kellyParams: KellyParameters = {
        winRate: historicalPerformance.winRate,
        averageWin: historicalPerformance.averageWin,
        averageLoss: Math.abs(historicalPerformance.averageLoss),
        confidence: signal.confidence / 100
      };
      
      return await this.positionSizer.calculateKellySize(signal, context.portfolio, kellyParams);
    }

    const measured = await this.riskManager.measure(signal.symbol, context.portfolio);
    if (measured.volatility === null) {
      throw new Error(`Not sized: too little price history for ${signal.symbol}`);
    }
    if (context.riskTolerance === 'conservative') {
      // Use risk parity for conservative approach
      const asset = { symbol: signal.symbol, current_price: signal.price };
      
      const riskParityParams: RiskParityParameters = {
        targetRisk: 0.15,
        assetVolatility: measured.volatility,
        // Nothing measured means nothing held to correlate with: no reduction.
        correlationAdjustment: measured.correlation ?? 0
      };
      
      return await this.positionSizer.calculateRiskParitySize(context.portfolio, asset, riskParityParams);
    } else {
      // Without a track record, size by how much the stock really moves
      return await this.positionSizer.calculateVolatilityAdjustedSize(signal, measured.volatility, context.portfolio);
    }
  }

  private async calculatePortfolioImpact(
    signal: TradingSignal,
    portfolio: Portfolio,
    positionSize: PositionSize
  ): Promise<{ projectedVolatility: number | null; correlationRisk: number | null; concentrationRisk: number }> {
    
    const volatility = await this.riskManager.projectVolatility(signal.symbol, portfolio);
    // A SELL takes exposure away: closing a long or opening a short both move the weight down.
    const sign = signal.signal === 'SELL' ? -1 : 1;
    const projectedVolatility = volatility && volatility(sign * positionSize.portfolioPercentage);
    const { correlation: correlationRisk } = await this.riskManager.measure(signal.symbol, portfolio);
    const concentrationRisk = Math.max(0, ...portfolio.holdings.map(h => Math.abs(h.weight))) + (sign > 0 ? positionSize.portfolioPercentage : 0);
    
    return {
      projectedVolatility,
      correlationRisk,
      concentrationRisk
    };
  }

  private async calculateRiskAssessment(
    signal: TradingSignal,
    positionSize: PositionSize,
    portfolio: Portfolio
  ): Promise<{
    portfolioRisk: number | null;
    concentrationRisk: number;
    correlationRisk: number | null;
  }> {
    const impact = await this.calculatePortfolioImpact(signal, portfolio, positionSize);
    return {
      portfolioRisk: impact.projectedVolatility,
      concentrationRisk: positionSize.portfolioPercentage,
      correlationRisk: impact.correlationRisk
    };
  }

  private requiresApproval(
    positionSize: PositionSize,
    riskAssessment: any,
    context: PositionSizingContext
  ): boolean {
    
    // Require approval for large positions, high risk, or a risk that could not be measured
    return positionSize.portfolioPercentage > 0.1 || // > 10%
           riskAssessment.portfolioRisk === null ||
           riskAssessment.portfolioRisk > 0.15 || // > 15% portfolio risk
           riskAssessment.concentrationRisk > 0.2; // > 20% concentration
  }

  /** Half the recommended size and, for an aggressive portfolio, a fifth more within the same risk limits. */
  private async generateAlternatives(recommended: PositionSize & { symbol: string }, context: PositionSizingContext): Promise<PositionSize[]> {
    const scale = (factor: number): PositionSize => {
      const shares = Math.floor(recommended.shares * factor);
      const part = recommended.shares > 0 ? shares / recommended.shares : 0;
      return {
        ...recommended,
        shares,
        dollarAmount: recommended.dollarAmount * part,
        portfolioPercentage: recommended.portfolioPercentage * part,
        reasoning: `${Math.round(factor * 100)}% of the recommended size`
      };
    };
    const half = scale(0.5);
    if (context.riskTolerance !== 'aggressive') return [half];
    // The larger option goes through the same limits as the recommendation, so it cannot exceed them.
    const aggressive = scale(1.2);
    const capped = aggressive.shares > 0
      ? await this.riskManager.enforceRiskLimits({ ...aggressive, symbol: recommended.symbol }, context.portfolio)
      : aggressive;
    return [half, capped];
  }

  private generateRecommendationReasoning(
    positionSize: PositionSize,
    riskAssessment: any,
    context: PositionSizingContext
  ): string {
    
    const reasons: string[] = [];
    
    reasons.push(`${positionSize.algorithm} algorithm selected based on ${context.riskTolerance} risk tolerance`);
    reasons.push(`Position size: ${(positionSize.portfolioPercentage * 100).toFixed(2)}% of portfolio`);
    reasons.push(riskAssessment.portfolioRisk === null
      ? 'Portfolio risk not measured: too little price history'
      : `Projected portfolio risk: ${(riskAssessment.portfolioRisk * 100).toFixed(2)}%`);
    
    if (riskAssessment.concentrationRisk > 0.15) {
      reasons.push('High concentration risk - consider reducing position size');
    }
    
    return reasons.join('. ');
  }

  private calculateTargetWeights(portfolio: Portfolio): Record<string, number> {
    // Simplified equal weight target
    const numHoldings = portfolio.holdings.length;
    const targetWeight = 1 / numHoldings;
    
    const targetWeights: Record<string, number> = {};
    for (const holding of portfolio.holdings) {
      targetWeights[holding.symbol] = targetWeight;
    }
    
    return targetWeights;
  }

  private async calculatePortfolioRiskMetrics(portfolio: Portfolio): Promise<{
    totalRisk: number | null;
    diversificationRatio: number | null;
  }> {
    const hhi = portfolio.holdings.reduce((sum, h) => sum + h.weight * h.weight, 0);
    const first = portfolio.holdings[0];
    const volatility = first ? await this.riskManager.projectVolatility(first.symbol, portfolio) : null;
    return {
      totalRisk: volatility && volatility(0),
      diversificationRatio: hhi > 0 ? 1 / Math.sqrt(hhi) : null
    };
  }

  /** The chosen paper portfolio with its real value, cash and holdings. */
  private async loadPortfolioContext(): Promise<PositionSizingContext> {
    const paper = await loadPaperPortfolio();
    const holdings = paper.positions.map((p) => ({
      symbol: p.ticker,
      quantity: p.quantity,
      average_cost: p.avgCost,
      current_price: p.mark,
      weight: ((p.direction === 'short' ? -1 : 1) * p.value) / paper.equity,
      ...(p.sector ? { sector: p.sector } : {})
    }));
    const portfolio: Portfolio = {
      holdings,
      totalValue: paper.equity,
      availableCash: paper.buyingPower,
      riskMetrics: {
        totalValue: paper.equity,
        totalRisk: null,
        concentration: Object.fromEntries(holdings.map((h) => [h.symbol, Math.abs(h.weight)])),
        correlationRisk: null,
        diversificationRatio: null,
        maxDrawdown: paper.maxDrawdown,
        volatility: null
      }
    };
    const { totalRisk, diversificationRatio } = await this.calculatePortfolioRiskMetrics(portfolio);
    portfolio.riskMetrics = { ...portfolio.riskMetrics, totalRisk, volatility: totalRisk, diversificationRatio };
    return { portfolio, availableCash: paper.buyingPower, riskTolerance: 'moderate' };
  }

  private async generatePortfolioRiskAssessment(portfolio: Portfolio): Promise<any> {
    // Generate comprehensive portfolio risk assessment
    return await this.riskManager.checkDiversificationRules(portfolio);
  }
}

/**
 * Factory function for creating PositionSizingWorkflowIntegration
 */
export function createPositionSizingIntegration(
  config?: Partial<PositionSizingConfig>,
  riskLimits?: Partial<PortfolioRiskLimits>
): PositionSizingWorkflowIntegration {
  return new PositionSizingWorkflowIntegration(config, riskLimits);
}