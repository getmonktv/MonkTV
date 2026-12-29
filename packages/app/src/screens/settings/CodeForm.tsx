// Plex: signing in on its own page with a code. On a TV the QR code that opens that page with the code already in;
// elsewhere a button that does; under both the code itself, to type on any device. The page asks Plex by itself until the
// user has signed in, then adds the account's server, or lets them choose when there are several. `id`: the source to sign
// in again (the same server is taken by itself).
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Linking, View } from 'react-native';
import { codeSignIn, type CodeSignIn, type SourceInput } from '@monktv/sources';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { platform } from '../../platform';
import { sources, useSources } from '../../state';
import { reasonOf } from '../../state/sources';
import { useInitialFocus } from '../../shell/screen';
import { Button, Group, Line, QrCode, SyncRing, Text, toast, useUi } from '../../ui';
import { FormPage } from './controls';
import { leaveAdded, leaveForm } from './Form';
import type { AddErrorKey } from './model';
import { strings } from './strings';

type Servers = Array<{ name: string; input: SourceInput }>;
type Step =
  | { at: 'starting' | 'adding' | 'expired' }
  | { at: 'waiting'; sign: CodeSignIn }
  | { at: 'choose'; servers: Servers }
  | { at: 'failed'; error: AddErrorKey };

export function CodeForm({ id }: { id?: string }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const entry = useSources((s) => s.entries.find((e) => e.id === id));
  const [step, setStep] = useState<Step>({ at: 'starting' });
  const ctl = useRef<AbortController | undefined>(undefined);

  const add = async (input: SourceInput, signal: AbortSignal): Promise<void> => {
    setStep({ at: 'adding' });
    let r = await sources.add(input, signal, { replace: id });
    // The server is there already: this sign-in takes the place of its old one.
    if ('twin' in r) r = await sources.add(input, signal, { replace: r.twin.id });
    if (signal.aborted || !('entry' in r)) return;
    if (!entry) return leaveAdded(r.entry.id, t.added);
    toast(t.saved.replace('{name}', entry.name), 'success');
    leaveForm();
  };
  /** Runs one step at a time: a new one, or leaving the page, stops the one before. */
  const run = (work: (signal: AbortSignal) => Promise<void>): void => {
    ctl.current?.abort();
    const { signal } = (ctl.current = new AbortController());
    work(signal).catch((e: unknown) => {
      if (!signal.aborted) setStep({ at: 'failed', error: reasonOf(e) });
    });
  };
  const start = (): void =>
    run(async (signal) => {
      setStep({ at: 'starting' });
      const sign = await codeSignIn(signal);
      if (signal.aborted) return;
      setStep({ at: 'waiting', sign });
      const servers = await sign.servers(signal);
      if (signal.aborted) return;
      if (!servers) return setStep({ at: 'expired' });
      const same = entry && servers.find((x) => x.input.plex?.server === entry.key);
      const only = same ?? (servers.length === 1 ? servers[0] : undefined);
      if (only) return add(only.input, signal);
      setStep({ at: 'choose', servers });
    });
  useEffect(() => {
    start();
    return () => ctl.current?.abort();
  }, []);

  // Each step has its own control for the remote.
  const own = { starting: undefined, adding: undefined, expired: 'code-again', failed: 'code-again' };
  useInitialFocus(
    step.at === 'waiting'
      ? platform.isTV
        ? 'code-again'
        : 'code-open'
      : step.at === 'choose'
        ? step.servers.length
          ? 'code-server-0'
          : 'code-again'
        : own[step.at],
  );

  const gap = u.size(16, 32);
  const status = (text: string): ReactElement => (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} testID="code-status">
      <SyncRing />
      <Text variant="body" tone="ash" style={{ flex: 1, marginLeft: u.size(8, 12) }}>
        {text}
      </Text>
    </View>
  );
  const again = (message: string, label: string): ReactElement => (
    <View style={{ alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
      <Text variant="body" style={{ marginBottom: gap }} testID="code-message">
        {message}
      </Text>
      <Button primary label={label} focusKey="code-again" testID="code-again" onPress={start} />
    </View>
  );

  const body = (): ReactElement => {
    switch (step.at) {
      case 'starting':
      case 'adding':
        return status(t.checking);
      case 'expired':
        return again(t.code.expired, t.code.renew);
      case 'failed':
        return again(t.errors[step.error], t.retry);
      case 'choose':
        if (!step.servers.length) return again(t.code.none, t.retry);
        return (
          <View>
            <Text variant="heading" style={{ marginBottom: gap / 2 }}>
              {t.code.choose}
            </Text>
            <Group>
              {step.servers.map((s, i) => (
                <Line
                  key={i}
                  icon="movies"
                  label={s.name}
                  chevron
                  focusKey={`code-server-${i}`}
                  testID={`code-server-${i}`}
                  onPress={() => run((signal) => add(s.input, signal))}
                />
              ))}
            </Group>
          </View>
        );
      case 'waiting': {
        const { sign } = step;
        const typed = (
          <View>
            <Text variant="body" tone="ash">
              {t.code.type.replace('{page}', sign.page)}
            </Text>
            <Text
              variant="title"
              style={{ marginTop: u.size(4, 8), marginBottom: gap, letterSpacing: u.size(6, 12) }}
              accessibilityLabel={sign.code.split('').join(' ')}
              testID="code-code"
            >
              {sign.code}
            </Text>
            {status(t.code.waiting)}
          </View>
        );
        if (!platform.isTV)
          return (
            <View>
              <View style={{ alignItems: u.stacked ? 'stretch' : 'flex-start', marginBottom: gap }}>
                <Button
                  primary
                  icon="link"
                  label={t.code.open}
                  focusKey="code-open"
                  testID="code-open"
                  onPress={() => void Linking.openURL(sign.url).catch(() => undefined)}
                />
              </View>
              {typed}
            </View>
          );
        return (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <QrCode text={sign.url} side={u.px(360)} label={t.code.scan} testID="code-qr" />
            <View style={{ flex: 1, marginLeft: u.px(48) }}>
              <Text variant="heading" style={{ marginBottom: gap }}>
                {t.code.scan}
              </Text>
              {typed}
              <View style={{ alignItems: 'flex-start', marginTop: gap }}>
                <Button label={t.code.renew} focusKey="code-again" testID="code-again" onPress={start} />
              </View>
            </View>
          </View>
        );
      }
    }
  };
  return (
    <FormPage
      header={{ close: true, title: entry?.name ?? t.kindName.plex, onBack: () => nav.back() }}
      testID="settings-code"
    >
      {body()}
    </FormPage>
  );
}
