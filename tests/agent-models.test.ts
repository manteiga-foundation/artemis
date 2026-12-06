import { describe, expect, test } from 'bun:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listModels } from '../server/agent-models';
import { agentPaths } from '../server/agent';

// The models a provider offers, for the configuration view's dropdown: asked live of the provider's
// own models endpoint by the console's server. Her saved key goes only to that provider's own host
// (an endpoint's key only to the address it was saved with); the console never sees a key.

type Call = { url: string; headers: Record<string, string> };

async function home(env: string) {
  const p = agentPaths(await mkdtemp(join(tmpdir(), 'artemis-models-')));
  await mkdir(p.home, { recursive: true });
  await writeFile(p.env, env);
  return p;
}

const answering = (body: unknown, calls: Call[], status = 200) =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;

describe('the models a provider offers', () => {
  test('Anthropic: its own host with her saved key, the ids as listed', async () => {
    const p = await home('ANTHROPIC_API_KEY=sk-ant-1\n');
    const calls: Call[] = [];
    const r = await listModels(p, { provider: 'anthropic', baseUrl: '' }, { fetch: answering({ data: [{ id: 'claude-opus-5-5' }, { id: 'claude-haiku-5' }] }, calls) });
    expect(r).toEqual({ models: ['claude-opus-5-5', 'claude-haiku-5'], live: true });
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/models?limit=1000');
    expect(calls[0].headers['x-api-key']).toBe('sk-ant-1');
    expect(calls[0].headers['anthropic-version']).toBeTruthy();
  });

  test('without a saved key nothing is asked, and the note says why', async () => {
    const p = await home('');
    const calls: Call[] = [];
    const r = await listModels(p, { provider: 'anthropic', baseUrl: '' }, { fetch: answering({ data: [] }, calls) });
    expect(calls).toHaveLength(0);
    expect(r.models).toEqual([]);
    expect(r.note).toContain('key');
  });

  test('OpenRouter lists without a key; Gemini with its own header, chat models only, without the models/ prefix; Nous with a bearer', async () => {
    const p = await home('GEMINI_API_KEY=g-1\nNOUS_API_KEY=n-1\n');
    const calls: Call[] = [];
    expect((await listModels(p, { provider: 'openrouter', baseUrl: '' }, { fetch: answering({ data: [{ id: 'anthropic/claude-opus-5-5' }] }, calls) })).models).toEqual(['anthropic/claude-opus-5-5']);
    expect(calls[0].url).toBe('https://openrouter.ai/api/v1/models');
    expect(calls[0].headers.authorization).toBeUndefined();
    const gemini = { models: [{ name: 'models/gemini-3-pro', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-5', supportedGenerationMethods: ['embedContent'] }] };
    expect((await listModels(p, { provider: 'gemini', baseUrl: '' }, { fetch: answering(gemini, calls) })).models).toEqual(['gemini-3-pro']);
    expect(calls[1].url).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
    expect(calls[1].headers['x-goog-api-key']).toBe('g-1');
    await listModels(p, { provider: 'nous-api', baseUrl: '' }, { fetch: answering({ data: [] }, calls) });
    expect(calls[2].url).toBe('https://inference-api.nousresearch.com/v1/models');
    expect(calls[2].headers.authorization).toBe('Bearer n-1');
  });

  test('an endpoint: its /models; the saved key only to the address it was saved with', async () => {
    const p = await home('OPENAI_API_KEY=sk-1\nOPENAI_BASE_URL=http://127.0.0.1:11434/v1\n');
    const calls: Call[] = [];
    await listModels(p, { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1/' }, { fetch: answering({ data: [{ id: 'qwen3' }] }, calls) });
    expect(calls[0].url).toBe('http://127.0.0.1:11434/v1/models');
    expect(calls[0].headers.authorization).toBe('Bearer sk-1');
    await listModels(p, { provider: 'custom', baseUrl: 'http://elsewhere.example/v1' }, { fetch: answering({ data: [] }, calls) });
    expect(calls[1].url).toBe('http://elsewhere.example/v1/models');
    expect(calls[1].headers.authorization).toBeUndefined();
    // LM Studio at its default address when none is typed.
    await listModels(p, { provider: 'lmstudio', baseUrl: '' }, { fetch: answering({ data: [{ id: 'gemma' }] }, calls) });
    expect(calls[2].url).toBe('http://127.0.0.1:1234/v1/models');
  });

  test('OrcaRouter: its public list, its key only when it was saved for its address', async () => {
    const p = await home('OPENAI_API_KEY=sk-orca\nOPENAI_BASE_URL=https://api.orcarouter.ai/v1\n');
    const calls: Call[] = [];
    const r = await listModels(p, { provider: 'orcarouter', baseUrl: '' }, { fetch: answering({ data: [{ id: 'orcarouter/auto' }, { id: 'anthropic/claude-opus-5-5' }] }, calls) });
    expect(r.models).toEqual(['orcarouter/auto', 'anthropic/claude-opus-5-5']);
    expect(calls[0].url).toBe('https://api.orcarouter.ai/v1/models');
    expect(calls[0].headers.authorization).toBe('Bearer sk-orca');
    const other = await home('OPENAI_API_KEY=sk-other\nOPENAI_BASE_URL=http://127.0.0.1:11434/v1\n');
    await listModels(other, { provider: 'orcarouter', baseUrl: '' }, { fetch: answering({ data: [] }, calls) });
    expect(calls[1].headers.authorization).toBeUndefined();
  });

  test('a provider that does not answer leaves an empty list and says so; an unknown provider is refused; tests point every vendor at a stand-in', async () => {
    const p = await home('ANTHROPIC_API_KEY=sk-ant-1\n');
    const calls: Call[] = [];
    const down = await listModels(p, { provider: 'anthropic', baseUrl: '' }, { fetch: answering({ error: 'no' }, calls, 401) });
    expect(down.models).toEqual([]);
    expect(down.live).toBe(false);
    expect(down.note).toContain('401');
    expect((await listModels(p, { provider: 'nobody', baseUrl: '' }, { fetch: answering({}, calls) })).note).toBeTruthy();
    await listModels(p, { provider: 'anthropic', baseUrl: '' }, { fetch: answering({ data: [] }, calls), vendorBase: 'http://127.0.0.1:9' });
    expect(calls.at(-1)!.url).toBe('http://127.0.0.1:9/anthropic/models');
  });
});

describe('a key typed before it is saved', () => {
  test('lists with the typed key: to the provider, or to the endpoint it was typed for', async () => {
    const p = await home('');
    const calls: Call[] = [];
    await listModels(p, { provider: 'anthropic', baseUrl: '', apiKey: 'sk-typed' }, { fetch: answering({ data: [{ id: 'claude-opus-5-5' }] }, calls) });
    expect(calls[0].headers['x-api-key']).toBe('sk-typed');
    await listModels(p, { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'sk-local' }, { fetch: answering({ data: [] }, calls) });
    expect(calls[1].headers.authorization).toBe('Bearer sk-local');
  });
});
