// Native lifecycle: AppState. 'background' is hidden; 'inactive' (a system dialog over the app) is not. A stream never
// stays open in the background: the controller stops it on `hidden`.
import { AppState } from 'react-native';
import type { LifecycleHandlers } from './types';

export function watchLifecycle(h: LifecycleHandlers): () => void {
  let hidden = AppState.currentState === 'background';
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'background' && !hidden) { hidden = true; h.hidden(); }
    if (s === 'active' && hidden) { hidden = false; h.shown(); }
  });
  return () => sub.remove();
}
