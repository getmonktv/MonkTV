// "Type on your phone" for a TV form (Platform.phoneInput: Android TV and VIDAA; nothing is drawn elsewhere). The button
// opens a dialog with a QR code; the page's server runs only while the dialog is open, and the dialog closes when the
// phone has sent the fields (they fill the form, the user still confirms on the TV), after 10 minutes, when the app is
// hidden, or on Back.
import { useEffect, useState, type ReactElement } from 'react';
import { useLatest } from '../nav/keys';
import { View } from 'react-native';
import type { PhoneForm, PhoneSession } from '@monktv/platform/types';
import { platform } from '../platform';
import { useStrings, type Dict } from '../i18n';
import { shellStrings } from '../shell/strings';
import { Button } from './Button';
import { Chip } from './Chip';
import { QrCode } from './QrCode';
import { SealNumber } from './SealNumber';
import { Dialog } from './Sheet';
import { Text } from './Text';
import { toast } from './Toast';
import { useUi } from './theme';

const OPEN_FOR = 10 * 60_000;

const strings: Dict<{
  button: string;
  title: string;
  steps: [string, string, string];
  network: string;
  starting: string;
  failed: string;
  received: string;
  nothing: string;
  expired: string;
  page: PhoneForm['texts'];
}> = {
  en: {
    button: 'Type on your phone',
    title: 'Type on your phone',
    steps: ['Scan the code with your phone’s camera.', 'Fill in the page.', 'Tap Send: the fields fill in here.'],
    network:
      'Your phone must be on the same network as this TV: on a guest network or a VPN it cannot reach it. The page’s address must match this one:',
    starting: 'Starting…',
    failed: 'This TV is not on a local network. Connect it to Wi-Fi or Ethernet, or type here.',
    received: 'Filled in from your phone',
    nothing: 'Nothing was typed on the phone',
    expired: 'The phone code expired',
    page: {
      hint: 'Type here, then tap Send: the fields fill in on the TV.',
      send: 'Send to the TV',
      sent: 'Sent. Check the TV.',
      failed: 'Not sent: the code on the TV is closed. Open it again.',
    },
  },
  it: {
    button: 'Scrivi dal telefono',
    title: 'Scrivi dal telefono',
    steps: [
      'Inquadra il codice con la fotocamera del telefono.',
      'Compila la pagina.',
      'Tocca Invia: i campi si riempiono qui.',
    ],
    network:
      'Il telefono deve essere sulla stessa rete di questa TV: su una rete ospiti o con una VPN non la raggiunge. L’indirizzo della pagina deve essere questo:',
    starting: 'Avvio…',
    failed: 'Questa TV non è su una rete locale. Collegala al Wi-Fi o via cavo, oppure scrivi qui.',
    received: 'Compilato dal telefono',
    nothing: 'Dal telefono non è arrivato niente',
    expired: 'Il codice per il telefono è scaduto',
    page: {
      hint: 'Scrivi qui, poi tocca Invia: i campi si riempiono sulla TV.',
      send: 'Invia alla TV',
      sent: 'Inviato. Guarda la TV.',
      failed: 'Non inviato: il codice sulla TV è chiuso. Riaprilo.',
    },
  },
};

export interface PhoneInputProps {
  /** The page's title on the phone (the form's). */
  title: string;
  fields: PhoneForm['fields'];
  /** The fields the phone filled, by id (an empty one is left out). */
  onValues(values: Readonly<Record<string, string>>): void;
  focusKey: string;
}

/** The button and its dialog; nothing where the device has no phone input. */
export function PhoneInput(p: PhoneInputProps): ReactElement | null {
  const t = useStrings(strings);
  const [open, setOpen] = useState(false);
  if (!platform.phoneInput) return null;
  return (
    <>
      <Button icon="phone" label={t.button} focusKey={p.focusKey} testID="phone-input" onPress={() => setOpen(true)} />
      {open ? <PhoneDialog {...p} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PhoneDialog(p: PhoneInputProps & { onClose(): void }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const shell = useStrings(shellStrings);
  /** null while it starts, undefined when it could not. */
  const [session, setSession] = useState<PhoneSession | undefined | null>(null);
  const latest = useLatest({ p, t });
  // One server while the dialog is open: the form as it was when it opened.
  useEffect(() => {
    let live = true;
    let s: PhoneSession | undefined;
    const done = (message: string): void => {
      toast(message);
      latest.current.p.onClose();
    };
    const form: PhoneForm = { title: p.title, fields: p.fields, texts: t.page };
    void platform
      .phoneInput!.open(form, (values) => {
        if (!live) return;
        // The code took its one answer either way; one that filled nothing changes nothing here.
        if (Object.keys(values).length === 0) return done(latest.current.t.nothing);
        latest.current.p.onValues(values);
        done(latest.current.t.received);
      })
      .then(
        (x) => {
          if (!live) return x?.close();
          s = x;
          setSession(x);
        },
        () => live && setSession(undefined),
      );
    const timer = setTimeout(() => done(latest.current.t.expired), OPEN_FOR);
    const off = platform.onVisibility((v) => {
      if (!v) latest.current.p.onClose();
    });
    return () => {
      live = false;
      s?.close();
      clearTimeout(timer);
      off();
    };
  }, []);
  const side = u.px(360);
  const gap = u.px(40);
  return (
    <Dialog title={t.title} focusKey="phone-dialog" onClose={p.onClose} testID="phone-dialog">
      {session ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: gap }}>
          <View style={{ marginRight: gap }}>
            <QrCode text={session.url} side={side} testID="phone-qr" />
          </View>
          <View style={{ flex: 1 }}>
            {t.steps.map((step, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.px(16) }}>
                <SealNumber n={i + 1} size={u.px(44)} sealed={false} />
                <Text variant="body" style={{ flex: 1, marginLeft: u.px(16) }}>
                  {step}
                </Text>
              </View>
            ))}
            <Text variant="caption" tone="ash" style={{ marginTop: u.px(8), marginBottom: u.px(12) }}>
              {t.network}
            </Text>
            <View style={{ flexDirection: 'row' }}>
              {/* The address without its one-time path: the code is the way in. */}
              <Chip label={session.url.replace(/^http:\/\/([^/]+)\/.*$/, '$1')} tone="outline" testID="phone-url" />
            </View>
          </View>
        </View>
      ) : (
        <Text
          variant="body"
          tone={session === null ? 'ash' : 'bone'}
          style={{ marginBottom: gap }}
          testID="phone-status"
        >
          {session === null ? t.starting : t.failed}
        </Text>
      )}
      <View style={{ flexDirection: 'row' }}>
        <Button label={shell.close} focusKey="phone-close" testID="phone-close" onPress={p.onClose} />
      </View>
    </Dialog>
  );
}
