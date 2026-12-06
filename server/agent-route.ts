// The console's route to her (served by the console's own server, vite.config.ts): /agent/status
// and /agent/chat. The Bun side holds her key and adds it; the browser never sees it. Only the
// console may call: a page needs the console's header (which no site can send without a CORS
// preflight this route never answers) and, when it says where it comes from, the console's origin.
import { existsSync, readFileSync } from 'node:fs';
import { AGENT_MODEL, type AgentPaths, type AgentState } from './agent';
import { PROVIDERS, applyConnection, connectionReport, validateConnection, type ConnectionInput } from './agent-connection';
import { listModels, type ModelList } from './agent-models';

// What each provider listed, for five minutes: the dropdown opens often, catalogs change rarely.
const listed = new Map<string, { at: number; list: ModelList }>();

export const CONSOLE_HEADER = 'x-artemis-console';
export const SETUP_HINT = 'Install her with Artemis: curl -fsSL https://artemis.n30.ai/install.sh | sh (her home is ~/.artemis/agent-home), then start Artemis with the artemis command.';

export interface AgentLink {
  url: string;
  key: string;
}

/** Her gateway: from the launcher's environment, else from her runtime file and her .env. */
export function resolveLink(env: Record<string, string | undefined>, p: AgentPaths): AgentLink | null {
  if (env.ARTEMIS_AGENT_URL && env.ARTEMIS_AGENT_KEY) return { url: env.ARTEMIS_AGENT_URL, key: env.ARTEMIS_AGENT_KEY };
  try {
    if (!existsSync(p.runtime)) return null;
    const { url } = JSON.parse(readFileSync(p.runtime, 'utf8')) as { url?: string };
    const key = /^API_SERVER_KEY=(.*)$/m.exec(readFileSync(p.env, 'utf8'))?.[1]?.trim();
    return url && key ? { url, key } : null;
  } catch {
    return null;
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const fromConsole = (req: Request): boolean => {
  if (req.headers.get(CONSOLE_HEADER) !== '1') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('host') ?? new URL(req.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

/** Answers /agent/* requests; null for anything else. */
export async function handleAgent(
  req: Request,
  o: { link: AgentLink | null; state: AgentState; paths?: AgentPaths; applyConnection?: (p: AgentPaths, c: ConnectionInput) => Promise<{ ok: boolean; error?: string }>; listModels?: typeof listModels },
  fetchImpl: typeof fetch = fetch
): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith('/agent/')) return null;
  if (!fromConsole(req)) return json({ error: 'only the console talks to her' }, 403);

  // Her connection to a model (server/agent-connection.ts): read without its key, saved from the
  // configuration view.
  // The models a provider offers, for the dropdown (server/agent-models.ts).
  // A key typed but not saved lists through a POST (never in an address), and is not kept.
  if (path === '/agent/models' && o.paths && req.method === 'POST') {
    let ask: { provider: string; baseUrl: string; apiKey?: string };
    try {
      const b = (await req.json()) as Record<string, unknown>;
      ask = { provider: String(b.provider ?? ''), baseUrl: String(b.baseUrl ?? ''), apiKey: String(b.apiKey ?? '') };
    } catch {
      return json({ error: 'a model list is asked as {"provider", "baseUrl", "apiKey"}' }, 400);
    }
    return json(await (o.listModels ?? listModels)(o.paths, ask, { vendorBase: process.env.ARTEMIS_MODEL_VENDOR_BASE || undefined }));
  }
  if (path === '/agent/models' && o.paths && req.method === 'GET') {
    const q = new URL(req.url).searchParams;
    const ask = { provider: q.get('provider') ?? '', baseUrl: q.get('baseUrl') ?? '' };
    const id = `${ask.provider} ${ask.baseUrl}`;
    const hit = listed.get(id);
    if (hit && hit.list.live && Date.now() - hit.at < 300_000) return json(hit.list);
    const list = await (o.listModels ?? listModels)(o.paths, ask, { vendorBase: process.env.ARTEMIS_MODEL_VENDOR_BASE || undefined });
    listed.set(id, { at: Date.now(), list });
    return json(list);
  }
  if (path === '/agent/connection' && o.paths) {
    if (o.state !== 'installed') return json({ installed: false, providers: PROVIDERS, connection: null, setup: SETUP_HINT });
    if (req.method === 'GET') return json({ installed: true, ...connectionReport(o.paths) });
    if (req.method === 'POST') {
      let input: Partial<ConnectionInput>;
      try {
        input = (await req.json()) as Partial<ConnectionInput>;
      } catch {
        return json({ error: 'a connection is {"provider", "model", "baseUrl", "apiKey"}' }, 400);
      }
      const valid = validateConnection(input);
      if (!valid.ok || !valid.value) return json({ error: valid.error }, 400);
      const done = await (o.applyConnection ?? applyConnection)(o.paths, valid.value);
      if (!done.ok) return json({ error: done.error }, 500);
      // A new key may open more models: the provider is asked again.
      for (const id of listed.keys()) if (id.startsWith(`${valid.value.provider} `)) listed.delete(id);
      return json({ ok: true, connection: connectionReport(o.paths).connection, reconnecting: existsSync(o.paths.runtime) });
    }
  }

  if (path === '/agent/status' && req.method === 'GET') {
    if (!o.link) return json({ connected: false, state: o.state, setup: SETUP_HINT });
    const up = await fetchImpl(`${o.link.url}/health`, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.ok)
      .catch(() => false);
    return up ? json({ connected: true, state: 'running', model: AGENT_MODEL }) : json({ connected: false, state: o.state, setup: SETUP_HINT });
  }

  if (path === '/agent/chat' && req.method === 'POST') {
    if (!o.link) return json({ error: 'she is not connected', setup: SETUP_HINT }, 503);
    let messages: unknown;
    try {
      messages = ((await req.json()) as { messages?: unknown }).messages;
    } catch {
      return json({ error: 'a turn is {"messages": [...]}' }, 400);
    }
    if (!Array.isArray(messages)) return json({ error: 'a turn is {"messages": [...]}' }, 400);
    const upstream = await fetchImpl(`${o.link.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${o.link.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: AGENT_MODEL, stream: true, messages }),
      signal: req.signal
    }).catch((e: unknown) => e as Error);
    if (upstream instanceof Error) return json({ error: `her gateway did not answer: ${upstream.message}` }, 502);
    if (!upstream.ok || !upstream.body) return json({ error: `her gateway answered ${upstream.status}` }, 502);
    return new Response(upstream.body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
  }

  return json({ error: 'not found' }, 404);
}
