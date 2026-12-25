import assert from 'node:assert/strict';
import { hostname } from 'node:os';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { AgentFactory } from '../../src/graph/agent-factory';
import { ModelProvider } from '../../src/models/provider';

// What a local model server really receives. The temperature used to be set in code and never sent.
const sent: any[] = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    sent.push(JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ model: 'x', created_at: '2030-01-01T00:00:00Z', message: { role: 'assistant', content: 'ok' }, done: true, done_reason: 'stop' }));
  });
});
await new Promise<void>((r) => server.listen(0, () => r()));
const names = ['OLLAMA_BASE_URL', 'PORTFOLIO_MANAGER_LLM_MODEL', 'TRADER_LLM_MODEL', 'MANAGERS_LLM_MODEL'];
const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
const realCreate = ModelProvider.createModelAsync;
try {
  for (const n of names) delete process.env[n];
  process.env.OLLAMA_BASE_URL = `http://${hostname()}:${(server.address() as AddressInfo).port}`;
  const ask = async (more: object) => {
    const llm = await ModelProvider.createModelAsync({ provider: 'ollama', modelName: 'temperature-test', ...more });
    await llm.invoke('hi');
    return sent.at(-1);
  };
  assert.equal('temperature' in (await ask({})).options, false, 'none set: the model keeps its own default');
  assert.equal((await ask({ temperature: 0 })).options.temperature, 0, 'sent in options, where Ollama reads it');
  assert.equal('temperature' in (await ask({})).options, false, 'one temperature must not leak into another instance');
  assert.ok((await ask({ temperature: 0 })).options.num_ctx > 0, 'the context size is still sent');
  assert.equal('num_predict' in (await ask({})).options, false, 'no output limit set: the model keeps its own');
  assert.equal((await ask({ maxTokens: 256000 })).options.num_predict, 256000, 'output limit sent in options, where Ollama reads it');

  // The Portfolio Manager decides at temperature 0; an agent on the same model is left as it was.
  const asked: any[] = [];
  (ModelProvider as any).createModelAsync = async (c: any) => { asked.push(c); return {}; };
  const make = async (provider: string, method: string) => {
    await (new AgentFactory({ llmProvider: provider, quickThinkLlm: 'm', deepThinkLlm: 'm' } as any) as any)[method]();
    if (asked.at(-1).maxTokens !== 256000) throw new Error('the agent did not ask for the 256k output limit');
    return asked.at(-1).temperature;
  };
  assert.equal(await make('ollama', 'createPortfolioManager'), 0);
  assert.equal(await make('ollama', 'createTrader'), undefined);
  assert.equal(await make('openai', 'createPortfolioManager'), 0);
  assert.equal(await make('openai', 'createTrader'), 0.3, 'hosted providers always did receive 0.3');
} finally {
  (ModelProvider as any).createModelAsync = realCreate;
  for (const n of names) if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n];
  server.close();
}
