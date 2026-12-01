// Test only (ENTRY_FILE=entry.app-test.tsx): the real app, driven by device-tests/app-driver.mjs through its own data client and
// playback controller. The simulator has no way to tap. No sound: the app is muted (EXPO_PUBLIC_MONKTV_MUTED=1).
import './index';
import type { DataClient, PlaybackController, ScreenId, SourceId } from '../app/src/contracts';

const BASE = 'http://localhost:8097';
type Hook = { data: DataClient; playback: PlaybackController & { setZapList(source: SourceId, order: ArrayLike<number>): void } };
interface Cmd { op: 'add' | 'play' | 'film' | 'zap' | 'stop' | 'seek' | 'pause' | 'sections' | 'open' | 'push' | 'back' | 'stack'; screen?: ScreenId; params?: Record<string, string | number>; text?: string; i?: number; by?: number }
const say = (type: string, data?: unknown) => { void fetch(`${BASE}/ev`, { method: 'POST', body: JSON.stringify({ type, data }) }).catch(() => undefined); };

async function run(h: Hook, c: Cmd): Promise<unknown> {
  const source = h.data.activeSource();
  if (c.op === 'add') return (await h.data.addSource({ text: c.text! })).status;
  if (c.op === 'sections') return (['live', 'movie', 'series'] as const).map((k) => (source && h.data.section(source, k)?.count) ?? -1);
  const nav = (globalThis as { __monktvNav?: { reset(s: ScreenId): void; push(s: ScreenId, p?: object): void; back(): boolean; getState(): { stack: { screen: string }[] } } }).__monktvNav!;
  if (c.op === 'open') { nav.reset(c.screen!); return true; }
  if (c.op === 'push') { nav.push(c.screen!, c.params); return true; }
  if (c.op === 'back') return nav.back();
  if (c.op === 'stack') return nav.getState().stack.map((x) => x.screen).join(' > ');
  if (c.op === 'zap') return h.playback.zap(1);
  if (c.op === 'seek') { h.playback.seekBy(c.by!); return true; }
  if (c.op === 'pause') { h.playback.togglePause(); return true; }
  if (c.op === 'stop') { await h.playback.stop(); return true; }
  const kind = c.op === 'film' ? 'movie' : 'live';
  const row = await h.data.row(source!, kind, c.i!);
  h.playback.layout('full');
  return h.playback.play({ ref: row.ref, row, idx: c.i! });
}

async function loop() {
  const hook = () => (globalThis as { __monktv?: Hook }).__monktv;
  while (!hook()) await new Promise((r) => setTimeout(r, 300));
  const h = hook()!;
  let last = '';
  h.playback.on((s) => {
    const now = JSON.stringify({ status: s.status, rid: s.ref?.rid, live: s.live, error: s.error && { code: s.error.code, status: s.error.params?.httpStatus, reason: s.error.params?.reason } });
    if (now !== last) { last = now; say('state', JSON.parse(now)); }
  });
  setInterval(() => { const s = h.playback.state(); if (s.status === 'playing') say('time', Math.round(s.currentTime * 1000)); }, 500);
  say('ready');
  for (;;) {
    try {
      const c = await (await fetch(`${BASE}/next`)).json() as Cmd | null;
      if (c) say(`done:${c.op}`, await run(h, c));
    } catch (e) { say('loop-error', String(e).slice(0, 200)); await new Promise((r) => setTimeout(r, 1000)); }
  }
}
void loop();
