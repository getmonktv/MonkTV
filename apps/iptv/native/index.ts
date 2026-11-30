import { registerRootComponent } from 'expo';
import { createRoot } from '@tuo-app/iptv/src/main';
import { logLag } from './lag';

registerRootComponent(createRoot());

if (process.env.EXPO_PUBLIC_TUO_LAG === '1') {
  const app = (globalThis as { __tuo?: { data: { sync: { status(): { phase: string; progress?: { kind: string; rows: number } } } } } }).__tuo;
  logLag(() => { const s = app?.data.sync.status(); return s ? `${s.phase}${s.progress ? `/${s.progress.kind}:${s.progress.rows}` : ''}` : '?'; });
}
