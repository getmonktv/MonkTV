import { registerRootComponent } from 'expo';
import { createRoot } from '@tuo-app/iptv/src/main';
import { logLag } from './lag';

registerRootComponent(createRoot());

if (process.env.EXPO_PUBLIC_TUO_LAG === '1') {
  const app = (globalThis as { __tuo?: { playback: { state(): { status: string; currentTime: number } }; data: { sync: { status(): { phase: string; progress?: { kind: string; rows: number } } } } } }).__tuo;
  logLag(() => { const s = app?.data.sync.status(); return s ? `${s.phase}${s.progress ? `/${s.progress.kind}:${s.progress.rows}` : ''}` : '?'; });
  // What the app believes about playback, to compare with the picture on screen.
  setInterval(() => { const p = app?.playback.state(); if (p && p.status !== 'idle') console.log(`PLAYBACK ${p.status} t=${p.currentTime.toFixed(1)}`); }, 5000);
}
