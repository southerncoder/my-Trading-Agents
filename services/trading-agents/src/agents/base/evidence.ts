import { HumanMessage, SystemMessage, type BaseMessage } from '@langchain/core/messages';
import { AgentState } from '../../types/agent-states';

const UNAVAILABLE_PATTERNS = [
  /data acquisition failed/i,
  /data source connection failed/i,
  /not assessable/i,
  /\b(news|social|market|fundamentals?) data unavailable\b/i,
];

/**
 * POINT_IN_TIME=1 replays a past date with only what was known then. News, social posts and vendor fundamentals can only
 * be fetched as they are today, so they are withheld; prices, SEC filings, regulator records and macro data are read as
 * of the date. The model may still remember what followed, which no setting can prevent.
 */
export function pointInTime(): boolean {
  return process.env.POINT_IN_TIME === '1';
}

const WITHHELD = / WITHHELD: (replay of a past date|test run)\b/;

/** Stands in for a report that a replay leaves out on purpose (a test run without saved news writes its own line). Not a failed fetch, so it does not force HOLD. */
export function withheldReport(kind: 'NEWS' | 'SOCIAL', tradeDate: string): string {
  return (
    `${kind} WITHHELD: replay of a past date. Only today's ${kind.toLowerCase()} data can be fetched, not what was known on ${tradeDate}. ` +
    'Judge the stock on the other reports and do not use anything you remember from after that date.'
  );
}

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
  /** true when any of market/news/fundamentals could not be fetched (a report a replay withholds does not count) */
  criticalMissing: boolean;
  missing: string[];
  /** Yahoo's closes disagree with Marketstack's (the market report starts with the cross-check line). */
  priceMismatch: boolean;
}

export function assessDataQuality(state: Partial<AgentState>): DataQuality {
  const market = !isUnavailable(state.market_report);
  const newsWithheld = WITHHELD.test(state.news_report ?? '');
  const news = !newsWithheld && !isUnavailable(state.news_report);
  const fundamentals = !isUnavailable(state.fundamentals_report);
  const social = !WITHHELD.test(state.sentiment_report ?? '') && !isUnavailable(state.sentiment_report);
  const missing = [
    !market && 'market',
    !news && 'news',
    !fundamentals && 'fundamentals',
    !social && 'social',
  ].filter(Boolean) as string[];
  const priceMismatch = /PRICE CROSS-CHECK: MISMATCH/.test(state.market_report ?? '');
  return { market, news, fundamentals, social, criticalMissing: !(market && (news || newsWithheld) && fundamentals), missing, priceMismatch };
}

/**
 * Evidence appended to risk / PM / trader prompts. The analysts are asked for reports well under this limit (reportRules);
 * it only guards the 16k context against a runaway one, and a report that is cut says so.
 */
export function buildEvidenceBlock(state: Partial<AgentState>, maxPerReport = 4500): string {
  const q = assessDataQuality(state);
  const section = (title: string, text?: string) => {
    const full = text ?? 'not available';
    return `### ${title}\n${full.length > maxPerReport ? full.slice(0, maxPerReport) + '\n[report cut here for length]' : full}`;
  };
  const sections = reordered([
    section('Market report', state.market_report),
    section('News report', state.news_report),
    section('Fundamentals report', state.fundamentals_report),
    section('Social sentiment report', state.sentiment_report),
  ]);
  return (
    '\n\n---\nANALYST EVIDENCE (use only this; do not invent figures):\n' +
    sections.join('\n') + '\n' +
    `DATA QUALITY: ${q.missing.length ? 'UNAVAILABLE -> ' + q.missing.join(', ') + '. Do not claim conclusions that depend on missing data; lower confidence accordingly.' : 'all reports available'}\n` +
    (q.priceMismatch ? 'PRICE WARNING: two price sources disagree on recent closes (see the market report). Treat every price level as uncertain and lower confidence.\n' : '')
  );
}

const TEAM_SYSTEM = 'You are one of a team of agents that analyzes a stock. The shared material comes first; your own role and task follow it.';

/**
 * The two messages a stage sends. Usually the stage's role, then its request. With 'sharedprefix' the text that several
 * stages receive (`shared`, in pipeline order) moves to the front and the role comes after it, so calls to the same model
 * start with the same text and the provider can reuse it (cached input). Each item is the text as it stands in the
 * request, or a pair: that text, and the wording to share instead.
 */
export function stageMessages(role: string, request: string, shared: Array<string | [inRequest: string, share: string]>): BaseMessage[] {
  if (!adjustmentOn('sharedprefix')) return [new SystemMessage(role), new HumanMessage(request)];
  let rest = request;
  const front: string[] = [];
  for (const item of shared) {
    const [inRequest, share] = typeof item === 'string' ? [item, item] : item;
    const at = rest.indexOf(inRequest);
    if (at < 0) throw new Error('sharedprefix: a shared text is not in the request');
    rest = rest.slice(0, at) + '\n\n' + rest.slice(at + inRequest.length);
    front.push(share.trim());
  }
  rest = rest.replace('with the analyst evidence below', 'with the analyst evidence above').replace(/\n{3,}/g, '\n\n').trim();
  return [new SystemMessage(TEAM_SYSTEM), new HumanMessage(`${front.join('\n\n')}\n\n---\nYOUR ROLE\n${role}\n\nYOUR TASK\n${rest}`)];
}

/** Shared rules for the four analysts' reports: supplied data only, short enough to reach the later stages whole. */
export function reportRules(maxWords: number): string {
  return (
    '\n\nREPORT RULES:\n' +
    `- Maximum ${maxWords} words. Be specific: a figure with its date or period, then what it means. No generic remarks that would fit any company.\n` +
    '- Use only the data supplied with this request. Do not add figures, events or background from memory, even if you are sure of them.\n' +
    '- Keep facts apart from your interpretation of them.\n' +
    '- Leave out a section or point that has no data. Name what is missing once, in one line at the end starting "Gaps:".\n' +
    '- After the sections, add a Markdown table of the 4 to 6 facts that matter most, with the columns Fact (including its figure), Date or period, and Bullish or bearish.'
  );
}

/**
 * Shared output rules appended to debate / planning prompts: short, sourced, honest about unverified claims.
 * opponents = false for a stage that speaks before anyone it could answer, or that judges rather than debates.
 */
export function outputDiscipline(maxWords: number, opponents = true): string {
  return (
    '\n\nOUTPUT RULES:\n' +
    `- Maximum ${maxWords} words. No preamble, and do not restate the inputs.\n` +
    '- Tag every figure with its source in brackets: [market], [news], [fundamentals] or [social]. Do not use figures that are not in the supplied reports.\n' +
    '- Label any news item you rely on as confirmed (primary source or several outlets) or unconfirmed. Never present an unconfirmed item as fact.\n' +
    "- Another agent's verdict or stated confidence is an opinion, not evidence. Argue from the facts behind it.\n" +
    '- If a report is marked UNAVAILABLE or a figure is missing, say so plainly instead of guessing.' +
    (opponents ? '\n- Address the opposing arguments directly by naming the specific point you are answering.' : '')
  );
}

/**
 * Every layer states its own verdict in one fixed line, so each layer's call is stored as data (not guessed from prose later).
 * tools/archive-run.py reads these lines. Place it just before any ENTRY STANCE line.
 */
export const VERDICT_LINE =
  '\n\nFinish with one line in exactly this form: ' +
  'VERDICT: BULLISH or NEUTRAL or BEARISH; CONFIDENCE: a whole number 1-10 ' +
  '(your own view of the stock for a multi-month buyer, based only on the evidence this stage has), for example "VERDICT: NEUTRAL; CONFIDENCE: 6".'

/**
 * Measurement hook: each stage states, in one fixed line, whether it would act at today's price.
 * tools/trace-stance.py reads these lines to show where "wait for a trigger" enters the pipeline.
 */
export const ENTRY_STANCE_LINE =
  '\n\nAfter the VERDICT line, end your response with exactly one line in this form: ENTRY STANCE: NOW or ENTRY STANCE: WAIT or ENTRY STANCE: NONE ' +
  '(NOW = act at today\'s price; WAIT = act only after a price or event trigger; NONE = no trade wanted). Write nothing else on that line.';

/**
 * Switchable analysis adjustments, so each one can be measured on its own with
 * tools/trace-stance.py before it becomes the default. ANALYSIS_ADJUSTMENTS is a comma list:
 *   indicators - give the Market Analyst RSI/MACD/ATR/Bollinger computed in code
 *   entrycheck - make the Market Analyst and Trader judge today's price and the cost of waiting
 *   flat       - tell the deciding stages that no position is held (until the portfolio supplies it)
 *   noise      - triggers at least half a typical day from the price, stops at least one day from entry
 *   sharedprefix - text several stages receive comes first in each prompt, so the provider can bill it as cached input
 *   all        - everything above
 *   neutral    - still being measured, so 'all' leaves it out: buying, waiting and passing are put to the Market Analyst and
 *                Trader as equals, judged over the 5 sessions the calls are scored on (replaces the entrycheck wording)
 *   noconsensus - still being measured, so 'all' leaves it out: hide the analyst-opinion lines (Finnhub recommendations,
 *                Alpha Vantage analyst target/ratings) from the Fundamentals analyst so it reads filings, not the street
 *   cooloff    - still being measured, so 'all' leaves it out: a COOL-OFF CHECK line computed in code (5-session return vs
 *                SPY, place in the 1-year range); when it says HOT, the Market Analyst, Trader and Portfolio Manager are
 *                told not to buy at today's price (wait for a pullback trigger or pass). Shorts are not affected.
 *   levels     - still being measured, so 'all' leaves it out: ENTRY LEVELS computed in code (breakout, pullback,
 *                breakdown, walk-away at 2 typical days) for the Trader and Portfolio Manager, who must use them
 *   coldanalysts - still being measured, so 'all' leaves it out: the four analysts run at temperature 0
 */
type Adjustment = 'indicators' | 'entrycheck' | 'flat' | 'noise' | 'neutral' | 'noconsensus' | 'cooloff' | 'levels' | 'coldanalysts' | 'sharedprefix';
/** Adjustments still being measured: only on when named, never through 'all'. */
const MEASURING: Adjustment[] = ['neutral', 'noconsensus', 'cooloff', 'levels', 'coldanalysts'];

export function adjustmentOn(name: Adjustment): boolean {
  const set = (process.env.ANALYSIS_ADJUSTMENTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return set.includes(name) || (!MEASURING.includes(name) && set.includes('all'));
}

/**
 * Order-sensitivity test (research plan, step 4): 'order:N' in ANALYSIS_ADJUSTMENTS, N a whole number, makes the
 * analyst reports and the three risk views appear in their Nth reordering (N wraps around; 0 or no token: the usual
 * order). Only for measuring whether the order alone changes calls.
 */
export function orderNumber(): number {
  const token = (process.env.ANALYSIS_ADJUSTMENTS || '').split(',').map((s) => s.trim().toLowerCase()).find((s) => s.startsWith('order:'));
  if (!token) return 0;
  const n = Number(token.slice('order:'.length));
  if (!Number.isInteger(n) || n < 0) throw new Error(`ANALYSIS_ADJUSTMENTS has "${token}": write order:N with N a whole number`);
  return n;
}

/** The items in their nth order (factorial number system), n wrapping around; n = 0 keeps them as they are. */
export function reordered<T>(items: readonly T[], n = orderNumber()): T[] {
  const pool = [...items];
  let fact = 1;
  for (let i = 2; i <= pool.length; i++) fact *= i;
  let k = n % fact;
  const out: T[] = [];
  for (let size = pool.length; size > 0; size--) {
    fact /= size;
    const i = Math.floor(k / fact);
    k %= fact;
    out.push(pool.splice(i, 1)[0]!);
  }
  return out;
}

/** Entry check: asks for a verdict on today's price instead of only "better" levels. */
export function entryCheck(): string {
  if (adjustmentOn('neutral')) {
    return (
      '\n\nENTRY CHECK: buying today, waiting for a stated price, and passing are equally good answers, and each needs a reason. ' +
      'Buying at a bad time costs as much as missing a move. Before choosing, give the strongest reason for acting at ' +
      "today's price and the strongest reason against it. The call is judged on the stock's return against SPY " +
      '(the S&P 500 fund) over the next 5 trading sessions.'
    );
  }
  if (!adjustmentOn('entrycheck')) return '';
  return (
    "\n\nENTRY CHECK: say plainly whether today's price is an acceptable entry for a buyer with a multi-month horizon " +
    '(yes or no, one reason), separately from any better levels. Waiting has a cost: a pullback level may never be reached ' +
    'while the price moves away. Recommend waiting only when the expected improvement in entry price clearly outweighs ' +
    'the risk of missing the move, and say why it does.'
  );
}

/** The verdict line for the stages that judge today's entry: the neutral wording asks for the horizon the calls are scored on. */
export function entryVerdictLine(): string {
  if (!adjustmentOn('neutral')) return VERDICT_LINE;
  return VERDICT_LINE.replace('of the stock for a multi-month buyer', 'of the stock against SPY over the next 5 trading sessions');
}

/** The Trader's closing request: the neutral wording lets it answer that no trade is justified. */
export function tradePlanRequest(): string {
  return adjustmentOn('neutral')
    ? 'If a trade is justified, give specific price levels, position size and risk parameters. If it is not, say so and stop there.'
    : 'Give specific price levels, size and stop for the trade you recommend. If no trade is justified, say so and why.';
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

/** A COOL-OFF CHECK line (see coolOffLine) that says HOT. */
const COOL_OFF_HOT = /^COOL-OFF CHECK \(computed in code[^\n]*\bHOT: /m;

/**
 * Cool-off rule: no buy at today's price right after a short, sharp run near the 1-year high (see coolOffCheck).
 * Shown only when the report given carries a HOT check line, so for every other stock the prompt is the same as
 * without the adjustment (the rule's text alone, shown for every stock, made the models hold back unflagged buys).
 */
export function coolOffRule(report: string | undefined): string {
  if (!adjustmentOn('cooloff') || !report || !COOL_OFF_HOT.test(report)) return '';
  return (
    '\n\nCOOL-OFF RULE: the COOL-OFF CHECK line, computed in code, says this stock is HOT. Do not ' +
    "recommend buying at today's price: either wait for a pullback trigger below today's price (say which level and why) or pass. " +
    'Stocks that have just beaten SPY by this much in a week near their 1-year high have tended to give part of it back. ' +
    'It never blocks a short or a sale.'
  );
}
