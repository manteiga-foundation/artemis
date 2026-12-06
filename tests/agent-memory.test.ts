import { describe, expect, test } from 'bun:test';
import { readConversation, writeConversation, KEPT_TURNS } from '../src/agent-memory';
import type { AgentTurn } from '../src/agent-chat';

// Her conversation kept across a reload of the console (sessionStorage, this tab only).

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('her conversation across a reload', () => {
  test('the turns and whether her panel was open come back as written', () => {
    const s = store();
    const turns: AgentTurn[] = [{ role: 'user', text: 'Which pages?', tools: [] }, { role: 'artemis', text: 'Three.', tools: [{ id: 'c1', tool: 'execute_code', label: 'pages', status: 'completed' }] }];
    writeConversation(s, { turns, open: true });
    expect(readConversation(s)).toEqual({ turns, open: true });
  });

  test('an answer still streaming when the console reloaded is ended, and says so', () => {
    const s = store();
    writeConversation(s, { turns: [{ role: 'user', text: 'q', tools: [] }, { role: 'artemis', text: 'The pa', tools: [{ id: 'c1', tool: 'browser_exec', label: 'x', status: 'running' }], pending: true }], open: true });
    const back = readConversation(s)!;
    expect(back.turns[1].pending).toBe(false);
    expect(back.turns[1].error).toContain('reloaded');
    expect(back.turns[1].text).toBe('The pa');
    expect(back.turns[1].tools[0].status).toBe('completed');
  });

  test('the most recent turns are kept; anything unreadable is nothing', () => {
    const s = store();
    const many: AgentTurn[] = Array.from({ length: KEPT_TURNS + 10 }, (_, i) => ({ role: i % 2 ? 'artemis' : 'user', text: `t${i}`, tools: [] }));
    writeConversation(s, { turns: many, open: false });
    const back = readConversation(s)!;
    expect(back.turns).toHaveLength(KEPT_TURNS);
    expect(back.turns.at(-1)!.text).toBe(`t${KEPT_TURNS + 9}`);
    s.m.set([...s.m.keys()][0], '{nope');
    expect(readConversation(s)).toBeNull();
    expect(readConversation(store())).toBeNull();
  });
});
