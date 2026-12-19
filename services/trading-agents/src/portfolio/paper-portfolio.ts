/**
 * The paper portfolio that calls are sized against, read from the portfolio service. Which one is a setting:
 * POSITION_SIZING_PORTFOLIO holds a kind (shadow, owner, baseline, random) or a portfolio number.
 */
import axios from 'axios';

export interface PaperRules {
  position_size: number;
  max_position_pct: number;
  max_sector_pct: number;
  max_open_positions: number;
  follow_shares?: number;
}

export interface PaperPosition {
  ticker: string;
  direction: 'long' | 'short';
  quantity: number;
  avgCost: number;
  mark: number;
  value: number;
  sector: string | null;
}

export interface PaperPortfolio {
  id: number;
  name: string;
  kind: string;
  equity: number;
  /** Cash that can be spent: the proceeds of a short sale are owed back. */
  buyingPower: number;
  maxDrawdown: number;
  rules: PaperRules;
  positions: PaperPosition[];
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Throws with the reason when no portfolio is chosen, found or readable. */
export async function loadPaperPortfolio(): Promise<PaperPortfolio> {
  const url = process.env.PORTFOLIO_URL?.replace(/\/$/, '');
  const choice = process.env.POSITION_SIZING_PORTFOLIO?.trim();
  if (!url || !choice) throw new Error('no portfolio is set (PORTFOLIO_URL and POSITION_SIZING_PORTFOLIO)');

  const read = async (path: string): Promise<any> => {
    try {
      return (await axios.get(`${url}${path}`, { timeout: 15000 })).data?.data;
    } catch (error) {
      throw new Error(`the portfolio service did not answer (${error instanceof Error ? error.message : String(error)})`, { cause: error });
    }
  };

  const all = await read('/portfolios');
  const found = Array.isArray(all) ? all.find((p) => String(p.id) === choice || p.kind === choice) : undefined;
  if (!found) throw new Error(`there is no active portfolio "${choice}"`);
  const rows = await read(`/portfolios/${found.id}/positions?status=open`);
  const rules: PaperRules = found.rules;
  if (!positive(found.equity) || !Number.isFinite(found.cash) || !Array.isArray(rows) ||
    ![rules?.position_size, rules?.max_position_pct, rules?.max_sector_pct, rules?.max_open_positions].every(positive)) {
    throw new Error(`the figures of portfolio "${choice}" are incomplete`);
  }

  const positions: PaperPosition[] = rows.map((r) => ({
    ticker: r.ticker, direction: r.direction, quantity: r.quantity, avgCost: r.avg_cost, mark: r.mark, value: r.market_value, sector: r.sector ?? null
  }));
  const owed = positions.filter((p) => p.direction === 'short').reduce((sum, p) => sum + p.quantity * p.avgCost, 0);
  return {
    id: found.id, name: found.name, kind: found.kind, equity: found.equity, buyingPower: found.cash - 2 * owed,
    maxDrawdown: (found.maxDrawdownPct ?? 0) / 100, rules, positions
  };
}
