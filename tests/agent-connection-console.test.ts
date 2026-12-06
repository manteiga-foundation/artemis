import { describe, expect, test } from 'bun:test';
import { connectionChanges, draftFrom, type SavedConnection } from '../src/agent-connection';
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
