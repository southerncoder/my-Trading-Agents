/** Command line and function keys for the Terminal layout. Pure, so it can be tested. */

export type Command =
  | { kind: 'go'; path: string }
  | { kind: 'help' }
  | { kind: 'empty' }
  | { kind: 'unknown'; text: string }

const PAGES: Record<string, string> = {
  today: '/',
  home: '/',
  picks: '/picks',
  portfolios: '/portfolios',
  portfolio: '/portfolios',
  stocks: '/stocks',
  watchlist: '/stocks',
  results: '/results',
  'results by source': '/results',
  reviews: '/reviews',
  review: '/reviews',
  'weekly review': '/reviews',
  scorecard: '/scorecard',
  platform: '/platform',
  glossary: '/glossary',
  dashboard: '/dashboard',
  analysis: '/analysis',
  backtesting: '/backtesting',
  history: '/history',
}

const TICKER = /^[A-Za-z]{1,5}([.-][A-Za-z])?$/

export function parseCommand(input: string): Command {
  const text = input.trim().replace(/\s+/g, ' ')
  if (!text) return { kind: 'empty' }
  const lower = text.toLowerCase()
  if (lower === 'help' || lower === '?') return { kind: 'help' }

  const page = PAGES[lower] ?? PAGES[lower.replace(/^go /, '')]
  if (page) return { kind: 'go', path: page }

  const symbol = lower.replace(/^(stock|go) /, '')
  if (TICKER.test(symbol)) return { kind: 'go', path: `/stock/${symbol.toUpperCase()}` }
  return { kind: 'unknown', text }
}

export interface FunctionKey {
  key: string
  label: string
  href: string
}

/** F5 refresh, F6 address bar, F10 menu, F11 fullscreen and F12 dev tools are left alone on purpose. */
export const FUNCTION_KEYS: FunctionKey[] = [
  { key: 'F1', label: 'Today', href: '/' },
  { key: 'F2', label: 'Picks', href: '/picks' },
  { key: 'F3', label: 'Portfolios', href: '/portfolios' },
  { key: 'F4', label: 'Stocks', href: '/stocks' },
  { key: 'F7', label: 'Results', href: '/results' },
  { key: 'F8', label: 'Review', href: '/reviews' },
  { key: 'F9', label: 'Glossary', href: '/glossary' },
]
