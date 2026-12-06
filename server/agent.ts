// Her: Artemis's own agent, Hermes Agent (Nous Research, MIT) under her name, installed by
// install.sh into ARTEMIS_HOME/agent with her home in ARTEMIS_HOME/agent-home. The launcher
// (scripts/artemis.ts) starts her gateway with that home, the API server on a free loopback port
// and a key of hers, and stops it when Artemis closes. The console never holds the key: it talks to
// her through server/agent-route.ts. A Hermes the user runs themselves (~/.hermes, its gateway on
// 8642, the `hermes` command) is never used, read or shadowed.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { randomBytes } from 'node:crypto';
import { artemisSoul, soulToWrite } from './agent-soul';
import { SESSION_SCHEMA } from './session-schema';

/** The port a user's own Hermes gateway listens on by default: never hers. */
export const HERMES_DEFAULT_PORT = 8642;
/** The model name her API server answers to. */
export const AGENT_MODEL = 'artemis';

export interface AgentPaths {
  /** Her Hermes Agent checkout. */
  dir: string;
  /** Her HERMES_HOME: configuration, memory, skills, conversations. */
  home: string;
  /** Her own `hermes` launcher, inside the checkout (never one on the PATH). */
  hermes: string;
  /** Her secrets: provider keys and her API server key. */
  env: string;
  /** Where the launcher says which gateway is hers while Artemis runs. */
  runtime: string;
  /** Her gateway's output. */
  log: string;
}

/**
 * Her folders. Her launcher: on macOS and Linux Hermes' installer publishes it inside the checkout
 * (.hermes/bin/hermes); on Windows into HERMES_HOME\bin, as hermes.exe (hermes.cmd only when its
 * pip could not mint an .exe).
 */
export const agentPaths = (artemisHome: string, platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): AgentPaths => {
  const dir = join(artemisHome, 'agent');
  const home = join(artemisHome, 'agent-home');
  const winBin = join(home, 'bin');
  const hermes =
    platform === 'win32'
      ? exists(join(winBin, 'hermes.exe')) || !exists(join(winBin, 'hermes.cmd'))
        ? join(winBin, 'hermes.exe')
        : join(winBin, 'hermes.cmd')
      : join(dir, '.hermes', 'bin', 'hermes');
  return {
    dir,
    home,
    hermes,
    env: join(home, '.env'),
    runtime: join(home, 'artemis-runtime.json'),
    log: join(home, 'logs', 'artemis-gateway.log')
  };
};

/** Where her folders are: ARTEMIS_AGENT_ROOT, else the installed home (ARTEMIS_HOME), else ~/.artemis. */
export const defaultArtemisHome = (env: Record<string, string | undefined> = process.env): string =>
  env.ARTEMIS_AGENT_ROOT || env.ARTEMIS_HOME || join(homedir(), '.artemis');

/** The same for the launcher, which leaves her out with ARTEMIS_AGENT=no. */
export const agentRootFor = (env: Record<string, string | undefined>): string | null => (env.ARTEMIS_AGENT === 'no' ? null : defaultArtemisHome(env));

export type AgentState = 'not-installed' | 'installed';

export const agentState = (p: AgentPaths, exists: (path: string) => boolean = existsSync): AgentState =>
  exists(p.hermes) ? 'installed' : 'not-installed';

const KEY_LINE = /^API_SERVER_KEY=(.*)$/m;

/** Her key, made once and kept in her .env; a missing or weak one (under 32 characters) is replaced. */
export function ensureKey(text: string, generate: () => string = () => randomBytes(32).toString('hex')): { text: string; key: string; changed: boolean } {
  const found = KEY_LINE.exec(text)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (found && found.length >= 32 && /^[A-Za-z0-9_-]+$/.test(found)) return { text, key: found, changed: false };
  const key = generate();
  const rest = text.replace(/^API_SERVER_KEY=.*(\r?\n|$)/gm, '');
  const sep = rest && !rest.endsWith('\n') ? '\n' : '';
  return { text: `${rest}${sep}API_SERVER_KEY=${key}\n`, key, changed: true };
}

export const gatewayCommand = (p: AgentPaths): string[] => [p.hermes, 'gateway', 'run', '--external-supervisor'];

const inside = (child: string, parent: string) => {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};

/** Her gateway's environment: the caller's, minus anything of another Hermes or another browser, plus hers. */
export function gatewayEnv(base: Record<string, string | undefined>, o: { paths: AgentPaths; port: number; key: string; cdp?: string | null }): Record<string, string> {
  if (o.port === HERMES_DEFAULT_PORT) throw new Error(`her gateway never takes ${HERMES_DEFAULT_PORT}, the user's own Hermes port`);
  const userHermes = join(base.HOME || homedir(), '.hermes');
  if (inside(o.paths.home, userHermes)) throw new Error(`her home must not be inside the user's own Hermes (${userHermes})`);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined || k.startsWith('HERMES_') || k.startsWith('API_SERVER_') || k.startsWith('BU_') || k.startsWith('BH_') || k === 'BROWSER_CDP_URL') continue;
    env[k] = v;
  }
  return {
    ...env,
    HERMES_HOME: o.paths.home,
    // Hermes keeps its one-gateway-per-host lock per OS user (~/.local/state/hermes) unless this
    // says otherwise: without it her gateway meets the user's own and refuses (or attaches to it).
    HERMES_GATEWAY_LOCK_DIR: join(o.paths.home, 'gateway-locks'),
    API_SERVER_ENABLED: 'true',
    API_SERVER_HOST: '127.0.0.1',
    API_SERVER_PORT: String(o.port),
    API_SERVER_KEY: o.key,
    API_SERVER_MODEL_NAME: AGENT_MODEL,
    // Her browser tool's harness marks the tab it drives by prefixing the page's title: never on the
    // site under review.
    BH_TAB_MARKER: '0',
    ...(o.cdp
      ? {
          // Her body: the owned browser, through its debugging port. The operator chose the target, an
          // intranet or a local build as often as not, so private addresses are hers to browse.
          BROWSER_CDP_URL: o.cdp,
          HERMES_ALLOW_PRIVATE_URLS: 'true'
        }
      : {})
  };
}

/**
 * The owned browser's debugging address. Playwright starts the shell with a debugging port of the
 * system's choosing, and Chromium writes it into the profile as DevToolsActivePort (port, then path).
 */
export function browserEndpoint(userDataDir: string): string | null {
  try {
    const port = readFileSync(join(userDataDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]?.trim();
    return port && /^\d{1,5}$/.test(port) ? `http://127.0.0.1:${port}` : null;
  } catch {
    return null;
  }
}

/** A port nothing listens on, on loopback; never the user's Hermes port. `offer` is a seam for tests. */
export async function freeLoopbackPort(offer: () => number = () => 0): Promise<number> {
  for (let i = 0; i < 20; i++) {
    const wanted = offer();
    if (wanted === HERMES_DEFAULT_PORT) continue;
    try {
      const s = Bun.serve({ hostname: '127.0.0.1', port: wanted, fetch: () => new Response('') });
      const port = s.port!;
      s.stop(true);
      if (port !== HERMES_DEFAULT_PORT) return port;
    } catch {
      /* taken: try another */
    }
  }
  throw new Error('no free loopback port for her gateway');
}

/** Left by the console's route when her connection changed: reconnect her (startAgent watches for it). */
export const reconnectFile = (p: AgentPaths): string => join(p.home, 'artemis-reconnect');

/** An earlier Artemis registered tools of hers as the `artemis` MCP server in her config. */
const OLD_REGISTRATION = /^mcp_servers:[ \t]*\r?\n(?:[ \t]+.*\r?\n|\r?\n)*?[ \t]+artemis:/m;

export interface RunningAgent {
  url: string;
  key: string;
  port: number;
  /** Resolves when her gateway answers /health (false after the deadline). */
  ready: Promise<boolean>;
  /** Tell her gateway which session database is current (her tools read it). */
  session(database: string): void;
  stop(): Promise<void>;
  /** Synchronous last resort on process exit. */
  kill(): void;
}

/**
 * Starts her gateway when she is installed; null when she is not. Writes her key into her .env
 * (once) and her SOUL.md (who she is, server/agent-soul.ts), removes the MCP registration an earlier
 * Artemis left in her config, hands her the owned browser (`cdp`) and names her gateway in her
 * runtime file so a console server started earlier finds her.
 */
export async function startAgent(o: { artemisHome: string; cdp?: string | null; env?: Record<string, string | undefined>; onReconnect?: () => void }): Promise<RunningAgent | null> {
  const p = agentPaths(o.artemisHome);
  if (agentState(p) !== 'installed') return null;
  const base = o.env ?? process.env;
  mkdirSync(dirname(p.log), { recursive: true });
  const envText = existsSync(p.env) ? readFileSync(p.env, 'utf8') : '';
  const { text, key, changed } = ensureKey(envText);
  if (changed) {
    writeFileSync(p.env, text);
    chmodSync(p.env, 0o600);
  }
  const herEnv = (port: number) => gatewayEnv(base, { paths: p, port, key, cdp: o.cdp });
  // Who she is: Artemis's words, unless the operator made the file theirs.
  const soulFile = join(p.home, 'SOUL.md');
  const soul = soulToWrite(existsSync(soulFile) ? readFileSync(soulFile, 'utf8') : null, artemisSoul({ schema: SESSION_SCHEMA, runtime: p.runtime }));
  if (soul) writeFileSync(soulFile, soul);
  // No tools of another program between her and her body or her memory: the old registration goes,
  // with her own CLI (never by hand).
  const config = existsSync(join(p.home, 'config.yaml')) ? readFileSync(join(p.home, 'config.yaml'), 'utf8') : '';
  if (OLD_REGISTRATION.test(config)) Bun.spawnSync([p.hermes, 'mcp', 'remove', 'artemis'], { env: herEnv(0), stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  const port = await freeLoopbackPort();
  const url = `http://127.0.0.1:${port}`;
  const log = Bun.file(p.log);
  const spawn = () => Bun.spawn(gatewayCommand(p), { env: herEnv(port), stdout: log, stderr: log, stdin: 'ignore' });
  let proc = spawn();
  const state = { url, pid: proc.pid, database: '' };
  const writeRuntime = () => writeFileSync(p.runtime, JSON.stringify(state));
  writeRuntime();
  const ready = (async () => {
    for (let i = 0; i < 600; i++) {
      if (proc.exitCode !== null) return false;
      if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok).catch(() => false)) return true;
      await Bun.sleep(100);
    }
    return false;
  })();
  const end = async (gateway: typeof proc) => {
    if (gateway.exitCode !== null) return;
    gateway.kill('SIGTERM');
    const done = await Promise.race([gateway.exited.then(() => true), Bun.sleep(8000).then(() => false)]);
    if (!done) gateway.kill('SIGKILL');
  };
  // A connection saved from the configuration view (server/agent-connection.ts) asks for her to be
  // reconnected: her gateway restarts with what her home now says, on the same port with the same key.
  let restarting = false;
  const watch = setInterval(() => {
    if (restarting || !existsSync(reconnectFile(p))) return;
    restarting = true;
    rmSync(reconnectFile(p), { force: true });
    void end(proc)
      .then(() => {
        proc = spawn();
        state.pid = proc.pid;
        writeRuntime();
        o.onReconnect?.();
      })
      .finally(() => {
        restarting = false;
      });
  }, 1000);
  const forget = () => {
    clearInterval(watch);
    try {
      const now = JSON.parse(readFileSync(p.runtime, 'utf8')) as { pid?: number };
      if (now.pid === proc.pid) rmSync(p.runtime, { force: true });
    } catch {
      /* gone already */
    }
  };
  return {
    url,
    key,
    port,
    ready,
    session(database: string) {
      state.database = database;
      writeRuntime();
    },
    async stop() {
      forget();
      await end(proc);
    },
    kill() {
      forget();
      if (proc.exitCode === null) proc.kill('SIGKILL');
    }
  };
}
