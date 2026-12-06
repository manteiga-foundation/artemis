import { useStore } from '../store';
import { setConnectionField } from '../agent-connection';

/**
 * Her connection in the LLM category of the configuration view: the provider, the model, the
 * endpoint (when the provider takes one) and the API key, drafted like every other setting and
 * saved on Apply into her home. The saved key is never shown: the field says whether one is saved,
 * and a key typed here is sent once and the field empties.
 */
export function AgentConnectionFields() {
  const state = useStore((s) => s.agentConnection);
  const draft = useStore((s) => s.agentConnectionDraft);
  if (!state) return <p className="conn-note">Reading her connection…</p>;
  if (!state.installed) {
    return (
      <div className="conn">
        <p className="conn-note">Artemis's agent is not installed on this machine, so there is no connection to set.</p>
        {state.setup && <p className="conn-note conn-setup">{state.setup}</p>}
      </div>
    );
  }
  const d = draft ?? { provider: '', model: '', baseUrl: '', apiKey: '' };
  const provider = state.providers.find((p) => p.id === d.provider);
  const endpoint = provider ? provider.baseUrl : 'none';
  const keySaved = !!state.saved?.keySaved && state.saved.provider === d.provider;
  const keyHint = keySaved ? 'Saved. Type a new one to replace it' : provider?.keyOptional ? 'Optional for a local server' : 'Not set';
  return (
    <div className="conn" aria-busy={state.busy || undefined}>
      <div className="conn-head">
        <h4>Artemis</h4>
        <span className="conn-where">her model, kept in her home</span>
      </div>
      <div className="conn-grid">
        <label htmlFor="conn-provider">Provider</label>
        <select id="conn-provider" aria-label="Provider" value={d.provider} onChange={(e) => setConnectionField('provider', e.target.value)}>
          {!provider && <option value={d.provider}>{d.provider ? `${d.provider} (set outside Artemis)` : 'Choose a provider'}</option>}
          {state.providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <label htmlFor="conn-model">Model</label>
        <input id="conn-model" aria-label="Model" spellCheck={false} autoComplete="off" placeholder="for example claude-opus-5-5" value={d.model} onChange={(e) => setConnectionField('model', e.target.value)} />

        <label htmlFor="conn-endpoint">Endpoint</label>
        <input
          id="conn-endpoint"
          aria-label="Endpoint"
          spellCheck={false}
          autoComplete="off"
          disabled={endpoint === 'none'}
          placeholder={endpoint === 'none' ? 'Not needed for this provider' : (provider?.defaultBaseUrl ?? 'https://host/v1')}
          value={endpoint === 'none' ? '' : d.baseUrl}
          onChange={(e) => setConnectionField('baseUrl', e.target.value)}
        />

        <label htmlFor="conn-key">API key</label>
        <input
          id="conn-key"
          aria-label="API key"
          type="password"
          spellCheck={false}
          autoComplete="off"
          placeholder={keyHint}
          className={keySaved ? 'is-saved' : undefined}
          value={d.apiKey}
          onChange={(e) => setConnectionField('apiKey', e.target.value)}
        />
      </div>
      <p className={`conn-note${state.error ? ' is-error' : ''}`}>
        {state.error ?? (state.busy ? 'Saving her connection…' : 'Apply saves it into her home and reconnects her. The key never comes back to the console.')}
      </p>
    </div>
  );
}
