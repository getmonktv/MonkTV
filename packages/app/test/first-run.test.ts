// The first run's profile flow (state/app.ts): Add profile makes a draft the profile in use; Back on its Name step
// brings the one before back and removes the draft with its data; a first run done leaves nothing to cancel.
import { describe, expect, it } from 'vitest';
import { platform } from '../src/platform';
import { cancelProfile, finishSetup, isAdding, profiles, startProfile } from '../src/state/app';
import { MAIN, settingsKey, userKey } from '../src/state/profiles';

describe('first run', () => {
  it('Add makes a draft the profile in use; Back on its Name brings the one before back and drops the draft', async () => {
    await profiles.load();
    profiles.edit(MAIN, { name: 'Marco' });
    let restarts = 0;
    expect(await startProfile('settings', () => restarts++)).toBe(true);
    const draft = profiles.now();
    expect(draft).toMatchObject({ name: '', setup: 'name', color: 1 });
    expect(draft.id).not.toBe(MAIN);
    expect(isAdding()).toBe(true);
    expect(restarts).toBe(1);
    // Its data, opened when it became the one in use.
    await platform.kv.set(userKey(draft.id), []);
    await platform.kv.set(settingsKey(draft.id), {});

    expect(await cancelProfile(() => restarts++)).toBe('settings');
    expect(profiles.getState()).toMatchObject({ current: MAIN, picking: false });
    expect(profiles.getState().list.map((p) => p.id)).toEqual([MAIN]);
    expect(await platform.kv.get(userKey(draft.id))).toBeUndefined();
    expect(await platform.kv.get(settingsKey(draft.id))).toBeUndefined();
    expect(restarts).toBe(2);
    expect(isAdding()).toBe(false);
    // Nothing is being added any more: Back has nothing to cancel.
    expect(await cancelProfile()).toBeUndefined();
  });

  it('from "Who\'s watching?", Back shows it again; a first run done cannot be cancelled', async () => {
    expect(await startProfile('start')).toBe(true);
    // The one before never shows without the picker over it (its PIN is asked there), not even for one update.
    const shown: string[] = [];
    const stop = profiles.subscribe((s) => {
      if (s.current === MAIN && !s.picking) shown.push(s.current);
    });
    expect(await cancelProfile()).toBe('start');
    stop();
    expect(shown).toEqual([]);
    expect(profiles.getState()).toMatchObject({ current: MAIN, picking: 'start' });
    profiles.pick(false);

    expect(await startProfile('closable')).toBe(true);
    const anna = profiles.now().id;
    profiles.edit(anna, { name: 'Anna', setup: 'avatar' });
    finishSetup();
    expect(profiles.now()).toMatchObject({ id: anna, name: 'Anna' });
    expect(profiles.now().setup).toBeUndefined();
    expect(await cancelProfile()).toBeUndefined();
    expect(profiles.getState().list.map((p) => p.id)).toEqual([MAIN, anna]);
  });

  it('one profile is added at a time: a second Add while the first loads makes no second draft', async () => {
    const before = profiles.getState().list.length;
    const back = profiles.getState().current;
    const [one, two] = await Promise.all([startProfile('settings'), startProfile('settings')]);
    expect([one, two]).toEqual([true, false]);
    expect(profiles.getState().list.length).toBe(before + 1);
    // Nor once it is in use, until its first run ends or is cancelled.
    expect(await startProfile('settings')).toBe(false);
    expect(await cancelProfile()).toBe('settings');
    expect(profiles.getState()).toMatchObject({ current: back });
    expect(profiles.getState().list.length).toBe(before);
  });
});
