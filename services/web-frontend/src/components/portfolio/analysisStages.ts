/** The stored pipeline text of one call, grouped in the order the analysis ran. */

export interface StageView {
  key: string
  title: string
  who: string
  text: string
}
export interface StageGroup {
  title: string
  help: string
  /** Glossary ids for the words this group uses. */
  terms: string[]
  stages: StageView[]
}

const STAGE: Record<string, { title: string; who: string }> = {
  market: { title: 'Market analyst', who: 'Reads the price chart and indicators.' },
  social: { title: 'Social analyst', who: 'Reads what people are saying online.' },
  news: { title: 'News analyst', who: 'Reads recent headlines.' },
  fundamentals: { title: 'Fundamentals analyst', who: 'Reads the company\'s financial statements.' },
  bull: { title: 'Bull researcher', who: 'Argues the case for buying.' },
  bear: { title: 'Bear researcher', who: 'Argues the case against.' },
  research_manager: { title: 'Research manager', who: 'Weighs the debate and picks a side.' },
  trader: { title: 'Trader', who: 'Turns that into a concrete plan.' },
  aggressive: { title: 'Risky analyst', who: 'Pushes for more risk.' },
  conservative: { title: 'Safe analyst', who: 'Pushes for less risk.' },
  neutral: { title: 'Neutral analyst', who: 'Looks for the middle path.' },
  pm: { title: 'Portfolio manager', who: 'Makes the final call and sets the trigger.' },
}

const GROUPS: { title: string; help: string; terms: string[]; keys: string[] }[] = [
  { title: 'The four analysts', help: 'Each reads a different kind of information and writes a report.', terms: ['moving-average', 'rsi', 'pe'], keys: ['market', 'social', 'news', 'fundamentals'] },
  { title: 'The debate', help: 'Two researchers argue opposite sides so weak points show up.', terms: ['bull-bear'], keys: ['bull', 'bear'] },
  { title: 'Manager and trader', help: 'A manager decides, then a trader makes it specific.', terms: ['trigger', 'walk-away'], keys: ['research_manager', 'trader'] },
  { title: 'The risk panel', help: 'Three voices challenge the plan from different risk appetites.', terms: ['risk-reward'], keys: ['aggressive', 'conservative', 'neutral'] },
  { title: 'The final call', help: 'The portfolio manager\'s decision, and the reasons behind it.', terms: ['call', 'hold'], keys: ['pm'] },
]

const nice = (k: string) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Groups the stored stage texts. A stage is left out only when its text is empty; unknown stages are kept under "Other". */
export function groupStages(stored: Record<string, unknown> | null | undefined): StageGroup[] {
  if (!stored) return []
  // Most stages are text; a few (the PM's parsed JSON) are structured data, shown as formatted text.
  const full: Record<string, string> = {}
  for (const [k, v] of Object.entries(stored)) {
    if (v === null || v === undefined) continue
    full[k] = typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  }
  const has = (k: string) => typeof full[k] === 'string' && full[k].trim() !== ''
  const view = (k: string): StageView => ({ key: k, title: STAGE[k]?.title ?? nice(k), who: STAGE[k]?.who ?? '', text: full[k] })
  const known = new Set(GROUPS.flatMap((g) => g.keys))
  const out: StageGroup[] = GROUPS.map((g) => ({ title: g.title, help: g.help, terms: g.terms, stages: g.keys.filter(has).map(view) })).filter((g) => g.stages.length)
  const other = Object.keys(full).filter((k) => !known.has(k) && has(k))
  if (other.length) out.push({ title: 'Other', help: 'Stored by the pipeline but not one of the named steps.', terms: [], stages: other.map(view) })
  return out
}

/** Reward for each $1 of risk, when the plan has an entry, a walk-away price and a target. */
export function rewardRisk(entry: number | null, walk: number | null, target: number | null): number | null {
  if (entry === null || walk === null || target === null) return null
  const risk = Math.abs(entry - walk)
  const reward = Math.abs(target - entry)
  return risk > 0 ? Math.round((reward / risk) * 10) / 10 : null
}

export interface IndexEntry {
  id: string
  label: string
}
export const groupId = (title: string) => `group-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

/** The sections of a pick page, in page order, for the sticky "on this page" list. */
export function pageIndex(groups: StageGroup[], hasReview: boolean, hasWhy = false): IndexEntry[] {
  return [
    ...(hasWhy ? [{ id: 'why', label: 'Why this call' }] : []),
    ...(hasReview ? [{ id: 'review', label: "Professor's review" }] : []),
    { id: 'plan', label: 'The plan' },
    ...groups.map((g) => ({ id: groupId(g.title), label: g.title })),
  ]
}

export type Verdict = 'bullish' | 'neutral' | 'bearish'
export interface LayerVerdict {
  verdict: Verdict
  confidence: number | null
  /** true when the layer wrote its own VERDICT line; false when read from an outlook or recommendation line (a guess). */
  stated: boolean
}
export interface VerdictChip {
  key: string
  title: string
  v: LayerVerdict | null
}

const WORD_TO_VERDICT: Record<string, Verdict> = {
  bullish: 'bullish', buy: 'bullish', 'strong buy': 'bullish',
  bearish: 'bearish', sell: 'bearish', 'strong sell': 'bearish',
  neutral: 'neutral', hold: 'neutral',
}
const STATED = /VERDICT:\W*(BULLISH|NEUTRAL|BEARISH)\W*(?:CONFIDENCE:\W*(\d{1,2}))?/gi
const HEUR_LINE = /(overall|outlook|recommendation|rating|proposal|verdict)/i
const HEUR_WORD = /\b(bullish|bearish|neutral|strong buy|strong sell|buy|sell|hold)\b/i

/** Mirrors tools/archive-run.py parse_verdict: the layer's own VERDICT line, else a labelled guess, else null. */
export function parseVerdict(text: string): LayerVerdict | null {
  if (!text) return null
  const all = [...text.matchAll(STATED)]
  if (all.length) {
    const m = all[all.length - 1]
    return { verdict: m[1].toLowerCase() as Verdict, confidence: m[2] ? Number(m[2]) : null, stated: true }
  }
  const lines = text.split('\n').reverse()
  for (const line of lines) {
    if (line.length < 300 && HEUR_LINE.test(line)) {
      const w = HEUR_WORD.exec(line)
      if (w) return { verdict: WORD_TO_VERDICT[w[1].toLowerCase()], confidence: null, stated: false }
    }
  }
  return null
}

/** One chip per layer in pipeline order. The portfolio manager's verdict comes from its JSON decision. */
export function verdictChips(stored: Record<string, unknown> | null | undefined): VerdictChip[] {
  if (!stored) return []
  return Object.keys(STAGE).map((key) => {
    const raw = stored[key]
    let v: LayerVerdict | null = null
    if (key === 'pm') {
      const structured = stored.pm_json ?? raw
      const obj = typeof structured === 'string' ? safeJson(structured) : structured
      const d = obj && typeof obj === 'object' ? String((obj as Record<string, unknown>).decision ?? '').toLowerCase() : ''
      const c = obj && typeof obj === 'object' ? (obj as Record<string, unknown>).confidence : null
      if (WORD_TO_VERDICT[d]) v = { verdict: WORD_TO_VERDICT[d], confidence: typeof c === 'number' && c <= 1 ? Math.round(c * 10) : null, stated: true }
      else if (typeof raw === 'string') v = parseVerdict(raw)
    } else if (typeof raw === 'string') v = parseVerdict(raw)
    return { key, title: STAGE[key].title, v }
  })
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}