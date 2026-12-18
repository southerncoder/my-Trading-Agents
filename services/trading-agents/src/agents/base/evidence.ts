import { AgentState } from '../../types/agent-states';

const UNAVAILABLE_PATTERNS = [
  /data acquisition failed/i,
  /data source connection failed/i,
  /not assessable/i,
  /\b(news|social|market|fundamentals?) data unavailable\b/i,
];

export function isUnavailable(report?: string): boolean {
  const text = (report ?? '').trim();
  if (text.length < 40) return true;
  if (UNAVAILABLE_PATTERNS.some(re => re.test(text))) return true;
  // Many "not available" mentions only mean a failed report when the report is also short;
  // a long report with some missing indicators (IV, MACD, ...) is still usable.
  return text.length < 1500 && (text.match(/not available/gi) ?? []).length >= 6;
}

export interface DataQuality {
  market: boolean;
  news: boolean;
  fundamentals: boolean;
  social: boolean;
  /** true when any of market/news/fundamentals is unavailable */
  criticalMissing: boolean;
  missing: string[];
  /** Yahoo's closes disagree with Marketstack's (the market report starts with the cross-check line). */
  priceMismatch: boolean;
}

export function assessDataQuality(state: Partial<AgentState>): DataQuality {
  const market = !isUnavailable(state.market_report);
  const news = !isUnavailable(state.news_report);
  const fundamentals = !isUnavailable(state.fundamentals_report);
  const social = !isUnavailable(state.sentiment_report);
  const missing = [
    !market && 'market',
    !news && 'news',
    !fundamentals && 'fundamentals',
    !social && 'social',
  ].filter(Boolean) as string[];
  const priceMismatch = /PRICE CROSS-CHECK: MISMATCH/.test(state.market_report ?? '');
  return { market, news, fundamentals, social, criticalMissing: !(market && news && fundamentals), missing, priceMismatch };
}

/** Evidence appended to risk / PM / trader prompts. Kept short for the 16k context. */
export function buildEvidenceBlock(state: Partial<AgentState>, maxPerReport = 1800): string {
  const q = assessDataQuality(state);
  const section = (title: string, text?: string) =>
    `### ${title}\n${(text ?? 'not available').slice(0, maxPerReport)}`;
  return (
    '\n\n---\nANALYST EVIDENCE (use only this; do not invent figures):\n' +
    section('Market report', state.market_report) + '\n' +
    section('News report', state.news_report) + '\n' +
    section('Fundamentals report', state.fundamentals_report) + '\n' +
    section('Social sentiment report', state.sentiment_report) + '\n' +
    `DATA QUALITY: ${q.missing.length ? 'UNAVAILABLE -> ' + q.missing.join(', ') + '. Do not claim conclusions that depend on missing data; lower confidence accordingly.' : 'all reports available'}\n` +
    (q.priceMismatch ? 'PRICE WARNING: two price sources disagree on recent closes (see the market report). Treat every price level as uncertain and lower confidence.\n' : '')
  );
}

/** Shared output rules appended to debate / planning prompts: short, sourced, honest about unverified claims. */
export function outputDiscipline(maxWords: number): string {
  return (
    '\n\nOUTPUT RULES:\n' +
    `- Maximum ${maxWords} words. Use short bullet points; no preamble and no repeated restatement of the inputs.\n` +
    `- Tag every figure with its source in brackets: [market], [news], [fundamentals] or [social]${adjustmentOn('odds') ? ' (or [odds] for prediction-market prices)' : ''}. Do not use figures that are not in the supplied reports.\n` +
    '- Label any news item you rely on as confirmed (primary source or several outlets) or unconfirmed. Never present an unconfirmed item as fact.\n' +
    '- If a report is marked UNAVAILABLE or a figure is missing, say so plainly instead of guessing.\n' +
    '- Address the opposing arguments directly by naming the specific point you are answering.'
  );
}

/**
 * Every layer states its own verdict in one fixed line, so each layer's call is stored as data (not guessed from prose later).
 * tools/archive-run.py reads these lines. Place it just before any ENTRY STANCE line.
 */
export const VERDICT_LINE =
  '\n\nWrite one line in exactly this form, immediately before any ENTRY STANCE line (or last if there is none): ' +
  'VERDICT: BULLISH or NEUTRAL or BEARISH; CONFIDENCE: a whole number 1-10 ' +
  '(your own view of the stock for a multi-month buyer, based only on the evidence this stage has), for example "VERDICT: NEUTRAL; CONFIDENCE: 6".'

/**
 * Measurement hook: each stage states, in one fixed line, whether it would act at today's price.
 * tools/trace-stance.py reads these lines to show where "wait for a trigger" enters the pipeline.
 */
export const ENTRY_STANCE_LINE =
  '\n\nEnd your response with exactly one line in this form: ENTRY STANCE: NOW or ENTRY STANCE: WAIT or ENTRY STANCE: NONE ' +
  '(NOW = act at today\'s price; WAIT = act only after a price or event trigger; NONE = no trade wanted).';

/**
 * Switchable analysis adjustments, so each one can be measured on its own with
 * tools/trace-stance.py before it becomes the default. ANALYSIS_ADJUSTMENTS is a comma list:
 *   indicators - give the Market Analyst RSI/MACD/ATR/Bollinger computed in code
 *   entrycheck - make the Market Analyst and Trader judge today's price and the cost of waiting
 *   flat       - tell the deciding stages that no position is held (until the portfolio supplies it)
 *   noise      - triggers at least half a typical day from the price, stops at least one day from entry
 *   all        - the four above
 *   odds       - what prediction markets price (odds-context.ts). Not part of `all`: it is still being measured, and it
 *                works only with local models. Write `all,odds` to add it.
 */
export function adjustmentOn(name: 'indicators' | 'entrycheck' | 'flat' | 'noise' | 'odds'): boolean {
  const set = (process.env.ANALYSIS_ADJUSTMENTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return set.includes(name) || (name !== 'odds' && set.includes('all'));
}

/** Entry check: asks for a verdict on today's price instead of only "better" levels. */
export function entryCheck(): string {
  if (!adjustmentOn('entrycheck')) return '';
  return (
    "\n\nENTRY CHECK: say plainly whether today's price is an acceptable entry for a buyer with a multi-month horizon " +
    '(yes or no, one reason), separately from any better levels. Waiting has a cost: a pullback level may never be reached ' +
    'while the price moves away. Recommend waiting only when the expected improvement in entry price clearly outweighs ' +
    'the risk of missing the move, and say why it does.'
  );
}

/** Position context: removes the "hold existing / wait on new buys" hedge. */
export function positionContext(): string {
  if (!adjustmentOn('flat')) return '';
  return (
    '\n\nPOSITION CONTEXT: no position in this stock is currently held. The question is only whether to open a new ' +
    'position today, wait for a stated trigger, or pass. Do not give advice for existing holders.'
  );
}

/** Noise rule: a level inside one ordinary day's move is not a real condition. */
export function noiseRule(): string {
  if (!adjustmentOn('noise')) return '';
  return (
    '\n\nNOISE RULE: the market report starts with a TYPICAL DAILY MOVE line (ATR, one typical day of movement). ' +
    "A price trigger closer to today's price than half of that move is inside ordinary daily noise and is not a real condition: " +
    'either act now, or pass, or name a level at least half a typical day away and say why that level matters. ' +
    "Put the walk-away (stop) price at least one typical day's move from the entry, unless you explain why a tighter level is meaningful."
  );
}
