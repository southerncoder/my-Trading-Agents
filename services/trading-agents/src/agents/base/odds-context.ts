import { createLogger } from '../../utils/enhanced-logger';
import { adjustmentOn } from './evidence';

/**
 * What prediction markets price, as evidence for the analysts. Off unless ANALYSIS_ADJUSTMENTS names `odds`.
 *
 * Collected odds stay on your own machine (see the terms in docs/DATA-SOURCES.md), so they go into a prompt only when every
 * model that could read it runs on this machine or network. With a cloud model the block is left out and the log says why.
 *
 * A missing block is simply empty: odds are extra evidence, and must never trip the data-quality guard.
 */
const logger = createLogger('agent', 'OddsContext');

export interface OddsBet {
  venue?: string;
  question: string;
  eventTitle?: string | null;
  label?: string | null;
  leading: string;
  probability: number;
  volume: number;
  ends: string | null;
  thin: boolean;
}
type Json = { data?: any };
type Fetcher = (path: string) => Promise<Json>;
type Env = Record<string, string | undefined>;

const LOCAL_PROVIDERS = new Set(['ollama', 'local_lmstudio', 'remote_lmstudio']);
/** A recession bet about to settle says how the past year went, not what is expected. */
const RECESSION_MIN_DAYS = 60;
const PER_EVENT = 3;

function isLocalUrl(value: string): boolean {
  try {
    const h = new URL(value).hostname;
    return (
      h === 'localhost' ||
      h === '[::1]' ||
      h === 'host.docker.internal' ||
      (!h.includes('.') && !h.includes(':')) || // a compose service name
      /^(127|10)\.\d+\.\d+\.\d+$/.test(h) ||
      /^192\.168\.\d+\.\d+$/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)
    );
  } catch {
    return false;
  }
}

/** Why a prompt might leave this machine or network, or null when every configured model is local. Unknown counts as leaving. */
export function cloudModelReason(env: Env = process.env): string | null {
  if (!env.LLM_PROVIDER) return 'LLM_PROVIDER is not set';
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    if (/(^|_)LLM_PROVIDER$/.test(name) && !LOCAL_PROVIDERS.has(value.toLowerCase())) return `${name} is ${value}`;
    // Ollama serves hosted models through the local port; only the name shows it (gpt-oss:20b-cloud, glm:cloud).
    if (/(_LLM|_LLM_MODEL)$/.test(name) && /[:-]cloud$/i.test(value.trim())) return `${name} is ${value}`;
    if (/^(OLLAMA_BASE_URL|LLM_BACKEND_URL|((LOCAL|REMOTE)_)?LM_?STUDIO_BASE_URL)$/.test(name) && !isLocalUrl(value))
      return `${name} is not a local address`;
  }
  return null;
}

/** The questions that matter to any US stock; the app's topics also hold other countries, politics and single stocks. */
const MACRO: { topic: string; title: RegExp }[] = [
  { topic: 'fed', title: /^fed decision in /i },
  { topic: 'inflation', title: /^(core )?cpi yoy /i },
  { topic: 'recession', title: /^(us recession by|recession (this year|in \d{4}))/i },
  { topic: 'stocks', title: /^s&p .*(end of|year end)/i }
];
const RESULTS = /\b(revenue|eps|earnings per share|guidance|quarterly earnings|beat .*earnings)\b/i;

// Thin bets are left out, not marked: in a trial run the models took "thin" as doubt about the company and argued from it.
const usable = (m: OddsBet, today: string) =>
  typeof m?.question === 'string' &&
  Number.isFinite(m.probability) &&
  !m.thin &&
  m.volume > 0 &&
  (!m.ends || m.ends >= today);
const title = (m: OddsBet) => m.eventTitle || m.question;
const percent = (p: number) => (p < 0.01 ? 'under 1%' : p > 0.99 ? 'over 99%' : `${Math.round(p * 100)}%`);

/** For each venue and title kind, the bets of the event that settles first. */
function nearest(bets: OddsBet[], kind: (m: OddsBet) => string): OddsBet[] {
  const groups = new Map<string, Map<string, OddsBet[]>>();
  for (const m of bets) {
    const key = `${m.venue ?? 'polymarket'}|${kind(m)}`;
    const events = groups.get(key) ?? new Map<string, OddsBet[]>();
    events.set(title(m), [...(events.get(title(m)) ?? []), m]);
    groups.set(key, events);
  }
  const ends = (ms: OddsBet[]) => ms.map(m => m.ends ?? '9999').sort()[0] ?? '9999';
  return [...groups.values()].flatMap(events => {
    const [first] = [...events.values()].sort((a, b) => ends(a).localeCompare(ends(b)));
    return (first ?? []).slice(0, PER_EVENT);
  });
}

export function oddsLine(m: OddsBet): string {
  const kalshi = m.venue === 'kalshi';
  const size = `${Math.round(m.volume).toLocaleString('en-US')} ${kalshi ? 'contracts' : 'dollars'} traded`;
  const said = m.leading === 'Yes' ? percent(m.probability) : `${m.leading} ${percent(m.probability)}`;
  return `- [${kalshi ? 'Kalshi' : 'Polymarket'}] ${m.question
    .replace(/Hike rates by 0bps/i, 'leave rates unchanged')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)} ${said} (settles ${m.ends ?? 'date n/a'}; ${size})`;
}

const RULES =
  'These are prices people pay on prediction markets, not facts and not analyst estimates. Tag them [odds]. ' +
  'Use them only as context for what is already expected. ' +
  'Do not turn them into a price target.';

/** The Fed's next decision, the next CPI print, a US recession (each year on offer) and the S&P 500's year end. */
const daysLeft = (m: OddsBet, today: string) =>
  m.ends ? (Date.parse(m.ends) - Date.parse(today)) / 86_400_000 : Infinity;

export function macroOddsText(topics: { id: string; markets: OddsBet[] }[], today: string): string {
  const lines = MACRO.flatMap(({ topic, title: re }) => {
    const bets = (topics.find(t => t.id === topic)?.markets ?? []).filter(
      m => usable(m, today) && re.test(title(m)) && (topic !== 'recession' || daysLeft(m, today) >= RECESSION_MIN_DAYS)
    );
    return nearest(bets, m => (topic === 'recession' ? title(m) : /^core/i.test(title(m)) ? 'core' : '')).map(oddsLine);
  });
  return lines.length ? `WHAT PREDICTION MARKETS PRICE (read ${today})\n${RULES}\n${lines.join('\n')}` : '';
}

/** The company's own revenue, earnings and guidance bets; words on an earnings call and the like are left out. */
export function companyOddsText(markets: OddsBet[], symbol: string, today: string): string {
  const bets = markets.filter(m => usable(m, today) && RESULTS.test(title(m)) && !/\bsay\b/i.test(title(m)));
  const kind = (m: OddsBet) =>
    /guidance/i.test(title(m)) ? 'guidance' : /revenue/i.test(title(m)) ? 'revenue' : 'earnings';
  const lines = nearest(bets, kind).map(oddsLine);
  return lines.length ? `PREDICTION MARKETS ON ${symbol}'S RESULTS (read ${today})\n${RULES}\n${lines.join('\n')}` : '';
}

const defaultFetcher: Fetcher = async path => {
  const base = (process.env.WEB_API_URL || 'http://web-api:3001').replace(/\/$/, '');
  // The first read of the day waits for Kalshi's throttle; later ones come from web-api's cache.
  const res = await fetch(`${base}/api/nightly${path}`, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Json;
};

async function block(
  what: string,
  tradeDate: string,
  read: (today: string) => Promise<string>,
  env: Env,
  now: Date
): Promise<string> {
  if (!adjustmentOn('odds')) return '';
  const day = (d: Date) => d.toISOString().slice(0, 10);
  // Only today's odds can be read, so an analysis of an older date must not see them. Yesterday still counts: the run
  // starts in the evening, when the UTC date is already the next one.
  if (tradeDate.slice(0, 10) < day(new Date(now.getTime() - 86_400_000))) {
    logger.info('oddsBlock', 'Odds left out: the analysis is of an earlier date', { what, tradeDate });
    return '';
  }
  const reason = cloudModelReason(env);
  if (reason) {
    logger.warn('oddsBlock', 'Odds left out: they may only be given to local models', { what, reason });
    return '';
  }
  try {
    const text = await read(day(now));
    logger.info('oddsBlock', text ? 'Odds given to the analyst' : 'No odds worth giving', {
      what,
      lines: text ? text.split('\n').length - 2 : 0
    });
    return text;
  } catch (e) {
    logger.warn('oddsBlock', 'Odds could not be read; continuing without them', {
      what,
      reason: e instanceof Error ? e.message : String(e)
    });
    return '';
  }
}

export const macroOddsBlock = (
  tradeDate: string,
  fetcher: Fetcher = defaultFetcher,
  env: Env = process.env,
  now = new Date()
) =>
  block('macro', tradeDate, async today => macroOddsText((await fetcher('/odds')).data?.topics ?? [], today), env, now);

export const companyOddsBlock = (
  symbol: string,
  tradeDate: string,
  fetcher: Fetcher = defaultFetcher,
  env: Env = process.env,
  now = new Date()
) =>
  block(
    symbol,
    tradeDate,
    async today =>
      companyOddsText((await fetcher(`/stock/${encodeURIComponent(symbol)}/odds`)).data?.markets ?? [], symbol, today),
    env,
    now
  );
