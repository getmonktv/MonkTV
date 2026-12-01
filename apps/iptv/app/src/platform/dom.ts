// DOM helpers of the web/TV targets (DESIGN §5.8, §6): perf marks, the global keydown subscription, the React root
// element, the device locale, the debug handle and classic scripts. Shared code reaches the DOM only through this seam.
// No imports: data-worker.js carries loadClassicScript.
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

/** Exposes a debug/test handle (`window.__monktv`); the e2e tests read worker, sync and EPG-addon state through it. */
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

/** Opens a web page in a new tab that knows nothing of this one. Only from a press. */
export function openExternal(url: string): void {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
}

/** Loads a classic script once (the fallback path for data-worker.js and epg-addon.js). */
export function loadClassicScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') { reject(new Error('no document')); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.appendChild(s);
  });
}
