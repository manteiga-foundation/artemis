// Her conversation, read from her gateway's stream: OpenAI chat-completion chunks for her words,
// Hermes' `hermes.tool.progress` events for what she is doing, `[DONE]` at the end. Pure: the
// panel (components/AgentSurface.tsx) and the session (agent-session.ts) build on it.

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; tool: string; label: string; status: string }
  | { type: 'error'; message: string }
  | { type: 'done' };

export interface AgentTool {
  id: string;
  tool: string;
  label: string;
  status: string;
}

export interface AgentTurn {
  role: 'user' | 'artemis';
  text: string;
  tools: AgentTool[];
  /** Her turn while it streams. */
  pending?: boolean;
  error?: string;
}

/** Whole events out of a stream buffer; what is not yet a whole event comes back as `rest`. */
export function parseSse(buffer: string): { events: AgentEvent[]; rest: string } {
  const events: AgentEvent[] = [];
  const text = buffer.replace(/\r\n/g, '\n');
  let start = 0;
  let end: number;
  while ((end = text.indexOf('\n\n', start)) >= 0) {
    const block = text.slice(start, end);
    start = end + 2;
    let name = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') name = value;
      else if (field === 'data') data.push(value);
    }
    if (!data.length) continue;
    const payload = data.join('\n');
    if (payload === '[DONE]') {
      events.push({ type: 'done' });
      continue;
    }
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (name === 'hermes.tool.progress') {
      events.push({ type: 'tool', id: String(json.toolCallId ?? ''), tool: String(json.tool ?? ''), label: String(json.label ?? json.tool ?? ''), status: String(json.status ?? '') });
      continue;
    }
    const error = json.error as { message?: string } | string | undefined;
    if (error) {
      events.push({ type: 'error', message: typeof error === 'string' ? error : (error.message ?? 'her gateway reported an error') });
      continue;
    }
    const content = (json.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta?.content;
    if (content) events.push({ type: 'text', text: content });
  }
  return { events, rest: text.slice(start) };
}

/** Her turn after one event. */
export function applyEvent(turn: AgentTurn, e: AgentEvent): AgentTurn {
  switch (e.type) {
    case 'text':
      return { ...turn, text: turn.text + e.text };
    case 'tool': {
      const known = turn.tools.some((t) => t.id === e.id);
      const tool = { id: e.id, tool: e.tool, label: e.label, status: e.status };
      return { ...turn, tools: known ? turn.tools.map((t) => (t.id === e.id ? { ...t, status: e.status } : t)) : [...turn.tools, tool] };
    }
    case 'error':
      return { ...turn, pending: false, error: e.message };
    case 'done':
      return { ...turn, pending: false };
  }
}

/** The conversation as chat messages for her next turn; her failed or empty turns left out. */
export const historyFor = (turns: AgentTurn[]): { role: 'user' | 'assistant'; content: string }[] =>
  turns
    .filter((t) => t.role === 'user' || (!t.error && t.text.trim()))
    .map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text }));
