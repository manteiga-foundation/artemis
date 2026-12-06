// Her conversation kept across a reload of the console (right-click Reload, Cmd+R, the dev server
// reloading on an edit): the turns and whether her panel was open, in this tab's sessionStorage.
// An answer still streaming when the console went away cannot come back (the stream belonged to
// the page that is gone), so it comes back ended, saying so, rather than empty.
import type { AgentTurn } from './agent-chat';

const KEY = 'artemis.agent.conversation';
/** The most recent turns kept: a long conversation stays in her gateway's memory, not the tab's. */
export const KEPT_TURNS = 60;

export interface KeptConversation {
  turns: AgentTurn[];
  open: boolean;
}

type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export function writeConversation(storage: Storage, c: KeptConversation): void {
  try {
    storage.setItem(KEY, JSON.stringify({ turns: c.turns.slice(-KEPT_TURNS), open: c.open }));
  } catch {
    // Storage refused (privacy mode, quota): a reload starts the conversation over.
  }
}

export const INTERRUPTED = 'The console reloaded while she was answering, so the rest of her answer did not reach it. Ask again.';

export function readConversation(storage: Storage): KeptConversation | null {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { turns?: unknown; open?: unknown };
    if (!Array.isArray(value.turns)) return null;
    const turns = (value.turns as AgentTurn[])
      .filter((t) => t && (t.role === 'user' || t.role === 'artemis') && typeof t.text === 'string')
      .map((t) => {
        const tools = Array.isArray(t.tools) ? t.tools : [];
        if (!t.pending) return { ...t, tools };
        return { ...t, pending: false, error: INTERRUPTED, tools: tools.map((x) => (x.status === 'running' ? { ...x, status: 'completed' } : x)) };
      });
    return { turns, open: value.open === true };
  } catch {
    return null;
  }
}
