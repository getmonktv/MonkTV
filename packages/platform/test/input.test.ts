import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyHub, lowRam } from '../src/common';
import { toKey } from '../src/dom/keys';
import { TIZEN_KEYS } from '../src/dom/keys-tizen';
import { WEBOS_KEYS } from '../src/dom/keys-webos';
import { VIDAA_KEYS } from '../src/dom/keys-vidaa';
import { WEB_KEYS } from '../src/dom/keys-web';
import { createRemote, HELD_MAX_MS, REPEAT_MS } from '../src/native/remote';
import type { KeyEvent } from '../src/types';

describe('key maps', () => {
  it('maps each target its own way', () => {
    expect(toKey(WEB_KEYS, { keyCode: 27, key: 'Escape' })).toBe('back');
    expect(toKey(WEB_KEYS, { keyCode: 8, key: 'Backspace' })).toBe('back');
    expect(toKey(WEB_KEYS, { keyCode: 33, key: 'PageUp' })).toBe('chup');
    expect(toKey(WEB_KEYS, { key: 'MediaPlayPause' })).toBe('playpause');
    expect(toKey(TIZEN_KEYS, { keyCode: 10009 })).toBe('back');
    expect(toKey(TIZEN_KEYS, { keyCode: 427 })).toBe('chup');
    expect(toKey(TIZEN_KEYS, { keyCode: 10252 })).toBe('playpause');
    expect(toKey(TIZEN_KEYS, { keyCode: 19 })).toBe('pause');
    expect(toKey(WEBOS_KEYS, { keyCode: 461 })).toBe('back');
    expect(toKey(WEBOS_KEYS, { keyCode: 34 })).toBe('chdown');
    expect(toKey(WEBOS_KEYS, { keyCode: 457 })).toBe('info');
    expect(toKey(VIDAA_KEYS, { keyCode: 8, key: 'Backspace' })).toBe('back');
    expect(toKey(VIDAA_KEYS, { keyCode: 427 })).toBe('chup');
    for (const m of [WEB_KEYS, TIZEN_KEYS, WEBOS_KEYS, VIDAA_KEYS]) {
      expect(toKey(m, { keyCode: 37, key: 'ArrowLeft' })).toBe('left');
      expect(toKey(m, { keyCode: 13, key: 'Enter' })).toBe('ok');
      expect(toKey(m, { keyCode: 999, key: 'Unidentified' })).toBeUndefined();
    }
  });

  it('reads digits apart from key code 8 (Backspace)', () => {
    expect(toKey(TIZEN_KEYS, { keyCode: 56 })).toBe('8');
    expect(toKey(WEB_KEYS, { keyCode: 104, key: '8' })).toBe('8');
    expect(toKey(WEB_KEYS, { key: '8' })).toBe('8');
  });

  it('leaves text keys to a text field, but not Escape or arrows', () => {
    expect(toKey(WEB_KEYS, { keyCode: 8, key: 'Backspace' }, true)).toBeUndefined();
    expect(toKey(WEB_KEYS, { keyCode: 73, key: 'i' }, true)).toBeUndefined();
    expect(toKey(WEB_KEYS, { keyCode: 53, key: '5' }, true)).toBeUndefined();
    expect(toKey(WEB_KEYS, { keyCode: 27, key: 'Escape' }, true)).toBe('back');
    expect(toKey(WEB_KEYS, { keyCode: 40, key: 'ArrowDown' }, true)).toBe('down');
  });
});

const ev = (key: KeyEvent['key'], type: KeyEvent['type'] = 'down'): KeyEvent => ({ key, type, repeat: false });

describe('onKey order', () => {
  it('runs the newest handler first and stops at the one that consumes', () => {
    const log: string[] = [];
    const hub = keyHub((e) => log.push(`focus ${e.key} ${e.type}`));
    hub.onKey((e) => {
      log.push(`old ${e.key}`);
    });
    const off = hub.onKey((e) => {
      log.push(`new ${e.key}`);
      return e.key === 'ok' && e.type === 'down';
    });
    expect(hub.dispatch(ev('ok'))).toBe(true);
    expect(hub.dispatch(ev('ok', 'up'))).toBe(true);
    expect(log.splice(0)).toEqual(['new ok', 'new ok']);
    expect(hub.dispatch(ev('left'))).toBe(false);
    expect(log.splice(0)).toEqual(['new left', 'old left', 'focus left down']);
    off();
    hub.dispatch(ev('ok'));
    expect(log.splice(0)).toEqual(['old ok', 'focus ok down']);
  });

  it('a press stays with whoever took its down, even when handlers come and go during it', () => {
    const log: string[] = [];
    const hub = keyHub((e) => log.push(`focus ${e.key} ${e.type}${e.repeat ? ' again' : ''}`));
    const greedy = (name: string) => (e: KeyEvent) => {
      log.push(`${name} ${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
      return true;
    };
    // OK on a card opens a screen whose handler takes every OK: the release of this press is still the focus system's.
    hub.dispatch(ev('ok'));
    const offPlayer = hub.onKey(greedy('player'));
    expect(hub.dispatch(ev('ok', 'up'))).toBe(false);
    expect(log.splice(0)).toEqual(['focus ok down', 'focus ok up']);
    offPlayer();
    // A held arrow that the focus system took keeps going there.
    hub.dispatch(ev('left'));
    const offLate = hub.onKey(greedy('late'));
    expect(hub.dispatch({ key: 'left', type: 'down', repeat: true })).toBe(false);
    hub.dispatch(ev('left', 'up'));
    expect(log.splice(0)).toEqual(['focus left down', 'focus left down again', 'focus left up']);
    offLate();
    // The other way: a handler that took the down gets the rest of the press, even under a newer handler.
    const offOverlay = hub.onKey(greedy('overlay'));
    hub.dispatch(ev('right'));
    const offNewer = hub.onKey(greedy('newer'));
    expect(hub.dispatch({ key: 'right', type: 'down', repeat: true })).toBe(true);
    expect(hub.dispatch(ev('right', 'up'))).toBe(true);
    expect(log.splice(0)).toEqual(['overlay right down', 'overlay right down again', 'overlay right up']);
    offNewer();
    // A handler that left on its down: its up reaches no one.
    hub.dispatch(ev('back'));
    offOverlay();
    expect(hub.dispatch(ev('back', 'up'))).toBe(true);
    expect(log.splice(0)).toEqual(['overlay back down']);
    // An up whose down was never seen goes to the focus system only.
    hub.onKey(greedy('any'));
    expect(hub.dispatch(ev('info', 'up'))).toBe(false);
    expect(log.splice(0)).toEqual(['focus info up']);
  });

  it('runs layer handlers before the others, whenever either was added, and keeps a held key with its layer owner', () => {
    const log: string[] = [];
    const hub = keyHub((e) => log.push(`focus ${e.key} ${e.type}`));
    const named = (name: string, take: boolean) => (e: KeyEvent) => {
      log.push(`${name} ${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
      return take;
    };
    hub.onKey(named('screen', false));
    hub.onKey(named('sheet', false), { layer: true });
    hub.onKey(named('field', true), { layer: true });
    hub.dispatch(ev('ok'));
    // A screen that registers while the field holds OK: the field keeps the rest of its press.
    const offLate = hub.onKey(named('late', false));
    hub.dispatch({ key: 'ok', type: 'down', repeat: true });
    hub.dispatch(ev('ok', 'up'));
    expect(log.splice(0)).toEqual(['field ok down', 'field ok down again', 'field ok up']);
    hub.onKey(named('newer field', false), { layer: true });
    hub.dispatch(ev('left'));
    expect(log.splice(0)).toEqual(['newer field left down', 'field left down']);
    offLate();
  });

  it('a watcher sees every event, repeats of a press others took included, and takes none', () => {
    const log: string[] = [];
    const hub = keyHub((e) => log.push(`focus ${e.key} ${e.type}${e.repeat ? ' again' : ''}`));
    const off = hub.watchKeys((e) => {
      log.push(`watch ${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
    });
    hub.onKey((e) => e.key === 'ok');
    hub.dispatch(ev('down'));
    hub.dispatch({ key: 'down', type: 'down', repeat: true });
    hub.dispatch(ev('down', 'up'));
    expect(hub.dispatch(ev('ok'))).toBe(true);
    expect(log.splice(0)).toEqual([
      'watch down down',
      'focus down down',
      'watch down down again',
      'focus down down again',
      'watch down up',
      'focus down up',
      'watch ok down',
    ]);
    off();
    hub.dispatch(ev('left'));
    expect(log).toEqual(['focus left down']);
  });

  it("a handler answering 'focus' skips older handlers and gives the press to the focus system", () => {
    const log: string[] = [];
    const hub = keyHub((e) => log.push(`focus ${e.key} ${e.type}${e.repeat ? ' again' : ''}`));
    hub.onKey((e) => {
      log.push(`screen ${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
      return true;
    });
    const offOverlay = hub.onKey((e) => {
      log.push(`overlay ${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
      if (e.key === 'back') return true;
      return e.key === 'chup' ? false : 'focus';
    });
    expect(hub.dispatch(ev('down'))).toBe(false);
    expect(log.splice(0)).toEqual(['overlay down down', 'focus down down']);
    // Its repeats and its release follow the focus system, whatever the handlers answer now.
    expect(hub.dispatch({ key: 'down', type: 'down', repeat: true })).toBe(false);
    expect(hub.dispatch(ev('down', 'up'))).toBe(false);
    expect(log.splice(0)).toEqual(['focus down down again', 'focus down up']);
    // false passes the key on to the older handler, true consumes it, as before.
    expect(hub.dispatch(ev('chup'))).toBe(true);
    expect(log.splice(0)).toEqual(['overlay chup down', 'screen chup down']);
    expect(hub.dispatch(ev('back'))).toBe(true);
    expect(hub.dispatch(ev('back', 'up'))).toBe(true);
    expect(log.splice(0)).toEqual(['overlay back down', 'overlay back up']);
    offOverlay();
    expect(hub.dispatch(ev('down'))).toBe(true);
    expect(log.splice(0)).toEqual(['screen down down']);
  });

  it('a handler added while a key is dispatched does not get that key', () => {
    const log: string[] = [];
    const hub = keyHub(() => undefined);
    hub.onKey(() => {
      log.push('a');
      hub.onKey(() => {
        log.push('late');
      });
    });
    hub.dispatch(ev('ok'));
    expect(log).toEqual(['a']);
  });
});

describe('native remote', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const setup = () => {
    const log: string[] = [];
    const remote = createRemote((e) => {
      log.push(`${e.key} ${e.type}${e.repeat ? ' again' : ''}`);
    });
    return { remote, log };
  };

  it('a press (one event, when released) is one down and one up, every time', () => {
    const { remote, log } = setup();
    for (let i = 0; i < 2; i++) {
      remote.event({ eventType: 'select', eventKeyAction: 1 });
      expect(log.splice(0)).toEqual(['ok down', 'ok up']);
    }
    remote.event({ eventType: 'channelUp', eventKeyAction: -1 });
    expect(log.splice(0)).toEqual(['chup down', 'chup up']);
  });

  it('ignores events that are not keys, without ending a hold', () => {
    const { remote, log } = setup();
    remote.event({ eventType: 'longDown', eventKeyAction: 0 });
    remote.event({ eventType: 'focus', eventKeyAction: undefined });
    remote.event({ eventType: 'blur' });
    expect(log).toEqual(['down down']);
    remote.release();
  });

  it('with key-down events on, a press is still one press', () => {
    const { remote, log } = setup();
    remote.event({ eventType: 'down', eventKeyAction: 0 });
    remote.event({ eventType: 'down', eventKeyAction: 0 });
    remote.event({ eventType: 'down', eventKeyAction: 1 });
    expect(log).toEqual(['down down', 'down up']);
  });

  it('a held arrow repeats until it is released; its last event is not one more press', () => {
    const { remote, log } = setup();
    remote.event({ eventType: 'longDown', eventKeyAction: 0 });
    vi.advanceTimersByTime(REPEAT_MS * 3);
    remote.event({ eventType: 'longDown', eventKeyAction: 1 });
    vi.advanceTimersByTime(REPEAT_MS * 5);
    expect(log).toEqual(['down down', 'down down again', 'down down again', 'down down again', 'down up']);
  });

  it('a held OK is one press and never repeats', () => {
    const { remote, log } = setup();
    remote.event({ eventType: 'longSelect', eventKeyAction: 0 });
    vi.advanceTimersByTime(5000);
    remote.event({ eventType: 'longSelect', eventKeyAction: 1 });
    expect(log).toEqual(['ok down', 'ok up']);
  });

  it('a lost release ends by itself, at release() or with another key; its late end does nothing', () => {
    const { remote, log } = setup();
    remote.event({ eventType: 'longUp', eventKeyAction: 0 });
    vi.advanceTimersByTime(HELD_MAX_MS);
    expect(log[log.length - 1]).toBe('up up');
    log.length = 0;
    vi.advanceTimersByTime(5000);
    remote.event({ eventType: 'longUp', eventKeyAction: 1 });
    expect(log).toEqual([]);
    remote.event({ eventType: 'longUp', eventKeyAction: 0 });
    remote.release();
    log.length = 0;
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
    remote.event({ eventType: 'longUp', eventKeyAction: 0 });
    remote.event({ eventType: 'select', eventKeyAction: 1 });
    expect(log).toEqual(['up down', 'up up', 'ok down', 'ok up']);
    log.length = 0;
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
  });

  it('a hold that its own press ended (the app left the screen) does not repeat', () => {
    let n = 0;
    const remote = createRemote((e) => {
      if (e.type === 'down') {
        n++;
        remote.release();
      }
    });
    remote.event({ eventType: 'longDown', eventKeyAction: 0 });
    vi.advanceTimersByTime(5000);
    expect(n).toBe(1);
  });

  it('Back is a press; through the hub a consumed down hides its up from the focus system', () => {
    const focus: string[] = [];
    const hub = keyHub((e) => focus.push(`${e.key} ${e.type}`));
    hub.onKey((e) => e.key === 'back' && e.type === 'down');
    const remote = createRemote(hub.dispatch);
    remote.press('back');
    remote.event({ eventType: 'select', eventKeyAction: 1 });
    expect(focus).toEqual(['ok down', 'ok up']);
  });
});

describe('lowRam', () => {
  it('counts the 1 and 1.5 GB sticks as slow, 2 GB and unknown as not', () => {
    const gb = 2 ** 30;
    expect(lowRam(0.9 * gb)).toBe(true);
    expect(lowRam(1.4 * gb)).toBe(true);
    expect(lowRam(1.9 * gb)).toBe(false);
    expect(lowRam(null)).toBe(false);
    expect(lowRam(undefined)).toBe(false);
  });
});
