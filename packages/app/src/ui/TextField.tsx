// A text field for a remote and for touch. With a remote the IME opens on OK, not on focus; while it is open the arrows
// move the caret (norigin's onArrowPress returns false) and Back closes the IME before anything else. On touch it can
// open the keyboard with its page (`autoFocus`). Return never submits a form: its key says what it does, Next (the next
// field) or Done (the keyboard closes; the remote's focus, or a hardware keyboard's, goes to the form's main button,
// `then`), and the button is what submits. Only a search field's Search key searches. A link field drops every space
// and line break as it is typed or pasted (nothing to press after a paste) and wraps a long link over up to four lines
// instead of scrolling it sideways (one line where the platform cannot: `fieldsOneLine`); no field ever keeps a line
// break. A secret has an eye that shows it; a source's own values a button that copies
// them (`copies`). Where the system keyboard is a window of its own (platform.keyboardOverlay:
// VIDAA), the field is the remote's again once that window closes: the page loses the focus while it is open and gets
// it back with the text, and that text, or the remote's first key after a cancel, ends the typing. A search field can
// have a microphone (`onVoice`, where the device has speech to text): the words fill the field while they are spoken;
// pressing it again ends the phrase early; Back, leaving the page or hiding the app cancel. A big field is a page's one
// answer (the first run's name): the display type over the brush rule, no box.
import { useContext, useEffect, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance, type TextStyle, type ViewStyle } from 'react-native';
import type { SpeechSession } from '@monktv/platform/types';
import { useKey, useLatest } from '../nav/keys';
import { LANGS, currentLang, useStrings } from '../i18n';
import { platform } from '../platform';
import { shellStrings } from '../shell/strings';
import { Brush } from './Brush';
import { copyText } from './copy';
import { IconButton } from './IconButton';
import { MotionView, useFrom } from './motion';
import { navigateByDirection, RevealContext, Ring, setFocus, usePress, type Measurable } from './press';
import { color, scheme, themed, useUi } from './theme';
import { Text } from './Text';
import { toast } from './Toast';

/** A link breaks between any two characters, in the field and in its measuring copy alike (the browser's rule; native
 *  text breaks a word longer than the line the same way). */
const BREAK_ANYWHERE = { wordBreak: 'break-all' } as unknown as TextStyle;
/** The most lines a link shows before it scrolls inside the field. */
const LINK_LINES = 4;

/** What a field keeps of what was typed or pasted: no line break ever, and in a link no space at all. */
const cleanField = (v: string, link: boolean): string => (link ? v.replace(/\s+/g, '') : v.replace(/[\r\n]+/g, ''));

const styles = themed((u) => ({
  field: { marginBottom: u.size(12, 24), width: '100%' as const },
  box: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: u.radius.control,
    backgroundColor: color.card,
    borderWidth: 1.5,
    borderColor: color.card,
    minHeight: u.button,
  },
  // Typing: the surface with a 1.5 px text edge.
  typing: { backgroundColor: color.stone, borderColor: color.bone },
  input: {
    ...u.type.body,
    color: color.bone,
    minHeight: u.button,
    flex: 1,
    borderRadius: u.radius.control,
    paddingHorizontal: u.size(14, 24),
    // The ring is the focus; the browser draws none.
    ...({ outlineStyle: 'none' } as unknown as TextStyle),
  },
  // Over its measuring copy, as tall: the same padding, the text from the top, no handle to resize it.
  wrapped: {
    minHeight: 0,
    paddingVertical: (u.button - (u.type.body.lineHeight ?? 0)) / 2,
    textAlignVertical: 'top' as const,
    ...BREAK_ANYWHERE,
    ...({ resize: 'none' } as unknown as TextStyle),
  },
  // A link's lines: the field grows with them, as tall as this copy of its text (the same type and padding).
  lines: {
    ...u.type.body,
    paddingHorizontal: u.size(14, 24),
    paddingVertical: (u.button - (u.type.body.lineHeight ?? 0)) / 2,
    opacity: 0,
    ...BREAK_ANYWHERE,
  },
  wrap: { flex: 1, minHeight: u.button },
  label: { marginBottom: u.size(6, 10) },
  note: { marginTop: u.size(6, 10) },
  bigField: { width: '100%' as const },
  bigRing: {
    left: -u.size(12, 20),
    right: -u.size(12, 20),
    top: -u.size(4, 8),
    bottom: -u.size(4, 8),
    pointerEvents: 'none' as const,
  },
  // The answer in the question's own type, on the page: no box, no padding of its own.
  big: {
    ...u.type.display,
    lineHeight: undefined,
    height: u.size(56, 96),
    minHeight: 0,
    paddingHorizontal: 0,
    borderRadius: 0,
    textAlign: u.stacked ? ('center' as const) : ('left' as const),
  },
}));

/** A big field's error: a body line in the text colour under the rule, with one nudge as it appears (never red). */
function Nudge({ text, center }: { text: string; center: boolean }): ReactElement {
  const u = useUi();
  const from = useFrom({ x: 6 }, 200, 0, 'enter');
  return (
    <MotionView style={[{ marginTop: u.size(8, 16) }, from as ViewStyle]}>
      <Text variant="body" style={{ textAlign: center ? 'center' : 'left' }} testID="field-error">
        {text}
      </Text>
    </MotionView>
  );
}

export interface TextFieldProps {
  label: string;
  /** The label goes to screen readers only (a search field, whose placeholder says what it is). */
  hideLabel?: boolean;
  value: string;
  onChangeText(v: string): void;
  placeholder?: string;
  secret?: boolean;
  /** A button that copies what is in the field, where the device has a clipboard (platform.copy). */
  copies?: boolean;
  keyboard?: 'default' | 'url' | 'numeric';
  /** Shown under the field, in words (never red). */
  error?: string;
  note?: string;
  focusKey?: string;
  testID?: string;
  /** Opens the keyboard with the page, on touch (never on a TV: the IME opens on OK). */
  autoFocus?: boolean;
  /** Return reads Next and moves here (the next field's `focus`). */
  next?(): void;
  /** The last field: Return reads Done, closes the keyboard and gives the remote's focus to this key (the form's main
   *  button, which submits). */
  then?: string;
  /** A search field: Return reads Search and runs it. */
  onSearch?(): void;
  /** The one answer of a page (the first run's name): no box, what is typed in the display type over the brush rule
   *  (a 1 px line on TVs), centred on phones; the label is for screen readers only; the error nudges in under the
   *  rule. Its width is its holder's. */
  big?: boolean;
  ref?: Ref<TextFieldHandle>;
  /** A microphone in the field, where the device has speech to text: the words fill the field as they are heard
   *  (`onChangeText`), and the whole phrase comes here when the speaker stops. */
  onVoice?(text: string): void;
}

export interface TextFieldHandle {
  /** Opens the keyboard on this field. */
  focus(): void;
}

export function TextField(p: TextFieldProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const t = useStrings(shellStrings);
  const reveal = useContext(RevealContext);
  const box = useRef<TextInputInstance>(null);
  const openRef = useRef(false);
  /** keyboardOverlay: OK opened the system's keyboard (asked), whose window then took the focus (away). */
  const asked = useRef(false);
  const away = useRef(false);
  /** The app closes the IME (arrows, Back, Return): not the system keyboard's window taking the focus. */
  const release = (): void => {
    asked.current = away.current = false;
    box.current?.blur();
  };
  const openKeyboard = (): void => {
    asked.current = true;
    away.current = false;
    box.current?.focus();
  };
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  useImperativeHandle(p.ref, () => ({ focus: () => box.current?.focus() }), []);
  const voice = useVoice(p);
  const { ref, focused } = usePress({
    focusKey: p.focusKey,
    // OK opens the IME; while it is open OK is the IME's own "done".
    onPress: () => {
      if (!openRef.current) openKeyboard();
    },
    // The × and the microphone sit inside the field's box, where a search by position does not look: Right goes to them
    // and Left comes back.
    onArrow: (dir) => {
      if (openRef.current) return false;
      return dir !== 'right' || !to(clears ? 'clear' : 'mic');
    },
  });
  /** A search field's × (it empties the field), while there is something in it. */
  const clears = !!p.onSearch && !!p.value && !voice?.listening;
  const to = (part: 'field' | 'clear' | 'mic'): boolean => {
    if (!p.focusKey || (part === 'mic' && !voice)) return false;
    setFocus(part === 'field' ? p.focusKey : `${p.focusKey}-${part}`);
    return true;
  };
  // Back closes the IME first: the newest key handler runs before the screen's and the shell's.
  useKey((e) => {
    if (e.key !== 'back') return false;
    if (e.type === 'down') release();
    return true;
  }, open);
  // A cancelled system keyboard's window leaves the field focused, where the input keeps the remote's keys from the
  // focus system: OK opens the keyboard again, an arrow lets go of the field and moves on.
  useKey((e) => {
    const dir = e.key === 'up' || e.key === 'down' || e.key === 'left' || e.key === 'right' ? e.key : undefined;
    if (e.key !== 'ok' && !dir) return false;
    if (e.type !== 'down') return true;
    release();
    if (dir) void navigateByDirection(dir);
    else openKeyboard();
    return true;
  }, open && !!platform.keyboardOverlay);
  useKey((e) => {
    if (e.key !== 'back') return false;
    if (e.type === 'down') voice?.cancel();
    return true;
  }, !!voice?.listening);
  const set = (v: boolean): void => {
    openRef.current = v;
    setOpen(v);
  };
  const wraps = p.keyboard === 'url' && !p.secret && !platform.fieldsOneLine;
  const input = (
    <TextInput
      ref={box}
      testID={p.testID}
      accessibilityLabel={p.label}
      value={p.value}
      onChangeText={(v) => {
        p.onChangeText(cleanField(v, p.keyboard === 'url'));
        // The system keyboard's window closed with its text: the remote has the field again.
        if (platform.keyboardOverlay && away.current) release();
      }}
      secureTextEntry={!!p.secret && !shown}
      autoCapitalize={p.big ? 'words' : 'none'}
      autoCorrect={false}
      // A link wraps over the lines its copy above measures; every other field is one line, scrolled sideways.
      multiline={wraps}
      numberOfLines={wraps ? LINK_LINES : 1}
      autoComplete="off"
      placeholder={voice?.listening ? t.voice.listening : p.placeholder}
      placeholderTextColor={color.ash}
      keyboardAppearance={scheme()}
      keyboardType={p.keyboard === 'url' ? 'url' : p.keyboard === 'numeric' ? 'number-pad' : 'default'}
      // The focus engine never gives the input the system focus: the IME stays closed until OK.
      tabIndex={-1}
      autoFocus={!!p.autoFocus && !u.tv}
      returnKeyType={p.onSearch ? 'search' : p.next ? 'next' : 'done'}
      // Return is the key's own action, never a new line: Next keeps the keyboard for the next field (native), the
      // browser's handler only acts on it in a multiline field when told to blur.
      submitBehavior={p.next ? 'submit' : 'blurAndSubmit'}
      blurOnSubmit
      style={[st.input, wraps ? [StyleSheet.absoluteFill, st.wrapped] : null, p.big ? st.big : null]}
      onFocus={() => {
        set(true);
        // A field reached by touch or by Return comes into view too, not only one the remote focuses. On a TV the
        // on-screen keyboard takes the lower third (webOS, Tizen): the field goes to the upper part.
        const node = ref.current as Measurable | null;
        if (reveal && node) reveal(node, u.tv ? 0.3 : 0.5);
      }}
      onBlur={() => {
        if (platform.keyboardOverlay && asked.current) away.current = true;
        set(false);
      }}
      onSubmitEditing={() => {
        if (p.next) {
          asked.current = away.current = false;
          p.next();
          return;
        }
        release();
        if (p.onSearch) p.onSearch();
        else if (p.then) void setFocus(p.then);
      }}
    />
  );
  if (p.big) {
    const on = focused || open;
    return (
      <View ref={ref} style={st.bigField}>
        <View>
          {input}
          {u.tv ? (
            <View style={{ height: 1, backgroundColor: on ? color.bone : color.line2 }} />
          ) : (
            <Brush kind="rule" width="100%" height={u.size(12, 10)} color={on ? color.bone : color.ash} />
          )}
          {/* TVs and keyboards: the ring round the field and its line, no fill (as a card's), with room round the
              type, which has no padding of its own (the column's edge); touch: none. */}
          <View style={[StyleSheet.absoluteFill, st.bigRing]}>
            <Ring u={u} radius={u.radius.control} on={focused} />
          </View>
        </View>
        {p.error ? <Nudge text={p.error} center={u.stacked} /> : null}
      </View>
    );
  }
  return (
    <View ref={ref} style={st.field}>
      {p.hideLabel ? null : (
        <Text variant="caption" tone="ash" style={st.label}>
          {p.label}
        </Text>
      )}
      <View style={[st.box, open ? st.typing : null]}>
        {wraps ? (
          <View style={st.wrap}>
            <Text style={st.lines} numberOfLines={LINK_LINES} accessible={false}>
              {p.value || ' '}
            </Text>
            {input}
          </View>
        ) : (
          input
        )}
        {p.secret ? (
          <IconButton
            icon={shown ? 'eye-off' : 'eye'}
            label={shown ? t.hidePassword : t.showPassword}
            onPress={() => setShown(!shown)}
            testID={p.testID && `${p.testID}-eye`}
            focusKey={p.focusKey && `${p.focusKey}-eye`}
            on={shown}
            size={u.stacked ? u.button : u.px(52)}
          />
        ) : null}
        {p.copies && platform.copy && p.value ? (
          <IconButton
            icon="copy"
            label={`${t.copy}: ${p.label}`}
            onPress={() => copyText(p.value)}
            testID={p.testID && `${p.testID}-copy`}
            focusKey={p.focusKey && `${p.focusKey}-copy`}
            size={u.stacked ? u.button : u.px(52)}
          />
        ) : null}
        {clears ? (
          <IconButton
            icon="close"
            label={t.clear}
            onPress={() => {
              p.onChangeText('');
              // The button goes: on with another search.
              if (u.tv) to('field');
              else box.current?.focus();
            }}
            testID={p.testID && `${p.testID}-clear`}
            focusKey={p.focusKey && `${p.focusKey}-clear`}
            onArrow={(dir) => !(dir === 'left' ? to('field') : dir === 'right' && to('mic'))}
            size={u.stacked ? u.button : u.px(52)}
          />
        ) : null}
        {voice ? (
          <IconButton
            icon="mic"
            label={t.voice.label}
            onPress={() => {
              box.current?.blur();
              voice.toggle();
            }}
            testID={p.testID && `${p.testID}-mic`}
            focusKey={p.focusKey && `${p.focusKey}-mic`}
            onArrow={(dir) => dir !== 'left' || !to(clears ? 'clear' : 'field')}
            on={voice.listening}
            size={u.stacked ? u.button : u.px(52)}
          />
        ) : null}
        <Ring u={u} radius={u.radius.control} on={focused || open} />
      </View>
      {p.error ? (
        <Text variant="caption" style={st.note}>
          {p.error}
        </Text>
      ) : p.note ? (
        <Text variant="caption" tone="ash" style={st.note}>
          {p.note}
        </Text>
      ) : null}
    </View>
  );
}

/** The microphone of a field with `onVoice`, where the device has speech to text; undefined elsewhere. */
function useVoice(p: TextFieldProps): { listening: boolean; toggle(): void; cancel(): void } | undefined {
  const t = useStrings(shellStrings);
  const [listening, setListening] = useState(false);
  const session = useRef<SpeechSession | undefined>(undefined);
  const latest = useLatest({ p, t });
  const cancel = (): void => {
    session.current?.cancel();
    session.current = undefined;
    setListening(false);
  };
  // Leaving the page cancels, and so does a page kept but hidden (iOS's system tabs keep their state): the field comes
  // back idle. So does hiding the app (the recognizer keeps no microphone in the background).
  useEffect(() => cancel, []);
  useEffect(() => (listening ? platform.onVisibility((v) => (v ? undefined : cancel())) : undefined), [listening]);
  const speech = platform.speech;
  if (!speech || !p.onVoice) return undefined;
  return {
    listening,
    cancel,
    toggle() {
      if (session.current) {
        session.current.stop();
        return;
      }
      setListening(true);
      // The app's language in the region every recognizer has: the device's tag (e.g. 'en-IT') may be one iOS lacks.
      const lang = LANGS[currentLang()].speech;
      const s = speech.listen(
        lang,
        (text) => latest.current.p.onChangeText(text),
        (r) => {
          if (session.current !== s) return;
          session.current = undefined;
          setListening(false);
          const { p: now, t: tt } = latest.current;
          if ('text' in r) now.onVoice?.(r.text);
          else
            toast(
              r.error === 'denied' ? tt.voice.denied : r.error === 'no-speech' ? tt.voice.noSpeech : tt.voice.failed,
            );
        },
      );
      session.current = s;
    },
  };
}
