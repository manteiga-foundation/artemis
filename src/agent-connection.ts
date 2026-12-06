// Her connection to a model, in the configuration view (the LLM category): the provider, the model,
// the endpoint when the provider takes one, and the API key. The console reads what is saved in her
// home through its own server (/agent/connection, server/agent-connection.ts), keeps a draft like
// every other setting, and sends it on Apply. The saved key never comes to the console: only
// whether one is saved; a key typed here goes to her .env and the field empties.
import { getState, setState, type UIState } from './store';
import { checkAgent } from './agent-session';

export interface ProviderOption {
  id: string;
  label: string;
  baseUrl: 'none' | 'optional' | 'required';
  defaultBaseUrl?: string;
  keyOptional?: boolean;
  /** A named service's own address (OrcaRouter), shown and not typed. */
  fixedBaseUrl?: string;
}

export interface SavedConnection {
  provider: string;
  model: string;
  baseUrl: string;
  keySaved: boolean;
}

export interface ConnectionDraft {
  provider: string;
  model: string;
  baseUrl: string;
  /** Typed here, sent once on Apply, never shown back. */
  apiKey: string;
}

export interface AgentConnectionState {
  installed: boolean;
  providers: ProviderOption[];
  saved: SavedConnection | null;
  setup?: string;
  /** Saving or reconnecting, said in the field's note. */
  busy?: boolean;
  error?: string;
}

const CONSOLE = { 'x-artemis-console': '1' };
const say = (status: string, statusTone: UIState['statusTone'] = 'info') => setState((s) => ({ status, statusTone, statusId: s.statusId + 1 }));

/** The models the chosen provider offers (server/agent-models.ts), for the dropdown. */
export interface ModelChoices {
  /** Which provider and endpoint they were asked of. */
  key: string;
  loading: boolean;
  models: string[];
  note?: string;
}

export const modelsKey = (provider: string, baseUrl: string): string => `${provider} ${baseUrl.trim().replace(/\/+$/, '')}`;

/** Models drawn in the dropdown at once; the rest are counted (some providers offer hundreds). */
export const MODELS_SHOWN = 100;

/**
 * The models matching what was typed: every word must appear, in any order and any case; names
 * that start with the first word come first, the provider's order kept otherwise.
 */
export function filterModels(models: string[], query: string, cap = MODELS_SHOWN): { shown: string[]; more: number } {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? models.filter((m) => words.every((w) => m.toLowerCase().includes(w))) : models;
  const ranked = words.length ? [...hits.filter((m) => m.toLowerCase().startsWith(words[0])), ...hits.filter((m) => !m.toLowerCase().startsWith(words[0]))] : hits;
  return { shown: ranked.slice(0, cap), more: Math.max(0, ranked.length - cap) };
}

/** Asks the console's server what the provider offers; a later ask wins over an earlier one. */
export async function loadModels(provider: string, baseUrl: string): Promise<void> {
  const key = modelsKey(provider, baseUrl);
  if (!provider) return setState({ agentModels: null });
  const was = getState().agentModels;
  if (was?.key === key && (was.loading || was.models.length)) return;
  setState({ agentModels: { key, loading: true, models: [] } });
  try {
    const q = new URLSearchParams({ provider, baseUrl });
    const r = await fetch(`/agent/models?${q}`, { headers: CONSOLE, cache: 'no-store' });
    const body = (await r.json()) as { models?: string[]; note?: string; error?: string };
    if (getState().agentModels?.key !== key) return;
    setState({ agentModels: { key, loading: false, models: body.models ?? [], note: body.note ?? body.error } });
  } catch (e) {
    if (getState().agentModels?.key === key) setState({ agentModels: { key, loading: false, models: [], note: (e as Error).message } });
  }
}

export const draftFrom = (saved: SavedConnection | null): ConnectionDraft => ({ provider: saved?.provider ?? '', model: saved?.model ?? '', baseUrl: saved?.baseUrl ?? '', apiKey: '' });

/** How many fields of the draft differ from what is saved (a typed key is one). */
export function connectionChanges(saved: SavedConnection | null, draft: ConnectionDraft | null): number {
  if (!draft) return 0;
  const was = draftFrom(saved);
  const norm = (v: string) => v.trim().replace(/\/+$/, '');
  return (['provider', 'model', 'baseUrl'] as const).filter((k) => norm(draft[k]) !== norm(was[k])).length + (draft.apiKey.trim() ? 1 : 0);
}

export const pendingConnection = (s: UIState): number => connectionChanges(s.agentConnection?.saved ?? null, s.agentConnectionDraft);

export async function loadAgentConnection(): Promise<void> {
  try {
    const r = await fetch('/agent/connection', { headers: CONSOLE, cache: 'no-store' });
    const body = (await r.json()) as { installed: boolean; providers: ProviderOption[]; connection: SavedConnection | null; setup?: string };
    setState({ agentConnection: { installed: body.installed, providers: body.providers ?? [], saved: body.connection, setup: body.setup }, agentConnectionDraft: draftFrom(body.connection) });
  } catch {
    setState({ agentConnection: { installed: false, providers: [], saved: null, error: 'her connection could not be read' }, agentConnectionDraft: null });
  }
}

export function setConnectionField(field: keyof ConnectionDraft, value: string): void {
  setState((s) => {
    const draft = { ...(s.agentConnectionDraft ?? draftFrom(s.agentConnection?.saved ?? null)), [field]: value };
    // A provider that takes no endpoint drops the one typed for another.
    if (field === 'provider') {
      const p = s.agentConnection?.providers.find((x) => x.id === value);
      // Another provider's model names are not this one's: the model is chosen again from its list.
      if (value !== (s.agentConnectionDraft?.provider ?? '')) draft.model = value === s.agentConnection?.saved?.provider ? s.agentConnection.saved.model : '';
      if (p?.baseUrl === 'none') draft.baseUrl = '';
      else if (p?.defaultBaseUrl && !draft.baseUrl) draft.baseUrl = p.defaultBaseUrl;
    }
    return { agentConnectionDraft: draft };
  });
}

/** Back to what is saved (closing or discarding the configuration view). */
export const discardConnection = (): void => setState((s) => ({ agentConnectionDraft: s.agentConnection ? draftFrom(s.agentConnection.saved) : null }));

/** Sends the draft; her home keeps it and the launcher reconnects her. */
export async function applyAgentConnection(): Promise<boolean> {
  const s = getState();
  const draft = s.agentConnectionDraft;
  if (!draft || !s.agentConnection?.installed) return false;
  setState((st) => ({ agentConnection: st.agentConnection && { ...st.agentConnection, busy: true, error: undefined } }));
  try {
    const r = await fetch('/agent/connection', {
      method: 'POST',
      headers: { ...CONSOLE, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: draft.provider, model: draft.model, baseUrl: draft.baseUrl, ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}) })
    });
    const body = (await r.json()) as { ok?: boolean; error?: string; connection?: SavedConnection; reconnecting?: boolean };
    if (!r.ok || !body.connection) {
      setState((st) => ({ agentConnection: st.agentConnection && { ...st.agentConnection, busy: false, error: body.error ?? `her connection was not saved (${r.status})` } }));
      say(`Artemis's connection not saved: ${body.error ?? r.status}.`, 'warn');
      return false;
    }
    setState((st) => ({ agentConnection: st.agentConnection && { ...st.agentConnection, busy: false, saved: body.connection! }, agentConnectionDraft: draftFrom(body.connection!) }));
    say(body.reconnecting ? `Artemis's connection saved: reconnecting her with ${body.connection.model}.` : `Artemis's connection saved: ${body.connection.model} from her next start.`, 'ok');
    if (body.reconnecting) window.setTimeout(() => void checkAgent(), 4000);
    return true;
  } catch (e) {
    setState((st) => ({ agentConnection: st.agentConnection && { ...st.agentConnection, busy: false, error: (e as Error).message } }));
    return false;
  }
}
