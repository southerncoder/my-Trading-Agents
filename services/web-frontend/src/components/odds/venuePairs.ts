import { venueOf, type OddsMarketLike } from './oddsModel'

/**
 * The same bet on both venues. Only curated kinds whose settlement rules were read on both sides (2026-12-18) are paired,
 * from their exact question wording. There is no fuzzy title matching: a wrong pair is worse than none.
 */

/** From this gap, in points, the venues are said to disagree. */
export const DISAGREE_POINTS = 5

export interface PairRow<M extends OddsMarketLike = OddsMarketLike> {
  label: string
  polymarket: M
  kalshi: M
  /** Chance of Yes on each venue, whichever side the card shows. */
  chance: { polymarket: number; kalshi: number }
  gap: number
  thin: boolean
}
export interface VenuePair<M extends OddsMarketLike = OddsMarketLike> {
  key: string
  title: string
  rows: PairRow<M>[]
  /** Set when the two bets are close but do not settle on the same rules, so a gap is not a disagreement. */
  rulesNote: string | null
}

interface BetKey { key: string; title: string; outcome: string; order: number; rulesNote: string | null }

const FED_OUTCOMES: Record<string, { outcome: string; order: number }> = {
  'hike>25': { outcome: 'Hike more than 25 bps', order: 0 },
  hike25: { outcome: 'Hike 25 bps', order: 1 },
  hold: { outcome: 'No change', order: 2 },
  cut25: { outcome: 'Cut 25 bps', order: 3 },
  'cut>25': { outcome: 'Cut more than 25 bps', order: 4 },
}

const POLY_MOVE = /^Will the Fed (increase|decrease) interest rates by (25|50\+) bps after the ([A-Z][a-z]+ \d{4}) meeting\?$/
const POLY_HOLD = /^Will there be no change in Fed interest rates after the ([A-Z][a-z]+ \d{4}) meeting\?$/
const KALSHI_MOVE = /^Will the Federal Reserve (Hike|Cut) rates by (0|25|>25)bps at their ([A-Z][a-z]+ \d{4}) meeting\?$/

function fedMove(m: OddsMarketLike): { move: string; meeting: string } | null {
  if (venueOf(m) === 'kalshi') {
    const k = KALSHI_MOVE.exec(m.question)
    return k && { move: k[2] === '0' ? 'hold' : k[1].toLowerCase() + k[2], meeting: k[3] }
  }
  const hold = POLY_HOLD.exec(m.question)
  if (hold) return { move: 'hold', meeting: hold[1] }
  const p = POLY_MOVE.exec(m.question)
  // Polymarket rounds odd moves up to the next 25, so its "50+" is Kalshi's "more than 25".
  return p && { move: (p[1] === 'increase' ? 'hike' : 'cut') + (p[2] === '25' ? '25' : '>25'), meeting: p[3] }
}

function fedBet(m: OddsMarketLike): BetKey | null {
  const f = fedMove(m)
  return f && { key: 'fed ' + f.meeting, title: 'Fed meeting, ' + f.meeting, ...FED_OUTCOMES[f.move], rulesNote: null }
}

/** Years whose rules were read on both venues; a later year is paired only after someone reads its rules. */
const RECESSION_NOTES: Record<string, string> = {
  2026: 'Not quite the same bet: both pay on two straight quarters of falling GDP, but Polymarket also pays if the NBER declares a recession.',
  2027: 'Not quite the same bet: both pay on two straight quarters of falling GDP, but Polymarket also pays if the NBER declares a recession, and it counts quarters back to 2025 where Kalshi starts at Q4 2026. So Polymarket should read a little higher.',
}

function recessionBet(m: OddsMarketLike): BetKey | null {
  const wording = venueOf(m) === 'kalshi' ? /^Will there be a recession in (\d{4})\?$/ : /^US recession by end of (\d{4})\?$/
  const year = wording.exec(m.question)?.[1]
  const rulesNote = year ? RECESSION_NOTES[year] : undefined
  return rulesNote ? { key: 'recession ' + year, title: 'US recession by end of ' + year, outcome: 'Recession', order: 0, rulesNote } : null
}

/** The chance of Yes, whichever side the card shows; null when the bet is not a yes/no one. */
const yesChance = (m: OddsMarketLike): number | null => (m.leading === 'Yes' ? m.probability : m.leading === 'No' ? 1 - m.probability : null)

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/** Bets found on both venues, one row per outcome both have. */
export function venuePairs<M extends OddsMarketLike>(markets: M[]): VenuePair<M>[] {
  const bets = new Map<string, { bet: BetKey; polymarket?: M; kalshi?: M }>()
  for (const m of markets) {
    const bet = fedBet(m) ?? recessionBet(m)
    if (!bet) continue
    const id = bet.key + '|' + bet.outcome
    const seen = bets.get(id) ?? { bet }
    seen[venueOf(m)] ??= m
    bets.set(id, seen)
  }
  const out = new Map<string, VenuePair<M>>()
  for (const { bet, polymarket, kalshi } of [...bets.values()].sort((a, b) => a.bet.order - b.bet.order)) {
    if (!polymarket || !kalshi) continue
    const p = yesChance(polymarket)
    const k = yesChance(kalshi)
    if (p === null || k === null) continue
    // A Fed meeting is one date; Polymarket's is stored a day later (UTC). Anything further apart is not the same meeting.
    if (bet.key.startsWith('fed ') && !(polymarket.ends && kalshi.ends && daysApart(polymarket.ends, kalshi.ends) <= 1)) continue
    const pair = out.get(bet.key) ?? { key: bet.key, title: bet.title, rows: [], rulesNote: bet.rulesNote }
    pair.rows.push({
      label: bet.outcome, polymarket, kalshi, chance: { polymarket: p, kalshi: k }, thin: polymarket.thin || kalshi.thin,
      // Float noise is cut first, so 60.5 against 56 rounds the same way every time.
      gap: Math.round(Number((Math.abs(p - k) * 100).toFixed(6))),
    })
    out.set(bet.key, pair)
  }
  // In the order the topic lists them.
  const listed = [...bets.values()].map((b) => b.bet.key)
  return [...out.values()].sort((a, b) => listed.indexOf(a.key) - listed.indexOf(b.key))
}

export const fmtGap = (n: number): string => `${n} pt${n === 1 ? '' : 's'}`

/** What the gaps add up to, in words. Only a wide gap between two well-funded bets on the same rules is a disagreement. */
export function pairVerdict(pair: Pick<VenuePair, 'rows' | 'rulesNote'>): { disagree: boolean; text: string } {
  const widest = (rows: PairRow[]) => Math.max(0, ...rows.map((r) => r.gap))
  const gap = widest(pair.rows)
  if (pair.rulesNote) return { disagree: false, text: `${fmtGap(gap)} apart, but the rules differ` }
  const solid = widest(pair.rows.filter((r) => !r.thin))
  if (solid >= DISAGREE_POINTS) return { disagree: true, text: `Venues disagree: ${fmtGap(solid)}` }
  if (gap >= DISAGREE_POINTS) return { disagree: false, text: `${fmtGap(gap)} apart, but one side is thin` }
  return { disagree: false, text: `Venues agree (largest gap ${fmtGap(gap)})` }
}
