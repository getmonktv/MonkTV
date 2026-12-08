// One-time hints at the bottom of the screen (docs/design.md, "Told once").
import { useEffect } from 'react';
import { useStrings } from '../i18n';
import { useHint } from '../state';
import { wantTip } from '../ui/Toast';
import { shellStrings } from './strings';

/** A one-time hint (a held press the user could not guess), the first time `when` holds on this profile: a tip that
 *  stays until the user closes it, then never again. Asked for while `when` holds and the screen is there: a screen
 *  left before the tip was closed takes it away, and it shows the next time. */
export function useHintToast(id: string, text: string, when: boolean): void {
  const [due, seen] = useHint(id);
  const t = useStrings(shellStrings);
  useEffect(() => {
    if (!due || !when) return undefined;
    return wantTip({ id, text, label: t.tip, close: t.close, seen });
  }, [due, when, text, t, seen]);
}
