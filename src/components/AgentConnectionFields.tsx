import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { filterModels, loadModels, modelsKey, setConnectionField } from '../agent-connection';

/**
 * The model, chosen from what the provider offers by searching it (some offer hundreds): the field
 * is the search. Typing narrows the list (every word, any order); arrows move, Enter takes the
 * highlighted one, Escape closes the list and puts the model back. The last row is Other: with
 * nothing typed it opens the Model name field, with a name typed that the list lacks it takes it.
 */
function ModelPicker(o: { models: string[]; value: string; disabled: boolean; loading: boolean; onPick: (m: string) => void; onOther: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const { shown, more } = filterModels(o.models, query, undefined, o.value);
  const typed = query.trim();
  const exact = shown.includes(typed);
  const otherLabel = typed && !exact ? `Other: use “${typed}”` : 'Other…';
  const rows = [...shown, otherLabel];
  const openList = () => {
    if (o.disabled) return;
    setQuery('');
    // Opened with nothing typed, the chosen model leads the list and is highlighted.
    setActive(0);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const pick = (i: number) => {
    close();
    if (i < shown.length) return o.onPick(shown[i]);
    if (typed) o.onPick(typed);
    else o.onOther();
  };
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  return (
    <div className="conn-picker">
      <input
        id="conn-model"
        role="combobox"
        aria-label="Model"
        aria-expanded={open}
        aria-controls="conn-models"
        aria-autocomplete="list"
        aria-activedescendant={open ? `conn-model-${active}` : undefined}
        spellCheck={false}
        autoComplete="off"
        disabled={o.disabled}
        placeholder={open ? o.value || 'Search its models' : o.loading ? 'Loading its models…' : 'Choose a model'}
        value={open ? query : o.value}
        onFocus={openList}
        onMouseDown={() => !open && document.activeElement?.id === 'conn-model' && openList()}
        onBlur={close}
        onChange={(e) => {
          if (!open) setOpen(true);
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) return openList();
            setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            pick(typed && !shown.length ? rows.length - 1 : active);
          } else if (e.key === 'Escape' && open) {
            // The list closes; the configuration view stays.
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
      />
      {open && (
        <div className="conn-list" id="conn-models" role="listbox" aria-label="Models" ref={listRef}>
          {/* The models scroll; how many more and Other stay under them. */}
          <ul className="conn-scroll" role="presentation">
          {shown.map((m, i) => (
            <li
              key={m}
              id={`conn-model-${i}`}
              data-row={i}
              role="option"
              aria-selected={i === active}
              className={`${i === active ? 'is-active' : ''}${m === o.value ? ' is-current' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(i)}
            >
              {m}
            </li>
          ))}
          </ul>
          {more > 0 && (
            <div className="conn-more" role="presentation">
              {more} more: keep typing
            </div>
          )}
          <div
            id={`conn-model-${shown.length}`}
            data-row={shown.length}
            role="option"
            aria-selected={active === shown.length}
            className={`conn-other${active === shown.length ? ' is-active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(shown.length)}
            onClick={() => pick(shown.length)}
          >
            {otherLabel}
          </div>
        </div>
      )}
    </div>
  );
}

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
  const typedKey = d.apiKey.trim();
  const key = modelsKey(d.provider, askedOf, typedKey);

  // Ask what the provider offers when it changes, or its endpoint or key once typing pauses (a key
  // may open models the saved one does not), and again after Apply.
  const saving = !!state?.busy;
  useEffect(() => {
    if (!state?.installed || !d.provider || saving) return;
    const t = window.setTimeout(() => void loadModels(d.provider, askedOf, typedKey), endpoint === 'none' && !typedKey ? 0 : 500);
    return () => window.clearTimeout(t);
  }, [state?.installed, d.provider, askedOf, endpoint, typedKey, saving, choices === null]);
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
          <ModelPicker
            models={models}
            value={d.model}
            disabled={!d.provider}
            loading={loading}
            onPick={(m) => {
              setOther(false);
              setConnectionField('model', m);
            }}
            onOther={() => setOther(true)}
          />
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
