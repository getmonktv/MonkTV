// The one remote of the app: react-native-tvos events and Android's Back, fed to the bus (remote.ts).
import { AppState, BackHandler, Keyboard, TVEventHandler, type TVEvent } from 'react-native';
import { createRemoteBus } from './remote';

export const remote = createRemoteBus();
let started = false;
/** Once per app. Back is always the app's (the shell's ladder leaves the app); the system closes the keyboard itself. */
export function startRemote(): void {
  if (started) return;
  started = true;
  // The on-screen keyboard has the remote while it is open.
  TVEventHandler.addListener((e: TVEvent) => { if (Keyboard.isVisible()) remote.release(); else remote.event(e); });
  BackHandler.addEventListener('hardwareBackPress', () => { remote.press('back'); return true; });
  // Android closes the keyboard with Back but leaves the text field its focus: an arrow would then move that focus to
  // another field, beside norigin's. dismiss() takes it away; KeyCatcher.native.tsx takes it back.
  Keyboard.addListener('keyboardDidHide', () => Keyboard.dismiss());
  AppState.addEventListener('change', (s) => { if (s !== 'active') remote.release(); });
}
