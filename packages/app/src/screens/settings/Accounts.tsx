// Settings › Accounts: Trakt and SIMKL, each optional. Connecting shows a code, the page to enter it on and a QR code
// of that page (a TV has no browser), and waits for the user to enter it on a phone or a computer; a phone also opens
// the page itself. A connected account syncs now, or disconnects. Only shown when the build has the services' keys.
import { useState, type ReactElement } from 'react';
import { Linking, View } from 'react-native';
import { platform } from '../../platform';
import { formatDay, formatTime, useLang, useStrings } from '../../i18n';
import { getAccounts, useAccounts, type DeviceCode, type TrackerId } from '../../state';
import { Button, Dialog, Line, QrCode, Text, useUi } from '../../ui';
import { Actions } from './controls';

const strings = {
  en: {
    intro:
      'Keep your watchlist, what you watched and where you stopped in step with your account. Only catalogue ids and progress are sent: never your sources.',
    notConnected: 'Not connected',
    signInAgain: 'Sign in again',
    syncFailed: 'Last sync failed',
    syncing: 'Syncing…',
    syncedAt: 'Synced {time}',
    connect: 'Connect {name}',
    wait: 'Getting a code…',
    open: 'On your phone or computer, go to',
    enter: 'and enter this code',
    scan: 'Or scan the code with your phone.',
    waiting: 'Waiting for you to confirm…',
    expired: 'The code expired.',
    denied: 'The access was refused.',
    failed: 'The service did not answer. Check the connection.',
    newCode: 'Get a new code',
    openPage: 'Open the page',
    cancel: 'Cancel',
    syncNow: 'Sync now',
    disconnect: 'Disconnect',
    connectedAs: 'Connected as {user}',
    close: 'Close',
  },
  it: {
    intro:
      'Tieni allineati con il tuo account la lista Da guardare, cosa hai visto e dove ti sei fermato. Si inviano solo gli id del catalogo e i progressi: mai le tue fonti.',
    notConnected: 'Non collegato',
    signInAgain: 'Accedi di nuovo',
    syncFailed: 'Ultima sincronizzazione non riuscita',
    syncing: 'Sincronizzazione…',
    syncedAt: 'Sincronizzato {time}',
    connect: 'Collega {name}',
    wait: 'Richiesta del codice…',
    open: 'Dal telefono o dal computer, vai su',
    enter: 'e inserisci questo codice',
    scan: 'Oppure inquadra il codice con il telefono.',
    waiting: 'In attesa della conferma…',
    expired: 'Il codice è scaduto.',
    denied: "L'accesso è stato rifiutato.",
    failed: 'Il servizio non risponde. Controlla la connessione.',
    newCode: 'Nuovo codice',
    openPage: 'Apri la pagina',
    cancel: 'Annulla',
    syncNow: 'Sincronizza ora',
    disconnect: 'Scollega',
    connectedAs: 'Collegato come {user}',
    close: 'Chiudi',
  },
};
type T = (typeof strings)['en'];

export function AccountsBody(): ReactElement {
  const t = useStrings(strings);
  const lang = useLang();
  const available = useAccounts((s) => s.available);
  const accounts = useAccounts((s) => s.accounts);
  const syncing = useAccounts((s) => s.syncing);
  const login = useAccounts((s) => s.login);
  const [manage, setManage] = useState<TrackerId | undefined>();
  const a = getAccounts();
  // In the app's language, as the rest of the app (the device's locale may be another).
  const time = (at: number): string => `${formatDay(at / 1000, lang, 'short')} ${formatTime(at / 1000, lang)}`;
  return (
    <View testID="settings-accounts">
      <Text variant="body" tone="ash" style={{ marginBottom: 12 }}>
        {t.intro}
      </Text>
      {available.map((id) => {
        const acc = accounts[id];
        const value = !acc
          ? t.notConnected
          : acc.problem === 'expired'
            ? t.signInAgain
            : syncing
              ? t.syncing
              : acc.user || a.name(id);
        const note = acc?.problem === 'failed' ? t.syncFailed : acc?.syncedAt ? t.syncedAt : undefined;
        return (
          <Line
            key={id}
            label={a.name(id)}
            value={value}
            valueTone={acc?.problem ? 'ember' : 'ash'}
            {...(note ? { note: note.replace('{time}', time(acc!.syncedAt ?? 0)) } : {})}
            chevron
            focusKey={`settings-account-${id}`}
            testID={`settings-account-${id}`}
            onPress={() => (acc && acc.problem !== 'expired' ? setManage(id) : a.connect(id))}
          />
        );
      })}
      {login ? <LoginDialog t={t} name={a.name(login.id)} /> : null}
      {manage && accounts[manage] ? (
        <Dialog
          title={a.name(manage)}
          focusKey="account-dialog"
          onClose={() => setManage(undefined)}
          testID="account-dialog"
        >
          <Text variant="body" tone="ash" style={{ marginBottom: 16 }}>
            {t.connectedAs.replace('{user}', accounts[manage]!.user || a.name(manage))}
          </Text>
          <Actions>
            <Button
              primary
              label={t.syncNow}
              disabled={syncing}
              focusKey="account-sync"
              testID="account-sync"
              onPress={() => {
                setManage(undefined);
                void a.sync();
              }}
            />
            <Button
              danger
              label={t.disconnect}
              focusKey="account-disconnect"
              testID="account-disconnect"
              onPress={() => {
                setManage(undefined);
                void a.disconnect(manage);
              }}
            />
            <Button
              label={t.close}
              focusKey="account-close"
              testID="account-close"
              onPress={() => setManage(undefined)}
            />
          </Actions>
        </Dialog>
      ) : null}
    </View>
  );
}

function LoginDialog({ t, name }: { t: T; name: string }): ReactElement {
  const u = useUi();
  const login = useAccounts((s) => s.login)!;
  const a = getAccounts();
  const code = login.code;
  const close = (): void => a.cancelLogin();
  const error = login.error ? t[login.error] : undefined;
  return (
    <Dialog title={t.connect.replace('{name}', name)} focusKey="account-login" onClose={close} testID="account-login">
      {!code && !error ? (
        <Text variant="body" tone="ash">
          {t.wait}
        </Text>
      ) : null}
      {code && !error ? <Code t={t} code={code} /> : null}
      {error ? (
        <Text variant="body" tone="ember" testID="account-login-error">
          {error}
        </Text>
      ) : null}
      <Actions top stack={u.stacked}>
        {error ? (
          <Button
            primary
            label={t.newCode}
            focusKey="account-retry"
            testID="account-retry"
            onPress={() => a.connect(login.id)}
          />
        ) : null}
        {code && !error && !platform.isTV ? (
          <Button
            primary
            label={t.openPage}
            focusKey="account-open"
            testID="account-open"
            onPress={() => void Linking.openURL(code.qr).catch(() => undefined)}
          />
        ) : null}
        <Button label={t.cancel} focusKey="account-cancel" testID="account-cancel" onPress={close} />
      </Actions>
    </Dialog>
  );
}

/** The page and the code, beside the QR code of the page (under it on a phone). */
function Code({ t, code }: { t: T; code: DeviceCode }): ReactElement {
  const u = useUi();
  const size = u.stacked ? 160 : u.px(240);
  return (
    <View style={{ flexDirection: u.stacked ? 'column' : 'row', alignItems: u.stacked ? 'flex-start' : 'center' }}>
      <View style={{ flex: u.stacked ? undefined : 1, marginRight: u.stacked ? 0 : u.px(40) }}>
        <Text variant="body" tone="ash">
          {t.open}
        </Text>
        <Text variant="heading" testID="account-url" style={{ marginBottom: u.stacked ? 8 : u.px(12) }}>
          {code.url.replace(/^https?:\/\//, '')}
        </Text>
        <Text variant="body" tone="ash">
          {t.enter}
        </Text>
        <Text
          variant="display"
          testID="account-code"
          selectable
          style={{ letterSpacing: u.stacked ? 4 : u.px(8), marginBottom: u.stacked ? 8 : u.px(12) }}
        >
          {code.userCode}
        </Text>
        <Text variant="caption" tone="ash">
          {t.waiting}
        </Text>
      </View>
      <View style={{ marginTop: u.stacked ? 16 : 0, alignItems: 'center' }}>
        <QrCode text={code.qr} side={size} label={code.qr} testID="account-qr" />
        <Text variant="caption" tone="ash" style={{ marginTop: 8, maxWidth: size }}>
          {t.scan}
        </Text>
      </View>
    </View>
  );
}
