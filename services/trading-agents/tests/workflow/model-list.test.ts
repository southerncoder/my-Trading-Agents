import assert from 'node:assert/strict';
import { listModels } from '../../src/cli/model-list';

let asked: { url: string; headers: Record<string, string> } = { url: '', headers: {} };
const answer = (body: unknown, status = 200) => (async (url: string, init: any) => {
  asked = { url, headers: init.headers };
  return new Response(JSON.stringify(body), { status });
}) as unknown as typeof fetch;

// The list comes from the URL in use, without embedding models.
assert.deepEqual(await listModels('Ollama', 'http://host:1/v1/', {}, answer({ data: [{ id: 'b' }, { id: 'a' }, { id: 'x-embedding' }] })), ['a', 'b']);
assert.equal(asked.url, 'http://host:1/v1/models');
assert.equal(asked.headers.Authorization, undefined);

await listModels('OpenAI', 'http://host/v1', { OPENAI_API_KEY: 'k' }, answer({ data: [{ id: 'a' }] }));
assert.equal(asked.headers.Authorization, 'Bearer k');

await listModels('Anthropic', 'http://host/', { ANTHROPIC_API_KEY: 'k' }, answer({ data: [{ id: 'a' }] }));
assert.equal(asked.url, 'http://host/v1/models?limit=1000');
assert.equal(asked.headers['x-api-key'], 'k');

const google = { models: [{ name: 'models/a', supportedGenerationMethods: ['generateContent'] }, { name: 'models/b', supportedGenerationMethods: ['other'] }] };
assert.deepEqual(await listModels('Google', 'http://host/v1', { GOOGLE_API_KEY: 'k' }, answer(google)), ['a']);

// No list is an error, never a guess.
await assert.rejects(listModels('OpenAI', 'http://host/v1', {}, answer({}, 401)), /Could not get the model list from OpenAI at http:\/\/host\/v1: HTTP 401/);
await assert.rejects(listModels('Ollama', 'http://host/v1', {}, answer({ data: [] })), /lists no chat models/);
console.log('✅ model-list: the menu shows what the provider offers');
