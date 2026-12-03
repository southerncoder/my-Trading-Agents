import type { Pick } from '../../services/portfolio'

// ---------- Weekly review Markdown (a small, safe subset: no HTML is ever injected) ----------

export type MdBlock =
  | { type: 'h'; level: number; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

/** Splits review Markdown into headings, paragraphs, bullet lists and tables. */
export function mdBlocks(md: string): MdBlock[] {
  const out: MdBlock[] = []
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ type: 'p', text: para.join(' ') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      flush()
      out.push({ type: 'h', level: h[1].length, text: h[2].trim() })
    } else if (/^\s*[-*]\s+/.test(line)) {
      flush()
      const items: string[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, '').trim())
      i--
      out.push({ type: 'ul', items })
    } else if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      flush()
      const head = cells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
      i--
      out.push({ type: 'table', head, rows })
    } else if (!line.trim()) {
      flush()
    } else {
      para.push(line.trim())
    }
  }
  flush()
  return out
}

/** Splits text on **bold** markers: odd indexes are bold. */
export const boldParts = (text: string) => text.split(/\*\*(.+?)\*\*/g)

// ---------- Portfolio vs SPY chart ----------

export interface ChartPoint {
  x: number
  y: number
  date: string
  value: number
}

/** Pixel positions for both index lines (portfolio and SPY, 100 = start) in a w x h box with padding. */
export function chartGeometry(series: { date: string; portfolio: number; spy: number | null }[], w: number, h: number, pad: number) {
  const values = [100, ...series.map((s) => s.portfolio), ...series.flatMap((s) => (s.spy === null ? [] : [s.spy]))]
  let yMin = Math.min(...values)
  let yMax = Math.max(...values)
  const span = Math.max(yMax - yMin, 2)
  yMin -= span * 0.1
  yMax += span * 0.1
  const x = (i: number) => (series.length < 2 ? w / 2 : pad + (i * (w - 2 * pad)) / (series.length - 1))
  const y = (v: number) => pad + ((yMax - v) * (h - 2 * pad)) / (yMax - yMin)
  return {
    yMin,
    yMax,
    y,
    portfolio: series.map((s, i) => ({ x: x(i), y: y(s.portfolio), date: s.date, value: s.portfolio })),
    spy: series.flatMap((s, i) => (s.spy === null ? [] : [{ x: x(i), y: y(s.spy), date: s.date, value: s.spy }])),
  }
}

export const pathOf = (pts: ChartPoint[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

// ---------- Picks ----------

export const SOURCE_LABEL: Record<string, string> = {
  watchlist: 'Watchlist',
  screen: 'Screen',
  news: 'In the news',
  on_demand: 'You asked',
  reanalysis: 'Re-checked',
  random_draw: 'Random draw',
}
export const SOURCE_HELP: Record<string, string> = {
  watchlist: 'Stocks on your watchlist, analysed every night.',
  screen: 'Picked by a simple rule-based screen: uptrend, not stretched, analysts at Buy or better, reasonable P/E.',
  news: 'Large companies that showed up in several market headlines today.',
  on_demand: 'Analyses you asked for from this page.',
  reanalysis: 'Fresh looks at positions you hold, asked for by the exit and move rules.',
  random_draw: 'A stock drawn at random from the S&P 500 and MidCap 400 list with the Surprise me button. It is not a system pick, so it shows how the analysis does on a stock nobody chose.',
}
const ORDER = ['watchlist', 'screen', 'news', 'on_demand', 'reanalysis', 'random_draw']

export function groupPicks<T extends Pick>(picks: T[]): { source: string; picks: T[] }[] {
  const sources = [...new Set(picks.map((p) => p.source))].sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99)
  return sources.map((source) => ({ source, picks: picks.filter((p) => p.source === source) })).filter((g) => g.picks.length > 0)
}

/** What recording this pick would do, or null when it is not a trade (hold, wait, exit). */
export function pickAction(p: Pick): { kind: 'market' | 'trigger'; text: string } | null {
  if (!p.tradeable || !p.kind || !p.direction) return null
  const verb = p.direction === 'long' ? 'Buy' : 'Short'
  if (p.kind === 'market') return { kind: 'market', text: `${verb} now` }
  if (p.trigger_price === null) return null
  return { kind: 'trigger', text: `${verb} if it reaches $${p.trigger_price.toFixed(2)}` }
}

export const ALERT_LABEL: Record<string, string> = {
  stop_hit: 'Stop hit',
  target_hit: 'Target reached',
  max_hold: 'Held long enough',
  sell_call: 'Analysis says sell',
  big_move: 'Big move',
  reanalysis: 'Fresh analysis',
  order_filled: 'Order filled',
  order_expired: 'Order expired',
  order_failed: 'Order failed',
  risk_position: 'Position too big',
  risk_sector: 'Sector too heavy',
  risk_drawdown: 'Down from peak',
}

/** Short tag and one-line description for each kind of portfolio. */
const KIND_INFO: Record<string, { tag: string | null; label: string }> = {
  owner: { tag: null, label: 'Owner portfolio' },
  shadow: { tag: 'shadow', label: 'System shadow' },
  baseline: { tag: 'baseline', label: 'Follows every call' },
  random: { tag: 'random', label: 'Random control (picks by chance)' },
}

export const kindInfo = (kind: string) => KIND_INFO[kind] ?? { tag: kind, label: `${kind} portfolio (runs by itself)` }

/** The one-paragraph "what is this portfolio" text for each kind, so a control never reads like the thing it controls. */
export function portfolioIntro(kind: string, rules: { follow_shares?: number; max_hold_days?: number }): string {
  switch (kind) {
    case 'owner':
      return 'Your paper portfolio. You record trades; the nightly run checks each exit plan and the limits and raises alerts.'
    case 'baseline': {
      const n = rules.follow_shares ?? 1
      return `Baseline: follows every call by itself, buying ${n} share${n === 1 ? '' : 's'} on a buy call (now, or at the trigger) and selling the same on a sell call. No stops or targets, so each position's trades show exactly what following the advice did.`
    }
    case 'random':
      return `Random control: each night it buys as many stocks as the system picked (at least five), drawn at random from the same list the system chooses from (the S&P 500 and S&P MidCap 400, plus the watchlist), all the same size, and sells each after ${rules.max_hold_days ?? 10} trading days. It reads no analysis and has no stops or targets, so it shows what chance alone earns. The system's picks have to beat it.`
    default:
      return 'Shadow portfolio: takes every pick at the same size and exits by the rules, so it shows what the system would do on its own.'
  }
}

/** Closed trades needed on each side before a gap between the system and chance means much. */
export const CHANCE_MIN_TRADES = 20

export function chanceVerdict(system: { returnPct: number; closed: number }, random: { returnPct: number; closed: number }): { enough: boolean; text: string } {
  if (system.closed < CHANCE_MIN_TRADES || random.closed < CHANCE_MIN_TRADES) {
    return {
      enough: false,
      text: `Too few finished trades to be sure (${system.closed} system, ${random.closed} random; about ${CHANCE_MIN_TRADES} each are needed). A gap now could easily be luck.`,
    }
  }
  const gap = system.returnPct - random.returnPct
  if (Math.abs(gap) < 0.5) return { enough: true, text: 'The system picks and random picks did about the same: no real difference yet.' }
  return { enough: true, text: `System picks are ${gap > 0 ? 'ahead of' : 'behind'} random by ${Math.abs(gap).toFixed(1)} points.` }
}
