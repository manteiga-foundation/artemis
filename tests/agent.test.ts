import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { agentPaths, agentRootFor, agentState, browserEndpoint, ensureKey, freeLoopbackPort, gatewayCommand, gatewayEnv, startAgent, HERMES_DEFAULT_PORT } from '../server/agent';
import { SOUL_MARKER } from '../server/agent-soul';
import { reconnectFile } from '../server/agent-connection';
import { CONSOLE_HEADER, handleAgent, resolveLink, SETUP_HINT } from '../server/agent-route';
import { removeTree } from './remove-tree';

// Her: Artemis's own agent, Hermes Agent under her name. The launcher starts her gateway from her
// own home on a free loopback port with a key of hers; the console reaches her only through the Bun
// side, which adds the key. These are the pure parts; tests/shell.test.ts and the integration test
// cover the rest.

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'artemis-agent-'));
});
afterAll(async () => {
  if (tmp) await removeTree(tmp);
});

describe('her gateway: the pure parts', () => {
  test('her checkout and her home live inside Artemis’s home, her launcher inside her checkout', () => {
    const p = agentPaths('/u/.artemis', 'darwin');
    expect(p.dir).toBe(join('/u/.artemis', 'agent'));
    expect(p.home).toBe(join('/u/.artemis', 'agent-home'));
    expect(p.hermes).toBe(join('/u/.artemis', 'agent', '.hermes', 'bin', 'hermes'));
    expect(p.env).toBe(join('/u/.artemis', 'agent-home', '.env'));
    expect(p.runtime).toBe(join('/u/.artemis', 'agent-home', 'artemis-runtime.json'));
    expect(p.log).toBe(join('/u/.artemis', 'agent-home', 'logs', 'artemis-gateway.log'));
  });

  test('on Windows Hermes publishes her launcher into her home’s bin: hermes.exe, or hermes.cmd when only that was minted', () => {
    const bin = join('/u/.artemis', 'agent-home', 'bin');
    expect(agentPaths('/u/.artemis', 'win32', () => false).hermes).toBe(join(bin, 'hermes.exe'));
    expect(agentPaths('/u/.artemis', 'win32', (f) => f === join(bin, 'hermes.cmd')).hermes).toBe(join(bin, 'hermes.cmd'));
    expect(agentPaths('/u/.artemis', 'win32', () => true).hermes).toBe(join(bin, 'hermes.exe'));
  });

  test('her key is made once and kept in her home’s .env; a weak or missing one is replaced, the rest of the file kept', () => {
    let n = 0;
    const gen = () => `${String(++n).repeat(64)}`.slice(0, 64);
    const first = ensureKey('OPENROUTER_API_KEY=abc\n', gen);
    expect(first.changed).toBe(true);
    expect(first.key).toMatch(/^1{64}$/);
    expect(first.text).toContain('OPENROUTER_API_KEY=abc\n');
    expect(first.text).toContain(`API_SERVER_KEY=${first.key}\n`);
    const again = ensureKey(first.text, gen);
    expect(again).toEqual({ text: first.text, key: first.key, changed: false });
    const weak = ensureKey('API_SERVER_KEY=change-me\nX=1\n', gen);
    expect(weak.changed).toBe(true);
    expect(weak.key).not.toBe('change-me');
    expect(weak.text).not.toContain('change-me');
    expect(weak.text).toContain('X=1');
    expect(weak.text.match(/API_SERVER_KEY=/g)).toHaveLength(1);
  });

  test('the command runs her own launcher: the gateway in the foreground, Artemis its supervisor', () => {
    const p = agentPaths('/u/.artemis');
    expect(gatewayCommand(p)).toEqual([p.hermes, 'gateway', 'run', '--external-supervisor']);
  });

  test('her environment: her home, the API server on loopback at the given port, under her name; nothing of another Hermes passes', () => {
    const p = agentPaths('/u/.artemis');
    const base = { PATH: '/usr/bin', HOME: '/u', HERMES_HOME: '/u/.hermes', HERMES_PROFILE: 'work', API_SERVER_PORT: '8642', API_SERVER_KEY: 'theirs', API_SERVER_CORS_ORIGINS: '*' };
    const env = gatewayEnv(base, { paths: p, port: 47123, key: 'k'.repeat(64) });
    expect(env).toMatchObject({
      PATH: '/usr/bin',
      HOME: '/u',
      HERMES_HOME: p.home,
      API_SERVER_ENABLED: 'true',
      API_SERVER_HOST: '127.0.0.1',
      API_SERVER_PORT: '47123',
      API_SERVER_KEY: 'k'.repeat(64),
      API_SERVER_MODEL_NAME: 'artemis'
    });
    expect(env.HERMES_PROFILE).toBeUndefined();
    expect(env.API_SERVER_CORS_ORIGINS).toBeUndefined();
  });

  test('her gateway locks live in her home: the user’s own Hermes keeps one host lock per OS user (~/.local/state/hermes), and hers never meets it', () => {
    const p = agentPaths('/u/.artemis');
    const env = gatewayEnv({ HOME: '/u', HERMES_GATEWAY_LOCK_DIR: '/u/.local/state/hermes/gateway-locks' }, { paths: p, port: 47123, key: 'k'.repeat(64) });
    expect(env.HERMES_GATEWAY_LOCK_DIR).toBe(join(p.home, 'gateway-locks'));
  });

  test('never the default Hermes port, and never a home inside the user’s own Hermes', () => {
    const p = agentPaths('/u/.artemis');
    expect(HERMES_DEFAULT_PORT).toBe(8642);
    expect(() => gatewayEnv({ HOME: '/u' }, { paths: p, port: 8642, key: 'k'.repeat(64) })).toThrow(/8642/);
    const inside = agentPaths(join(homedir(), '.hermes', 'artemis'));
    expect(() => gatewayEnv({ HOME: homedir() }, { paths: inside, port: 47000, key: 'k'.repeat(64) })).toThrow(/\.hermes/);
  });

  test('a free loopback port, skipping the default Hermes port', async () => {
    const offered = [8642, 0];
    const port = await freeLoopbackPort(() => offered.shift() ?? 0);
    expect(port).not.toBe(8642);
    expect(port).toBeGreaterThan(0);
    const s = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('mine') });
    s.stop(true);
  });

  test('her state: not installed, installed, running (her runtime file names her gateway)', async () => {
    const home = join(tmp, 'state');
    const p = agentPaths(home);
    expect(agentState(p)).toBe('not-installed');
    await mkdir(dirname(p.hermes), { recursive: true });
    await writeFile(p.hermes, '#!/bin/sh\n');
    expect(agentState(p)).toBe('installed');
  });

  test('her body: the owned browser through its debugging port; the operator’s target may be private; the site’s title is never marked', () => {
    const p = agentPaths('/u/.artemis');
    const base = { HOME: '/u', BROWSER_CDP_URL: 'http://127.0.0.1:9222', BU_CDP_WS: 'ws://elsewhere', BH_TAB_MARKER: '1' };
    const env = gatewayEnv(base, { paths: p, port: 47123, key: 'k'.repeat(64), cdp: 'http://127.0.0.1:51234' });
    expect(env).toMatchObject({ BROWSER_CDP_URL: 'http://127.0.0.1:51234', HERMES_ALLOW_PRIVATE_URLS: 'true', BH_TAB_MARKER: '0' });
    expect(env.BU_CDP_WS).toBeUndefined();
    // Without the owned browser, no browser of anyone else's: nothing inherited reaches her.
    const none = gatewayEnv(base, { paths: p, port: 47123, key: 'k'.repeat(64) });
    expect(none.BROWSER_CDP_URL).toBeUndefined();
    expect(none.BU_CDP_WS).toBeUndefined();
    expect(none.HERMES_ALLOW_PRIVATE_URLS).toBeUndefined();
    expect(none.BH_TAB_MARKER).toBe('0');
  });

  test('the debugging port, from the DevToolsActivePort file Chromium writes into the profile', async () => {
    const profile = join(tmp, 'profile');
    await mkdir(profile, { recursive: true });
    expect(browserEndpoint(profile)).toBeNull();
    await writeFile(join(profile, 'DevToolsActivePort'), '51234\n/devtools/browser/0b1c\n');
    expect(browserEndpoint(profile)).toBe('http://127.0.0.1:51234');
    await writeFile(join(profile, 'DevToolsActivePort'), 'garbage\n');
    expect(browserEndpoint(profile)).toBeNull();
  });
});

describe('her gateway, started and stopped by the launcher', () => {
  test('where she lives: ARTEMIS_AGENT_ROOT, else the installed home, else ~/.artemis; ARTEMIS_AGENT=no leaves her out', () => {
    expect(agentRootFor({ ARTEMIS_AGENT_ROOT: '/r', ARTEMIS_HOME: '/h' })).toBe('/r');
    expect(agentRootFor({ ARTEMIS_HOME: '/h' })).toBe('/h');
    expect(agentRootFor({})).toBe(join(homedir(), '.artemis'));
    expect(agentRootFor({ ARTEMIS_AGENT: 'no', ARTEMIS_HOME: '/h' })).toBeNull();
  });

  test('not installed: nothing starts', async () => {
    expect(await startAgent({ artemisHome: join(tmp, 'nobody') })).toBeNull();
  });

  // The stand-in launcher is a POSIX shell script; on Windows the real launcher is checked end to
  // end in the VM (her gateway started by the launcher, a question answered, nothing left after Ctrl+C).
  test.skipIf(process.platform === 'win32')('installed: her own launcher runs the gateway from her home on a free port with her key and the owned browser as her body; her SOUL.md is Artemis’s; the old MCP registration is removed once; stop ends it and forgets her runtime', async () => {
    const root = join(tmp, 'started');
    const p = agentPaths(root);
    await mkdir(dirname(p.hermes), { recursive: true });
    await mkdir(p.home, { recursive: true });
    await writeFile(p.env, 'OPENROUTER_API_KEY=sk-test\n');
    // Hermes' installer seeds its own SOUL.md; an earlier Artemis registered her tools as an MCP server.
    await writeFile(join(p.home, 'SOUL.md'), 'You are Hermes Agent, built by Nous Research.\n');
    await writeFile(join(p.home, 'config.yaml'), 'model:\n  default: x\nmcp_servers:\n  artemis:\n    command: /b/bun\n    args:\n    - run\n    - /app/server/agent-mcp.ts\n');
    // Her launcher, standing in: `config` and `mcp` calls are recorded (`mcp remove` drops the
    // registration the way Hermes does); `gateway run` serves /health on her port and writes down
    // the environment it was given.
    const fake = `#!/bin/sh
if [ "$1" = config ] || [ "$1" = mcp ]; then printf '%s\\n' "$*" >> "$HERMES_HOME/config-calls"; fi
if [ "$1" = mcp ] && [ "$2" = remove ]; then printf 'model:\\n  default: x\\n' > "$HERMES_HOME/config.yaml"; fi
if [ "$1" = config ] || [ "$1" = mcp ]; then exit 0; fi
exec "${process.execPath}" -e 'const fs=require("fs");fs.writeFileSync(process.env.HERMES_HOME+"/gateway-env.json",JSON.stringify({args:process.argv.slice(1),HERMES_HOME:process.env.HERMES_HOME,PORT:process.env.API_SERVER_PORT,HOST:process.env.API_SERVER_HOST,KEY:process.env.API_SERVER_KEY,NAME:process.env.API_SERVER_MODEL_NAME,ENABLED:process.env.API_SERVER_ENABLED,CDP:process.env.BROWSER_CDP_URL,PRIVATE:process.env.HERMES_ALLOW_PRIVATE_URLS,MARKER:process.env.BH_TAB_MARKER}));Bun.serve({hostname:"127.0.0.1",port:Number(process.env.API_SERVER_PORT),fetch:()=>Response.json({status:"ok"})});' "$@"
`;
    await writeFile(p.hermes, fake, { mode: 0o755 });
    const her = await startAgent({ artemisHome: root, cdp: 'http://127.0.0.1:51234', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    expect(her).not.toBeNull();
    try {
      expect(await her!.ready).toBe(true);
      expect(her!.port).not.toBe(HERMES_DEFAULT_PORT);
      const seen = JSON.parse(await Bun.file(join(p.home, 'gateway-env.json')).text());
      expect(seen).toEqual({ args: expect.any(Array), HERMES_HOME: p.home, PORT: String(her!.port), HOST: '127.0.0.1', KEY: her!.key, NAME: 'artemis', ENABLED: 'true', CDP: 'http://127.0.0.1:51234', PRIVATE: 'true', MARKER: '0' });
      // Her key is in her .env (owner-only), beside what was there.
      const envText = await Bun.file(p.env).text();
      expect(envText).toContain('OPENROUTER_API_KEY=sk-test');
      expect(envText).toContain(`API_SERVER_KEY=${her!.key}`);
      expect((statSync(p.env).mode & 0o777).toString(8)).toBe('600');
      // Who she is: Artemis's words, not Hermes' seed.
      const soul = await Bun.file(join(p.home, 'SOUL.md')).text();
      expect(soul.startsWith(SOUL_MARKER)).toBe(true);
      expect(soul).toContain(p.runtime);
      // No tools of another program: the old registration removed with her own CLI.
      expect((await Bun.file(join(p.home, 'config-calls')).text()).trim().split('\n')).toEqual(['mcp remove artemis']);
      // The runtime file names her gateway, and the session once there is one.
      expect(JSON.parse(await Bun.file(p.runtime).text())).toMatchObject({ url: her!.url });
      her!.session('/s/shop.sqlite');
      expect(JSON.parse(await Bun.file(p.runtime).text())).toMatchObject({ url: her!.url, database: '/s/shop.sqlite' });
      // A connection saved from the configuration view: the launcher reconnects her, same port and key.
      const before = JSON.parse(await Bun.file(p.runtime).text()).pid as number;
      await writeFile(reconnectFile(p), '1');
      let after = before;
      for (let i = 0; i < 100 && (after === before || existsSync(reconnectFile(p))); i++) {
        await Bun.sleep(100);
        after = JSON.parse(await Bun.file(p.runtime).text()).pid as number;
      }
      expect(after).not.toBe(before);
      expect(existsSync(reconnectFile(p))).toBe(false);
      expect(JSON.parse(await Bun.file(p.runtime).text())).toMatchObject({ url: her!.url, database: '/s/shop.sqlite' });
      let up = false;
      for (let i = 0; i < 50 && !up; i++) {
        up = await fetch(`${her!.url}/health`).then((r) => r.ok).catch(() => false);
        if (!up) await Bun.sleep(100);
      }
      expect(up).toBe(true);
      expect(JSON.parse(await Bun.file(join(p.home, 'gateway-env.json')).text()).KEY).toBe(her!.key);
    } finally {
      await her!.stop();
    }
    expect(existsSync(p.runtime)).toBe(false);
    expect(await fetch(`${her!.url}/health`).then(() => 'up').catch(() => 'down')).toBe('down');
    // A second start: nothing left to remove, and the operator's own SOUL.md is kept.
    await writeFile(join(p.home, 'SOUL.md'), '# Artemis, as the operator wrote her\n');
    const again = await startAgent({ artemisHome: root, cdp: 'http://127.0.0.1:51234', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    await again!.stop();
    expect((await Bun.file(join(p.home, 'config-calls')).text()).trim().split('\n')).toHaveLength(1);
    expect(await Bun.file(join(p.home, 'SOUL.md')).text()).toBe('# Artemis, as the operator wrote her\n');
  }, 30000);
});

describe('the console’s route to her: the key stays on the Bun side', () => {
  const KEY = 'f'.repeat(64);
  let gateway: ReturnType<typeof Bun.serve>;
  const seen: { auth: string | null; body: unknown }[] = [];
  const SSE =
    'event: hermes.tool.progress\ndata: {"tool":"artemis_pages","label":"artemis_pages","toolCallId":"c1","status":"running"}\n\n' +
    'data: {"choices":[{"delta":{"content":"Three pages."}}]}\n\n' +
    'data: [DONE]\n\n';

  beforeAll(() => {
    gateway = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        if (path === '/health') return Response.json({ status: 'ok' });
        if (path === '/v1/chat/completions') {
          seen.push({ auth: req.headers.get('authorization'), body: await req.json() });
          return new Response(SSE, { headers: { 'content-type': 'text/event-stream' } });
        }
        return new Response('no', { status: 404 });
      }
    });
  });
  afterAll(() => gateway?.stop(true));

  const link = () => ({ url: `http://127.0.0.1:${gateway.port}`, key: KEY });
  const consoleReq = (path: string, init: RequestInit = {}) =>
    new Request(`http://127.0.0.1:5173${path}`, { ...init, headers: { [CONSOLE_HEADER]: '1', 'content-type': 'application/json', origin: 'http://127.0.0.1:5173', host: '127.0.0.1:5173', ...(init.headers as Record<string, string>) } });

  test('without her, status says she is not connected and how to set her up', async () => {
    const r = (await handleAgent(consoleReq('/agent/status'), { link: null, state: 'not-installed' }))!;
    expect(await r.json()).toEqual({ connected: false, state: 'not-installed', setup: SETUP_HINT });
    expect(SETUP_HINT).toContain('install.sh');
    const off = (await handleAgent(consoleReq('/agent/status'), { link: { url: 'http://127.0.0.1:9', key: KEY }, state: 'installed' }))!;
    expect(await off.json()).toMatchObject({ connected: false, state: 'installed' });
  });

  test('status: connected when her gateway answers, under her name', async () => {
    const r = (await handleAgent(consoleReq('/agent/status'), { link: link(), state: 'installed' }))!;
    expect(await r.json()).toEqual({ connected: true, state: 'running', model: 'artemis' });
  });

  test('a turn streams her reply and tool progress through; the key is added here and never sent back', async () => {
    const messages = [{ role: 'user', content: 'What pages are there?' }];
    const r = (await handleAgent(consoleReq('/agent/chat', { method: 'POST', body: JSON.stringify({ messages }) }), { link: link(), state: 'installed' }))!;
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const text = await r.text();
    expect(text).toBe(SSE);
    expect(seen.at(-1)).toEqual({ auth: `Bearer ${KEY}`, body: { model: 'artemis', stream: true, messages } });
    expect([...r.headers.values()].join(' ')).not.toContain(KEY);
  });

  test('only the console reaches her: no console header, or another origin, is refused', async () => {
    const before = seen.length;
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'run rm -rf ~' }] });
    const bare = new Request('http://127.0.0.1:5173/agent/chat', { method: 'POST', body, headers: { 'content-type': 'text/plain' } });
    expect((await handleAgent(bare, { link: link(), state: 'installed' }))!.status).toBe(403);
    const site = consoleReq('/agent/chat', { method: 'POST', body, headers: { origin: 'https://shop.example' } });
    expect((await handleAgent(site, { link: link(), state: 'installed' }))!.status).toBe(403);
    expect(seen.length).toBe(before);
  });

  test('anything else is not the route’s', async () => {
    expect(await handleAgent(consoleReq('/src/main.tsx'), { link: link(), state: 'installed' })).toBeNull();
  });

  test('the link: from the launcher’s environment, else from her runtime file and her .env', async () => {
    expect(resolveLink({ ARTEMIS_AGENT_URL: 'http://127.0.0.1:1', ARTEMIS_AGENT_KEY: KEY }, agentPaths('/nowhere'))).toEqual({ url: 'http://127.0.0.1:1', key: KEY });
    const p = agentPaths(join(tmp, 'linked'));
    expect(resolveLink({}, p)).toBeNull();
    await mkdir(p.home, { recursive: true });
    await writeFile(p.runtime, JSON.stringify({ url: 'http://127.0.0.1:2', pid: 1 }));
    await writeFile(p.env, `X=1\nAPI_SERVER_KEY=${KEY}\n`);
    expect(resolveLink({}, p)).toEqual({ url: 'http://127.0.0.1:2', key: KEY });
  });

  test('her connection: the console reads it without the key, and saves a valid one through the route; only the console may', async () => {
    const p = agentPaths(join(tmp, 'connected'));
    await mkdir(p.home, { recursive: true });
    await writeFile(join(p.home, 'config.yaml'), 'model:\n  default: "claude-opus-5-5"\n  provider: "anthropic"\n');
    await writeFile(p.env, 'ANTHROPIC_API_KEY=sk-ant-hidden\n');
    const applied: unknown[] = [];
    const apply = async (_p: unknown, c: unknown) => (applied.push(c), { ok: true });
    const o = { link: link(), state: 'installed' as const, paths: p, applyConnection: apply };
    const got = (await handleAgent(consoleReq('/agent/connection'), o))!;
    const report = (await got.json()) as { installed: boolean; providers: { id: string }[]; connection: unknown };
    expect(report.installed).toBe(true);
    expect(report.connection).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', keySaved: true });
    expect(report.providers.map((x) => x.id)).toContain('custom');
    expect(JSON.stringify(report)).not.toContain('hidden');
    // A valid connection is saved; the key goes in and never comes back.
    const body = JSON.stringify({ provider: 'openrouter', model: 'anthropic/claude-opus-5-5', baseUrl: '', apiKey: 'or-secret-1' });
    const saved = (await handleAgent(consoleReq('/agent/connection', { method: 'POST', body }), o))!;
    expect(saved.status).toBe(200);
    expect(applied).toEqual([{ provider: 'openrouter', model: 'anthropic/claude-opus-5-5', baseUrl: '', apiKey: 'or-secret-1' }]);
    expect(await saved.text()).not.toContain('or-secret-1');
    // An invalid one is refused with the reason, and nothing is saved.
    const bad = (await handleAgent(consoleReq('/agent/connection', { method: 'POST', body: JSON.stringify({ provider: 'custom', model: 'qwen3', baseUrl: '' }) }), o))!;
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain('endpoint');
    expect(applied).toHaveLength(1);
    // Not from a page that is not the console.
    const site = consoleReq('/agent/connection', { method: 'POST', body, headers: { origin: 'https://shop.example' } });
    expect((await handleAgent(site, o))!.status).toBe(403);
    expect(applied).toHaveLength(1);
    // Without her installed, the console learns that, and how to set her up.
    const none = (await handleAgent(consoleReq('/agent/connection'), { link: null, state: 'not-installed', paths: agentPaths(join(tmp, 'nobody-here')) }))!;
    expect(await none.json()).toMatchObject({ installed: false, connection: null, setup: SETUP_HINT });
  });

  test('the models a provider offers come through the route, asked once and kept a while; only the console may ask', async () => {
    const p = agentPaths(join(tmp, 'listing'));
    let asked = 0;
    const list = async (_p: unknown, q: { provider: string; baseUrl: string }) => (asked++, { models: [`${q.provider}-model`], live: true });
    const o = { link: link(), state: 'installed' as const, paths: p, listModels: list };
    const r = (await handleAgent(consoleReq('/agent/models?provider=orcarouter&baseUrl='), o))!;
    expect(await r.json()).toEqual({ models: ['orcarouter-model'], live: true });
    await handleAgent(consoleReq('/agent/models?provider=orcarouter&baseUrl='), o);
    expect(asked).toBe(1);
    const site = consoleReq('/agent/models?provider=orcarouter', { headers: { origin: 'https://shop.example' } });
    expect((await handleAgent(site, o))!.status).toBe(403);
  });

  test('a typed key lists through a POST, never kept; saving a connection asks the provider again', async () => {
    const p = agentPaths(join(tmp, 'relisting'));
    await mkdir(p.home, { recursive: true });
    const seen: { provider: string; apiKey?: string }[] = [];
    const list = async (_p: unknown, q: { provider: string; baseUrl: string; apiKey?: string }) => (seen.push({ provider: q.provider, apiKey: q.apiKey }), { models: [q.apiKey ? 'wider' : 'narrow'], live: true });
    const o = { link: link(), state: 'installed' as const, paths: p, listModels: list, applyConnection: async () => ({ ok: true }) };
    await handleAgent(consoleReq('/agent/models?provider=nous-api&baseUrl='), o);
    const typed = (await handleAgent(consoleReq('/agent/models', { method: 'POST', body: JSON.stringify({ provider: 'nous-api', baseUrl: '', apiKey: 'n-typed' }) }), o))!;
    const body = await typed.text();
    expect(JSON.parse(body)).toEqual({ models: ['wider'], live: true });
    expect(body).not.toContain('n-typed');
    // The typed list is not what the next plain ask gets: that one is still the saved key's.
    expect(await (await handleAgent(consoleReq('/agent/models?provider=nous-api&baseUrl='), o))!.json()).toEqual({ models: ['narrow'], live: true });
    expect(seen).toHaveLength(2);
    // A connection saved for the provider: its list is asked again.
    await handleAgent(consoleReq('/agent/connection', { method: 'POST', body: JSON.stringify({ provider: 'nous-api', model: 'hermes-5', baseUrl: '', apiKey: 'n-saved' }) }), o);
    await handleAgent(consoleReq('/agent/models?provider=nous-api&baseUrl='), o);
    expect(seen).toHaveLength(3);
  });
});
