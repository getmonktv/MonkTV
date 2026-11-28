// DOM helpers of the web/TV targets (DESIGN §5.8, §6): perf marks, the global keydown subscription, the React root
// element, the device locale and the debug handle. Shared code reaches the DOM only through this seam.
/** performance.mark where it exists (perf harness reads the marks, §6). */
export function perfMark(name: string): void {
  try { if (typeof performance !== 'undefined' && performance.mark) performance.mark(name); } catch (_e) { /* ignore */ }
}

/** Global keydown subscription (the shell maps Back and CH± here; norigin listens on its own). */
export function onKeyDown(cb: (e: { keyCode: number; key: string; preventDefault(): void }) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const h = (e: KeyboardEvent): void => cb(e);
  window.addEventListener('keydown', h);
  return () => window.removeEventListener('keydown', h);
}

/** Exposes a debug/test handle (`window.__tuo`); tests drive onboarding through it while screens are placeholders. */
export function exposeDebug(name: string, v: unknown): void {
  try { (globalThis as Record<string, unknown>)[name] = v; } catch (_e) { /* ignore */ }
}

export function deviceLocale(): string {
  try { return typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en'; } catch (_e) { return 'en'; }
}

/** The #root element the app renders into. */
export function rootTag(): unknown {
  return typeof document !== 'undefined' ? document.getElementById('root') : undefined;
}
