/** Plain-English meanings of the words this site uses, each with where it shows up. Linked from the charts. */

export interface Entry {
  id: string
  term: string
  short: string
  long: string
  example?: string
  seeAlso?: string[]
  /** Beginner-friendly pages to learn the word properly. */
  sources?: { name: string; url: string }[]
  /** True for words that mean something specific in this app, so no outside page defines them. */
  appWord?: boolean
}

export const GLOSSARY: Entry[] = [
  {
    id: 'call',
    term: 'Call',
    short: 'What the nightly analysis says to do with a stock tonight.',
    long: 'Each night every stock gets one call: Buy now, Buy if price reaches trigger, Wait, Keep, Trim or Exit. It comes from the final step of the pipeline (the portfolio manager) after the analysts, the bull and bear debate, the trader and the risk team have had their say.',
    seeAlso: ['trigger', 'walk-away', 'confidence'],
    appWord: true,
  },
  {
    id: 'trigger',
    term: 'Trigger',
    short: 'The price a "Buy if price reaches trigger" call waits for before buying.',
    long: 'A trigger below the price is a pullback: wait for a dip to buy cheaper. A trigger above the price is a breakout: wait for the price to prove itself by climbing through a level. If the price never reaches it in time, the order expires and nothing is bought.',
    example: 'KO at $97 with a trigger of $94.60 buys only if KO falls to $94.60.',
    seeAlso: ['walk-away', 'atr'],
    sources: [{ name: 'Investor.gov (SEC): Types of orders', url: 'https://www.investor.gov/introduction-investing/investing-basics/how-stock-markets-work/types-orders' }],
  },
  {
    id: 'walk-away',
    term: 'Walk-away price',
    short: 'The price at which the idea is dropped.',
    long: 'If the price falls to the walk-away before the trigger is reached, the waiting order is cancelled; after buying, it works like a stop-loss. The gap between the entry and the walk-away is the "room" a trade has before it is wrong.',
    seeAlso: ['trigger', 'stop'],
    sources: [{ name: 'SEC bulletin: Stop orders', url: 'https://www.investor.gov/additional-resources/news-alerts/alerts-bulletins/investor-bulletin-stop-stop-limit-trailing-stop' }],
  },
  {
    id: 'stop',
    term: 'Stop and target',
    short: 'The prices that close a position at a loss (stop) or take the profit (target).',
    long: 'Every position in the shadow and your own portfolios has an exit plan: sell if the price falls to the stop, sell if it rises to the target, and review after a number of trading days.',
    seeAlso: ['walk-away'],
    sources: [{ name: 'SEC bulletin: Stop orders', url: 'https://www.investor.gov/additional-resources/news-alerts/alerts-bulletins/investor-bulletin-stop-stop-limit-trailing-stop' }, { name: 'SoFi Learn: Risk-reward ratio', url: 'https://www.sofi.com/learn/content/risk-reward-ratio/' }],
  },
  {
    id: 'atr',
    term: 'Typical day (ATR)',
    short: 'How far the stock usually moves in one day, in dollars.',
    long: 'The average true range over the last 14 days. Dividing a distance by it turns dollars into "typical days": a trigger 0.5 typical days away could fire on an ordinary day; one 4 typical days away needs a real move.',
    example: 'A $2 ATR and a trigger $1 away: half a typical day.',
    seeAlso: ['trigger'],
    sources: [{ name: 'StockCharts ChartSchool: ATR', url: 'https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/average-true-range-atr' }],
  },
  {
    id: 'vs-spy',
    term: 'Against SPY (excess return)',
    short: 'A stock\'s return minus SPY\'s return over the same days.',
    long: 'SPY is a fund that holds the S&P 500, so it stands for "the market". Comparing with it over the same days removes the market\'s own move: if everything fell 3% and the stock fell 1%, the call did 2% better than the market even though it lost money.',
    example: 'Stock +1.5%, SPY +2.0% over the same days: -0.5% against SPY.',
    seeAlso: ['horizon'],
    sources: [{ name: 'Investor.gov (SEC): ETFs', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/mutual-funds-and-exchange-traded-2' }],
  },
  {
    id: 'horizon',
    term: 'Horizon',
    short: 'How many trading days after the call a result is measured.',
    long: 'The scorecard measures every call after 1, 3 and 5 trading days. Longer horizons say more about the call and less about one day\'s noise, but take longer to arrive, so they rest on fewer calls at first.',
    seeAlso: ['vs-spy', 'sample'],
    appWord: true,
  },
  {
    id: 'confidence',
    term: 'Confidence',
    short: 'How sure the model said it was, from 0 to 100%.',
    long: 'The number is the model\'s own statement, not a measured probability. It is "calibrated" only once surer calls are shown to do better; the scorecard\'s confidence chart is where that is checked. Until then, read it as a ranking at most.',
    seeAlso: ['sample'],
    appWord: true,
  },
  {
    id: 'sample',
    term: 'Sample size',
    short: 'How many results a number rests on.',
    long: 'An average of three calls can swing wildly on one surprise; an average of a hundred barely moves. Faded bars on this site mark numbers that rest on too few results (under 10 calls, or under 3 per stock) to lean on.',
    seeAlso: ['horizon'],
    appWord: true,
  },
  {
    id: 'drawdown',
    term: 'Drawdown',
    short: 'The drop from a portfolio\'s highest value to a later low.',
    long: 'The worst drop from a peak measures how painful a strategy is to hold, which matters as much as where it ends up. Two portfolios with the same return can have very different drawdowns.',
    sources: [{ name: 'CFI: Maximum drawdown', url: 'https://corporatefinanceinstitute.com/resources/capital_markets/maximum-drawdown/' }],
  },
  {
    id: 'shadow',
    term: 'Shadow portfolio',
    short: 'A paper portfolio that takes every pick by itself, at the same size.',
    long: 'It buys each tradeable pick from the nightly sources ($2,000 each) and exits by fixed rules, so it shows what the system would do with no human choices. Your own portfolios are compared with it, and the results by source are measured on it.',
    seeAlso: ['baseline'],
    appWord: true,
  },
  {
    id: 'random-control',
    term: 'Random control',
    short: 'A paper portfolio that picks stocks by chance, to show what luck alone would earn.',
    long: 'Each night it draws as many stocks as the system picked (at least 5) at random from the same list the system chooses from (S&P 500, S&P MidCap 400 and the watchlist), buys $2,000 of each at the next open, and sells after 10 trading days with no stops, no targets and no alerts. If the system\'s picks cannot beat it over many trades, the analysis is not adding anything beyond luck.',
    seeAlso: ['shadow', 'sample'],
    appWord: true,
  },
  {
    id: 'baseline',
    term: 'Baseline portfolio',
    short: 'A paper portfolio that follows every call literally, one share at a time.',
    long: 'A buy call buys one share (now, or at the trigger), an Exit call sells the whole position and a Trim call sells one share. It has no stops or targets, so its trades show exactly what obeying the calls did.',
    seeAlso: ['shadow'],
    appWord: true,
  },
  {
    id: 'backtest',
    term: 'Backtest',
    short: 'Replaying past calls on real past prices with fixed rules.',
    long: 'It answers "what if I had followed the calls?" without risking money. Its traps: a short history can fit one market mood, rules chosen after seeing results flatter themselves, and fees and slippage are left out here.',
    seeAlso: ['sample'],
    appWord: true,
  },
  {
    id: 'pipeline',
    term: 'The analysis pipeline',
    short: 'The steps every nightly analysis runs through.',
    long: 'Four analysts (market and technicals, news, social sentiment, fundamentals from SEC filings) write reports; a bull and a bear researcher argue; a research manager decides; a trader turns it into a plan; three risk analysts (risky, safe, neutral) challenge it; the portfolio manager makes the final call. The Professor then explains it in plain English.',
    seeAlso: ['call'],
    appWord: true,
  },
  {
    id: 'market-order',
    term: 'Market order (at the next open)',
    short: 'Buy at whatever the price is when trading starts.',
    long: "A market order is filled at the next available price, not a price you choose. Orders placed after the close wait for the next open, so the price you get can differ from last night's close.",
    seeAlso: ['trigger'],
    sources: [{ name: 'Investor.gov (SEC): Types of orders', url: 'https://www.investor.gov/introduction-investing/investing-basics/how-stock-markets-work/types-orders' }],
  },
  {
    id: 'risk-reward',
    term: 'Reward against risk',
    short: 'What you could make if right, for each $1 you could lose if wrong.',
    long: 'Compare the distance from the entry to the target (the reward) with the distance from the entry to the walk-away price (the risk). A plan that risks $1 to make $2 can be wrong more often than right and still come out ahead.',
    seeAlso: ['walk-away', 'stop'],
    sources: [{ name: 'SoFi Learn: Risk-reward ratio', url: 'https://www.sofi.com/learn/content/risk-reward-ratio/' }],
  },
  {
    id: 'breakout',
    term: 'Breakout',
    short: 'Price rises past a level it kept failing at.',
    long: 'A breakout trigger sits above the price. Buying it means waiting for proof that buyers are strong enough to push through, at the cost of a higher entry. Breakouts that fade straight back are called false breakouts.',
    seeAlso: ['trigger', 'pullback', 'support-resistance'],
    sources: [{ name: 'Nasdaq glossary: Breakout', url: 'https://www.nasdaq.com/glossary/b/breakout' }],
  },
  {
    id: 'pullback',
    term: 'Pullback (buy the dip)',
    short: 'A short drop inside an uptrend.',
    long: 'A pullback trigger sits below the price. Buying it means a cheaper entry, if the uptrend holds. The risk is that the dip is the start of a bigger fall, which is why there is a walk-away price.',
    seeAlso: ['trigger', 'breakout'],
    sources: [{ name: 'Schwab: How to buy the dip', url: 'https://www.schwab.com/learn/story/how-to-buy-dip' }],
  },
  {
    id: 'support-resistance',
    term: 'Support and resistance',
    short: 'Prices where buying (support) or selling (resistance) has stopped moves before.',
    long: 'Traders watch these levels because many people remember them. A swing low is a recent low point and often used as support. Levels are guides, not guarantees.',
    seeAlso: ['breakout'],
    sources: [{ name: 'StockCharts ChartSchool: Support and resistance', url: 'https://chartschool.stockcharts.com/table-of-contents/chart-analysis/support-and-resistance' }],
  },
  {
    id: 'moving-average',
    term: '50-day and 200-day average',
    short: 'The average closing price over that many days; a simple read of the trend.',
    long: 'A price above its 200-day average is usually called an uptrend; below it, a downtrend. The 50-day average reacts faster than the 200-day.',
    sources: [{ name: 'StockCharts ChartSchool: Moving averages', url: 'https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/moving-averages-simple-and-exponential' }],
  },
  {
    id: 'rsi',
    term: 'RSI (Relative Strength Index)',
    short: 'A 0 to 100 gauge of how fast price has moved.',
    long: 'Above 70 is called overbought (rose quickly, may cool off); below 30 is called oversold. It describes speed, not value, and strong trends can stay overbought for a long time.',
    sources: [{ name: 'StockCharts ChartSchool: RSI', url: 'https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/relative-strength-index-rsi' }],
  },
  {
    id: 'volume',
    term: 'Volume',
    short: 'How many shares changed hands.',
    long: 'Big moves on big volume carry more weight than the same move on thin volume, because more buyers and sellers agreed on the new price.',
    seeAlso: ['breakout'],
    sources: [{ name: 'Schwab: Volume as an indicator', url: 'https://www.schwab.com/learn/story/trading-volume-as-market-indicator' }],
  },
  {
    id: 'pe',
    term: 'P/E (price-to-earnings)',
    short: 'Share price divided by a year of profit per share.',
    long: 'A high P/E means buyers expect profits to grow; a low one can mean a bargain or a business in trouble. Compare it with similar companies, not with everything.',
    sources: [{ name: 'Finimize: P/E ratio', url: 'https://finimize.com/glossary/price-to-earnings-pe-ratio' }],
  },
  {
    id: 'bull-bear',
    term: 'Bull and bear',
    short: 'Someone expecting prices to rise (bull) or fall (bear).',
    long: 'The bull and bear researchers in the analysis argue each side. The words also describe markets: a bull market is a long rise, a bear market a long fall.',
    seeAlso: ['pipeline'],
    sources: [{ name: 'Fidelity: Bull vs bear markets', url: 'https://www.fidelity.com/learning-center/smart-money/bear-vs-bull-market' }],
  },
  {
    id: 'etf',
    term: 'SPY, ETFs and the S&P 500',
    short: 'SPY is a fund that tracks the S&P 500, 500 large US companies.',
    long: 'An exchange-traded fund (ETF) is a basket of investments that trades like one stock. This site uses SPY as the yardstick for "the market".',
    seeAlso: ['vs-spy'],
    sources: [{ name: 'Investor.gov (SEC): ETFs', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/mutual-funds-and-exchange-traded-2' }],
  },
  {
    id: 'paper-trading',
    term: 'Paper trading',
    short: 'Trading with pretend money.',
    long: 'Every trade in this app is paper: no real orders are ever sent to a broker.',
    seeAlso: ['shadow'],
    appWord: true,
  },
  {
    id: 'hold',
    term: 'HOLD and wait for trigger',
    short: "Don't buy today; buy only if the price reaches the trigger before it expires.",
    long: 'The call for most picks. It means the idea is interesting but the price is not right yet.',
    seeAlso: ['trigger', 'call'],
    appWord: true,
  },
]

export const ENTRY = Object.fromEntries(GLOSSARY.map((e) => [e.id, e])) as Record<string, Entry>

/**
 * The Professor's first question depends on the call: why buy now, why wait for the trigger, why sell, or
 * why do nothing yet. (The stored key stays why_not_before_flag for every call.)
 */
export function timingTitle(label: string | null | undefined): string {
  const l = (label ?? '').toLowerCase()
  if (/trigger/.test(l)) return 'Why wait for the trigger?'
  if (/exit|trim|sell|reduce/.test(l)) return 'Why sell now?'
  if (/buy now|short \(/.test(l)) return 'Why act now?'
  return 'Why not act yet?'
}
