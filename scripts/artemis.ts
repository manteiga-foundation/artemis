// `bun run artemis [website] [--autopilot slow|regular|max]`: open Artemis in the browser it
// owns, the Electron shell (shell/main.ts). Starts the Vite dev server if nothing answers on the
// port, then launches the shell under Playwright: the website runs as a genuine native page behind
// the console. The profile persists under data/shell-profile so the reviewed site's logins survive
// restarts; each session is recorded under data/sessions. With a website, Artemis engages it at
// once; with --autopilot it then presses D for you, once per level, as soon as the site has loaded.
//
// The terminal shows a large welcome, then one notification per event: the session's database and
// live HAR with their full paths the moment they exist, the autopilot's flight, closing, the files
// saved. Colours follow the console's palettes; NO_COLOR or a pipe gives plain text.
//
// However it ends (closing the window, Cmd+Q, Ctrl+C or closing the terminal), the session is
// saved whole: database, videos and HAR. A second Ctrl+C quits without waiting.
//
// Environment: ARTEMIS_PORT (console port, default 5173), ARTEMIS_HOME (the installed home: profile
// and sessions inside it), ARTEMIS_PROFILE_DIR and ARTEMIS_SESSIONS_DIR (override either),
// ARTEMIS_COMMAND (how the usage names the command), ARTEMIS_SHELL_HIDDEN=1.
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launchShell } from '../server/shell';
import { agentPaths, agentRootFor, browserEndpoint, startAgent } from '../server/agent';
import { sandboxNotice, softwareGlNotice } from '../server/platform';
import { autopilotNotices, certificateNotice, consoleServerCommand, helpText, LEVELS, parseArtemisArgs, settleSpeeds, usage, type Level } from '../server/cli';
import { colorMode, notice, welcome, type NoticeKind } from '../server/terminal';
import { fileURLToPath } from 'node:url';

// Installed by install.sh, the `artemis` command sets ARTEMIS_COMMAND and ARTEMIS_HOME: the
// profile and the sessions then live in that home, beside the app an update replaces.
const command = process.env.ARTEMIS_COMMAND || 'bun run artemis';
const home = process.env.ARTEMIS_HOME;
const profile = process.env.ARTEMIS_PROFILE_DIR ?? (home ? join(home, 'profile') : fileURLToPath(new URL('../data/shell-profile', import.meta.url)));
const sessionsDir = process.env.ARTEMIS_SESSIONS_DIR ?? (home ? join(home, 'sessions') : fileURLToPath(new URL('../data/sessions', import.meta.url)));

const args = parseArtemisArgs(process.argv.slice(2), command);
if ('error' in args) {
  console.error(`Artemis: ${args.error}\n\n${usage(command)}`);
  process.exit(2);
}
if (args.help) {
  console.log(helpText({ command, profile, sessions: sessionsDir }));
  process.exit(0);
}

const port = Number(process.env.ARTEMIS_PORT ?? 5173);
const appUrl = `http://127.0.0.1:${port}`;
const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

const mode = colorMode(process.env, !!process.stdout.isTTY);
const say = (kind: NoticeKind, text: string) => console.log(notice(kind, text, { mode }));
console.log(welcome({ version, consoleUrl: appUrl, website: args.website, autopilot: args.autopilot, profile, sessions: sessionsDir }, { mode, columns: process.stdout.columns ?? 100 }));

const up = () => fetch(appUrl).then((r) => r.ok).catch(() => false);

let vite: ReturnType<typeof Bun.spawn> | null = null;
if (!(await up())) {
  say('artemis', `Starting the console on ${appUrl}`);
  // Vite's own banner and per-request lines would bury the notifications; warnings still show.
  const appRoot = fileURLToPath(new URL('..', import.meta.url));
  vite = Bun.spawn(consoleServerCommand(process.execPath, port, appRoot), {
    cwd: appRoot,
    stdout: 'inherit',
    stderr: 'inherit'
  });
  for (let i = 0; i < 200 && !(await up()); i++) await Bun.sleep(100);
  if (!(await up())) {
    say('error', `The console's server did not answer on ${appUrl}`);
    vite.kill();
    process.exit(1);
  }
}

await mkdir(profile, { recursive: true });
const shell = await launchShell({ appUrl, userDataDir: profile, sessionsDir });
say('artemis', 'Owned browser open');
// Linux without a sandbox Chromium can use: the site's pages run without it, and the terminal says so.
if (shell.sandbox === 'off') {
  const n = sandboxNotice(fileURLToPath(new URL('..', import.meta.url)));
  say(n.kind, n.text);
}
// Linux without a GPU (a virtual display): WebGL on the CPU, for the site too; said once.
if (process.platform === 'linux') {
  const gl = softwareGlNotice(await shell.webgl().catch(() => 'enabled'));
  if (gl) say(gl.kind, gl.text);
}
for (const db of shell.recovered) say('recovered', `Videos of an interrupted session put back beside ${db}`);

// Her: Artemis's own agent (Hermes Agent by Nous Research, installed by install.sh into
// ~/.artemis/agent). The owned browser is her body: her gateway starts once it is open, from her own
// home on a free loopback port with her own key, attached to the browser through its debugging port.
// The console's server finds her through her runtime file; the key stays on this side. Without her
// (not installed, or ARTEMIS_AGENT=no) Artemis runs as before and P says she is not connected.
const agentRoot = agentRootFor(process.env);
const agent = agentRoot
  ? await startAgent({ artemisHome: agentRoot, cdp: browserEndpoint(profile), onReconnect: () => say('agent', "Artemis's agent reconnected with the connection set in the console") }).catch((e: Error) => {
      say('warn', `Artemis's agent did not start: ${e.message}`);
      return null;
    })
  : null;
if (agent) {
  process.on('exit', () => agent.kill());
  void agent.ready.then((ok) =>
    ok
      ? say('agent', `Artemis's agent (built on Hermes Agent by Nous Research) is ready: P in the console`)
      : say('warn', `Artemis's agent did not answer: see ${agentPaths(agentRoot!).log}`)
  );
  // A session the recorder opened while she was starting.
  const open = shell.recorder?.path();
  if (open) agent.session(open);
}

// The session's files, the moment they exist. Labels share one width, so every path in the run
// starts in the same column.
const label = (l: string) => l.padEnd(15);
shell.recorder?.onEvent((e) => {
  if (e.type !== 'session') return;
  say('session', `${label('Recording')}${e.target}`);
  const database = shell.recorder?.path();
  const har = shell.recorder?.harPath();
  if (database) agent?.session(database);
  if (database) say('session', `${label('Database')}${database}`);
  if (har) say('har', `${label('Live HAR')}${har}`);
});

// The autopilot's flight, whoever set it (this command line, or D in the console); quick presses
// of D are one change, and the launcher's own presses are said once, at the level it asked for.
const flight = autopilotNotices();
const speeds = settleSpeeds((e) => {
  const n = flight(e);
  if (n) say(n.kind, n.text);
});
shell.onAutopilot(speeds);
// A certificate Chromium could not trust, accepted so the site opens: never silently.
shell.onCertificateError((c) => {
  const n = certificateNotice(c);
  say(n.kind, n.text);
});

let closing = false;
const finish = async () => {
  if (closing) return;
  closing = true;
  const files = await shell.finished();
  if (files) {
    say('saved', 'Browser closed; session saved');
    for (const [name, file] of [
      ['Database', files.database],
      ['HAR', files.har],
      ['Site video', files.siteVideo],
      ['Console video', files.consoleVideo]
    ] as const)
      if (file) say('saved', `${label(name)}${file}`);
  } else say('artemis', 'Browser closed; no website was opened, nothing saved');
  await agent?.stop();
  vite?.kill();
  process.exit(0);
};
shell.app.on('close', () => void finish());

// Ctrl+C, closing the terminal, kill: Playwright's own handlers would close the browser at once
// and exit before the session is saved. Artemis's close saves it (HAR, videos), then exits above.
// One Ctrl+C can arrive twice: the terminal signals the whole job, and `bun run artemis`'s wrapper
// passes it on to this process too. Repeats within a second are the same press.
const SAME_PRESS_MS = 1000;
let interruptedAt = 0;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.removeAllListeners(signal);
  process.on(signal, () => {
    const now = Date.now();
    if (interruptedAt && now - interruptedAt < SAME_PRESS_MS) return;
    if (interruptedAt) {
      say('warn', 'Quitting without saving the rest of the session');
      process.exit(130);
    }
    interruptedAt = now;
    process.stdout.write('\n');
    say('closing', 'Saving the session (Ctrl+C again to quit without waiting)');
    void shell.close().catch(() => process.exit(1));
  });
}

/** D in the console, once per level (the operator's own control), once the site has loaded. */
async function engageAutopilot(level: Exclude<Level, 0>) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !/^https?:/i.test(shell.site()?.url() ?? '')) await Bun.sleep(100);
  await shell
    .site()
    ?.waitForLoadState('domcontentloaded', { timeout: 15_000 })
    .catch(() => {});
  const speed = async () => (await shell.state().catch(() => null))?.autopilot.speed ?? -1;
  speeds.expect(level);
  for (let press = 0; press < 4; press++) {
    const now = await speed();
    if (now === level) return;
    await shell.console.keyboard.press('d');
    for (let i = 0; i < 20 && (await speed()) === now; i++) await Bun.sleep(50);
  }
  if ((await speed()) !== level) {
    speeds.release();
    say('warn', `The autopilot did not engage: press D in the console (${level} times for ${LEVELS[level].name})`);
  }
}

if (args.website) {
  say('artemis', `Opening ${args.website}`);
  await shell.console.getByRole('textbox', { name: 'Web App' }).fill(args.website);
  await shell.console.getByRole('button', { name: 'Engage', exact: true }).click();
  if (args.autopilot) await engageAutopilot(args.autopilot);
}
