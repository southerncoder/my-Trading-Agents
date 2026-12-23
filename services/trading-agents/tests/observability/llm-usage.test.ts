import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { emptyTotals, recordLlmCall, withUsageContext } from '../../src/observability/llm-usage';

const who = { provider: 'test', model: 'm' };

async function main() {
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
    const lines = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(l => JSON.parse(l));
    assert.equal(lines.length, 3);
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
