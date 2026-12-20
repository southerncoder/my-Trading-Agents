import { requiredEnv } from '../../config/required-env';
import { GovernmentDataClient, type RegulatorySummary } from '../../clients/government-data-client';
import { createLogger } from '../../utils/enhanced-logger';

const logger = createLogger('agent', 'RegulatoryFlags');

type Fetcher = (ticker: string, asOf: string) => Promise<RegulatorySummary>;

let client: GovernmentDataClient | null = null;
function defaultFetcher(): Fetcher {
  // The first call per company reads up to 25 insider filings and two agency APIs; allow for it.
  client ??= new GovernmentDataClient({ baseUrl: requiredEnv('GOVERNMENT_DATA_URL'), timeout: 90000 });
  return (ticker, asOf) => client!.getRegulatory(ticker, asOf);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Flags the analyst is actually shown: information-only items stay on the stock page and are not in the prompt. */
export const deliveredFlagCount = (flags: Array<{ level: string }>): number => flags.filter((f) => f.level === 'alert' || f.level === 'watch').length;

/**
 * Regulatory flags for the fundamentals analyst: alerts and watch items from the last 90 days, each with the reason
 * it matters. Empty when there is nothing to alert or watch (a quiet company adds nothing to the prompt). Never
 * throws: an outage is stated so the analyst does not read silence as "all clear".
 */
export async function regulatoryFlagsBlock(ticker: string, tradeDate: string, fetcher: Fetcher = defaultFetcher()): Promise<string> {
  const asOf = DATE.test(tradeDate) ? tradeDate : new Date().toISOString().slice(0, 10);
  try {
    const r = await fetcher(ticker, asOf);
    // The run archive (tools/archive-run.py) reads this line to record what was flagged for the analyst.
    logger.info('regulatoryFlagsBlock', 'Regulatory flags delivered', { ticker, asOf, level: r.level, flags: deliveredFlagCount(r.flags) });
    const note = r.notes?.length ? `REGULATORY FLAGS: some sources could not be checked this time (${r.notes.join(', ')}); absence of a flag is not proof of none.` : '';
    return [r.text ?? '', note].filter(Boolean).join('\n');
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 404) {
      logger.info('regulatoryFlagsBlock', 'Regulatory flags delivered', { ticker, asOf, level: 'none', flags: 0, noFiler: true });
      return '';
    }
    logger.warn('regulatoryFlagsBlock', 'Regulatory flags unavailable', { ticker, asOf, status, reason: error instanceof Error ? error.message.slice(0, 120) : String(error) });
    return `REGULATORY FLAGS: could not be checked (${error instanceof Error ? error.message.slice(0, 120) : String(error)}). Say in your report that regulatory filings were not checked.`;
  }
}
