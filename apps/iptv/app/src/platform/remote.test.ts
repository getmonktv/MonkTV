import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRemoteBus, HELD_MAX_MS, REPEAT_MS } from './remote';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const setup = (used: (key: string) => boolean = () => false) => {
  const log: string[] = [];
  const bus = createRemoteBus();
  bus.onRest({ down: (e) => { log.push(`norigin ${e.key}${e.repeat ? ' again' : ''}`); }, up: (k) => { log.push(`norigin up ${k}`); } });
  bus.onRest({ down: (e) => { log.push(`shell ${e.key}`); } });
  const off = bus.onScreen({ down: (e) => { log.push(`screen ${e.key}`); return used(e.key); }, up: (k) => { log.push(`screen up ${k}`); } });
  return { bus, log, off };
};

it('a press (one event, when released) is one down and one up, every time', () => {
  const { bus, log } = setup();
  for (let i = 0; i < 2; i++) {
    bus.event({ eventType: 'select', eventKeyAction: 1 });
    expect(log.splice(0)).toEqual(['screen select', 'norigin select', 'shell select', 'screen up select', 'norigin up select']);
  }
  bus.event({ eventType: 'channelUp', eventKeyAction: -1 });
  expect(log.filter((l) => l === 'shell channelUp')).toHaveLength(1);
});

it('a key the screen used goes no further; its release reaches everyone', () => {
  const { bus, log, off } = setup((k) => k === 'select');
  bus.event({ eventType: 'select', eventKeyAction: 1 });
  expect(log.splice(0)).toEqual(['screen select', 'screen up select', 'norigin up select']);
  bus.press('back');
  expect(log.splice(0)).toEqual(['screen back', 'norigin back', 'shell back', 'screen up back', 'norigin up back']);
  off();
  bus.event({ eventType: 'select', eventKeyAction: 1 });
  expect(log.splice(0)).toEqual(['norigin select', 'shell select', 'norigin up select']);
});

it('every screen gets the key, as listeners of one document do; what a listener mounts does not', () => {
  const bus = createRemoteBus();
  const log: string[] = [];
  bus.onRest({ down: () => { log.push('rest'); } });
  bus.onScreen({ down: () => { log.push('a'); bus.onScreen({ down: () => { log.push('late'); } }); return true; } });
  bus.onScreen({ down: () => { log.push('b'); return false; } });
  bus.press('select');
  expect(log).toEqual(['a', 'b']);
});

it('with key-down events on, a press is still one press', () => {
  const { bus, log } = setup();
  bus.event({ eventType: 'down', eventKeyAction: 0 });
  bus.event({ eventType: 'down', eventKeyAction: 0 });
  bus.event({ eventType: 'down', eventKeyAction: 1 });
  expect(log.filter((l) => l.startsWith('norigin'))).toEqual(['norigin down', 'norigin up down']);
});

it('a held arrow repeats until it is released; its last event is not one more press', () => {
  const { bus, log } = setup();
  bus.event({ eventType: 'longDown', eventKeyAction: 0 });
  vi.advanceTimersByTime(REPEAT_MS * 3);
  bus.event({ eventType: 'longDown', eventKeyAction: 1 });
  vi.advanceTimersByTime(REPEAT_MS * 5);
  expect(log.filter((l) => l.startsWith('norigin'))).toEqual(['norigin down', 'norigin down again', 'norigin down again', 'norigin down again', 'norigin up down']);
});

it('a held OK is one press and never repeats', () => {
  const { bus, log } = setup();
  bus.event({ eventType: 'longSelect', eventKeyAction: 0 });
  vi.advanceTimersByTime(5000);
  bus.event({ eventType: 'longSelect', eventKeyAction: 1 });
  expect(log.filter((l) => l.startsWith('norigin'))).toEqual(['norigin select', 'norigin up select']);
});

it('a lost release ends by itself, at release() or with another key; its late end does nothing', () => {
  const { bus, log } = setup();
  bus.event({ eventType: 'longUp', eventKeyAction: 0 });
  vi.advanceTimersByTime(HELD_MAX_MS);
  expect(log[log.length - 1]).toBe('norigin up up');
  log.length = 0;
  vi.advanceTimersByTime(5000);
  bus.event({ eventType: 'longUp', eventKeyAction: 1 });
  expect(log).toEqual([]);
  bus.event({ eventType: 'longUp', eventKeyAction: 0 });
  bus.release();
  log.length = 0;
  vi.advanceTimersByTime(5000);
  expect(log).toEqual([]);
  bus.event({ eventType: 'longUp', eventKeyAction: 0 });
  bus.event({ eventType: 'select', eventKeyAction: 1 });
  expect(log.filter((l) => l.startsWith('norigin'))).toEqual(['norigin up', 'norigin up up', 'norigin select', 'norigin up select']);
  log.length = 0;
  vi.advanceTimersByTime(5000);
  expect(log).toEqual([]);
});

it('a hold that its own press ended (the app left the screen) does not repeat', () => {
  const bus = createRemoteBus();
  let n = 0;
  bus.onRest({ down: () => { n++; bus.release(); } });
  bus.event({ eventType: 'longDown', eventKeyAction: 0 });
  vi.advanceTimersByTime(5000);
  expect(n).toBe(1);
});
