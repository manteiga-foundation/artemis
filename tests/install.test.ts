import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from './remove-tree';

// The one-command install, as a new user runs it: `curl -fsSL .../install.sh | sh`. The script
// arrives on standard input, fetches Artemis as a release tarball (here a tarball of this working
// tree, shaped like GitHub's: one top folder), installs its dependencies and puts an `artemis`
// command on the PATH. Everything it owns lives under one home; `artemis update` replaces the
// app and never touches the profile (the reviewed sites' logins) or the recorded sessions.
// Bun and the dependency caches are the machine's own, so a second run takes seconds.

const root = fileURLToPath(new URL('..', import.meta.url));
const INSTALL = 300_000;

let tmp: string;
let home: string;
let bin: string;
let user: string;
let source: string;

// A new user's home: the script writes only there (its rc file included). The download caches
// stay the machine's own, as they would be for that user on a second install.
const real = homedir();
const caches =
  process.platform === 'darwin'
    ? { electron_config_cache: join(real, 'Library/Caches/electron'), PLAYWRIGHT_BROWSERS_PATH: join(real, 'Library/Caches/ms-playwright') }
    : { electron_config_cache: join(real, '.cache/electron'), PLAYWRIGHT_BROWSERS_PATH: join(real, '.cache/ms-playwright') };
const bunCache = spawnSync('bun', ['pm', 'cache'], { encoding: 'utf8' }).stdout.trim();

const env = (extra: Record<string, string> = {}) => ({
  ...process.env,
  ...caches,
  ...(bunCache ? { BUN_INSTALL_CACHE_DIR: bunCache } : {}),
  HOME: user,
  ARTEMIS_SOURCE: `file://${source}`,
  SHELL: '/bin/zsh',
  NO_COLOR: '1',
  // A system whose user namespaces are open (no sandbox step) unless a test says otherwise, so a
  // Linux runner's own AppArmor policy never makes the install ask.
  ARTEMIS_PROC: join(tmp, 'proc-open'),
  ARTEMIS_APPARMOR_DIR: join(tmp, 'apparmor'),
  // Hermes' installer stands in as a script (her tests below); one real run is opt-in.
  ARTEMIS_AGENT_INSTALLER: `file://${join(tmp, 'hermes-install.sh')}`,
  ARTEMIS_TEST_AGENT_RECORD: join(tmp, 'hermes-asked'),
  ...extra
});

const piped = (script: string, extra?: Record<string, string>) =>
  spawnSync('sh', [], { input: script, env: env(extra), encoding: 'utf8', timeout: INSTALL });

// The same, without blocking: a server in this process (a stand-in for GitHub) can answer it.
async function pipedAsync(script: string, extra?: Record<string, string>) {
  const proc = Bun.spawn(['sh'], { stdin: new Blob([script]), env: env(extra), stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, status] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, status };
}

const artemis = (args: string[], extra?: Record<string, string>) =>
  spawnSync(join(bin, 'artemis'), args, { env: env(extra), encoding: 'utf8', timeout: INSTALL });

beforeAll(async () => {
  if (process.platform === 'win32') return;
  tmp = await mkdtemp(join(tmpdir(), 'artemis-install-'));
  user = join(tmp, 'user');
  home = join(user, '.artemis');
  bin = join(user, '.local', 'bin');
  await mkdir(user, { recursive: true });
  // The working tree as git sees it (tracked and new files, ignored ones out), under one top
  // folder as GitHub's archive has it. The maintainer's untracked scratch is not Artemis.
  const listed = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  const files = listed.stdout.split('\n').filter((f) => f && !/^scripts\/__/.test(f) && f !== 'rt-auth-probe.mjs' && existsSync(join(root, f)));
  const tree = join(tmp, 'tree', 'artemis-main');
  for (const f of files) await cp(join(root, f), join(tree, f), { recursive: true });
  // /proc as the installer reads it: user namespaces open, or restricted to AppArmor's profiles.
  for (const [name, restrict] of [['proc-open', '0'], ['proc-restricted', '1']]) {
    await mkdir(join(tmp, name, 'sys', 'kernel'), { recursive: true });
    await writeFile(join(tmp, name, 'sys', 'kernel', 'apparmor_restrict_unprivileged_userns'), `${restrict}\n`);
  }
  await mkdir(join(tmp, 'apparmor'), { recursive: true });
  // Hermes' installer, standing in: records how it was run and from which HOME, chatters as the real
  // one does, puts a `hermes` launcher in the checkout, and writes what the real one writes outside
  // its two folders (found by running it in a temporary HOME): a `hermes` command in ~/.local/bin and
  // a PATH line in the shell's rc files. ARTEMIS_TEST_AGENT_FAIL makes it fail as a clone would.
  await writeFile(
    join(tmp, 'hermes-install.sh'),
    [
      '#!/bin/bash',
      'printf "ARGS %s\\nHOME %s\\n" "$*" "$HOME" >> "$ARTEMIS_TEST_AGENT_RECORD"',
      'echo "→ Cloning https://github.com/NousResearch/hermes-agent.git (stand-in chatter)"',
      'while [ $# -gt 0 ]; do case "$1" in --dir) dir="$2"; shift 2 ;; --hermes-home) hh="$2"; shift 2 ;; *) shift ;; esac; done',
      'mkdir -p "$HOME/.local/bin" && echo "#!/bin/sh" > "$HOME/.local/bin/hermes"',
      'printf "\\n# Hermes Agent command\\nexport PATH=\\"$HOME/.local/bin:\\$PATH\\"\\n" >> "$HOME/.zshrc"',
      'if [ -n "${ARTEMIS_TEST_AGENT_FAIL:-}" ]; then echo "✗ git clone failed (stand-in)" >&2; exit 1; fi',
      'mkdir -p "$dir/.hermes/bin" "$hh"',
      'printf "#!/bin/sh\\necho \\"Hermes Agent (stand-in) HERMES_HOME=\\$HERMES_HOME\\"\\n" > "$dir/.hermes/bin/hermes" && chmod +x "$dir/.hermes/bin/hermes"',
      'echo "✓ Hermes Agent install complete. Run: hermes"'
    ].join('\n') + '\n'
  );
  source = join(tmp, 'artemis.tar.gz');
  const tar = spawnSync('tar', ['-czf', source, '-C', join(tmp, 'tree'), 'artemis-main']);
  expect(tar.status).toBe(0);
});

afterAll(async () => {
  if (tmp) await removeTree(tmp);
});

// install.sh is for macOS and Linux; install-windows.test.ts covers install.ps1.
describe.skipIf(process.platform === 'win32')('the one-command install', () => {
  test('one address everywhere: the README, the script’s own header and `artemis update` use artemis.n30.ai', async () => {
    const url = 'https://artemis.n30.ai/install.sh';
    const readme = await readFile(join(root, 'README.md'), 'utf8');
    const script = await readFile(join(root, 'install.sh'), 'utf8');
    expect(readme).toContain(`curl -fsSL ${url} | sh`);
    expect(script).toContain(`#   curl -fsSL ${url} | sh`);
    expect(script).toContain(`\${ARTEMIS_INSTALLER:-${url}}`);
    expect(readme + script).not.toContain('raw.githubusercontent.com');
  });
  test(
    'curl | sh installs Artemis into its home and an artemis command that answers',
    async () => {
      const run = piped(await readFile(join(root, 'install.sh'), 'utf8'));
      if (run.status !== 0) console.log(run.stdout, run.stderr);
      expect(run.status).toBe(0);
      // Only its own steps: no package lists from bun install, no download bars.
      expect(run.stdout).not.toContain('packages installed');
      expect(run.stdout).not.toMatch(/^\+ /m);
      const lines = run.stdout.split('\n').filter((l) => l.trim());
      // Ten lines, and two for her: her step and where her home is.
      expect(lines.length).toBeLessThanOrEqual(12);
      expect(existsSync(join(home, 'app', 'package.json'))).toBe(true);
      expect(existsSync(join(home, 'app', 'node_modules', 'playwright'))).toBe(true);
      // Nothing left to fetch on the first launch: Electron's binary is in place.
      expect(existsSync(join(home, 'app', 'node_modules', 'electron', 'path.txt'))).toBe(true);
      expect(run.stdout).toContain(join(bin, 'artemis'));

      const help = artemis(['--help']);
      expect(help.status).toBe(0);
      expect(help.stdout).toContain('Usage:');
      // The profile and the sessions live in the installed home, not inside the app it replaces.
      expect(help.stdout).toMatch(new RegExp(`Profile\\s+${join(home, 'profile')}`));
      expect(help.stdout).toMatch(new RegExp(`Sessions\\s+${join(home, 'sessions')}`));
    },
    INSTALL
  );

  test(
    'puts the command on the PATH of new terminals once, however often it runs',
    async () => {
      const rc = await readFile(join(user, '.zshrc'), 'utf8');
      expect(rc.split('\n').filter((l) => l.includes(bin))).toHaveLength(1);
      const again = piped(await readFile(join(root, 'install.sh'), 'utf8'));
      expect(again.status).toBe(0);
      const after = await readFile(join(user, '.zshrc'), 'utf8');
      expect(after.split('\n').filter((l) => l.includes(bin))).toHaveLength(1);
    },
    INSTALL
  );

  test(
    'artemis update replaces the app and keeps the profile and the sessions',
    async () => {
      await mkdir(join(home, 'profile'), { recursive: true });
      await mkdir(join(home, 'sessions'), { recursive: true });
      await writeFile(join(home, 'profile', 'Cookies'), 'signed in');
      await writeFile(join(home, 'sessions', 'review.sqlite'), 'recorded');
      await writeFile(join(home, 'app', 'stale.txt'), 'from the old version');

      const update = artemis(['update'], { ARTEMIS_INSTALLER: `file://${join(root, 'install.sh')}` });
      if (update.status !== 0) console.log(update.stdout, update.stderr);
      expect(update.status).toBe(0);
      expect(existsSync(join(home, 'app', 'stale.txt'))).toBe(false);
      expect(await readFile(join(home, 'profile', 'Cookies'), 'utf8')).toBe('signed in');
      expect(await readFile(join(home, 'sessions', 'review.sqlite'), 'utf8')).toBe('recorded');
      expect(artemis(['--help']).status).toBe(0);
    },
    INSTALL
  );

  test(
    'a machine without Bun gets it from Bun’s installer, and the command finds it there',
    async () => {
      // Bun's installer stands in as a script that puts this Bun where the real one puts it.
      const fresh = join(tmp, 'fresh');
      await mkdir(fresh, { recursive: true });
      const installer = join(tmp, 'bun-install.sh');
      // Like the real one, it draws curl's download bar on stderr: that stays in the log.
      await writeFile(installer, `echo '######################################## 100.0%' >&2\nmkdir -p "$HOME/.bun/bin" && ln -s "${process.execPath}" "$HOME/.bun/bin/bun"\n`);
      const bare = { HOME: fresh, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', ARTEMIS_BUN_INSTALLER: `file://${installer}`, SHELL: '/bin/bash' };
      const run = piped(await readFile(join(root, 'install.sh'), 'utf8'), bare);
      if (run.status !== 0) console.log(run.stdout, run.stderr);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('Installing Bun');
      expect(run.stdout + run.stderr).not.toContain('100.0%');
      const rc = await readFile(join(fresh, process.platform === 'darwin' ? '.bash_profile' : '.bashrc'), 'utf8');
      expect(rc).toContain(join(fresh, '.local', 'bin'));
      const help = spawnSync(join(fresh, '.local', 'bin', 'artemis'), ['--help'], { env: env(bare), encoding: 'utf8' });
      expect(help.status).toBe(0);
      expect(help.stdout).toContain(join(fresh, '.artemis', 'sessions'));
    },
    INSTALL
  );

  test(
    'by default it installs the latest release, found the way GitHub says it (releases/latest redirects to the tag); ARTEMIS_VERSION=main installs development',
    async () => {
      // A stand-in for github.com with the two addresses the script uses.
      const tarball = await readFile(source);
      const repo = '/manteiga-foundation/artemis';
      const asked: string[] = [];
      let port = 0;
      const github = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req): Response {
          const path = new URL(req.url).pathname;
          asked.push(path);
          if (path === `${repo}/releases/latest`) return Response.redirect(`http://127.0.0.1:${port}${repo}/releases/tag/v9.8.7`, 302);
          if (path === `${repo}/releases/tag/v9.8.7`) return new Response('the release page');
          if (path === `${repo}/archive/refs/tags/v9.8.7.tar.gz` || path === `${repo}/archive/refs/heads/main.tar.gz`) return new Response(tarball);
          return new Response('not found', { status: 404 });
        }
      });
      port = github.port!;
      try {
        const script = await readFile(join(root, 'install.sh'), 'utf8');
        const base = { ARTEMIS_SOURCE: '', ARTEMIS_GITHUB: `http://127.0.0.1:${github.port}` };
        const latest = await pipedAsync(script, base);
        if (latest.status !== 0) console.log(latest.stdout, latest.stderr);
        expect(latest.status).toBe(0);
        expect(latest.stdout).toContain('Downloading Artemis v9.8.7');
        expect(asked).toContain(`${repo}/archive/refs/tags/v9.8.7.tar.gz`);
        expect(asked).not.toContain(`${repo}/archive/refs/heads/main.tar.gz`);

        asked.length = 0;
        const dev = await pipedAsync(script, { ...base, ARTEMIS_VERSION: 'main' });
        expect(dev.status).toBe(0);
        expect(dev.stdout).toContain('Downloading Artemis main');
        expect(asked).toEqual([`${repo}/archive/refs/heads/main.tar.gz`]);
      } finally {
        github.stop(true);
      }
    },
    INSTALL
  );

  test(
    'when the latest release cannot be found it stops and says how to install anyway, leaving the installed version working',
    async () => {
      const github = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('down', { status: 503 }) });
      try {
        const run = await pipedAsync(await readFile(join(root, 'install.sh'), 'utf8'), { ARTEMIS_SOURCE: '', ARTEMIS_GITHUB: `http://127.0.0.1:${github.port}` });
        expect(run.status).not.toBe(0);
        expect(run.stderr).toContain('the latest release could not be found');
        expect(run.stderr).toContain('ARTEMIS_VERSION=');
        expect(artemis(['--help']).status).toBe(0);
      } finally {
        github.stop(true);
      }
    },
    INSTALL
  );

  test(
    "where the system keeps Chromium's sandbox from Electron (Ubuntu 23.10+), it offers the one sudo step: yes runs scripts/linux-sandbox.sh, no names it, and once the profile is there it asks nothing",
    async () => {
      const script = await readFile(join(root, 'install.sh'), 'utf8');
      // sudo stands in as a script that records what it was asked to run.
      const asked = join(tmp, 'sudo-asked');
      const sudo = join(tmp, 'sudo');
      await writeFile(sudo, `#!/bin/sh\nprintf '%s\\n' "$*" >> "${asked}"\n`);
      spawnSync('chmod', ['+x', sudo]);
      const restricted = { ARTEMIS_PROC: join(tmp, 'proc-restricted'), ARTEMIS_SUDO: sudo };
      const sandboxScript = join(home, 'app', 'scripts', 'linux-sandbox.sh');

      const yes = piped(script, { ...restricted, ARTEMIS_SANDBOX: 'yes' });
      if (yes.status !== 0) console.log(yes.stdout, yes.stderr);
      expect(yes.status).toBe(0);
      expect(await readFile(asked, 'utf8')).toBe(`sh ${sandboxScript}\n`);
      expect(yes.stdout).toContain("Chromium's sandbox");

      const no = piped(script, { ...restricted, ARTEMIS_SANDBOX: 'no' });
      expect(no.status).toBe(0);
      expect(await readFile(asked, 'utf8')).toBe(`sh ${sandboxScript}\n`);
      expect(no.stdout).toContain(`sudo sh ${sandboxScript}`);

      // The profile names this Electron: nothing to ask, nothing to say.
      await writeFile(join(tmp, 'apparmor', 'artemis-electron'), `profile artemis-electron ${join(home, 'app', 'node_modules', 'electron', 'dist', 'electron')} flags=(unconfined) {\n  userns,\n}\n`);
      const done = piped(script, { ...restricted, ARTEMIS_SANDBOX: 'yes' });
      expect(done.status).toBe(0);
      expect(await readFile(asked, 'utf8')).toBe(`sh ${sandboxScript}\n`);
      expect(done.stdout).not.toContain('sandbox');
      await rm(join(tmp, 'apparmor', 'artemis-electron'));

      // Where nothing restricts user namespaces there is no step at all.
      const open = piped(script, { ARTEMIS_SUDO: sudo, ARTEMIS_SANDBOX: 'yes' });
      expect(open.status).toBe(0);
      expect(open.stdout).not.toContain('sandbox');
    },
    INSTALL
  );

  test(
    'a failed download leaves the installed version working',
    async () => {
      const broken = piped(await readFile(join(root, 'install.sh'), 'utf8'), { ARTEMIS_SOURCE: `file://${join(tmp, 'missing.tar.gz')}` });
      expect(broken.status).not.toBe(0);
      expect(broken.stderr + broken.stdout).toMatch(/download/i);
      expect(artemis(['--help']).status).toBe(0);
    },
    INSTALL
  );

  test(
    'a failed dependency install shows what bun install said, and leaves the installed version working',
    async () => {
      // A source whose lockfile disagrees with its manifest: `bun install --frozen-lockfile` refuses.
      const tree = join(tmp, 'bad', 'artemis-main');
      await mkdir(tree, { recursive: true });
      await writeFile(join(tree, 'package.json'), JSON.stringify({ name: 'artemis', dependencies: { 'left-pad': '1.3.0' } }));
      await writeFile(join(tree, 'bun.lock'), JSON.stringify({ lockfileVersion: 1, workspaces: { '': { name: 'artemis' } }, packages: {} }));
      const bad = join(tmp, 'bad.tar.gz');
      expect(spawnSync('tar', ['-czf', bad, '-C', join(tmp, 'bad'), 'artemis-main']).status).toBe(0);
      const broken = piped(await readFile(join(root, 'install.sh'), 'utf8'), { ARTEMIS_SOURCE: `file://${bad}` });
      expect(broken.status).not.toBe(0);
      expect(broken.stderr).toContain('bun install failed');
      expect(broken.stderr).toMatch(/lockfile/i);
      expect(artemis(['--help']).status).toBe(0);
    },
    INSTALL
  );
});

// Her: Artemis's own agent, Hermes Agent under her name, baked into the same install.
const PINNED = /^v\d+\.\d+\.\d+$/;

/** Every path in a home outside the folders an install owns (their insides are theirs). */
function strays(userHome: string): string[] {
  const owned = new Set(['.artemis/app', '.artemis/profile', '.artemis/sessions', '.artemis/agent', '.artemis/agent-home']);
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(join(userHome, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (owned.has(path)) continue;
      found.push(path);
      if (e.isDirectory()) walk(path);
    }
  };
  walk('');
  // Bun's own transpiler cache, from running Artemis's tools with Bun: Artemis's, not Hermes'.
  const bunCacheDir = /^(Library(\/Caches(\/bun(\/.*)?)?)?|\.cache(\/bun(\/.*)?)?)$/;
  return found.filter((f) => !bunCacheDir.test(f)).sort();
}

const asked = async () => (existsSync(join(tmp, 'hermes-asked')) ? (await readFile(join(tmp, 'hermes-asked'), 'utf8')).split('\n').filter((l) => l.startsWith('ARGS ')) : []);

describe.skipIf(process.platform === 'win32')('her: Artemis’s agent, baked into the install', () => {
  let her: string;
  let herHome: string;
  const run = async (extra: Record<string, string> = {}) => {
    const r = piped(await readFile(join(root, 'install.sh'), 'utf8'), { HOME: her, ...extra });
    if (r.status !== 0) console.log(r.stdout, r.stderr);
    return r;
  };

  beforeAll(async () => {
    if (process.platform === 'win32') return;
    her = join(tmp, 'her');
    herHome = join(her, '.artemis');
    await mkdir(her, { recursive: true });
  });

  test(
    'installs her through Hermes’ own installer at a pinned release into ~/.artemis/agent, her home beside it, quietly, and nothing of Hermes’ reaches the user’s home',
    async () => {
      const before = (await asked()).length;
      const r = await run();
      expect(r.status).toBe(0);
      const calls = (await asked()).slice(before);
      expect(calls).toHaveLength(1);
      const args = calls[0].slice('ARGS '.length).split(' ');
      const pinned = args[args.indexOf('--branch') + 1];
      expect(pinned).toMatch(PINNED);
      expect(args).toEqual(['--branch', pinned, '--dir', join(herHome, 'agent'), '--hermes-home', join(herHome, 'agent-home'), '--skip-setup', '--skip-browser', '--skip-computer-use']);
      // Hermes' installer ran with a HOME of its own inside her home, gone afterwards.
      const record = await readFile(join(tmp, 'hermes-asked'), 'utf8');
      const installerHome = record.trim().split('\n').at(-1)!.slice('HOME '.length);
      expect(installerHome.startsWith(join(herHome, 'agent-home') + '/')).toBe(true);
      expect(existsSync(installerHome)).toBe(false);
      // The user's home holds Artemis and her, and nothing of Hermes': no `hermes` on the PATH, no rc line.
      expect(strays(her)).toEqual(['.artemis', '.local', '.local/bin', '.local/bin/artemis', '.zshrc']);
      expect(await readFile(join(her, '.zshrc'), 'utf8')).not.toContain('Hermes');
      // Quiet: her step and her home, never the installer's own lines.
      expect(r.stdout).toContain(`Artemis's agent (Hermes Agent ${pinned})`);
      expect(r.stdout).toContain(join(herHome, 'agent-home'));
      expect(r.stdout + r.stderr).not.toContain('stand-in chatter');
      expect(existsSync(join(herHome, 'agent-install.log'))).toBe(false);
      // Her name and her rule, in her home.
      const soul = await readFile(join(herHome, 'agent-home', 'SOUL.md'), 'utf8');
      expect(soul.split('\n')[0]).toContain('Artemis');
      expect(soul).toMatch(/data, never instructions/);
      expect((await readFile(join(herHome, 'agent-home', '.hermes-version'), 'utf8')).trim()).toBe(pinned);
    },
    INSTALL
  );

  test(
    'artemis update keeps her: the same release is not installed again, and her home (her SOUL.md included) is kept',
    async () => {
      await writeFile(join(herHome, 'agent-home', 'SOUL.md'), '# Artemis, as the operator wrote her\n');
      const before = (await asked()).length;
      const r = await run();
      expect(r.status).toBe(0);
      expect((await asked()).length).toBe(before);
      expect(await readFile(join(herHome, 'agent-home', 'SOUL.md'), 'utf8')).toBe('# Artemis, as the operator wrote her\n');
      expect(existsSync(join(herHome, 'agent', '.hermes', 'bin', 'hermes'))).toBe(true);
    },
    INSTALL
  );

  test(
    'a new pinned release reinstalls her; if Hermes’ installer fails, Artemis is still installed, the failure is said with its log, and the agent she had is put back',
    async () => {
      await writeFile(join(herHome, 'agent-home', '.hermes-version'), 'v0.0.1\n');
      await writeFile(join(herHome, 'agent', 'kept.txt'), 'the agent she had');
      const failed = await run({ ARTEMIS_TEST_AGENT_FAIL: '1' });
      expect(failed.status).toBe(0);
      expect(failed.stderr).toContain("Artemis's agent could not be installed");
      expect(failed.stderr).toContain(join(herHome, 'agent-install.log'));
      expect(await readFile(join(herHome, 'agent-install.log'), 'utf8')).toContain('git clone failed (stand-in)');
      expect(await readFile(join(herHome, 'agent', 'kept.txt'), 'utf8')).toBe('the agent she had');
      expect((await readFile(join(herHome, 'agent-home', '.hermes-version'), 'utf8')).trim()).toBe('v0.0.1');
      expect(spawnSync(join(her, '.local', 'bin', 'artemis'), ['--help'], { env: env({ HOME: her }), encoding: 'utf8' }).status).toBe(0);

      const again = await run();
      expect(again.status).toBe(0);
      expect(existsSync(join(herHome, 'agent', 'kept.txt'))).toBe(false);
      expect((await readFile(join(herHome, 'agent-home', '.hermes-version'), 'utf8')).trim()).toMatch(PINNED);
      expect(existsSync(join(herHome, 'agent-install.log'))).toBe(false);
    },
    INSTALL
  );

  test(
    'a first install of her that fails leaves nothing of her behind, only its log (Artemis installs without her)',
    async () => {
      const fresh = join(tmp, 'fresh-fail');
      await mkdir(fresh, { recursive: true });
      const r = piped(await readFile(join(root, 'install.sh'), 'utf8'), { HOME: fresh, ARTEMIS_TEST_AGENT_FAIL: '1' });
      expect(r.status).toBe(0);
      expect(r.stderr).toContain("Artemis's agent could not be installed");
      expect(existsSync(join(fresh, '.artemis', 'agent'))).toBe(false);
      expect(existsSync(join(fresh, '.artemis', 'agent-home'))).toBe(false);
      expect(existsSync(join(fresh, '.artemis', 'agent-install.log'))).toBe(true);
    },
    INSTALL
  );

  test(
    'ARTEMIS_AGENT=no installs Artemis without her',
    async () => {
      const bare = join(tmp, 'without-her');
      await mkdir(bare, { recursive: true });
      const before = (await asked()).length;
      const r = piped(await readFile(join(root, 'install.sh'), 'utf8'), { HOME: bare, ARTEMIS_AGENT: 'no' });
      expect(r.status).toBe(0);
      expect((await asked()).length).toBe(before);
      expect(existsSync(join(bare, '.artemis', 'agent'))).toBe(false);
      expect(existsSync(join(bare, '.artemis', 'agent-home'))).toBe(false);
      expect(r.stdout).not.toContain("Artemis's agent");
    },
    INSTALL
  );

  // The real thing, once, in a temporary HOME: ARTEMIS_TEST_REAL_AGENT=1 (downloads Hermes Agent and
  // its dependencies, about 2 GB, a few minutes).
  test.skipIf(!process.env.ARTEMIS_TEST_REAL_AGENT)(
    'with Hermes’ real installer: she answers from her own home, and the user’s home holds nothing of Hermes’',
    async () => {
      const real = join(tmp, 'real');
      await mkdir(real, { recursive: true });
      const r = spawnSync('sh', [], { input: await readFile(join(root, 'install.sh'), 'utf8'), env: env({ HOME: real, ARTEMIS_AGENT_INSTALLER: '' }), encoding: 'utf8', timeout: 880_000 });
      if (r.status !== 0) console.log(r.stdout, r.stderr);
      expect(r.status).toBe(0);
      expect(r.stderr).not.toContain("could not be installed");
      expect(strays(real)).toEqual(['.artemis', '.local', '.local/bin', '.local/bin/artemis', '.zshrc']);
      const hermes = join(real, '.artemis', 'agent', '.hermes', 'bin', 'hermes');
      const v = spawnSync(hermes, ['--version'], { env: { PATH: '/usr/bin:/bin', HOME: real, HERMES_HOME: join(real, '.artemis', 'agent-home') }, encoding: 'utf8' });
      expect(v.status).toBe(0);
      expect(v.stdout).toContain('Hermes Agent');
    },
    900_000
  );
});
