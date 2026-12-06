import { describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile, mkdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROVIDERS, applyConnection, connectionCommands, envWithConnection, readConnection, reconnectFile, validateConnection } from '../server/agent-connection';
import { agentPaths } from '../server/agent';

// Her connection to a model, set from the configuration view instead of by hand: the provider, the
// model, the endpoint when the provider needs one, and the API key. The first three go into her
// config.yaml through her own CLI; the key goes into her .env (owner-only) and never comes back.

const CONFIG = `# a comment
model:
  # Default model to use
  default: "claude-opus-5-5"

  # Inference provider selection:
  #   "custom" - set base_url below
  provider: "anthropic"
kanban:
  review_dispatch: true
`;

describe('her connection: reading', () => {
  test('provider, model and endpoint from her config.yaml; whether the provider’s key is saved, never the key', () => {
    expect(readConnection(CONFIG, 'X=1\nANTHROPIC_API_KEY=sk-ant-secret\n')).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', keySaved: true });
    expect(readConnection(CONFIG, 'ANTHROPIC_API_KEY=\n').keySaved).toBe(false);
    expect(JSON.stringify(readConnection(CONFIG, 'ANTHROPIC_API_KEY=sk-ant-secret\n'))).not.toContain('secret');
  });

  test('an endpoint as written; LM Studio without one reads as its default; nothing configured reads empty', () => {
    const custom = 'model:\n  default: qwen3\n  provider: custom\n  base_url: http://127.0.0.1:11434/v1\n';
    expect(readConnection(custom, '')).toEqual({ provider: 'custom', model: 'qwen3', baseUrl: 'http://127.0.0.1:11434/v1', keySaved: false });
    expect(readConnection('model:\n  default: gemma\n  provider: lmstudio\n  base_url: \'\'\n', '').baseUrl).toBe('http://127.0.0.1:1234/v1');
    expect(readConnection('', '')).toEqual({ provider: '', model: '', baseUrl: '', keySaved: false });
  });
});

describe('her connection: what may be saved', () => {
  test('a known provider and a model are needed; an endpoint where the provider takes one; a key is one token', () => {
    expect(validateConnection({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '' })).toEqual({ ok: true, value: { provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '' } });
    expect(validateConnection({ provider: 'nobody', model: 'x', baseUrl: '' }).ok).toBe(false);
    expect(validateConnection({ provider: 'anthropic', model: ' ', baseUrl: '' }).ok).toBe(false);
    expect(validateConnection({ provider: 'anthropic', model: 'a\nb', baseUrl: '' }).ok).toBe(false);
    expect(validateConnection({ provider: 'custom', model: 'qwen3', baseUrl: '' }).ok).toBe(false);
    expect(validateConnection({ provider: 'custom', model: 'qwen3', baseUrl: 'ftp://x' }).ok).toBe(false);
    expect(validateConnection({ provider: 'custom', model: 'qwen3', baseUrl: 'http://127.0.0.1:11434/v1/' })).toEqual({ ok: true, value: { provider: 'custom', model: 'qwen3', baseUrl: 'http://127.0.0.1:11434/v1' } });
    expect(validateConnection({ provider: 'anthropic', model: 'm', baseUrl: '', apiKey: 'sk ant' }).ok).toBe(false);
    expect(validateConnection({ provider: 'anthropic', model: 'm', baseUrl: '', apiKey: 'sk-ant-1' }).value?.apiKey).toBe('sk-ant-1');
    // A provider without an endpoint drops one that was typed.
    expect(validateConnection({ provider: 'anthropic', model: 'm', baseUrl: 'http://x' }).value?.baseUrl).toBe('');
  });

  test('every provider names where its key goes', () => {
    for (const p of PROVIDERS) expect(p.keyEnv).toMatch(/^[A-Z][A-Z0-9_]+$/);
    expect(PROVIDERS.map((p) => p.id)).toEqual(['orcarouter', 'anthropic', 'openrouter', 'nous-api', 'gemini', 'lmstudio', 'custom']);
  });
});

describe('her connection: OrcaRouter, first in the list', () => {
  const ORCA = 'https://api.orcarouter.ai/v1';
  test('saved as an OpenAI-compatible endpoint at its own address, and read back as OrcaRouter', () => {
    expect(validateConnection({ provider: 'orcarouter', model: 'orcarouter/auto', baseUrl: 'http://typed.example' }).value).toEqual({ provider: 'orcarouter', model: 'orcarouter/auto', baseUrl: ORCA });
    expect(connectionCommands({ provider: 'orcarouter', model: 'orcarouter/auto', baseUrl: ORCA })).toEqual([
      ['model.provider', 'custom'],
      ['model.default', 'orcarouter/auto'],
      ['model.base_url', ORCA]
    ]);
    const config = `model:\n  default: orcarouter/auto\n  provider: custom\n  base_url: ${ORCA}\n`;
    expect(readConnection(config, `OPENAI_API_KEY=sk-orca\nOPENAI_BASE_URL=${ORCA}\n`)).toEqual({ provider: 'orcarouter', model: 'orcarouter/auto', baseUrl: ORCA, keySaved: true });
    // A key saved for another endpoint is not OrcaRouter's.
    expect(readConnection(config, 'OPENAI_API_KEY=sk-other\nOPENAI_BASE_URL=http://127.0.0.1:11434/v1\n').keySaved).toBe(false);
  });

  test('its key is paired with its address, the only host Hermes sends it to', () => {
    expect(envWithConnection('', { provider: 'orcarouter', model: 'orcarouter/auto', baseUrl: ORCA, apiKey: 'sk-orca' })).toBe(`OPENAI_API_KEY=sk-orca\nOPENAI_BASE_URL=${ORCA}\n`);
  });
});

describe('her connection: writing', () => {
  test('her CLI sets the provider, the model and the endpoint (cleared when the provider takes none)', () => {
    expect(connectionCommands({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '' })).toEqual([
      ['model.provider', 'anthropic'],
      ['model.default', 'claude-opus-5-5'],
      ['model.base_url', '']
    ]);
  });

  test('the key goes into her .env beside what is there; no key typed keeps the saved one; a custom endpoint pairs its key with its address', () => {
    const env = 'X=1\nANTHROPIC_API_KEY=old\n';
    expect(envWithConnection(env, { provider: 'anthropic', model: 'm', baseUrl: '', apiKey: 'new' })).toBe('X=1\nANTHROPIC_API_KEY=new\n');
    expect(envWithConnection(env, { provider: 'anthropic', model: 'm', baseUrl: '' })).toBe(env);
    expect(envWithConnection('X=1', { provider: 'openrouter', model: 'm', baseUrl: '', apiKey: 'or-1' })).toBe('X=1\nOPENROUTER_API_KEY=or-1\n');
    // Hermes sends OPENAI_API_KEY only to the host named in OPENAI_BASE_URL.
    expect(envWithConnection('', { provider: 'custom', model: 'm', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-1' })).toBe('OPENAI_API_KEY=sk-1\nOPENAI_BASE_URL=https://api.openai.com/v1\n');
  });

  test('applying: her CLI with her environment, the key into her .env (0600), and a request for the launcher to reconnect her', async () => {
    const root = await mkdtemp(join(tmpdir(), 'artemis-connection-'));
    const p = agentPaths(root);
    await mkdir(p.home, { recursive: true });
    await writeFile(p.env, 'API_SERVER_KEY=k\n');
    const calls: { args: string[]; home?: string; profile?: string }[] = [];
    const run = async (args: string[], env: Record<string, string>) => {
      calls.push({ args, home: env.HERMES_HOME, profile: env.HERMES_SESSION_PROFILE });
      return 0;
    };
    const r = await applyConnection(p, { provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', apiKey: 'sk-ant-9' }, { run, env: { HOME: '/u', HERMES_SESSION_PROFILE: 'theirs' } });
    expect(r).toEqual({ ok: true });
    expect(calls.map((c) => c.args)).toEqual([
      [p.hermes, 'config', 'set', 'model.provider', 'anthropic'],
      [p.hermes, 'config', 'set', 'model.default', 'claude-opus-5-5'],
      [p.hermes, 'config', 'set', 'model.base_url', '']
    ]);
    // Her home, and nothing of another Hermes.
    expect(calls.every((c) => c.home === p.home && c.profile === undefined)).toBe(true);
    expect(await readFile(p.env, 'utf8')).toBe('API_SERVER_KEY=k\nANTHROPIC_API_KEY=sk-ant-9\n');
    expect(((await stat(p.env)).mode & 0o777).toString(8)).toBe('600');
    expect(existsSync(reconnectFile(p))).toBe(true);
    // Her CLI refusing a value is said, and nothing is asked of the launcher.
    const failing = await applyConnection(p, { provider: 'anthropic', model: 'x', baseUrl: '' }, { run: async () => 1, env: { HOME: '/u' } });
    expect(failing.ok).toBe(false);
  });
});
