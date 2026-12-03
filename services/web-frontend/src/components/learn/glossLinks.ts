/** Finds glossary words inside free text (the model write-ups) so they can be linked. Pure, no React. */

export interface GlossSegment {
  text: string
  /** Glossary entry id when this piece is a known word. */
  id?: string
}

/**
 * The phrases that mean each glossary entry when they appear in prose. Deliberately explicit: matching on
 * entry titles would link ordinary words ("call", "stop", "hold") that are not being used as terms.
 */
export const PHRASES: Record<string, string[]> = {
  rsi: ['RSI', 'relative strength index'],
  macd: ['MACD'],
  bollinger: ['Bollinger Bands', 'Bollinger Band'],
  'moving-average': ['moving average', '50-day average', '200-day average', '50-day moving average', '200-day moving average', '50 SMA', '200 SMA'],
  'support-resistance': ['support level', 'resistance level', 'support and resistance'],
  breakout: ['breakout'],
  pullback: ['pullback'],
  momentum: ['momentum'],
  oversold: ['oversold', 'overbought'],
  volume: ['trading volume'],
  volatility: ['volatility'],
  atr: ['ATR', 'average true range'],
  '52-week': ['52-week high', '52-week low'],
  'dead-cat-bounce': ['dead cat bounce'],
  'falling-knife': ['falling knife', 'catching a falling knife'],
  reversal: ['reversal'],
  downtrend: ['downtrend'],
  pe: ['P/E', 'price-to-earnings'],
  peg: ['PEG ratio'],
  eps: ['EPS', 'earnings per share'],
  roe: ['ROE', 'ROA', 'return on equity'],
  'net-margin': ['net margin', 'profit margin'],
  'gross-margin': ['gross margin'],
  'debt-equity': ['debt-to-equity', 'debt/equity'],
  liquidity: ['current ratio', 'quick ratio'],
  'cash-flow': ['free cash flow', 'cash flow'],
  'market-cap': ['market cap', 'market capitalization'],
  valuation: ['valuation'],
  dividend: ['dividend yield', 'dividend'],
  'insider-selling': ['insider selling', 'insider sales', 'insider trading'],
  mspr: ['MSPR'],
  'sec-filings': ['8-K', '10-Q', '10-K'],
  edgar: ['EDGAR'],
  doj: ['DOJ', 'Department of Justice'],
  subpoena: ['subpoena'],
  catalyst: ['catalyst'],
  overhang: ['overhang'],
  moat: ['moat'],
  slippage: ['slippage'],
  'position-sizing': ['position sizing'],
  guidance: ['guidance'],
  'short-interest': ['short interest'],
  macro: ['macro backdrop', 'macro environment'],
  sentiment: ['sentiment'],
  bearish: ['bearish'],
  bullish: ['bullish'],
  etf: ['ETF', 'ETFs'],
  drawdown: ['drawdown'],
  backtest: ['backtest'],
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

interface Matcher {
  re: RegExp
  lookup: Map<string, string>
}

let cached: Matcher | null = null

function matcher(): Matcher {
  if (cached) return cached
  const lookup = new Map<string, string>()
  for (const [id, phrases] of Object.entries(PHRASES)) for (const p of phrases) lookup.set(p.toLowerCase(), id)
  // Longest first so "dead cat bounce" wins over a shorter phrase it contains.
  const alt = [...lookup.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')
  cached = { re: new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`, 'gi'), lookup }
  return cached
}

/**
 * Splits text into plain pieces and glossary words. Each word is linked once per `seen` set, so a long
 * write-up underlines the first mention only and stays readable.
 */
export function glossSegments(text: string, seen: Set<string> = new Set()): GlossSegment[] {
  if (!text) return []
  const { re, lookup } = matcher()
  const out: GlossSegment[] = []
  let last = 0
  re.lastIndex = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const id = lookup.get(m[0].toLowerCase())
    if (!id || seen.has(id)) continue
    seen.add(id)
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: m[0], id })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/**
 * One glosser per write-up. It links each word once across the whole write-up, and gives the same answer
 * when asked about the same text again, because React renders components twice in development and a
 * second call must not find the first mentions already used up.
 */
export function createGlosser(): (text: string) => GlossSegment[] {
  const seen = new Set<string>()
  const done = new Map<string, GlossSegment[]>()
  return (text) => {
    const hit = done.get(text)
    if (hit) return hit
    const segs = glossSegments(text, seen)
    done.set(text, segs)
    return segs
  }
}
