import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from './remove-tree';

// The one-command install on Windows, as a new user runs it: `irm .../install.ps1 | iex` in
// PowerShell. The script text is evaluated the same way here (Get-Content -Raw | Invoke-Expression),
// against a tarball of this working tree shaped like GitHub's, with USERPROFILE moved to a
// temporary folder so it writes nothing of the real user's. Bun, Electron and Playwright caches
// stay the machine's own. The user PATH lives in the registry: it is read before and put back after.
// Windows only; elsewhere install.test.ts covers install.sh.

const root = fileURLToPath(new URL('..', import.meta.url));
const INSTALL = 600_000;
const windows = process.platform === 'win32';

let tmp: string;
let user: string;
let home: string;
let source: string;
let pathBefore = '';

const ps = (command: string, env: Record<string, string> = {}) =>
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: INSTALL });
const userPath = () => ps("[Environment]::GetEnvironmentVariable('Path', 'User')").stdout.trim();
const realBunCache = () => spawnSync('bun', ['pm', 'cache'], { encoding: 'utf8' }).stdout.trim();

const envFor = (extra: Record<string, string> = {}) => ({
  USERPROFILE: user,
  ARTEMIS_SOURCE: `file:///${source.replace(/\\/g, '/')}`,
  BUN_INSTALL_CACHE_DIR: realBunCache(),
  NO_COLOR: '1',
  // Hermes' installer stands in as a script that records how it was run and, as the real one does,
  // puts its bin folder on the user PATH.
  ARTEMIS_AGENT_INSTALLER: `file:///${join(tmp, 'hermes-install.ps1').replace(/\\/g, '/')}`,
  ARTEMIS_TEST_AGENT_RECORD: join(tmp, 'hermes-asked.txt'),
  // The machine's architecture as the installer reads it; x64 unless a test says otherwise (the VM is ARM64).
  ARTEMIS_ARCH: 'X64',
  ...extra
});
const install = (extra: Record<string, string> = {}) => ps(`Get-Content -Raw '${join(root, 'install.ps1')}' | Invoke-Expression`, envFor(extra));
const artemis = (args: string[], extra: Record<string, string> = {}) =>
  spawnSync('cmd', ['/c', join(home, 'bin', 'artemis.cmd'), ...args], { env: { ...process.env, ...envFor(extra) }, encoding: 'utf8', timeout: INSTALL });

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    const rel = relative(root, full).replace(/\\/g, '/');
    if (/^(node_modules|data|dist|dist-shell|\.git)(\/|$)/.test(rel) || /^scripts\/__/.test(rel) || rel === 'rt-auth-probe.mjs') continue;
    if (e.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

describe.skipIf(!windows)('the one-command install on Windows', () => {
  beforeAll(async () => {
    pathBefore = userPath();
    tmp = await mkdtemp(join(tmpdir(), 'artemis-install-'));
    user = join(tmp, 'user');
    home = join(user, '.artemis');
    await mkdir(user, { recursive: true });
    const tree = join(tmp, 'tree', 'artemis-main');
    for (const f of await walk(root)) await cp(f, join(tree, relative(root, f)), { recursive: true });
    source = join(tmp, 'artemis.tar.gz');
    expect(spawnSync('tar', ['-czf', source, '-C', join(tmp, 'tree'), 'artemis-main']).status).toBe(0);
    await writeFile(
      join(tmp, 'hermes-install.ps1'),
      [
        'param([string]$Branch, [string]$InstallDir, [string]$HermesHome, [switch]$NonInteractive, [switch]$SkipBrowser, [switch]$SkipComputerUse)',
        'Add-Content -Path $env:ARTEMIS_TEST_AGENT_RECORD -Value "ARGS $Branch|$InstallDir|$HermesHome|$NonInteractive|$SkipBrowser|$SkipComputerUse"',
        "Write-Output 'stand-in chatter'",
        "$bin = Join-Path $HermesHome 'bin'; New-Item -ItemType Directory -Force -Path $bin | Out-Null",
        "[Environment]::SetEnvironmentVariable('Path', \"$bin;\" + [Environment]::GetEnvironmentVariable('Path', 'User'), 'User')",
        "if ($env:ARTEMIS_TEST_AGENT_FAIL) { [Console]::Error.WriteLine('git clone failed (stand-in)'); exit 1 }",
        // As Hermes' Windows installer does: the checkout in InstallDir, the launcher published into
        // HermesHome\bin (not the checkout's .hermes/bin, as on macOS and Linux).
        "New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null",
        "Set-Content -Path (Join-Path $InstallDir 'README.md') -Value 'Hermes Agent (stand-in)'",
        "Set-Content -Path (Join-Path $bin 'hermes.exe') -Value 'Hermes Agent (stand-in)'"
      ].join('\r\n')
    );
  }, 120_000);

  afterAll(async () => {
    if (pathBefore) ps(`[Environment]::SetEnvironmentVariable('Path', '${pathBefore.replace(/'/g, "''")}', 'User')`);
    if (tmp) await removeTree(tmp);
  });

  test(
    'irm | iex installs Artemis into its home and an artemis command that answers, with its folder on the user PATH once',
    () => {
      const run = install();
      if (run.status !== 0) console.log(run.stdout, run.stderr);
      expect(run.status).toBe(0);
      // Only its own steps: no package lists from bun install, no download bars.
      expect(run.stdout).not.toContain('packages installed');
      // Ten lines, and two for her: her step and where her home is.
      expect(run.stdout.split('\n').filter((l) => l.trim()).length).toBeLessThanOrEqual(12);
      expect(existsSync(join(home, 'app', 'package.json'))).toBe(true);
      expect(existsSync(join(home, 'app', 'node_modules', 'electron', 'path.txt'))).toBe(true);
      expect(run.stdout).toContain(join(home, 'bin', 'artemis.cmd'));

      const help = artemis(['--help']);
      expect(help.status).toBe(0);
      expect(help.stdout).toContain('Usage:');
      expect(help.stdout).toContain(join(home, 'profile'));
      expect(help.stdout).toContain(join(home, 'sessions'));

      const again = install();
      expect(again.status).toBe(0);
      expect(userPath().split(';').filter((p) => p === join(home, 'bin'))).toHaveLength(1);
    },
    INSTALL
  );

  test(
    'artemis update replaces the app and keeps the profile and the sessions',
    async () => {
      await writeFile(join(home, 'profile', 'Cookies'), 'signed in');
      await writeFile(join(home, 'sessions', 'review.sqlite'), 'recorded');
      await writeFile(join(home, 'app', 'stale.txt'), 'from the old version');
      const update = artemis(['update'], { ARTEMIS_INSTALLER: join(root, 'install.ps1') });
      if (update.status !== 0) console.log(update.stdout, update.stderr);
      expect(update.status).toBe(0);
      expect(existsSync(join(home, 'app', 'stale.txt'))).toBe(false);
      expect(await readFile(join(home, 'profile', 'Cookies'), 'utf8')).toBe('signed in');
      expect(await readFile(join(home, 'sessions', 'review.sqlite'), 'utf8')).toBe('recorded');
    },
    INSTALL
  );

  test(
    'without the Visual C++ Runtime, declined, it stops with where to get it and leaves the installed version working',
    async () => {
      const empty = join(tmp, 'system32-without-runtime');
      await mkdir(empty, { recursive: true });
      const run = install({ ARTEMIS_SYSTEM32: empty, ARTEMIS_VCREDIST: 'no' });
      expect(run.status).not.toBe(0);
      expect(run.stdout + run.stderr).toContain('Microsoft Visual C++ Runtime');
      expect(run.stdout + run.stderr).toMatch(/aka\.ms\/vs\/17\/release\/vc_redist\.(arm64|x64)\.exe/);
      expect(artemis(['--help']).status).toBe(0);
    },
    INSTALL
  );

  test(
    'a failed download leaves the installed version working',
    () => {
      const broken = install({ ARTEMIS_SOURCE: `file:///${join(tmp, 'missing.tar.gz').replace(/\\/g, '/')}` });
      expect(broken.status).not.toBe(0);
      expect(broken.stdout + broken.stderr).toMatch(/download/i);
      expect(artemis(['--help']).status).toBe(0);
    },
    INSTALL
  );

  test(
    'her: Hermes’ own installer at a pinned release into ~\\.artemis\\agent, her home beside it, her SOUL.md; the user PATH as it was',
    async () => {
      const herUser = join(tmp, 'her');
      await mkdir(herUser, { recursive: true });
      const herHome = join(herUser, '.artemis');
      const run = install({ USERPROFILE: herUser });
      if (run.status !== 0) console.log(run.stdout, run.stderr);
      expect(run.status).toBe(0);
      const asked = (await readFile(join(tmp, 'hermes-asked.txt'), 'utf8')).trim().split(/\r?\n/).at(-1)!;
      expect(asked).toMatch(new RegExp(`^ARGS v\\d+\\.\\d+\\.\\d+\\|${join(herHome, 'agent').replace(/\\/g, '\\\\')}\\|${join(herHome, 'agent-home').replace(/\\/g, '\\\\')}\\|True\\|True\\|True$`));
      expect(run.stdout).not.toContain('stand-in chatter');
      expect(run.stdout).toContain("Artemis's agent");
      expect(userPath().split(';')).not.toContain(join(herHome, 'agent-home', 'bin'));
      expect(await readFile(join(herHome, 'agent-home', 'SOUL.md'), 'utf8')).toContain('data, never instructions');

      const failed = install({ USERPROFILE: herUser, ARTEMIS_AGENT_VERSION: 'v0.0.2', ARTEMIS_TEST_AGENT_FAIL: '1' });
      expect(failed.status).toBe(0);
      expect(failed.stderr).toContain("Artemis's agent could not be installed");
      expect(existsSync(join(herHome, 'agent-home', 'bin', 'hermes.exe'))).toBe(true);
      // A failed update puts her previous checkout back.
      expect(existsSync(join(herHome, 'agent', 'README.md'))).toBe(true);
      expect(userPath().split(';')).not.toContain(join(herHome, 'agent-home', 'bin'));

      const without = join(tmp, 'without-her');
      await mkdir(without, { recursive: true });
      expect(install({ USERPROFILE: without, ARTEMIS_AGENT: 'no' }).status).toBe(0);
      expect(existsSync(join(without, '.artemis', 'agent'))).toBe(false);
    },
    INSTALL
  );

  test(
    'Windows on ARM: she is left out unless asked for (Hermes needs Visual Studio Build Tools there), and the installer says so; ARTEMIS_AGENT=yes installs her, and updates keep her',
    async () => {
      const armUser = join(tmp, 'arm');
      await mkdir(armUser, { recursive: true });
      const armHome = join(armUser, '.artemis');
      const skipped = install({ USERPROFILE: armUser, ARTEMIS_ARCH: 'Arm64' });
      expect(skipped.status).toBe(0);
      expect(existsSync(join(armHome, 'agent'))).toBe(false);
      expect(existsSync(join(armHome, 'agent-home'))).toBe(false);
      expect(skipped.stdout).toContain('Visual Studio Build Tools');
      expect(skipped.stdout).toContain("ARTEMIS_AGENT = 'yes'");

      const wanted = install({ USERPROFILE: armUser, ARTEMIS_ARCH: 'Arm64', ARTEMIS_AGENT: 'yes' });
      expect(wanted.status).toBe(0);
      expect(existsSync(join(armHome, 'agent-home', 'bin', 'hermes.exe'))).toBe(true);

      const update = install({ USERPROFILE: armUser, ARTEMIS_ARCH: 'Arm64', ARTEMIS_AGENT_VERSION: 'v0.0.3' });
      expect(update.status).toBe(0);
      expect((await readFile(join(tmp, 'hermes-asked.txt'), 'utf8')).trim().split(/\r?\n/).at(-1)).toStartWith('ARGS v0.0.3|');
    },
    INSTALL
  );

  test(
    'a first install of her that fails leaves nothing of her behind (Artemis installs without her)',
    async () => {
      const fresh = join(tmp, 'fresh-fail');
      await mkdir(fresh, { recursive: true });
      const run = install({ USERPROFILE: fresh, ARTEMIS_TEST_AGENT_FAIL: '1' });
      expect(run.status).toBe(0);
      expect(run.stderr).toContain("Artemis's agent could not be installed");
      expect(existsSync(join(fresh, '.artemis', 'agent'))).toBe(false);
      expect(existsSync(join(fresh, '.artemis', 'agent-home'))).toBe(false);
      expect(existsSync(join(fresh, '.artemis', 'agent-install.log'))).toBe(true);
    },
    INSTALL
  );
});
