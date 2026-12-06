import { describe, expect, test } from 'bun:test';
import { browsing, hersAt, nextSpans, GRACE_MS, type Span } from '../src/agent-acting';
import type { AgentTurn } from '../src/agent-chat';

// When she is in the browser: her stream says when each tool starts and ends, and her browser
// tools (browser_exec, browser_cdp, ...) are her hands in the owned browser. The console keeps
// those spans, and a page reached inside one is hers in the cosmos.

const turn = (tools: AgentTurn['tools']): AgentTurn => ({ role: 'artemis', text: '', tools, pending: true });

describe('her spans in the browser', () => {
  test('she is browsing while one of her browser tools runs; other tools are not her hands in the browser', () => {
    expect(browsing([turn([{ id: '1', tool: 'browser_exec', label: 'Clicking Pricing', status: 'running' }])])).toBe(true);
    expect(browsing([turn([{ id: '1', tool: 'browser_exec', label: 'x', status: 'completed' }])])).toBe(false);
    expect(browsing([turn([{ id: '1', tool: 'execute_code', label: 'sqlite3', status: 'running' }])])).toBe(false);
    expect(browsing([{ role: 'user', text: 'go', tools: [] }])).toBe(false);
  });

  test('a span opens when she starts browsing and closes when she stops; nothing changes in between', () => {
    let s: Span[] = [];
    s = nextSpans(s, true, 1000);
    expect(s).toEqual([[1000, null]]);
    expect(nextSpans(s, true, 1500)).toBe(s);
    s = nextSpans(s, false, 4000);
    expect(s).toEqual([[1000, 4000]]);
    expect(nextSpans(s, false, 5000)).toBe(s);
    s = nextSpans(s, true, 9000);
    expect(s).toEqual([[1000, 4000], [9000, null]]);
  });

  test('a moment is hers inside a span, a little after it (the recorder reports late), and while one is open', () => {
    const s: Span[] = [[1000, 4000], [9000, null]];
    expect(hersAt(s, 2500, 20000)).toBe(true);
    expect(hersAt(s, 4000 + GRACE_MS - 1, 20000)).toBe(true);
    expect(hersAt(s, 4000 + GRACE_MS + 1, 20000)).toBe(false);
    expect(hersAt(s, 500, 20000)).toBe(false);
    expect(hersAt(s, 15000, 20000)).toBe(true);
    expect(hersAt([], 15000, 20000)).toBe(false);
  });
});
