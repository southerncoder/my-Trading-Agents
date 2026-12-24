/**
 * Token and time telemetry for every model call, so a batch of runs can say what it spent.
 *
 * A caller labels the calls it makes with withUsageContext (the stage, the case, the repeat); the model wrapper calls
 * recordLlmCall after each call. Each record adds to the totals of every enclosing context, and is appended as one
 * JSON line to LLM_USAGE_FILE when that is set (analyze runs); replays read the totals instead.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync } from 'node:fs';

export interface UsageTotals {
  calls: number;
  failed: number;
  input_tokens: number;
  output_tokens: number;
  /** Part of input_tokens the provider reused from an earlier call; left out when it never said. */
  cached_tokens?: number;
  ms: number;
}

export interface LlmCall {
  input_tokens: number | null;
  output_tokens: number | null;
  cached_tokens?: number | null;
  ms: number;
  ok: boolean;
}

interface Context {
  labels: Record<string, string | number>;
  totals: UsageTotals[];
}

const store = new AsyncLocalStorage<Context>();

export function emptyTotals(): UsageTotals {
  return { calls: 0, failed: 0, input_tokens: 0, output_tokens: 0, ms: 0 };
}

/** Runs fn with these labels on every call it makes; the calls also add to `totals` when given. */
export function withUsageContext<T>(
  labels: Record<string, string | number>,
  fn: () => Promise<T>,
  totals?: UsageTotals
): Promise<T> {
  const parent = store.getStore();
  return store.run(
    {
      labels: { ...parent?.labels, ...labels },
      totals: [...(parent?.totals ?? []), ...(totals ? [totals] : [])]
    },
    fn
  );
}

export function recordLlmCall(call: LlmCall, model: { provider: string; model: string }): void {
  const ctx = store.getStore();
  for (const t of ctx?.totals ?? []) {
    t.calls += 1;
    if (!call.ok) t.failed += 1;
    t.input_tokens += call.input_tokens ?? 0;
    t.output_tokens += call.output_tokens ?? 0;
    if (typeof call.cached_tokens === 'number') t.cached_tokens = (t.cached_tokens ?? 0) + call.cached_tokens;
    t.ms += call.ms;
  }
  const file = process.env.LLM_USAGE_FILE;
  if (file) {
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...ctx?.labels, ...model, ...call }) + '\n');
  }
}
