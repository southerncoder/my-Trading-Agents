import type { Pick } from '../../services/portfolio'
import type { Watchlist, WatchStock } from '../../services/nightly'

type Pending = Watchlist['pending']

/**
 * Saved analyses of stocks you asked for (typed in, or Surprise me), shaped like watchlist stocks so the stock board
 * can draw them. Anything already on the watchlist, or waiting to be added to it, is left out.
 */
export function onDemandStocks(picks: Pick[], watchlistTickers: string[], pending: Pending): WatchStock[] {
  const hidden = new Set([
    ...watchlistTickers.map((t) => t.toUpperCase()),
    ...pending.filter((p) => p.action === 'add').map((p) => p.ticker.toUpperCase()),
  ])
  return picks
    .filter((p) => !hidden.has(p.ticker.toUpperCase()))
    .map((p) => ({
      ticker: p.ticker,
      list: 'core' as const,
      cadence: 'paused' as const,
      lesson: p.source === 'random_draw' ? 'Surprise me' : null,
      latest: { date: p.run_date, price: p.price ?? 0, label: p.label, decision: p.decision, confidence: p.confidence ?? 0, trigger_price: p.trigger_price },
    }))
}
