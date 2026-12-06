// Her conversation panel's session: open and close it (P), ask whether her gateway answers, send
// the operator's question and read her streamed answer into the store. The console reaches her
// only through its own server's /agent/* route (server/agent-route.ts), which holds her key.
import { getState, setState, type UIState } from './store';
import { applyEvent, historyFor, parseSse, type AgentTurn } from './agent-chat';

/** Every call names itself as the console's (the route refuses anything else). */
const CONSOLE = { 'x-artemis-console': '1' };

const say = (status: string, statusTone: UIState['statusTone'] = 'info') => setState((s) => ({ status, statusTone, statusId: s.statusId + 1 }));

export async function checkAgent(): Promise<void> {
  try {
    const r = await fetch('/agent/status', { headers: CONSOLE, cache: 'no-store' });
    const s = (await r.json()) as { connected?: boolean; setup?: string };
    setState({ agentLink: { connected: !!s.connected, setup: s.setup } });
  } catch {
    setState({ agentLink: { connected: false } });
  }
}

export function openAgentPanel(): void {
  if (getState().agentPanelOpen) return;
  setState({ agentPanelOpen: true });
  void checkAgent();
  say('Artemis is here: ask her about the application. Purple is hers.');
}

export function closeAgentPanel(): void {
  if (!getState().agentPanelOpen) return;
  setState({ agentPanelOpen: false });
  say('Artemis stood down.');
}

/** Ask her: the question joins the conversation and her answer streams into the turn after it. */
export async function askAgent(question: string): Promise<void> {
  const text = question.trim();
  const s = getState();
  if (!text || s.agentTurns.some((t) => t.pending)) return;
  const asked: AgentTurn[] = [...s.agentTurns, { role: 'user', text, tools: [] }];
  const messages = historyFor(asked);
  setState({ agentTurns: [...asked, { role: 'artemis', text: '', tools: [], pending: true }] });
  const update = (fn: (t: AgentTurn) => AgentTurn) =>
    setState((st) => {
      const turns = st.agentTurns.slice();
      turns[turns.length - 1] = fn(turns[turns.length - 1]);
      return { agentTurns: turns };
    });
  try {
    const r = await fetch('/agent/chat', { method: 'POST', headers: { ...CONSOLE, 'content-type': 'application/json' }, body: JSON.stringify({ messages }) });
    if (!r.ok || !r.body) {
      const why = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `her route answered ${r.status}`;
      update((t) => applyEvent(t, { type: 'error', message: why }));
      if (r.status === 503) void checkAgent();
      return;
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const parsed = parseSse(rest + decoder.decode(value, { stream: true }));
      rest = parsed.rest;
      if (parsed.events.length) update((t) => parsed.events.reduce(applyEvent, t));
    }
    update((t) => (t.pending ? applyEvent(t, { type: 'done' }) : t));
  } catch (e) {
    update((t) => applyEvent(t, { type: 'error', message: (e as Error).message }));
  }
}
