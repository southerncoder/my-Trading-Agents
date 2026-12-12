/**
 * Pages where the Learning / Detailed switch does something: each renders a chart guide, an intro note or a fold that
 * follows the mode. Everywhere else the switch is hidden, because a control that does nothing only confuses.
 * modePages.test.ts reads the page sources and fails when this table and the code disagree.
 */
export const MODE_PAGES: Record<string, string> = {
  Today: '/',
  Stocks: '/stocks',
  Stock: '/stock',
  Picks: '/picks',
  PickDetail: '/picks',
  Portfolios: '/portfolios',
  Portfolio: '/portfolios',
  Results: '/scorecard',
  Scorecard: '/scorecard',
  Platform: '/platform',
  Backtesting: '/scorecard',
  DevInfographics: '/dev/infographics', // development build only
}

const ROUTES = [...new Set(Object.values(MODE_PAGES))]

export function modeAffectsPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return ROUTES.some((r) => (r === '/' ? path === '/' : path === r || path.startsWith(`${r}/`)))
}
