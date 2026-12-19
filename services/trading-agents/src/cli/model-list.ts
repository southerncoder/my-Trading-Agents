/**
 * The models a provider offers right now, asked from its own API at the URL in use. Nothing is listed in code: when the
 * provider cannot be reached, that is an error.
 */
const trim = (url: string) => url.replace(/\/+$/, '');

export async function listModels(provider: string, url: string, env: NodeJS.ProcessEnv = process.env, get: typeof fetch = fetch): Promise<string[]> {
  const key = provider.toLowerCase().replace(/\s+/g, '_');
  const base = trim(url);
  let address = `${base}/models`;
  const headers: Record<string, string> = {};
  if (key === 'anthropic') {
    address = `${base.replace(/\/v1$/, '')}/v1/models?limit=1000`;
    headers['x-api-key'] = env.ANTHROPIC_API_KEY || '';
    headers['anthropic-version'] = '2023-06-01';
  } else if (key === 'google') {
    address = `${base}/models?pageSize=1000`;
    headers['x-goog-api-key'] = env.GOOGLE_API_KEY || '';
  } else {
    const prefix = key === 'lm_studio' ? 'REMOTE_LM_STUDIO' : key.toUpperCase();
    const apiKey = env[`${prefix}_API_KEY`];
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  }

  let body: any;
  try {
    const res = await get(address, { headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (error) {
    throw new Error(`Could not get the model list from ${provider} at ${base}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }

  // Google lists { models: [{ name: 'models/x', supportedGenerationMethods }] }, everyone else { data: [{ id }] }.
  const ids: string[] = key === 'google'
    ? (body.models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes('generateContent')).map((m: any) => String(m.name).replace(/^models\//, ''))
    : (body.data ?? []).map((m: any) => String(m.id));
  const chat = ids.filter((id) => !/embed/i.test(id)).sort();
  if (chat.length === 0) throw new Error(`${provider} at ${base} lists no chat models.`);
  return chat;
}
