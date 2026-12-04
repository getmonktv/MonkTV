// Android TV: a form typed on a phone (Platform.phoneInput). The server is PhoneInputModule.kt (packages/platform/
// android): bound to the TV's local network address on a free port, at a random one-time path; it serves the page and
// hands the first answer here, then stops. Only TV builds import this file (native/index.ts).
import { requireOptionalNativeModule, type EventSubscription } from 'expo';
import { phonePage, phoneValues, qrPath } from '../phone-page';
import type { PhoneInput } from '../types';

interface Native {
  /** Starts a server for `page` (stopping the one before); its address, or null without a local address or a free
   *  port. Synchronous like stop(), so the two always run in the order called. */
  start(page: string): string | null;
  stop(): void;
  /** `url`: the server that took the answer, so an older code's answer is never taken for this one. */
  addListener(event: 'onAnswer', listener: (e: { url: string; body: string }) => void): EventSubscription;
}
const native = requireOptionalNativeModule<Native>('MonkPhoneInput');

let current: (() => void) | undefined;

export const phoneInput: PhoneInput | undefined = native
  ? {
      open(form, onValues) {
        current?.();
        let open = true;
        let url: string | null = null;
        const sub = native.addListener('onAnswer', (e) => {
          if (!open || e.url !== url) return;
          close();
          onValues(phoneValues(form, e.body) ?? {});
        });
        const close = (): void => {
          if (!open) return;
          open = false;
          sub.remove();
          native.stop();
          if (current === close) current = undefined;
        };
        current = close;
        try {
          url = native.start(phonePage(form));
        } catch (_e) {
          /* no server: the form is typed on the TV */
        }
        if (!url) {
          close();
          return Promise.resolve(undefined);
        }
        return Promise.resolve({ url, qr: qrPath(url), close });
      },
    }
  : undefined;
