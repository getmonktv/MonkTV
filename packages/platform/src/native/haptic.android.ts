// Android phones and tablets (index.ts loads this file only in touch builds): the view's own haptic feedback
// (View.performHapticFeedback), as Android's widgets do. It needs no VIBRATE permission (app.config.ts blocks it) and
// follows the system's touch feedback setting. expo-haptics' other calls use the Vibrator: never called here.
import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics';
import type { Haptic } from '../types';

export function haptic(kind: Haptic): void {
  performAndroidHapticsAsync(kind === 'impact' ? AndroidHaptics.Long_Press : AndroidHaptics.Clock_Tick).catch(
    () => undefined,
  );
}
