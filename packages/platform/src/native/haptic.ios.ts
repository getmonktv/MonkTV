// iPhone and iPad (not Apple TV: index.ts loads this file only in touch builds): the system's feedback generators, as
// UIKit's own controls use them. iOS skips them when the user turned System Haptics off.
import { impactAsync, ImpactFeedbackStyle, selectionAsync } from 'expo-haptics';
import type { Haptic } from '../types';

export function haptic(kind: Haptic): void {
  // 'impact': UIContextMenuInteraction's tap as its menu opens; 'select': UISwitch's and UIPickerView's tick.
  (kind === 'impact' ? impactAsync(ImpactFeedbackStyle.Medium) : selectionAsync()).catch(() => undefined);
}
