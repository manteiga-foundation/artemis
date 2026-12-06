import { describe, expect, test } from 'bun:test';
import { connectionChanges, draftFrom, filterModels, type SavedConnection } from '../src/agent-connection';
import { getState, setState } from '../src/store';
import { pendingChanges } from '../src/settings-session';

// Her connection in the configuration view: a draft of what is saved in her home, changed field
// by field, counted with the other settings' changes, applied with them.

const saved: SavedConnection = { provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', keySaved: true };

describe('her connection in the configuration view', () => {
  test('the draft starts as what is saved, with no key typed (the saved one never comes to the console)', () => {
    expect(draftFrom(saved)).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', apiKey: '' });
    expect(draftFrom(null)).toEqual({ provider: '', model: '', baseUrl: '', apiKey: '' });
  });

  test('each changed field is a change; a typed key is one; spaces around a model are not', () => {
    expect(connectionChanges(saved, draftFrom(saved))).toBe(0);
    expect(connectionChanges(saved, { ...draftFrom(saved), model: ' claude-opus-5-5 ' })).toBe(0);
    expect(connectionChanges(saved, { ...draftFrom(saved), provider: 'openrouter', model: 'anthropic/claude-opus-5-5' })).toBe(2);
    expect(connectionChanges(saved, { ...draftFrom(saved), apiKey: 'sk-new' })).toBe(1);
    expect(connectionChanges(null, { provider: 'lmstudio', model: 'gemma', baseUrl: '', apiKey: '' })).toBe(2);
  });

  test('the configuration view counts them with the other settings', () => {
    const before = getState();
    try {
      setState({ settingsOpen: true, settingsDraft: { ...before.settings }, agentConnection: { installed: true, providers: [], saved }, agentConnectionDraft: { ...draftFrom(saved), model: 'claude-haiku-5' } });
      expect(pendingChanges(getState())).toBe(1);
      setState({ settingsDraft: { ...before.settings, 'scope.subdomains': !before.settings['scope.subdomains'] } });
      expect(pendingChanges(getState())).toBe(2);
    } finally {
      setState(before);
    }
  });
});

describe('searching the models a provider offers', () => {
  const models = ['claude-opus-5-5', 'claude-haiku-5', 'anthropic/claude-opus-5-5', 'openai/gpt-6', 'orcarouter/auto'];
  test('every word typed must appear, in any order, any case; names that start with it come first', () => {
    expect(filterModels(models, '').shown).toEqual(models);
    expect(filterModels(models, 'OPUS').shown).toEqual(['claude-opus-5-5', 'anthropic/claude-opus-5-5']);
    expect(filterModels(models, '5 opus').shown).toEqual(['claude-opus-5-5', 'anthropic/claude-opus-5-5']);
    expect(filterModels(models, 'anthropic').shown).toEqual(['anthropic/claude-opus-5-5']);
    expect(filterModels(models, 'claude').shown.slice(0, 2)).toEqual(['claude-opus-5-5', 'claude-haiku-5']);
    expect(filterModels(models, 'nothing like it').shown).toEqual([]);
  });

  test('hundreds of models: a hundred drawn at most, the rest counted', () => {
    const many = Array.from({ length: 300 }, (_, i) => `model-${String(i).padStart(3, '0')}`);
    expect(filterModels(many, '')).toEqual({ shown: many.slice(0, 100), more: 200 });
    expect(filterModels(many, 'model-29').shown).toHaveLength(10);
    expect(filterModels(many, 'model-29').more).toBe(0);
  });

  test('with nothing typed, the chosen model is first, wherever the provider lists it', () => {
    const many = Array.from({ length: 300 }, (_, i) => `model-${String(i).padStart(3, '0')}`);
    const r = filterModels(many, '', 100, 'model-250');
    expect(r.shown[0]).toBe('model-250');
    expect(r.shown).toHaveLength(100);
    expect(new Set(r.shown).size).toBe(100);
    expect(r.more).toBe(200);
    // Typing searches as before; a model not offered changes nothing.
    expect(filterModels(many, 'model-00', 100, 'model-250').shown[0]).toBe('model-000');
    expect(filterModels(many, '', 100, 'elsewhere').shown[0]).toBe('model-000');
  });
});
