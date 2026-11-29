// Secrets of the shell's SettingsBackend: saved through the SecretStore, read back at startup, never in the prefs.
import { describe, expect, it } from 'vitest';
import { createSettingsBackend, type SecretStore } from './settings';

const KEY = 'meta:tmdb:apiKey', OTHER = 'meta:other:token';

function setup(saved: Record<string, string> = {}) {
  const db = new Map(Object.entries(saved));
  const prefs = new Map<string, string>();
  let release = (): void => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const store: SecretStore = {
    async read(keys) {
      const snap: Record<string, string> = {};
      for (const k of keys) { const v = db.get(k); if (v !== undefined) snap[k] = v; }
      await gate;
      return snap;
    },
    write(k, v) { if (v === undefined) db.delete(k); else db.set(k, v); return Promise.resolve(); },
  };
  const settings = createSettingsBackend({ get: (k) => prefs.get(k), set: (k, v) => { prefs.set(k, v); } }, store);
  const seen: string[] = [];
  settings.on((k) => { seen.push(k); });
  return { settings, db, prefs, release, seen };
}

describe('secrets', () => {
  it('a saved one is there after hydrate, and listeners are told', async () => {
    const { settings, release, seen } = setup({ [KEY]: 'synthetic-key' });
    const done = settings.hydrate([KEY, OTHER]);
    expect(settings.secrets.has(KEY)).toBe(false);
    release();
    await done;
    expect([settings.secrets.has(KEY), settings.secrets.get(KEY), settings.secrets.has(OTHER)]).toEqual([true, 'synthetic-key', false]);
    expect(seen).toEqual([KEY]);
  });

  it('set and del are saved, apply at once, tell listeners and never reach the prefs', async () => {
    const { settings, db, prefs, seen } = setup();
    const set = settings.secrets.set(KEY, 'synthetic-key');
    expect(settings.secrets.has(KEY)).toBe(true);
    await set;
    expect([db.get(KEY), prefs.size]).toEqual(['synthetic-key', 0]);
    await settings.secrets.del(KEY);
    expect([settings.secrets.has(KEY), db.has(KEY), seen]).toEqual([false, false, [KEY, KEY]]);
  });

  it('an early set or del is never overwritten by hydrate', async () => {
    const { settings, release } = setup({ [KEY]: 'old-key', [OTHER]: 'old-token' });
    const done = settings.hydrate([KEY, OTHER]);
    await settings.secrets.set(KEY, 'new-key');
    await settings.secrets.del(OTHER);
    release();
    await done;
    expect([settings.secrets.get(KEY), settings.secrets.has(OTHER)]).toEqual(['new-key', false]);
  });
});
