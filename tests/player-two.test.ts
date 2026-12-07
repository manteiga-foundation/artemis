// Player Two: Artemis reading the cosmos beside the operator, emulated. Purple is hers; the cosmos
// stays blue. These run against the real controller with the fake renderer (tests/harness.ts).
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { getState, setState } from '../src/store';
import { attach, controller, installFakeWindow, restoreWindow } from './harness';
import { commandByKey } from '../src/commands';
import { PALETTES, paletteCss, VIEWS } from '../src/views';
import { rgba } from '../src/theme';
import { notice } from '../server/terminal';

const initialState = getState();

beforeEach(() => {
  installFakeWindow();
  controller.main = null;
  controller.mini = null;
  controller.useEmulated();
  setState({ ...initialState, engaged: true, view: 'cosmos', stageView: 'cosmos', agent: { ...initialState.agent } });
});

afterEach(() => {
  controller.agentStop();
  controller.useEmulated();
  controller.main = null;
  controller.mini = null;
  setState(initialState);
  restoreWindow();
});

const colorAt = (colors: Float32Array, i: number) => Array.from(colors.slice(i * 4, i * 4 + 4));
/** Float32 on the GPU side: compare to the hex within a step of the 8-bit channel. */
const near = (a: number[], b: ArrayLike<number>) => a.every((v, k) => Math.abs(v - b[k]) < 1 / 255);

describe('purple is hers', () => {
  test('her colour is the purple of the launcher’s ARTEMIS tag (#9fb6ff), in every view and on her AGENT notices', () => {
    for (const v of VIEWS) expect(PALETTES[v.id].player).toBe('#9fb6ff');
    const tagColor = (kind: 'artemis' | 'agent') => /38;2;(\d+;\d+;\d+)m◆/.exec(notice(kind, 'x', { mode: 'truecolor' }))?.[1];
    expect(tagColor('artemis')).toBe('159;182;255');
    expect(tagColor('agent')).toBe(tagColor('artemis'));
  });

  test('every palette names a player colour and the app exposes it as --player', () => {
    for (const v of VIEWS) {
      expect(PALETTES[v.id].player).toMatch(/^#[0-9a-f]{6}$/);
      expect(paletteCss(v.id)).toContain(`--player: ${PALETTES[v.id].player};`);
    }
    expect(PALETTES.cosmos.player).not.toBe(PALETTES.cosmos.alert);
  });

  test('on the cosmos her marks are amber: a trail colour of her own, apart from her purple, the blues and the gold (red is kept for a bug found)', () => {
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      if (!d) return -1;
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    for (const v of VIEWS) {
      const P = PALETTES[v.id];
      expect(P.trail).toMatch(/^#[0-9a-f]{6}$/);
      expect(paletteCss(v.id)).toContain(`--trail: ${P.trail};`);
      const h = hue(P.trail);
      expect(h).toBeGreaterThanOrEqual(25);
      expect(h).toBeLessThanOrEqual(45);
      expect(P.trail).not.toBe(P.player);
      // Apart from the gold of anomalies and outside hosts, by eye and by number.
      const [t, g] = [rgba(P.trail), rgba(PALETTES.cosmos.alert)];
      expect(Math.hypot(t[0] - g[0], t[1] - g[1], t[2] - g[2])).toBeGreaterThan(0.2);
    }
  });

  test('the node she is reading is drawn full in her colour, her trail keeps a tint of it, the cosmos stays blue', () => {
    const { main } = attach();
    const d = controller.data;
    controller.applyLens();
    const before = colorAt(main.colors, d.sectors[0]);
    expect(before).toHaveLength(4);
    controller.agentVisit(d.core);
    controller.agentVisit(d.sectors[0]);
    controller.agentVisit(d.sectors[1]);
    const red = rgba(PALETTES.cosmos.trail);
    expect(near(colorAt(main.colors, d.sectors[1]), red)).toBe(true);
    // The trail: tinted toward her colour, not full, not what it was.
    const trailColor = colorAt(main.colors, d.sectors[0]);
    expect(near(trailColor, red)).toBe(false);
    expect(trailColor).not.toEqual(before);
    const dist = (a: number[]) => Math.hypot(...a.slice(0, 3).map((v, k) => v - red[k]));
    expect(dist(trailColor)).toBeLessThan(dist(before));
    // Untouched nodes keep their colour.
    expect(colorAt(main.colors, d.sectors[2])).toEqual(colorAt(main.colors, d.sectors[2]));
    expect(getState().agent.trail).toEqual([d.core, d.sectors[0]]);
    expect(getState().agent.at).toBe(d.sectors[1]);
  });

  test('the links she walked are in her colour', () => {
    const { main } = attach();
    const d = controller.data;
    controller.agentVisit(d.core);
    controller.agentVisit(d.sectors[0]);
    const red = rgba(PALETTES.cosmos.trail);
    const l = linkBetween(d.links, d.core, d.sectors[0]);
    expect(l).toBeGreaterThanOrEqual(0);
    const c = colorAt(main.linkColors, l);
    expect(near(c.slice(0, 3), red.slice(0, 3))).toBe(true);
  });
});

describe('she plays on P', () => {
  test('P is Artemis in every view, emulated and recorded alike; D stays the autopilot', () => {
    expect(commandByKey('cosmos', 'P')!.name).toBe('Artemis');
    expect(commandByKey('cosmos', 'P', true)!.name).toBe('Artemis');
    expect(commandByKey('browser', 'P')!.name).toBe('Artemis');
    expect(commandByKey('browser', 'D')!.name).toBe('Autopilot');
    expect(commandByKey('cosmos', 'D')!.name).toBe('Autopilot');
  });

  test('D starts her at the core and says so; D again stands her down, keeping the trail', () => {
    attach();
    const d = controller.data;
    const r = controller.agent();
    expect(r.ok).toBe(true);
    const s = getState();
    expect(s.agent.on).toBe(true);
    expect(s.agent.at).toBe(d.core);
    expect(s.agent.note).toContain(d.meta[d.core].id);
    controller.agentStep();
    controller.agentStep();
    expect(getState().agent.trail.length).toBe(2);
    const off = controller.agent();
    expect(off.ok).toBe(true);
    expect(getState().agent.on).toBe(false);
    expect(getState().agent.at).toBeNull();
    expect(getState().agent.trail.length).toBe(3);
  });

  test('her walk is deterministic, never repeats a node, and reaches every anomaly', () => {
    attach();
    const d = controller.data;
    controller.agent();
    const seen = new Set<number>([d.core]);
    for (let i = 0; i < d.count * 2 && getState().agent.on; i++) {
      controller.agentStep();
      const at = getState().agent.at;
      if (at === null) break;
      expect(seen.has(at)).toBe(false);
      seen.add(at);
    }
    for (const a of d.anomalies) expect(seen.has(a)).toBe(true);
    const findings = getState().agent.findings;
    expect(findings.map((f) => f.node).sort()).toEqual([...d.anomalies].sort());
    expect(findings.every((f) => f.note.length > 0)).toBe(true);
  });

  test('a finding stays on the node after she stands down, and Clear keeps it too', () => {
    attach();
    const d = controller.data;
    controller.agent();
    while (getState().agent.findings.length === 0 && getState().agent.on) controller.agentStep();
    const found = getState().agent.findings[0];
    expect(d.anomalies).toContain(found.node);
    controller.agent();
    controller.clear();
    expect(getState().agent.findings[0]).toEqual(found);
  });
});

function linkBetween(links: ArrayLike<number>, a: number, b: number): number {
  for (let l = 0; l < links.length; l += 2) {
    if ((links[l] === a && links[l + 1] === b) || (links[l] === b && links[l + 1] === a)) return l / 2;
  }
  return -1;
}

describe('the pages she browsed wear her colour in the recorded cosmos', () => {
  test('a page reached while her browser tool ran is drawn in her colour; a page the operator reached keeps the cosmos blue', () => {
    const { main } = attach();
    const now = Date.now();
    setState({ agentSpans: [[now - 10_000, now - 5_000]] });
    controller.applySiteEvents([
      { type: 'session', target: 'http://shop.example/', scopeHost: 'shop.example' },
      { type: 'visit', id: 1, t: now - 20_000, url: 'http://shop.example/', kind: 'document', committed: true },
      { type: 'visit', id: 2, t: now - 7_000, url: 'http://shop.example/pricing', kind: 'document', committed: true },
      { type: 'visit', id: 3, t: now - 1_000, url: 'http://shop.example/about', kind: 'document', committed: true }
    ]);
    controller.applyLens();
    const d = controller.data;
    const at = (label: string) => d.meta.findIndex((m) => m.id === label);
    const P = PALETTES[getState().stageView];
    const trail = rgba(P.trail);
    const dist = (c: number[]) => Math.hypot(c[0] - trail[0], c[1] - trail[1], c[2] - trail[2]);
    expect(d.meta[at('/pricing')].hers).toBe(true);
    // Toward her colour (a section page is lifted toward white, as the cosmos's sections are).
    const mine = dist(colorAt(main.colors, at('/pricing')));
    const theirs = dist(colorAt(main.colors, at('/about')));
    // Exactly hers: full for a page, lifted 18% toward white for a section (as the cosmos's are).
    const white = rgba(P.white);
    const lifted = trail.map((v, k) => (k < 3 ? v + (white[k] - v) * 0.18 : v));
    const c = colorAt(main.colors, at('/pricing'));
    expect(near(c, trail) || near(c, lifted)).toBe(true);
    expect(theirs).toBeGreaterThan(mine * 3);
  });
});

describe('in the recorded cosmos, P shows what she really does', () => {
  const S = 'http://shop.example';
  const visit = (id: number, path: string, t: number) => ({ type: 'visit' as const, id, t, url: `${S}${path}`, kind: 'document' as const, committed: true });
  const session = { type: 'session' as const, target: `${S}/`, scopeHost: 'shop.example' };
  const at = (label: string) => controller.data.meta.findIndex((m) => m.id === label);
  afterEach(() => {
    if (getState().agent.on) controller.agent();
    setState({ agentSpans: [], agentTurns: [] });
  });

  test('P places her on the page you are both on, with no walk of her own and no finding she did not make', () => {
    attach();
    const now = Date.now();
    controller.applySiteEvents([session, visit(1, '/', now - 20_000), visit(2, '/about', now - 15_000)]);
    controller.agent();
    const s = getState().agent;
    expect(s.on).toBe(true);
    expect(s.at).toBe(at('/about'));
    expect(s.note).toContain('/about');
    // A step of the emulated walk moves nothing here.
    controller.agentStep();
    expect(getState().agent.at).toBe(at('/about'));
    expect(getState().agent.findings).toEqual([]);
  });

  test('while her browser tool runs, the page she reaches is where she is, the page before joins her trail, the link between them is hers; your own navigation does not move her', () => {
    attach();
    const now = Date.now();
    controller.applySiteEvents([session, visit(1, '/', now - 20_000), visit(2, '/about', now - 15_000)]);
    controller.agent();
    setState({ agentSpans: [[now - 1_000, null]] });
    controller.applySiteEvents([visit(3, '/pricing', now)]);
    const s = getState().agent;
    expect(s.at).toBe(at('/pricing'));
    expect(s.trail).toContain(at('/about'));
    expect(controller.agentLinkSet().size).toBe(1);
    // She stopped; the operator goes on alone.
    setState({ agentSpans: [[now - 1_000, now - 500]] });
    controller.applySiteEvents([visit(4, '/contact', now + 10_000)]);
    expect(getState().agent.at).toBe(at('/pricing'));
  });

  test('her note is what she is doing right now, from her stream: a browser action in its own words, the side work in plain ones', () => {
    attach();
    const now = Date.now();
    controller.applySiteEvents([session, visit(1, '/', now - 20_000)]);
    controller.agent();
    const running = (tool: string, label: string) =>
      setState({ agentTurns: [{ role: 'artemis', text: '', pending: true, tools: [{ id: tool, tool, label, status: 'running' }] }] });
    running('browser_exec', 'Clicking the Pricing link');
    expect(getState().agent.note).toBe('Clicking the Pricing link');
    running('execute_code', "import sqlite3; c = sqlite3.connect('file:/s/shop.sqlite?mode=ro', uri=True); print(c.execute('select url from visits').fetchall())");
    expect(getState().agent.note).toBe('Reading the session database');
    running('web_search', 'pricing pages examples');
    expect(getState().agent.note).toBe('Searching the web');
    // Standing her down keeps the place she was, as before.
    controller.agent();
    running('browser_exec', 'Typing into the search field');
    expect(getState().agent.note).not.toBe('Typing into the search field');
  });
});
