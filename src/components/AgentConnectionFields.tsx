import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { loadModels, modelsKey, setConnectionField } from '../agent-connection';

const OTHER = '__other__';

/**
 * Her connection in the LLM category of the configuration view: the provider, the model (chosen
 * from what the provider offers, or Other and typed), the endpoint (when the provider takes one)
 * and the API key, drafted like every other setting and saved on Apply into her home. The saved
 * key is never shown: the field says whether one is saved, and a key typed here is sent once.
 */
export function AgentConnectionFields() {
  const state = useStore((s) => s.agentConnection);
  const draft = useStore((s) => s.agentConnectionDraft);
  const choices = useStore((s) => s.agentModels);
  const [other, setOther] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const d = draft ?? { provider: '', model: '', baseUrl: '', apiKey: '' };
  const provider = state?.providers.find((p) => p.id === d.provider);
  const endpoint = provider ? provider.baseUrl : 'none';
  const askedOf = provider?.fixedBaseUrl ?? (endpoint === 'none' ? '' : d.baseUrl);
  const key = modelsKey(d.provider, askedOf);

  // Ask what the provider offers when it (or its endpoint, once typing pauses) changes.
  useEffect(() => {
    if (!state?.installed || !d.provider) return;
    const t = window.setTimeout(() => void loadModels(d.provider, askedOf), endpoint === 'none' ? 0 : 450);
    return () => window.clearTimeout(t);
  }, [state?.installed, d.provider, askedOf, endpoint]);
  // Another provider: the dropdown again.
  useEffect(() => setOther(false), [d.provider]);
  useEffect(() => {
    if (other) nameRef.current?.focus();
  }, [other]);

  if (!state) return <p className="conn-note">Reading her connection…</p>;
  if (!state.installed) {
    return (
      <div className="conn">
        <p className="conn-note">Artemis's agent is not installed on this machine, so there is no connection to set.</p>
        {state.setup && <p className="conn-note conn-setup">{state.setup}</p>}
      </div>
    );
  }

  const listed = choices?.key === key ? choices.models : [];
  const loading = choices?.key === key && choices.loading;
  // The model saved (or typed) stays a choice even when the list does not have it.
  const extra = d.model && !listed.includes(d.model) ? [d.model] : [];
  const models = [...extra, ...listed];
  const keySaved = !!state.saved?.keySaved && state.saved.provider === d.provider;
  const keyHint = keySaved ? 'Saved. Type a new one to replace it' : provider?.keyOptional ? 'Optional for a local server' : 'Not set';
  const listNote = !d.provider ? '' : loading ? 'Loading its models…' : choices?.key === key && choices.note ? choices.note : listed.length ? `${listed.length} models offered` : '';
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

        <label htmlFor="conn-endpoint">Endpoint</label>
        <input
          id="conn-endpoint"
          aria-label="Endpoint"
          spellCheck={false}
          autoComplete="off"
          disabled={endpoint === 'none'}
          placeholder={endpoint === 'none' ? 'Not needed for this provider' : (provider?.defaultBaseUrl ?? 'https://host/v1')}
          value={provider?.fixedBaseUrl ?? (endpoint === 'none' ? '' : d.baseUrl)}
          onChange={(e) => setConnectionField('baseUrl', e.target.value)}
        />

        <label htmlFor="conn-model">Model</label>
        <div className="conn-model">
          <select
            id="conn-model"
            aria-label="Model"
            value={other ? OTHER : d.model}
            disabled={!d.provider}
            onChange={(e) => {
              if (e.target.value === OTHER) return setOther(true);
              setOther(false);
              setConnectionField('model', e.target.value);
            }}
          >
            {!d.model && !other && (
              <option value="" disabled>
                {loading ? 'Loading its models…' : 'Choose a model'}
              </option>
            )}
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value={OTHER}>Other…</option>
          </select>
          {listNote && <span className="conn-count">{listNote}</span>}
        </div>

        {other && (
          <>
            <label htmlFor="conn-model-name">Model name</label>
            <input
              id="conn-model-name"
              ref={nameRef}
              aria-label="Model name"
              spellCheck={false}
              autoComplete="off"
              placeholder="the model's name, as the provider writes it"
              value={d.model}
              onChange={(e) => setConnectionField('model', e.target.value)}
            />
          </>
        )}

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
