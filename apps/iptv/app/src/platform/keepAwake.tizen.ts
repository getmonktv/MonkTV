// Tizen keep-awake (DESIGN §5.13): Samsung Product API webapis.appcommon.setScreenSaver(SCREEN_SAVER_OFF / _ON).
// Needs $WEBAPIS/webapis/webapis.js on the device; absent → no-op. Device-gate check (§7.5).
import type { KeepAwake } from './keepAwake.web';

interface AppCommon {
  setScreenSaver(state: number, ok?: () => void, err?: (e: unknown) => void): void;
  AppCommonScreenSaverState?: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
}

export function createTizenKeepAwake(g: { webapis?: { appcommon?: AppCommon } } = globalThis as unknown as { webapis?: { appcommon?: AppCommon } }): KeepAwake {
  const set = (off: boolean): void => {
    const ac = g.webapis && g.webapis.appcommon;
    if (!ac) return;
    const s = ac.AppCommonScreenSaverState;
    try { ac.setScreenSaver(off ? (s ? s.SCREEN_SAVER_OFF : 0) : (s ? s.SCREEN_SAVER_ON : 1), undefined, () => undefined); } catch (_e) { /* not on this model */ }
  };
  return { on: () => set(true), off: () => set(false) };
}
