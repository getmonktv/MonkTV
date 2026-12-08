import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import { createRecent } from '../src/screens/search/model';
import { AVATAR_ART_IDS } from '../src/ui/avatars';
import {
  createProfiles,
  draftOf,
  dropOldAccounts,
  isDraft,
  MAIN,
  migrateProfile,
  AVATAR_IDS,
  avatarOfNumber,
  photoKey,
  recentKey,
  settingsKey,
  stepsOf,
  userKey,
} from '../src/state/profiles';
import { createUser, titleKey } from '../src/state/user';
import { testKv } from './kv';

const movie: Title = { id: 'tmdb:movie:603', type: 'movie', name: 'The Matrix', tmdb: 603 };

describe('profiles', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a device without profiles has one, whose data is the single user’s, untouched; no picker', async () => {
    const kv = testKv();
    const before = createUser(kv, { writeMs: 10 });
    before.setProgress(titleKey(movie), 1200, 6000, { title: movie });
    await vi.advanceTimersByTimeAsync(10);
    const stored = kv.data.get('app:user');

    const profiles = createProfiles(kv);
    await profiles.load();
    expect(profiles.getState()).toMatchObject({ current: MAIN, picking: false });
    expect(profiles.getState().list).toHaveLength(1);
    expect(userKey(MAIN)).toBe('app:user');
    const user = createUser(kv);
    await user.open(userKey(profiles.getState().current));
    expect(user.resumeAt(titleKey(movie))).toBe(1200);
    expect(kv.data.get('app:user')).toBe(stored);
  });

  it('every avatar has its drawing, in the picker’s order', () => {
    expect(AVATAR_ART_IDS).toEqual(AVATAR_IDS);
  });

  it('an avatar of before (a number, an emoji) becomes one of today’s; a photo is kept apart and leaves with its profile', async () => {
    expect(migrateProfile({ id: 'a', name: 'A', color: 1, avatar: '🦊' as never })).toEqual({
      id: 'a',
      name: 'A',
      color: 1,
      avatar: 'rabbit',
    });
    // The numbered images: the same category at the same place (modulo six); a character, any of today's.
    expect([1, 3, 6, 13, 30, 24, 84, 7, 40].map(avatarOfNumber)).toEqual([
      'cat',
      'rabbit',
      'bear',
      'popcorn',
      'bear',
      'bonsai',
      'mountain',
      'cat',
      'popcorn',
    ]);
    expect(migrateProfile({ id: 'n', name: 'N', color: 0, avatar: 85 as never }).avatar).toBeUndefined();
    // One with no image like it: its initial on its colour.
    expect(migrateProfile({ id: 'b', name: 'B', color: 2, avatar: '🫠' as never })).toEqual({
      id: 'b',
      name: 'B',
      color: 2,
    });
    const today = { id: 'c', name: 'C', color: 0, avatar: 'bird' as const };
    expect(migrateProfile(today)).toBe(today);

    const kv = testKv();
    await kv.set('app:profiles', {
      list: [
        { id: MAIN, name: 'Me', color: 0, avatar: '🍿' },
        { id: 'p-1', name: 'Anna', color: 3, avatar: '🐼' },
      ],
      current: MAIN,
    });
    const profiles = createProfiles(kv);
    await profiles.load();
    expect(profiles.getState().list.map((p) => p.avatar)).toEqual(['popcorn', 'bear']);

    await profiles.setPhoto('p-1', 'data:image/jpeg;base64,AAAA');
    expect(kv.data.get(photoKey('p-1'))).toBeDefined();
    expect(profiles.getState().list[1]!.photo).toBeGreaterThan(0);
    await profiles.setPhoto('p-1', undefined);
    expect(kv.data.has(photoKey('p-1'))).toBe(false);
    expect(profiles.getState().list[1]!.photo).toBeUndefined();
    await profiles.setPhoto('p-1', 'data:image/jpeg;base64,BBBB');
    await profiles.remove('p-1');
    expect(kv.data.has(photoKey('p-1'))).toBe(false);
  });

  it('keeps each profile’s data apart, writes what is pending to the profile it belongs to, and removes it with it', async () => {
    const kv = testKv();
    const profiles = createProfiles(kv);
    await profiles.load();
    const kid = profiles.add({ name: 'Anna', color: 2, kids: true })!;
    const user = createUser(kv, { writeMs: 1000 });
    await user.open(userKey(MAIN));
    user.setProgress(titleKey(movie), 1200, 6000, { title: movie });
    // Switched before the debounced write: it goes to the main profile, not to Anna's.
    await user.open(userKey(kid.id));
    expect(user.get(titleKey(movie))).toBeUndefined();
    user.toggleFavourite(titleKey(movie), { title: movie });
    await vi.advanceTimersByTimeAsync(1000);
    await user.open(userKey(MAIN));
    expect(user.resumeAt(titleKey(movie))).toBe(1200);
    expect(user.get(titleKey(movie))?.fav).toBeFalsy();
    await user.open(userKey(kid.id));
    expect(user.get(titleKey(movie))?.fav).toBe(true);
    expect(user.resumeAt(titleKey(movie))).toBeUndefined();

    // The profile in use and the last one stay.
    profiles.use(kid.id);
    await profiles.remove(kid.id);
    expect(profiles.getState().list).toHaveLength(2);
    profiles.use(MAIN);
    await profiles.remove(kid.id);
    expect(profiles.getState().list.map((p) => p.id)).toEqual([MAIN]);
    expect(kv.data.has(userKey(kid.id))).toBe(false);
    expect(kv.data.has(recentKey(kid.id))).toBe(false);
    await profiles.remove(MAIN);
    expect(profiles.getState().list).toHaveLength(1);
  });

  it('with more than one profile the picker shows at start; edits are kept; empty fields are dropped', async () => {
    const kv = testKv();
    const a = createProfiles(kv);
    await a.load();
    const b = a.add({ name: 'Luca', color: 1 })!;
    a.edit(b.id, { pin: '1234', kids: true });
    a.edit(b.id, { kids: false });
    a.use(b.id);
    const again = createProfiles(kv);
    await again.load();
    expect(again.getState()).toMatchObject({ current: b.id, picking: 'start' });
    expect(again.now()).toEqual({ id: b.id, name: 'Luca', color: 1, pin: '1234' });
  });

  it('a new device: one profile on its first run at Name, kept at once, and no picker', async () => {
    const kv = testKv();
    const profiles = createProfiles(kv);
    await profiles.load(async () => true);
    expect(profiles.getState()).toMatchObject({ current: MAIN, picking: false });
    expect(profiles.getState().list).toEqual([{ id: MAIN, name: '', color: 0, avatar: 'cat', setup: 'name' }]);
    expect(isDraft(profiles.now())).toBe(true);
    expect(await kv.get('app:profiles')).toMatchObject({ list: [{ id: MAIN, setup: 'name' }] });
    // Each step is kept as it changes, and the last one leaves nothing.
    profiles.edit(MAIN, { name: 'Marco', setup: 'avatar' });
    profiles.edit(MAIN, { setup: undefined });
    expect(profiles.now()).toEqual({ id: MAIN, name: 'Marco', color: 0, avatar: 'cat' });
  });

  it('a setup of before resumes: on List once named, else on Name; a kids profile has no List', () => {
    expect(migrateProfile({ id: 'a', name: 'Anna', color: 1, setup: true as never }).setup).toBe('list');
    expect(migrateProfile({ id: 'b', name: ' ', color: 1, setup: true as never }).setup).toBe('name');
    expect(migrateProfile({ id: 'c', name: 'C', color: 1, setup: 'what' as never }).setup).toBeUndefined();
    const today = { id: 'd', name: 'D', color: 0, setup: 'avatar' as const };
    expect(migrateProfile(today)).toBe(today);
    expect(stepsOf({})).toEqual(['name', 'avatar', 'list']);
    // A kids profile left at List (made kids from another profile meanwhile) has no such step: it finishes.
    expect(stepsOf({ kids: true }).indexOf('list')).toBe(-1);
  });

  it('a profile added and left unnamed goes at the next start with its keys; the picker shows the others', async () => {
    const kv = testKv();
    const a = createProfiles(kv);
    await a.load();
    a.edit(MAIN, { name: 'Marco' });
    const draft = a.add(draftOf(a.getState().list))!;
    // A free colour, and an avatar of another category than the first profile's.
    expect(draft).toMatchObject({ name: '', color: 1, avatar: 'clapper', setup: 'name' });
    const named = a.add({ name: 'Anna', color: 2, setup: 'list' })!;
    a.use(draft.id);
    await kv.set(userKey(draft.id), []);
    await kv.set(settingsKey(draft.id), {});
    const again = createProfiles(kv);
    await again.load();
    expect(again.getState().list.map((p) => p.id)).toEqual([MAIN, named.id]);
    // It was in use: the first profile takes its place, and "Who's watching?" asks (Anna resumes her List).
    expect(again.getState()).toMatchObject({ current: MAIN, picking: 'start' });
    expect(again.getState().list[1]!.setup).toBe('list');
    expect(kv.data.has(userKey(draft.id))).toBe(false);
    expect(kv.data.has(settingsKey(draft.id))).toBe(false);
    expect(((await kv.get<{ list: unknown[] }>('app:profiles'))!.list as unknown[]).length).toBe(2);
  });

  it("two quick switches: only the last profile's data is in the store, and nothing of the first is written to it", async () => {
    const kv = testKv();
    await kv.set('app:user:a', [{ key: 'tmdb:movie:1', fav: true, at: 1 }]);
    await kv.set('app:user:b', [{ key: 'tmdb:movie:2', fav: true, at: 1 }]);
    const get = kv.get;
    // A's read is slow (a large list on a slow TV): it returns after B's.
    kv.get = async <T>(k: string) => {
      if (k === 'app:user:a') await new Promise((r) => setTimeout(r, 500));
      return get<T>(k);
    };
    const user = createUser(kv, { writeMs: 10 });
    const a = user.open('app:user:a');
    const b = user.open('app:user:b');
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([a, b]);
    expect(Object.keys(user.getState().entries)).toEqual(['tmdb:movie:2']);
    user.toggleFavourite('tmdb:movie:3', { title: { ...movie, id: 'tmdb:movie:3' } });
    await vi.advanceTimersByTimeAsync(10);
    const stored = (await get<{ key: string }[]>('app:user:b'))!.map((e) => e.key).sort();
    expect(stored).toEqual(['tmdb:movie:2', 'tmdb:movie:3']);
  });

  it('recent searches belong to the profile in use', async () => {
    const kv = testKv();
    let current = MAIN;
    const recent = createRecent(kv, () => recentKey(current));
    await recent.load();
    recent.add('matrix');
    current = 'p-kid';
    await recent.load();
    expect(recent.getState().list).toEqual([]);
    recent.add('cartoons');
    current = MAIN;
    await recent.load();
    expect(recent.getState().list).toEqual(['matrix']);
    expect(await kv.get('app:search:recent')).toEqual(['matrix']);
    expect(await kv.get('app:search:recent:p-kid')).toEqual(['cartoons']);
  });

  it('what earlier builds kept for accounts elsewhere is deleted at start, tokens with it; the rest stays', async () => {
    const kv = testKv();
    const secrets = testKv();
    await kv.set('app:accounts', { 'svc-a': { user: 'u' }, 'svc-b': { user: 'v' } });
    await kv.set('app:accounts:svc-a', { base: { watchlist: [], watched: [] } });
    await kv.set('app:accounts:p-kid', { 'svc-a': { user: 'w' } });
    await kv.set('app:accounts:p-kid:svc-a', { base: { watchlist: [], watched: [] } });
    await kv.set('app:user', []);
    await secrets.set('account:svc-a', 'token-a');
    await secrets.set('account:svc-b', 'token-b');
    await secrets.set('account:p-kid:svc-a', 'token-w');
    await secrets.set('source:s1', 'kept');
    await dropOldAccounts(kv, secrets, [MAIN, 'p-kid', 'p-none']);
    expect([...kv.data.keys()]).toEqual(['app:user']);
    expect([...secrets.data.keys()]).toEqual(['source:s1']);
  });
});
