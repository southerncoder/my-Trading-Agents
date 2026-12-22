/**
 * `replay-stage`: runs the pipeline again from one stage on, on saved states, with the models and prompt settings of
 * this container (ANALYSIS_ADJUSTMENTS as passed to this process). One JSON line per repeat goes to --out; lines
 * already there are kept, so a stopped run continues where it left off. tools/replay-stages.ps1 drives it.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentFactory } from '../graph/agent-factory';
import { configuredProvider, sharedModels } from '../config/agent-models';
import {
  isStage,
  replayFrom,
  replayOutcome,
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
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      const started = Date.now();
      const base = {
        case: job.id,
        repeat: job.repeat,
        arm: o.arm,
        from,
        adjustments: process.env.ANALYSIS_ADJUSTMENTS ?? ''
      };
      try {
        const saved = JSON.parse(readFileSync(job.file, 'utf8')) as SavedState;
        const state = await replayFrom(saved, from, stage => CREATE[stage](f));
        appendFileSync(
          o.out,
          JSON.stringify({ ...base, ...replayOutcome(state, from), ms: Date.now() - started }) + '\n'
        );
        console.log(`${job.id} #${job.repeat}: done in ${Math.round((Date.now() - started) / 1000)}s`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        appendFileSync(o.out, JSON.stringify({ ...base, error: message, ms: Date.now() - started }) + '\n');
        console.log(`${job.id} #${job.repeat}: FAILED ${message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, worker));
}
