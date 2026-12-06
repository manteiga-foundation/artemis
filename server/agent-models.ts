// The models a provider offers, for the configuration view's model dropdown: asked live of the
// provider's own models endpoint by the console's server, never by the page. Her saved key goes
// only to that provider's own host; an endpoint's key only to the address it was saved with (the
// rule Hermes itself keeps for OPENAI_API_KEY). Where nothing can be listed, the list is empty and
// the note says why; the dropdown still offers the current model and Other.
import { existsSync, readFileSync } from 'node:fs';
import type { AgentPaths } from './agent';
import { PROVIDERS } from './agent-connection';

export interface ModelList {
  models: string[];
  /** The provider answered. */
  live: boolean;
  note?: string;
}

interface Ask {
  url: string;
  headers: Record<string, string>;
  ids: (body: unknown) => string[];
}

const envOf = (p: AgentPaths): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!existsSync(p.env)) return out;
  for (const line of readFileSync(p.env, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
};

const trimUrl = (u: string) => u.trim().replace(/\/+$/, '');
const openAiIds = (body: unknown) => ((body as { data?: { id?: unknown }[] })?.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean);

/** Where each provider lists its models, and with which header its key goes. */
function askFor(provider: string, baseUrl: string, env: Record<string, string>, vendorBase?: string, typedKey?: string): Ask | { error: string } {
  const spec = PROVIDERS.find((p) => p.id === provider);
  if (!spec) return { error: 'choose a provider' };
  const vendor = (path: string, real: string) => (vendorBase ? `${vendorBase}/${provider}/models` : real + path);
  // A key typed in the configuration view (not saved yet) lists for what it was typed for.
  const key = typedKey || env[spec.keyEnv] || '';
  switch (provider) {
    case 'anthropic':
      if (!key) return { error: 'Save an API key to list its models.' };
      return { url: vendor('', 'https://api.anthropic.com/v1/models?limit=1000'), headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, ids: openAiIds };
    case 'openrouter':
      return { url: vendor('', 'https://openrouter.ai/api/v1/models'), headers: {}, ids: openAiIds };
    case 'nous-api':
      if (!key) return { error: 'Save an API key to list its models.' };
      return { url: vendor('', 'https://inference-api.nousresearch.com/v1/models'), headers: { authorization: `Bearer ${key}` }, ids: openAiIds };
    case 'gemini':
      if (!key) return { error: 'Save an API key to list its models.' };
      return {
        url: vendor('', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'),
        headers: { 'x-goog-api-key': key },
        ids: (body) =>
          ((body as { models?: { name?: string; supportedGenerationMethods?: string[] }[] })?.models ?? [])
            .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
            .map((m) => String(m.name ?? '').replace(/^models\//, ''))
            .filter(Boolean)
      };
    default: {
      // An OpenAI-compatible endpoint: OrcaRouter at its own address, LM Studio, or one typed.
      const base = trimUrl(spec.fixedBaseUrl ?? (baseUrl || spec.defaultBaseUrl || ''));
      if (!/^https?:\/\/[^\s/]+/i.test(base)) return { error: 'Type the endpoint address to list its models.' };
      const keyed = typedKey || (spec.keyEnv === 'OPENAI_API_KEY' ? (trimUrl(env.OPENAI_BASE_URL ?? '') === base ? key : '') : key);
      return { url: vendorBase && spec.fixedBaseUrl ? `${vendorBase}/${provider}/models` : `${base}/models`, headers: keyed ? { authorization: `Bearer ${keyed}` } : {}, ids: openAiIds };
    }
  }
}

export async function listModels(
  p: AgentPaths,
  q: { provider: string; baseUrl: string; apiKey?: string },
  o: { fetch?: typeof fetch; vendorBase?: string } = {}
): Promise<ModelList> {
  const ask = askFor(q.provider, q.baseUrl, envOf(p), o.vendorBase, q.apiKey?.trim() || undefined);
  if ('error' in ask) return { models: [], live: false, note: ask.error };
  try {
    const r = await (o.fetch ?? fetch)(ask.url, { headers: ask.headers, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return { models: [], live: false, note: `The provider did not list its models (${r.status}).` };
    const ids = [...new Set(ask.ids(await r.json()))];
    return { models: ids, live: true };
  } catch (e) {
    return { models: [], live: false, note: `The provider did not answer: ${(e as Error).message}.` };
  }
}
