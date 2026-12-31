import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { HumanMessage } from '@langchain/core/messages';
import { VercelAISDKLangChainWrapper } from '../../src/models/vercel-ai-sdk-wrapper';
import { emptyTotals, recordLlmCall, withUsageContext } from '../../src/observability/llm-usage';

const who = { provider: 'test', model: 'm' };

/** The reused-token count must survive the trip through the SDK: a made-up server answers, no model is called. */
async function cachedCountIsRecorded(reported: number | undefined) {
  const server = createServer((req, res) => {
    req.resume().on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        model: 'm', created_at: '2026-01-05T00:00:00Z', message: { role: 'assistant', content: 'hi' }, done: true, done_reason: 'stop',
        prompt_eval_count: 100, eval_count: 3, ...(reported === undefined ? {} : { prompt_eval_cached_count: reported })
      }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, () => resolve()));
  const before = process.env.OLLAMA_BASE_URL;
  process.env.OLLAMA_BASE_URL = `http://${hostname()}:${(server.address() as AddressInfo).port}`;
  try {
    const totals = emptyTotals();
    const model = new VercelAISDKLangChainWrapper({ provider: 'ollama', model: 'm' });
    await withUsageContext({}, () => model.invoke([new HumanMessage('q')]), totals);
    assert.equal(totals.input_tokens, 100);
    assert.equal(totals.cached_tokens, reported);
  } finally {
    if (before === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = before;
    server.close();
  }
}

async function main() {
  await cachedCountIsRecorded(64);
  await cachedCountIsRecorded(0);
  await cachedCountIsRecorded(undefined);

  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  const file = join(dir, 'u.jsonl');
  process.env.LLM_USAGE_FILE = file;
  try {
    const outer = emptyTotals();
    const inner = emptyTotals();
    await withUsageContext(
      { case: 'c1', repeat: 2 },
      async () => {
        recordLlmCall({ input_tokens: 10, output_tokens: 5, ms: 7, ok: true }, who);
        await withUsageContext(
          { stage: 'trader' },
          async () => {
            await new Promise(r => setTimeout(r, 1));
            recordLlmCall({ input_tokens: null, output_tokens: null, ms: 3, ok: false }, who);
          },
          inner
        );
      },
      outer
    );
    recordLlmCall({ input_tokens: 1, output_tokens: 1, ms: 1, ok: true }, who); // outside: adds to no totals

    assert.deepEqual(outer, { calls: 2, failed: 1, input_tokens: 10, output_tokens: 5, ms: 10 });
    assert.deepEqual(inner, { calls: 1, failed: 1, input_tokens: 0, output_tokens: 0, ms: 3 });
    const reused = emptyTotals();
    await withUsageContext({}, async () => {
      recordLlmCall({ input_tokens: 10, output_tokens: 1, cached_tokens: 8, ms: 1, ok: true }, who);
      recordLlmCall({ input_tokens: 10, output_tokens: 1, cached_tokens: null, ms: 1, ok: true }, who);
    }, reused);
    assert.equal(reused.cached_tokens, 8);
    const lines = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(l => JSON.parse(l));
    assert.equal(lines.length, 5);
    assert.equal(lines[0].case, 'c1');
    assert.equal(lines[0].stage, undefined);
    assert.equal(lines[1].stage, 'trader');
    assert.equal(lines[1].repeat, 2, 'inner context keeps the outer labels');
    assert.equal(lines[2].case, undefined);
    console.log('llm-usage: all assertions passed');
  } finally {
    delete process.env.LLM_USAGE_FILE;
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
