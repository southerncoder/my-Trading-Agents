/* eslint-disable no-console -- a command-line tool: the console is its output */
/**
 * Replays the Portfolio Manager on archived nights, to see whether a committee would help before building one.
 * Run it through tools/replay-pm.ps1, which supplies the models, the provider settings and the price service.
 *
 * Every setup is worked out from the same saved ballots, so comparing them costs no extra model calls:
 *   single      the Portfolio Manager as it runs today
 *   temp0       the same model at temperature 0
 *   same x3     majority of three answers from the same model
 *   cross x3    majority of one answer from each of three models
 *   confirm     the first model, with new positions only when the second model agrees
 *   street      no model: buy whatever Wall Street's average rating calls a buy (the control)
 *   buy all     no model: buy every case (the control's control)
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wrapLanguageModel } from 'ai';
import { PortfolioManager } from '../src/agents/risk-mgmt/portfolio-manager';
import { confirmEntry, disagreement, majority, toIntent, type Intent } from '../src/committee/ballots';
import { configuredProvider } from '../src/config/agent-models';
import { ModelProvider, type ModelConfig } from '../src/models/provider';
import { VercelAISDKLangChainWrapper } from '../src/models/vercel-ai-sdk-wrapper';
import { AgentStateHelpers, type AgentState } from '../src/types/agent-states';

interface Case { id: string; date: string; ticker: string; rating: number | null; state: AgentState }
interface Ballot { id: string; arm: string; n: number; intent: Intent | null; ms: number; error?: string; memo?: string }
interface Arm { name: string; model: string; temperature?: number; repeats: number }

const need = (name: string): string => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is not set: run this through tools/replay-pm.ps1.`);
  return v;
};
const OUT = need('REPLAY_OUT');
const RUNS = need('REPLAY_RUNS');
const PRICES = need('REPLAY_PRICES_URL');
const MODELS = JSON.parse(need('REPLAY_MODELS')) as string[];
const CASES = Number(need('REPLAY_CASES'));
const PARALLEL = Number(need('REPLAY_PARALLEL'));
const ADJUSTMENTS = need('ANALYSIS_ADJUSTMENTS');
const HOLD_SESSIONS = 5;
const STREET_BUY = 2.5; // Yahoo's scale: 1 strong buy, 2 buy, 3 hold; its own label turns to Hold above 2.5

const [first, second, third] = MODELS;
if (!first || !second || !third || new Set(MODELS).size !== 3) throw new Error('Three different models are needed.');
const ARMS: Arm[] = [
  { name: 'm1', model: first, repeats: 6 },
  { name: 'm1-temp0', model: first, temperature: 0, repeats: 2 },
  { name: 'm2', model: second, repeats: 2 },
  { name: 'm3', model: third, repeats: 2 }
];

/** Archived nightly calls old enough to score, made with the prompt settings in use now. Same sample every time. */
function loadCases(): Case[] {
  const newest = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const found = new Map<string, Case>();
  for (const date of readdirSync(RUNS).sort()) {
    if (date > newest) continue;
    for (const run of readdirSync(join(RUNS, date)).sort()) {
      const dir = join(RUNS, date, run);
      if (!existsSync(join(dir, 'manifest.json'))) continue;
      const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
      if (manifest.kind !== 'nightly' || manifest.meta?.adjustments !== ADJUSTMENTS) continue;
      for (const ticker of manifest.tickers_ok as string[]) {
        const { layers: l, row } = JSON.parse(readFileSync(join(dir, `${ticker}.json`), 'utf8'));
        if (![l.market, l.social, l.news, l.fundamentals, l.trader, l.aggressive, l.conservative, l.neutral].every(Boolean)) continue;
        const rating = parseFloat(row?.analyst ?? '');
        found.set(`${date} ${ticker}`, {
          id: `${date} ${ticker}`, date, ticker, rating: Number.isFinite(rating) ? rating : null,
          state: {
            messages: [], company_of_interest: ticker, trade_date: date,
            market_report: l.market, sentiment_report: l.social, news_report: l.news, fundamentals_report: l.fundamentals,
            trader_investment_plan: l.trader,
            risk_debate_state: {
              ...AgentStateHelpers.createInitialRiskDebateState(),
              current_risky_response: l.aggressive, current_safe_response: l.conservative, current_neutral_response: l.neutral
            }
          }
        });
      }
    }
  }
  const order = (c: Case) => createHash('sha1').update(c.id).digest('hex');
  return [...found.values()].sort((a, b) => order(a).localeCompare(order(b))).slice(0, CASES);
}

/**
 * The live wrapper does not send a temperature, so "m1" runs at the model's own default, as the nightly does. For the
 * temperature arm it is put in Ollama's `options`, the only place Ollama reads it.
 */
async function managerFor(arm: Arm): Promise<PortfolioManager> {
  const provider = configuredProvider();
  if (arm.temperature === undefined) {
    return new PortfolioManager(await ModelProvider.createModelAsync({ provider, modelName: arm.model } as ModelConfig));
  }
  if (provider !== 'ollama') throw new Error(`The temperature arm only knows how to set it for ollama, not ${provider}.`);
  // Built here, not by ModelProvider: that one shares an instance per model whatever the temperature, and would change "m1" too.
  const llm = new VercelAISDKLangChainWrapper({ provider, model: arm.model });
  const inner = llm as unknown as { vercelModel: Parameters<typeof wrapLanguageModel>[0]['model'] };
  inner.vercelModel = wrapLanguageModel({
    model: inner.vercelModel,
    middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => {
        const ollama = (params.providerOptions?.ollama ?? {}) as Record<string, any>;
        return { ...params, providerOptions: { ...params.providerOptions, ollama: { ...ollama, options: { ...ollama.options, temperature: arm.temperature } } } };
      }
    }
  });
  return new PortfolioManager(llm);
}

async function collect(cases: Case[]): Promise<Ballot[]> {
  const file = join(OUT, 'ballots.jsonl');
  const saved: Ballot[] = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const wanted = new Set(cases.map((c) => c.id));
  const done = saved.filter((b) => wanted.has(b.id) && !b.error); // a failed call is tried again on resume
  const have = new Set(done.map((b) => `${b.id}|${b.arm}|${b.n}`));
  const managers = new Map<string, PortfolioManager>();
  for (const arm of ARMS) managers.set(arm.name, await managerFor(arm));
  const jobs = cases.flatMap((c) => ARMS.flatMap((arm) => Array.from({ length: arm.repeats }, (_, n) => ({ c, arm, n }))))
    .filter((j) => !have.has(`${j.c.id}|${j.arm.name}|${j.n}`));
  console.log(`${cases.length} cases, ${jobs.length} model calls to make (${done.length} already saved)`);
  let finished = 0;
  const started = Date.now();
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const t0 = Date.now();
      const base = { id: j.c.id, arm: j.arm.name, n: j.n };
      let ballot: Ballot;
      try {
        const out = await (managers.get(j.arm.name) as PortfolioManager).process(structuredClone(j.c.state));
        const memo = String(out.final_trade_decision ?? '');
        ballot = { ...base, intent: toIntent(memo), ms: Date.now() - t0, memo };
      } catch (e) {
        ballot = { ...base, intent: null, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) };
      }
      appendFileSync(file, JSON.stringify(ballot) + '\n');
      done.push(ballot);
      if (++finished % 25 === 0) console.log(`  ${finished} done, ${jobs.length} waiting, ${Math.round((Date.now() - started) / 1000)}s`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return done;
}

/** Percent return over the next sessions minus SPY's, per case. Absent when prices are missing. */
async function excessReturns(cases: Case[]): Promise<Map<string, number>> {
  const from = new Date(Date.parse(cases.map((c) => c.date).sort()[0] as string) - 10 * 86_400_000).toISOString().slice(0, 10);
  const closes = async (ticker: string): Promise<Array<[string, number]>> => {
    const res = await fetch(`${PRICES}/api/historical/${ticker}?startDate=${from}&endDate=${new Date().toISOString().slice(0, 10)}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`No prices for ${ticker}: HTTP ${res.status}`);
    return (await res.text()).split('\n').filter((l) => /^\d{4}-\d\d-\d\d,/.test(l)).map((l) => l.split(',')).map((c) => [c[0] as string, Number(c[4])]);
  };
  const spy = new Map(await closes('SPY'));
  const out = new Map<string, number>();
  for (const ticker of new Set(cases.map((c) => c.ticker))) {
    let bars: Array<[string, number]>;
    try { bars = await closes(ticker); } catch (e) { console.warn(e instanceof Error ? e.message : e); continue; }
    for (const c of cases.filter((x) => x.ticker === ticker)) {
      const i = bars.findLastIndex(([d]) => d <= c.date);
      const a = bars[i], b = bars[i + HOLD_SESSIONS];
      const sa = a && spy.get(a[0]), sb = b && spy.get(b[0]);
      if (i >= 0 && a && b && sa && sb) out.set(c.id, (b[1] / a[1] - sb / sa) * 100);
    }
  }
  return out;
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

/** 95% range of the mean, resampling whole tickers: calls on one stock on nearby nights are not separate evidence. */
function range(rows: Array<{ ticker: string; x: number }>): [number, number] | null {
  const groups = [...Map.groupBy(rows, (r) => r.ticker).values()].map((g) => g.map((r) => r.x));
  if (groups.length < 5) return null;
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const means = Array.from({ length: 1000 }, () => mean(groups.flatMap(() => groups[Math.floor(rnd() * groups.length)] as number[]))).sort((a, b) => a - b);
  return [means[25] as number, means[974] as number];
}

async function report(cases: Case[], ballots: Ballot[]) {
  const at = new Map(ballots.map((b) => [`${b.id}|${b.arm}|${b.n}`, b.intent]));
  const v = (c: Case, arm: string, n: number) => at.get(`${c.id}|${arm}|${n}`) ?? null;
  const street = (c: Case): Intent | null => (c.rating === null ? null : c.rating <= STREET_BUY ? 'long_now' : 'none');
  // Each setup answers every case twice from separate ballots, so "does it flip?" is a fair question for all of them.
  const setups: Record<string, (c: Case) => Array<[Intent | null, Intent | null]>> = {
    single: (c) => [0, 2, 4].map((n) => [v(c, 'm1', n), v(c, 'm1', n + 1)]),
    temp0: (c) => [[v(c, 'm1-temp0', 0), v(c, 'm1-temp0', 1)]],
    'same x3': (c) => [[majority([0, 1, 2].map((n) => v(c, 'm1', n))), majority([3, 4, 5].map((n) => v(c, 'm1', n)))]],
    'cross x3': (c) => [[0, 1].map((n) => majority(['m1', 'm2', 'm3'].map((a) => v(c, a, n)))) as [Intent | null, Intent | null]],
    confirm: (c) => [[0, 1].map((n) => confirmEntry(v(c, 'm1', n), v(c, 'm2', n))) as [Intent | null, Intent | null]],
    street: (c) => [[street(c), street(c)]],
    'buy all': () => [['long_now', 'long_now']]
  };
  const excess = await excessReturns(cases);
  const rows = Object.entries(setups).map(([setup, answer]) => {
    const pairs = cases.flatMap((c) => answer(c).map((p) => ({ c, p })));
    const answers = pairs.flatMap(({ c, p }) => p.map((intent) => ({ c, intent })));
    const readable = answers.filter((a) => a.intent);
    const buys = readable.filter((a) => a.intent === 'long_now' && excess.has(a.c.id)).map((a) => ({ ticker: a.c.ticker, x: excess.get(a.c.id) as number }));
    const flips = disagreement(pairs.map(({ p }) => p));
    const ci = range(buys);
    const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`);
    return {
      setup, flips: pct(flips.rate), pairs: flips.n,
      'buy now': pct(readable.length ? readable.filter((a) => a.intent === 'long_now').length / readable.length : null),
      'no answer': pct(answers.length ? 1 - readable.length / answers.length : null),
      [`buys vs SPY, ${HOLD_SESSIONS}d`]: buys.length ? `${mean(buys.map((b) => b.x)).toFixed(2)}%` : 'n/a',
      '95% range': ci ? `${ci[0].toFixed(1)} to ${ci[1].toFixed(1)}` : 'too few',
      'tickers bought': new Set(buys.map((b) => b.ticker)).size
    };
  });
  console.table(rows);
  const failed = ballots.filter((b) => b.error).length;
  if (failed) console.warn(`${failed} model calls failed; run again with -Resume to retry them.`);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ cases: cases.length, scored: excess.size, failed, rows }, null, 1));
  console.log(`Saved in ${OUT}`);
}

mkdirSync(OUT, { recursive: true });
// Answers are saved by slot, so a resumed run must have the same model in each slot.
const setup = JSON.stringify({ models: MODELS, adjustments: ADJUSTMENTS });
const setupFile = join(OUT, 'setup.json');
if (!existsSync(setupFile)) writeFileSync(setupFile, setup);
else if (readFileSync(setupFile, 'utf8') !== setup) throw new Error('This run was started with other models or prompt settings. Use the same ones, or start a new run.');
const cases = loadCases();
if (!cases.length) throw new Error(`No archived nightly call with adjustments '${ADJUSTMENTS}' is old enough to score.`);
await report(cases, await collect(cases));
process.exit(0);
