/**
 * `replay-stage`: runs the pipeline again from one stage on, on saved states, with the models and prompt settings of
 * this container (ANALYSIS_ADJUSTMENTS as passed to this process). One JSON line per repeat goes to --out, with the
 * calls, tokens and time it took; the texts of the stages that ran go to the same name ending .texts.jsonl. Lines
 * already there are kept, so a stopped run continues where it left off. tools/replay-stages.ps1 drives it.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentFactory } from '../graph/agent-factory';
import { configuredProvider, sharedModels } from '../config/agent-models';
import { emptyTotals, withUsageContext } from '../observability/llm-usage';
import {
  isStage,
  replayFrom,
  replayOutcome,
  stageTexts,
  STAGES,
  type SavedState,
  type Stage,
  type StageAgent
} from '../replay/stage-replay';

export interface ReplayStageOptions {
  from: string;
  repeats: string;
  out: string;
  arm: string;
  parallel: string;
}

/** Failed runs in a row after which the batch stops instead of spending calls that keep failing. */
const STOP_AFTER_FAILURES = 5;

function factory(): AgentFactory {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const cliConfig = JSON.parse(readFileSync(join(root, 'config.json'), 'utf-8'));
  const models = sharedModels();
  return new AgentFactory({
    ...cliConfig,
    quickThinkLlm: models.quick,
    deepThinkLlm: models.deep,
    llmProvider: configuredProvider()
  });
}

const CREATE: Record<Stage, (f: AgentFactory) => Promise<StageAgent>> = {
  bull: f => f.createBullResearcher(),
  bear: f => f.createBearResearcher(),
  research_manager: f => f.createResearchManager(),
  trader: f => f.createTrader(),
  risky: f => f.createRiskyAnalyst(),
  safe: f => f.createSafeAnalyst(),
  neutral: f => f.createNeutralAnalyst(),
  portfolio_manager: f => f.createPortfolioManager()
};

/** The state files named, a folder standing for every .json file in it, in name order. */
function expand(paths: string[]): string[] {
  return paths.flatMap(p =>
    statSync(p).isDirectory()
      ? readdirSync(p)
          .filter(n => n.endsWith('.json'))
          .sort()
          .map(n => join(p, n))
      : [p]
  );
}

export async function runReplayStage(paths: string[], o: ReplayStageOptions): Promise<void> {
  const stateFiles = expand(paths);
  if (!isStage(o.from)) throw new Error(`--from must be one of ${STAGES.join(', ')}`);
  const from = o.from;
  const repeats = Number(o.repeats);
  const parallel = Number(o.parallel);
  if (!(repeats >= 1) || !(parallel >= 1)) throw new Error('--repeats and --parallel must be at least 1');
  if (!stateFiles.length) throw new Error('Give one or more state files.');
  mkdirSync(dirname(o.out), { recursive: true });
  const done = new Set(
    existsSync(o.out)
      ? readFileSync(o.out, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(l => JSON.parse(l))
          .filter(r => !r.error)
          .map(r => `${r.case}#${r.repeat}`)
      : []
  );
  const textsFile = o.out.replace(/(\.jsonl)?$/, '.texts.jsonl');
  const f = factory();
  const jobs = stateFiles
    .flatMap(file =>
      Array.from({ length: repeats }, (_, i) => ({
        file,
        repeat: i + 1,
        id: basename(file, '.json').replace(/\.state$/, '')
      }))
    )
    .filter(j => !done.has(`${j.id}#${j.repeat}`));
  console.log(
    `replay-stage: ${jobs.length} runs from ${from} (arm ${o.arm}, adjustments "${process.env.ANALYSIS_ADJUSTMENTS ?? ''}"), ${done.size} already done`
  );
  let next = 0;
  let failuresInARow = 0;
  const worker = async () => {
    while (next < jobs.length && failuresInARow < STOP_AFTER_FAILURES) {
      const job = jobs[next++]!;
      const started = Date.now();
      const base = {
        case: job.id,
        repeat: job.repeat,
        arm: o.arm,
        from,
        adjustments: process.env.ANALYSIS_ADJUSTMENTS ?? ''
      };
      const usage = emptyTotals();
      try {
        const saved = JSON.parse(readFileSync(job.file, 'utf8')) as SavedState;
        const state = await withUsageContext(
          { case: job.id, repeat: job.repeat, arm: o.arm },
          () => replayFrom(saved, from, stage => CREATE[stage](f)),
          usage
        );
        // An agent turns a failed call into error text and carries on; such a run is no repeat of the stage.
        if (usage.failed) throw new Error(`${usage.failed} model call(s) failed`);
        failuresInARow = 0;
        // The texts first: a result line is only there once its texts are kept.
        const texts = stageTexts(state);
        appendFileSync(
          textsFile,
          JSON.stringify({
            ...base,
            texts: Object.fromEntries(STAGES.slice(STAGES.indexOf(from)).map(s => [s, texts[s]]))
          }) + '\n'
        );
        appendFileSync(
          o.out,
          JSON.stringify({ ...base, ...replayOutcome(state, from), usage, ms: Date.now() - started }) + '\n'
        );
        console.log(
          `${job.id} #${job.repeat}: done in ${Math.round((Date.now() - started) / 1000)}s, ${usage.calls} calls, ${usage.input_tokens + usage.output_tokens} tokens`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        appendFileSync(o.out, JSON.stringify({ ...base, error: message, usage, ms: Date.now() - started }) + '\n');
        console.log(`${job.id} #${job.repeat}: FAILED ${message}`);
        failuresInARow += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, worker));
  if (failuresInARow >= STOP_AFTER_FAILURES) {
    throw new Error(
      `Stopped after ${failuresInARow} failed runs in a row (a spent model allowance?); run again to resume.`
    );
  }
}
