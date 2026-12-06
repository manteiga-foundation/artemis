// Her connection to a model, set from the console's configuration view instead of by hand: the
// provider, the model, the endpoint when the provider takes one, and the API key. Provider, model and
// endpoint go into her config.yaml through her own CLI (never by hand); the key goes into her .env
// (owner-only), and only whether one is saved ever leaves this side. Applying asks the launcher to
// reconnect her (server/agent.ts restarts her gateway on the same port), since a running gateway
// may not read a new key.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gatewayEnv, reconnectFile, type AgentPaths } from './agent';

export { reconnectFile };

export interface ProviderSpec {
  /** Hermes' provider name (model.provider). */
  id: string;
  label: string;
  /** Where her .env keeps this provider's key. */
  keyEnv: string;
  /** Whether the provider takes an endpoint (model.base_url). */
  baseUrl: 'none' | 'optional' | 'required';
  defaultBaseUrl?: string;
  /** Local servers answer without one. */
  keyOptional?: boolean;
  /** Saved as this Hermes provider (default: the id): a named OpenAI-compatible service is `custom`. */
  hermes?: string;
  /** A named service's own address, always saved with it. */
  fixedBaseUrl?: string;
}

/** The providers the console offers, in its order. Hermes knows more; these cover the cases people have. */
export const PROVIDERS: readonly ProviderSpec[] = [
  // OrcaRouter: one key for many vendors' models, OpenAI-compatible at its own address.
  { id: 'orcarouter', label: 'OrcaRouter', keyEnv: 'OPENAI_API_KEY', baseUrl: 'none', hermes: 'custom', fixedBaseUrl: 'https://api.orcarouter.ai/v1' },
  { id: 'anthropic', label: 'Anthropic', keyEnv: 'ANTHROPIC_API_KEY', baseUrl: 'none' },
  { id: 'openrouter', label: 'OpenRouter', keyEnv: 'OPENROUTER_API_KEY', baseUrl: 'none' },
  { id: 'nous-api', label: 'Nous Portal', keyEnv: 'NOUS_API_KEY', baseUrl: 'none' },
  { id: 'gemini', label: 'Google Gemini', keyEnv: 'GEMINI_API_KEY', baseUrl: 'none' },
  { id: 'lmstudio', label: 'LM Studio (this machine)', keyEnv: 'LM_API_KEY', baseUrl: 'optional', defaultBaseUrl: 'http://127.0.0.1:1234/v1', keyOptional: true },
  // OpenAI itself, Ollama, vLLM, llama.cpp: any OpenAI-compatible endpoint. Hermes sends
  // OPENAI_API_KEY only to the host named in OPENAI_BASE_URL, so the two are saved together.
  { id: 'custom', label: 'OpenAI-compatible endpoint', keyEnv: 'OPENAI_API_KEY', baseUrl: 'required', keyOptional: true }
];

const providerOf = (id: string) => PROVIDERS.find((p) => p.id === id);

export interface Connection {
  provider: string;
  model: string;
  baseUrl: string;
  /** A key is saved for this provider (its value never leaves her .env). */
  keySaved: boolean;
}

export interface ConnectionInput {
  provider: string;
  model: string;
  baseUrl: string;
  /** Absent or empty: keep the saved key. */
  apiKey?: string;
}

const unquote = (v: string) => v.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');

/** The `model:` block of her config.yaml: its own keys, two spaces in. */
function modelBlock(config: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = config.split(/\r?\n/);
  const start = lines.findIndex((l) => /^model:\s*$/.test(l));
  if (start < 0) return out;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith('#')) break;
    const m = /^ {2}([a-z_]+):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = unquote(m[2]);
  }
  return out;
}

const envValue = (env: string, name: string): string => new RegExp(`^${name}=(.*)$`, 'm').exec(env)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2') ?? '';

const trimUrl = (u: string) => u.trim().replace(/\/+$/, '');

export function readConnection(config: string, env: string): Connection {
  const m = modelBlock(config);
  const saved = trimUrl(m.base_url ?? '');
  // A named service saved as an endpoint reads back by its address.
  const named = PROVIDERS.find((p) => p.fixedBaseUrl && (p.hermes ?? p.id) === m.provider && trimUrl(p.fixedBaseUrl) === saved);
  const provider = named?.id ?? m.provider ?? '';
  const spec = providerOf(provider);
  const baseUrl = m.base_url || (spec?.baseUrl === 'optional' ? (spec.defaultBaseUrl ?? '') : '');
  let keySaved = !!spec && envValue(env, spec.keyEnv) !== '';
  // An endpoint's key is that endpoint's only when it was saved with its address.
  if (keySaved && spec?.keyEnv === 'OPENAI_API_KEY') keySaved = trimUrl(envValue(env, 'OPENAI_BASE_URL')) === trimUrl(baseUrl);
  return { provider, model: m.default || m.model || '', baseUrl, keySaved };
}

export function validateConnection(input: Partial<ConnectionInput>): { ok: boolean; error?: string; value?: ConnectionInput } {
  const spec = providerOf(String(input.provider ?? ''));
  if (!spec) return { ok: false, error: 'choose a provider' };
  const model = String(input.model ?? '').trim();
  if (!model || /\s/.test(model)) return { ok: false, error: 'the model is one name, for example claude-opus-5-5' };
  let baseUrl = String(input.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (spec.fixedBaseUrl) baseUrl = spec.fixedBaseUrl;
  else if (spec.baseUrl === 'none') baseUrl = '';
  else if (baseUrl && !/^https?:\/\/[^\s/]+/i.test(baseUrl)) return { ok: false, error: 'the endpoint is an http(s) address' };
  else if (spec.baseUrl === 'required' && !baseUrl) return { ok: false, error: `${spec.label} needs its endpoint address` };
  const apiKey = String(input.apiKey ?? '').trim();
  if (apiKey && (/\s/.test(apiKey) || apiKey.length > 500)) return { ok: false, error: 'the API key is one token, without spaces' };
  return { ok: true, value: { provider: spec.id, model, baseUrl, ...(apiKey ? { apiKey } : {}) } };
}

/** `hermes config set` pairs for the connection. */
export const connectionCommands = (c: ConnectionInput): [string, string][] => [
  ['model.provider', providerOf(c.provider)?.hermes ?? c.provider],
  ['model.default', c.model],
  ['model.base_url', c.baseUrl]
];

const setEnvLine = (env: string, name: string, value: string): string => {
  const line = `${name}=${value}`;
  const re = new RegExp(`^${name}=.*$`, 'm');
  if (re.test(env)) return env.replace(re, line);
  const sep = env && !env.endsWith('\n') ? '\n' : '';
  return `${env}${sep}${line}\n`;
};

/** Her .env with the connection's key (when one was typed); everything else as it was. */
export function envWithConnection(env: string, c: ConnectionInput): string {
  const spec = providerOf(c.provider);
  if (!spec || !c.apiKey) return env;
  let out = setEnvLine(env, spec.keyEnv, c.apiKey);
  if (spec.keyEnv === 'OPENAI_API_KEY') out = setEnvLine(out, 'OPENAI_BASE_URL', c.baseUrl);
  return out;
}

type Run = (args: string[], env: Record<string, string>) => Promise<number>;

const runHer: Run = async (args, env) => {
  const proc = Bun.spawn(args, { env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  return proc.exited;
};

/** Saves a validated connection into her home and asks the launcher to reconnect her. */
export async function applyConnection(p: AgentPaths, c: ConnectionInput, o: { run?: Run; env?: Record<string, string | undefined> } = {}): Promise<{ ok: boolean; error?: string }> {
  const run = o.run ?? runHer;
  // Her CLI runs with her home and nothing of another Hermes (the gateway's own environment).
  const env = gatewayEnv(o.env ?? process.env, { paths: p, port: 0, key: '' });
  for (const [key, value] of connectionCommands(c)) {
    const code = await run([p.hermes, 'config', 'set', key, value], env);
    if (code !== 0) return { ok: false, error: `her configuration refused ${key}` };
  }
  if (c.apiKey) {
    const before = existsSync(p.env) ? readFileSync(p.env, 'utf8') : '';
    writeFileSync(p.env, envWithConnection(before, c));
    chmodSync(p.env, 0o600);
  }
  writeFileSync(reconnectFile(p), String(Date.now()));
  return { ok: true };
}

/** What the console may know: the providers, and her connection without its key. */
export function connectionReport(p: AgentPaths): { providers: readonly ProviderSpec[]; connection: Connection } {
  const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  return { providers: PROVIDERS, connection: readConnection(read(join(p.home, 'config.yaml')), read(p.env)) };
}
