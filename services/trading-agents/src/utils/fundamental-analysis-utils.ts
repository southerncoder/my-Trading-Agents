import { createLogger } from '../utils/enhanced-logger';
import { YahooFinanceAPI } from '../dataflows/yahoo-finance';
import { TradingAgentsConfig } from '../types/config';

/** Company ratios as reported. Null means the source did not give the figure. */
export interface FundamentalMetrics {
  peRatio: number | null;
  /** As a ratio: 1.5 means debt is 1.5 times equity. */
  debtToEquity: number | null;
  roe: number | null;
  priceToBook: number | null;
  currentRatio: number | null;
}

/** Yahoo gives either a plain number or { raw, fmt }. */
function figure(value: any): number | null {
  const number = value !== null && typeof value === 'object' ? value.raw : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

export class FundamentalAnalysisUtils {
  private logger = createLogger('system', 'FundamentalAnalysisUtils');
  private yahooFinanceAPI: Pick<YahooFinanceAPI, 'getQuoteSummary'>;

  constructor(config: TradingAgentsConfig, yahooFinanceAPI?: Pick<YahooFinanceAPI, 'getQuoteSummary'>) {
    this.yahooFinanceAPI = yahooFinanceAPI ?? new YahooFinanceAPI(config);
  }

  /** Reported ratios for a symbol. Every figure is null when the source fails. */
  async getFundamentalMetrics(symbol: string): Promise<FundamentalMetrics> {
    let data: any = null;
    try {
      data = await this.yahooFinanceAPI.getQuoteSummary(symbol, ['summaryDetail', 'defaultKeyStatistics', 'financialData']);
    } catch (error) {
      this.logger.warn('getFundamentalMetrics', `No fundamentals for ${symbol}`, {
        symbol,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    const debtPercent = figure(data?.financialData?.debtToEquity); // Yahoo reports it as a percentage
    return {
      peRatio: figure(data?.summaryDetail?.trailingPE),
      debtToEquity: debtPercent === null ? null : debtPercent / 100,
      roe: figure(data?.financialData?.returnOnEquity),
      priceToBook: figure(data?.defaultKeyStatistics?.priceToBook),
      currentRatio: figure(data?.financialData?.currentRatio)
    };
  }
}
