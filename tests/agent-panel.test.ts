import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chromium, type Browser, type Page } from 'playwright';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { consoleServerCommand } from '../server/cli';
import { removeTree } from './remove-tree';

// Her conversation panel (P), in real Chromium against a stub of her gateway: the console's own
// server holds her key and streams her through /agent/chat; the page never sees the key. Without
// her the panel says she is not connected and how to set her up.

const KEY = 'a1'.repeat(32);
const REPLY = ['\n\nThere are ', 'three pages: ', '/, /contact and /thanks, under https://shop.example/catalogue/category/books/travel_2/index.html.'];
let up = true;
const asked: { auth: string | null; body: { model: string; stream: boolean; messages: { role: string; content: string }[] } }[] = [];
const gateway = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/health') return up ? Response.json({ status: 'ok' }) : new Response('down', { status: 503 });
    if (path === '/v1/chat/completions') {
      asked.push({ auth: req.headers.get('authorization'), body: (await req.json()) as (typeof asked)[number]['body'] });
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        async start(c) {
          const send = (s: string) => c.enqueue(enc.encode(s));
          send(`event: hermes.tool.progress\ndata: ${JSON.stringify({ tool: 'mcp_artemis_pages', label: 'pages', toolCallId: 'c1', status: 'running' })}\n\n`);
          await Bun.sleep(250);
          send(`event: hermes.tool.progress\ndata: ${JSON.stringify({ tool: 'mcp_artemis_pages', toolCallId: 'c1', status: 'completed' })}\n\n`);
          for (const part of REPLY) {
            await Bun.sleep(120);
            send(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
          }
          send('data: [DONE]\n\n');
          c.close();
        }
      });
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response('no', { status: 404 });
  }
});

const reservation = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('reserve') });
const port = reservation.port!;
reservation.stop(true);
let browser: Browser;
let vite: ReturnType<typeof Bun.spawn>;
let root: string;

beforeAll(async () => {
  // Nothing of hers installed in this root: when the stub is down she is "not installed".
  root = await mkdtemp(join(tmpdir(), 'artemis-panel-'));
  vite = Bun.spawn(consoleServerCommand(process.execPath, port, join(import.meta.dir, '..')), {
    cwd: join(import.meta.dir, '..'),
    env: { ...process.env, ARTEMIS_AGENT_ROOT: root, ARTEMIS_AGENT_URL: `http://127.0.0.1:${gateway.port}`, ARTEMIS_AGENT_KEY: KEY },
    stdout: 'ignore',
    stderr: 'ignore'
  });
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    ready = await fetch(`http://127.0.0.1:${port}`).then((r) => r.ok).catch(() => false);
    if (!ready) await Bun.sleep(100);
  }
  expect(ready).toBe(true);
  browser = await chromium.launch({ headless: true, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] });
}, 30000);

afterAll(async () => {
  await browser?.close();
  vite?.kill();
  gateway.stop(true);
  if (root) await removeTree(root);
});

async function engaged(): Promise<{ page: Page; errors: string[]; sent: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  const sent: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Everything the page sends and receives, to prove her key is never in it.
  page.on('request', (r) => sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ''}`));
  page.on('response', async (r) => sent.push(`${JSON.stringify(r.headers())} ${await r.text().catch(() => '')}`));
  await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
  await page.waitForFunction('typeof window.__artemis === "function"');
  await page.getByRole('textbox', { name: 'Web App' }).fill('example.com');
  await page.getByRole('button', { name: 'Engage', exact: true }).click();
  await page.waitForFunction('window.__artemis().engaged === true');
  await page.getByRole('button', { name: 'Artemis (P)' }).waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector('.boot'));
  return { page, errors, sent };
}

test('P opens her panel over the stage, in her colour, keeping its clicks; without her it says she is not connected and how to set her up', async () => {
  up = false;
  const { page, errors } = await engaged();
  try {
    await page.keyboard.press('p');
    const panel = page.getByRole('dialog', { name: 'Artemis' });
    await panel.waitFor({ state: 'visible' });
    await panel.locator('.agent-link', { hasText: 'Not connected' }).waitFor({ state: 'visible' });
    await expect(panel.textContent()).resolves.toContain('install.sh');
    expect(await page.getByRole('button', { name: 'Artemis (P)' }).getAttribute('aria-pressed')).toBe('true');
    const look = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.agent-surface')!;
      const app = getComputedStyle(document.querySelector('.app')!);
      return {
        // The owned browser keeps clicks over anything matching the console's panel selector.
        dialog: el.matches('[role="dialog"]'),
        frame: el.querySelectorAll(':scope > .frame path').length,
        line: getComputedStyle(el).getPropertyValue('--arwes-frames-line-color').trim(),
        player: app.getPropertyValue('--player').trim(),
        inStage: !!el.closest('.stage')
      };
    });
    expect(look.dialog).toBe(true);
    expect(look.frame).toBeGreaterThan(0);
    expect(look.inStage).toBe(true);
    expect(look.line).toBe(look.player);
    expect(look.player).toMatch(/^#/);
    // Her input waits until she is there.
    expect(await panel.getByRole('textbox', { name: 'Ask Artemis' }).isDisabled()).toBe(true);
    await page.keyboard.press('p');
    await page.getByRole('dialog', { name: 'Artemis', includeHidden: true }).waitFor({ state: 'detached' });
    expect(errors).toEqual([]);
  } finally {
    up = true;
    await page.context().close();
  }
}, 40000);

test('with her gateway, a question streams her answer and her tool progress into the panel; the key never reaches the page', async () => {
  up = true;
  const before = asked.length;
  const { page, errors, sent } = await engaged();
  try {
    await page.keyboard.press('p');
    const panel = page.getByRole('dialog', { name: 'Artemis' });
    await panel.locator('.agent-link.is-on', { hasText: 'Connected' }).waitFor({ state: 'visible' });
    const ask = panel.getByRole('textbox', { name: 'Ask Artemis' });
    await ask.fill('What pages are there?');
    // Typing in her field is not a hotkey: the card did not move.
    expect(await page.evaluate<string>('window.__artemis().view')).toBe('browser');
    await ask.press('Enter');
    // Her tool shows while it runs, then is marked done; her words arrive in pieces.
    await panel.locator('.agent-tool', { hasText: 'pages' }).waitFor({ state: 'visible' });
    await panel.locator('.agent-tool.is-done').waitFor({ state: 'visible', timeout: 5000 });
    await panel.getByText(REPLY.join('').trim()).waitFor({ state: 'visible', timeout: 5000 });
    await panel.getByText('What pages are there?').waitFor({ state: 'visible' });
    expect(await ask.inputValue()).toBe('');
    expect(asked.length).toBe(before + 1);
    expect(asked.at(-1)!.auth).toBe(`Bearer ${KEY}`);
    expect(asked.at(-1)!.body).toEqual({ model: 'artemis', stream: true, messages: [{ role: 'user', content: 'What pages are there?' }] });
    await page.waitForTimeout(300);
    expect(sent.join('\n')).not.toContain(KEY);
    expect(await page.content()).not.toContain(KEY);
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
  }
}, 40000);

test('her reply reads like Hermes: a rule in her colour above and below, her bow and her name in bold, then her words, trimmed and wrapped inside the panel', async () => {
  up = true;
  const { page, errors } = await engaged();
  try {
    await page.keyboard.press('p');
    const panel = page.getByRole('dialog', { name: 'Artemis' });
    await panel.locator('.agent-link.is-on').waitFor({ state: 'visible' });
    await panel.getByRole('textbox', { name: 'Ask Artemis' }).fill('What pages are there?');
    await page.keyboard.press('Enter');
    await panel.locator('.agent-turn.is-hers:not(.is-pending) .agent-words').waitFor({ state: 'visible', timeout: 8000 });
    const look = await page.evaluate(() => {
      const rgb = (hex: string) => {
        const n = parseInt(hex.trim().slice(1), 16);
        return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
      };
      const player = rgb(getComputedStyle(document.querySelector('.app')!).getPropertyValue('--player'));
      const turn = document.querySelector<HTMLElement>('.agent-turn.is-hers')!;
      const t = getComputedStyle(turn);
      const says = turn.querySelector<HTMLElement>('.agent-says')!;
      const name = says.querySelector<HTMLElement>('.agent-name')!;
      const words = turn.querySelector<HTMLElement>('.agent-words')!;
      const panelBox = document.querySelector('.agent-surface')!.getBoundingClientRect();
      return {
        player,
        top: `${t.borderTopWidth} ${t.borderTopStyle} ${t.borderTopColor}`,
        bottom: `${t.borderBottomWidth} ${t.borderBottomStyle} ${t.borderBottomColor}`,
        left: t.borderLeftWidth,
        // The header comes first, before her tools and words.
        first: turn.firstElementChild === says,
        glyph: !!says.querySelector('svg'),
        glyphColor: getComputedStyle(says.querySelector('svg')!).color,
        glyphD: says.querySelector('svg path')?.getAttribute('d'),
        name: name.textContent,
        nameWeight: Number(getComputedStyle(name).fontWeight),
        nameColor: getComputedStyle(name).color,
        text: words.textContent,
        overflow: words.scrollWidth - words.clientWidth,
        right: words.getBoundingClientRect().right - panelBox.right
      };
    });
    expect(look.top).toBe(`1px solid ${look.player}`);
    expect(look.bottom).toBe(`1px solid ${look.player}`);
    expect(look.left).toBe('0px');
    expect(look.first).toBe(true);
    expect(look.glyph).toBe(true);
    expect(look.glyphColor).toBe(look.player);
    // Her bow and arrow is the one on A (Target), the maintainer's pick.
    expect(look.glyphD).toBe(await page.getByRole('button', { name: 'Target (A)' }).locator('svg[viewBox="0 0 512 512"] path').first().getAttribute('d'));
    expect(look.name).toBe('Artemis');
    expect(look.nameWeight).toBeGreaterThanOrEqual(700);
    expect(look.nameColor).toBe(look.player);
    expect(look.text).toBe(REPLY.join('').trim());
    expect(look.overflow).toBeLessThanOrEqual(0);
    expect(look.right).toBeLessThan(0);
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
  }
}, 40000);
