// Lifecycle seam (DESIGN §5.12): visibilitychange + pagehide on web/Tizen/webOS, plus the webOS relaunch event
// (`webOSRelaunch` on document). hidden → save progress, stop, release the lease, pause sync; shown → resume.
export interface LifecycleHandlers { hidden(): void; shown(): void; relaunch?(params: unknown): void }

interface EvTarget { addEventListener(t: string, cb: (e: unknown) => void): void; removeEventListener(t: string, cb: (e: unknown) => void): void }
interface DocLike extends EvTarget { readonly visibilityState?: string; readonly hidden?: boolean }

export function watchLifecycle(h: LifecycleHandlers,
  doc: DocLike | undefined = typeof document !== 'undefined' ? document : undefined,
  win: EvTarget | undefined = typeof window !== 'undefined' ? window : undefined): () => void {
  if (!doc) return () => undefined;
  const hiddenNow = (): boolean => doc.visibilityState === 'hidden' || doc.hidden === true;
  let isHidden = hiddenNow();
  const onVis = (): void => {
    const now = hiddenNow();
    if (now === isHidden) return;
    isHidden = now;
    if (now) h.hidden(); else h.shown();
  };
  const onHide = (): void => { if (!isHidden) { isHidden = true; h.hidden(); } };
  const onShow = (): void => { if (isHidden && !hiddenNow()) { isHidden = false; h.shown(); } };
  const onRelaunch = (e: unknown): void => { if (h.relaunch) h.relaunch((e as { detail?: unknown }).detail); onShow(); };
  doc.addEventListener('visibilitychange', onVis);
  doc.addEventListener('webOSRelaunch', onRelaunch);
  if (win) { win.addEventListener('pagehide', onHide); win.addEventListener('pageshow', onShow); }
  return () => {
    doc.removeEventListener('visibilitychange', onVis);
    doc.removeEventListener('webOSRelaunch', onRelaunch);
    if (win) { win.removeEventListener('pagehide', onHide); win.removeEventListener('pageshow', onShow); }
  };
}
