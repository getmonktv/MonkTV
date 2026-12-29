// One-time hints at the bottom of the screen (docs/design.md, "Told once").
import { useContext, useEffect } from 'react';
import { useStrings } from '../i18n';
import { TopContext } from '../nav';
import { update, useHint, useKids, useUpdate } from '../state';
import { wantTip } from '../ui/Toast';
import { shellStrings } from './strings';

/** A one-time hint (a held press the user could not guess), the first time `when` holds on this profile: a tip that
 *  goes when the user closes it or after TIP_S seconds on screen, then never again. Asked for while `when` holds and its page is the one on top (a
 *  page kept below for an edge swipe, or fading out, never asks): a page left before the tip was closed takes it away,
 *  and it shows the next time. */
export function useHintToast(id: string, text: string, when: boolean): void {
  const [due, seen] = useHint(id);
  useTip(id, text, due && when, seen);
}

/** A new version of MonkTV, said once on this device while Home is there; Settings › About then keeps it. Not to a kids
 *  profile. */
export function useUpdateTip(): void {
  const { version = '', told } = useUpdate((s) => s);
  const kids = useKids();
  const t = useStrings(shellStrings);
  useTip('update', t.update.replace('{v}', version), !!version && !told && !kids, update.told);
}

function useTip(id: string, text: string, when: boolean, seen: () => void): void {
  const onTop = useContext(TopContext);
  const t = useStrings(shellStrings);
  useEffect(() => {
    if (!when || !onTop) return undefined;
    return wantTip({ id, text, label: t.tip, close: t.close, seen });
  }, [id, when, onTop, text, t, seen]);
}
