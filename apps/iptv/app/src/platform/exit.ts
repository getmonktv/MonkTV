// Leaving the app after Back on the exit prompt (DESIGN §5.3 Back ladder; Samsung and LG require Back at the root to
// leave the app). Tizen: `tizen.application.getCurrentApplication().exit()` (Tizen Web Application API). webOS web
// apps: `window.close()` closes the app. Web: a browser tab cannot be closed by the page it did not open, so nothing
// happens (the prompt goes away).
import type { BuildTarget } from '../contracts';

interface TizenApp { application?: { getCurrentApplication(): { exit(): void } } }

export function exitApp(target: Pick<BuildTarget, 'id'>, g: { tizen?: TizenApp; close?: () => void } = globalThis as never): boolean {
  try {
    if (target.id === 'tizen') {
      const app = g.tizen && g.tizen.application;
      if (app) { app.getCurrentApplication().exit(); return true; }
      return false;
    }
    if (target.id === 'webos' && typeof g.close === 'function') { g.close(); return true; }
  } catch (_e) { /* not on this device */ }
  return false;
}
