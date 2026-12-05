// One-time hints at the bottom of the screen (docs/design.md, "Told once").
import { useEffect } from 'react';
import { useStrings } from '../i18n';
import { useHint } from '../state';
import { tip } from '../ui/Toast';
import { shellStrings } from './strings';

/** How long a hint stays. */
const HINT_MS = 7000;

/** A one-time hint, the first time `when` holds on this profile (a held press the user could not guess): shown once,
 *  then never again. */
export function useHintToast(id: string, text: string, when: boolean): void {
  const [due, seen] = useHint(id);
  const label = useStrings(shellStrings).tip;
  useEffect(() => {
    if (!due || !when) return;
    tip(label, text, HINT_MS);
    seen();
  }, [due, when]);
}
