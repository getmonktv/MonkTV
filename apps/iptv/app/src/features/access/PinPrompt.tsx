// The PIN entry of the parental lock (data/access.ts), the same in every screen: remote digits or the on-screen keypad.
// The tries and the lockout are pinGate's: one counter for the whole app. Only a correct PIN unlocks.
// Digits reach it through its own key listener, so a screen that also reads digits must ignore them while it is shown.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { unlock } from '../../data/access';
import { FocusContext, setFocus, useFocusable } from '../../focus';
import { useServices } from '../../services';
import { focusScale, PillButton, usePress } from '../../ui/press';
import { color, themed, useUi } from '../../ui/theme';
import { useScreenKeys } from '../../hooks/screen-keys';
import { useUserTick } from '../../hooks/feeds';
import { pinGate } from '../../settings/pin';
import { accessStrings } from './strings';
import { Pressable } from '../../ui/Pressable';

const KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

/**
 * `testID` (default "live-pin") also prefixes the parts and their focus keys: `<id>-dots`, `-message`, `-cancel` and
 * `<id>-0` … `<id>-9`. With `onCancel` it is a dialog: the first key takes the focus, and Back and the button cancel.
 */
export function PinPrompt({ onUnlocked, onCancel, testID = 'live-pin' }: { onUnlocked(): void; onCancel?(): void; testID?: string }): ReactElement {
  const { data, keys, locale, target } = useServices();
  const t = accessStrings[locale];
  const u = useUi(target.deviceClass);
  const st = styles(u);
  useUserTick(data.user);                                 // a PIN set or removed meanwhile
  const pin = data.user.pin;
  const gate = useMemo(() => pinGate(pin), [pin]);
  const host = useRef<View | null>(null);
  const typed = useRef('');                               // digits can arrive faster than renders
  const busy = useRef(false);                             // one check per entry: more digits must not count as tries
  const mounted = useRef(true);
  const [entered, setEntered] = useState(0);
  const [message, setMessage] = useState<string | undefined>(() => (gate.lockedUntil() ? t.pinLockedOut : undefined));
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const onDigit = useCallback((d: number) => {
    if (busy.current || !pin.isSet()) return;
    typed.current += String(d);
    setEntered(typed.current.length);
    if (typed.current.length < 4) return;
    busy.current = true;
    const done = (msg: string | undefined) => {
      typed.current = '';
      busy.current = false;
      if (mounted.current) { setEntered(0); setMessage(msg); }
    };
    void gate.verify(typed.current).then((r) => {
      done(r.ok ? undefined : r.reason === 'locked' ? t.pinLockedOut : t.pinWrong);
      // Cancelled, or the PIN removed, while it was checked: stays locked.
      if (!r.ok || !mounted.current || !pin.isSet()) return;
      unlock();
      onUnlocked();
    }, () => done(t.pinWrong));
  }, [gate, onUnlocked, pin, t]);

  useScreenKeys(host, keys, useCallback((k) => {
    if (k.digit !== undefined) { if (!k.repeat) onDigit(k.digit); return true; }
    if (k.action === 'back' && onCancel) { onCancel(); return true; }
    return false;
  }, [onDigit, onCancel]));

  const { ref, focusKey } = useFocusable({ focusKey: testID, trackChildren: true, saveLastFocusedChild: false });
  const dialog = !!onCancel;
  useEffect(() => { if (dialog) void setFocus(`${testID}-1`); }, [dialog, testID]);
  const isSet = pin.isSet();
  const text = isSet ? message : t.pinNotSet;

  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={(n) => { host.current = n; (ref as { current: unknown }).current = n; }} testID={testID} style={st.root}>
        <Text style={st.title} accessibilityRole="header">{t.pinTitle}</Text>
        <Text style={st.hint}>{t.pinHint}</Text>
        <Text testID={`${testID}-dots`} style={st.dots}>{'●'.repeat(entered) + '○'.repeat(4 - entered)}</Text>
        {text ? <Text testID={`${testID}-message`} style={st.message}>{text}</Text> : null}
        <View style={st.keypad}>
          {KEYS.map((d) => <PinKey key={d} id={`${testID}-${d}`} d={d} onDigit={onDigit} />)}
        </View>
        {onCancel ? <PillButton testID={`${testID}-cancel`} focusKey={`${testID}-cancel`} label={t.cancel} onPress={onCancel} /> : null}
      </View>
    </FocusContext.Provider>
  );
}

const PinKey = memo(function PinKey({ id, d, onDigit }: { id: string; d: number; onDigit(d: number): void }) {
  const u = useUi(useServices().target.deviceClass);
  const st = styles(u);
  const press = useCallback(() => onDigit(d), [onDigit, d]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ onPress: press, focusKey: id });
  return (
    <Pressable ref={ref} testID={id} accessibilityRole="button" accessibilityLabel={String(d)} onPress={press} onHoverIn={hoverIn} onHoverOut={hoverOut}
      style={[st.key, d === 0 ? st.zero : null, hovered ? st.keyHover : null, focused ? st.keyFocused : null, focusScale(u, focused)]}>
      <Text style={[st.keyText, focused ? st.keyTextFocused : null]}>{String(d)}</Text>
    </Pressable>
  );
});

const styles = themed((u) => {
  const key = u.stacked ? 56 : u.px(96), gap = u.stacked ? 8 : u.px(16);
  return StyleSheet.create({
    root: { paddingHorizontal: u.stacked ? 16 : u.px(48), paddingVertical: u.stacked ? 16 : u.px(40), alignItems: 'flex-start' },
    title: { ...u.type.h2, color: color.text },
    hint: { ...u.type.body, color: color.text2, marginTop: gap },
    dots: { ...u.type.h1, color: color.text, letterSpacing: gap, marginTop: gap },
    message: { ...u.type.meta, color: color.warn, marginTop: gap },
    keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * (key + gap), marginTop: gap * 1.5, marginBottom: gap },
    key: { width: key, height: key, marginRight: gap, marginBottom: gap, borderRadius: u.radius.card, alignItems: 'center', justifyContent: 'center', backgroundColor: color.pill },
    // Under the 8, as on a phone.
    zero: { marginLeft: key + gap },
    keyHover: { backgroundColor: color.pillHover },
    keyFocused: { backgroundColor: color.focus },
    keyText: { ...u.type.title, color: color.text },
    keyTextFocused: { color: color.onFocus },
  });
});
