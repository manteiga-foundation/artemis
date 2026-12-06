// Her conversation panel's session: open and close it (P), ask whether her gateway answers, send
// the operator's question and read her streamed answer into the store. The console reaches her
// only through its own server's /agent/* route (server/agent-route.ts), which holds her key.
import { getState, setState, type UIState } from './store';
import { applyEvent, historyFor, parseSse, type AgentTurn } from './agent-chat';
import { browsing, nextSpans } from './agent-acting';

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

export const CUT_OFF = 'Her answer was cut off before it ended: the connection to her dropped. Ask again.';

/** The answer being streamed, and which conversation it belongs to: a reset stops it and starts a new one. */
let inflight: AbortController | null = null;
let conversation = 0;

/** Start the conversation over: her answer in progress stops, the log empties, the next question goes alone. */
export function resetAgent(): void {
  const s = getState();
  if (!s.agentTurns.length) return;
  conversation++;
  inflight?.abort();
  inflight = null;
  setState({ agentTurns: [] });
  say('Conversation reset: Artemis starts fresh.');
}

/** Ask her: the question joins the conversation and her answer streams into the turn after it. */
export async function askAgent(question: string): Promise<void> {
  const text = question.trim();
  const s = getState();
  if (!text || s.agentTurns.some((t) => t.pending)) return;
  const asked: AgentTurn[] = [...s.agentTurns, { role: 'user', text, tools: [] }];
  const messages = historyFor(asked);
  setState({ agentTurns: [...asked, { role: 'artemis', text: '', tools: [], pending: true }] });
  const mine = conversation;
  const abort = new AbortController();
  inflight = abort;
  const update = (fn: (t: AgentTurn) => AgentTurn) =>
    setState((st) => {
      // A reset started another conversation: nothing of this answer goes into it.
      if (mine !== conversation || !st.agentTurns.length) return {};
      const turns = st.agentTurns.slice();
      turns[turns.length - 1] = fn(turns[turns.length - 1]);
      // Her hands in the browser: the spans the cosmos colours her pages by.
      return { agentTurns: turns, agentSpans: nextSpans(st.agentSpans, browsing(turns), Date.now()) };
    });
  try {
    const r = await fetch('/agent/chat', { method: 'POST', headers: { ...CONSOLE, 'content-type': 'application/json' }, body: JSON.stringify({ messages }), signal: abort.signal });
    if (!r.ok || !r.body) {
      const why = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `her route answered ${r.status}`;
      update((t) => applyEvent(t, { type: 'error', message: why }));
      if (r.status === 503) void checkAgent();
      return;
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    let ended = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const parsed = parseSse(rest + decoder.decode(value, { stream: true }));
      rest = parsed.rest;
      if (parsed.events.some((e) => e.type === 'done')) ended = true;
      if (parsed.events.length) update((t) => parsed.events.reduce(applyEvent, t));
    }
    // A stream that stopped without its end (the connection dropped mid-answer) says so.
    update((t) => (!t.pending ? t : ended ? applyEvent(t, { type: 'done' }) : applyEvent(t, { type: 'error', message: CUT_OFF })));
  } catch (e) {
    if (!abort.signal.aborted) update((t) => applyEvent(t, { type: 'error', message: (e as Error).message }));
  } finally {
    if (inflight === abort) inflight = null;
    // However the answer ended (done, error, reset), she is out of the browser.
    setState((st) => ({ agentSpans: nextSpans(st.agentSpans, false, Date.now()) }));
  }
}
