import { describe, expect, test } from 'bun:test';
import { applyEvent, historyFor, parseSse, type AgentTurn } from '../src/agent-chat';

// Her conversation, the console's side: her gateway's stream (OpenAI chat chunks plus Hermes'
// `hermes.tool.progress` events) read into turns the panel draws. Pure, so it is tested here; the
// panel itself in integration.test.ts against a stub gateway.

const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const tool = (id: string, status: string, label = 'artemis_pages') => `event: hermes.tool.progress\ndata: ${JSON.stringify({ tool: 'mcp_artemis_pages', label, toolCallId: id, status })}\n\n`;

describe('reading her stream', () => {
  test('text deltas, tool progress, keepalive comments and the end, across chunk boundaries', () => {
    const stream = `: keepalive\n\n${tool('c1', 'running')}${chunk('Three ')}${tool('c1', 'completed')}${chunk('pages.')}data: [DONE]\n\n`;
    // Cut it anywhere: what is not a whole event waits for the next chunk.
    for (const cut of [1, 17, 60, 120, stream.length - 3]) {
      const a = parseSse(stream.slice(0, cut));
      const b = parseSse(a.rest + stream.slice(cut));
      expect([...a.events, ...b.events]).toEqual([
        { type: 'tool', id: 'c1', tool: 'mcp_artemis_pages', label: 'artemis_pages', status: 'running' },
        { type: 'text', text: 'Three ' },
        { type: 'tool', id: 'c1', tool: 'mcp_artemis_pages', label: 'artemis_pages', status: 'completed' },
        { type: 'text', text: 'pages.' },
        { type: 'done' }
      ]);
      expect(b.rest).toBe('');
    }
  });

  test('an error frame is said, not swallowed', () => {
    expect(parseSse(`data: ${JSON.stringify({ error: { message: 'No API key for the provider' } })}\n\n`).events).toEqual([{ type: 'error', message: 'No API key for the provider' }]);
  });
});

describe('her turns', () => {
  const pending = (): AgentTurn => ({ role: 'artemis', text: '', tools: [], pending: true });

  test('a reply grows with her text; a tool is listed once, running then done; the end settles it', () => {
    let t = pending();
    t = applyEvent(t, { type: 'tool', id: 'c1', tool: 'mcp_artemis_pages', label: 'pages', status: 'running' });
    t = applyEvent(t, { type: 'text', text: 'Three ' });
    t = applyEvent(t, { type: 'tool', id: 'c1', tool: 'mcp_artemis_pages', label: 'pages', status: 'completed' });
    t = applyEvent(t, { type: 'text', text: 'pages.' });
    expect(t.tools).toEqual([{ id: 'c1', tool: 'mcp_artemis_pages', label: 'pages', status: 'completed' }]);
    expect(t.pending).toBe(true);
    t = applyEvent(t, { type: 'done' });
    expect(t).toEqual({ role: 'artemis', text: 'Three pages.', tools: [{ id: 'c1', tool: 'mcp_artemis_pages', label: 'pages', status: 'completed' }], pending: false });
  });

  test('an error ends the turn and is kept on it', () => {
    const t = applyEvent(pending(), { type: 'error', message: 'boom' });
    expect(t.pending).toBe(false);
    expect(t.error).toBe('boom');
  });

  test('what she is sent: the conversation so far as chat messages, her failed or empty turns left out', () => {
    const turns: AgentTurn[] = [
      { role: 'user', text: 'Hello', tools: [] },
      { role: 'artemis', text: 'Hello. Three pages so far.', tools: [], pending: false },
      { role: 'user', text: 'And now?', tools: [] },
      { role: 'artemis', text: '', tools: [], pending: false, error: 'boom' },
      { role: 'user', text: 'Which forms?', tools: [] }
    ];
    expect(historyFor(turns)).toEqual([
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hello. Three pages so far.' },
      { role: 'user', content: 'And now?' },
      { role: 'user', content: 'Which forms?' }
    ]);
  });
});
