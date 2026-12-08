// The first run (docs/design.md › Moods and states, docs/motion.md › First run): three questions, then in. A new
// device's one profile, and every profile added later (state's startProfile), answers its name, its picture and,
// optionally, a first source (the kind chooser as Settings has it, or Later), one full-screen question each, with the
// monk above them drawing his ensō by thirds. The step is the profile's (`Profile.setup`, kept at each change, so a
// first run cut short resumes there). It takes the sections' place as a page of Settings without the menu, the root of
// its section (shell/App.tsx): a source's form is pushed over it and comes back to List; a source added there ends it.
// Back steps back; on Name it is the root's Back on a new device and cancels an added profile. It asks nothing about
// the look (docs/decisions.md).
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { KeyboardAvoidingView, View, useWindowDimensions, type HostInstance, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { animation, platform } from '../../platform';
import { useStrings } from '../../i18n';
import { nav, useBack, useNav } from '../../nav';
import {
  cancelProfile,
  finishSetup,
  isAdding,
  playable,
  profiles,
  stepsOf,
  useProfile,
  useProfiles,
  useSources,
  type SetupStep,
} from '../../state';
import {
  BackButton,
  Button,
  Mark,
  MotionView,
  ScrollPage,
  Text,
  TextField,
  motion,
  ringRoom,
  setFocus,
  useChrome,
  useFrom,
  useUi,
  type TextFieldHandle,
} from '../../ui';
import { pushFrom, setupHandoff, useInitialFocus } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { Avatar, AvatarRows, askPhoto, avatarKey, choiceOf, chooseAvatar } from '../../shell/Avatar';
import { KeyBar } from './controls';
import { KindList } from './Form';
import type { SettingsStrings } from './strings';

/** What the page keeps when a source's form is pushed from List: the line it came from, and how many sources the
 *  profile saw then (more on the way back: one was added, the first run ends). */
export interface SetupSaved {
  focus?: string;
  had?: number;
}

const NAME_MAX = 40;

/** Where the monk is in the window, measured as he and the guide's column lay out (his place in the band, or at the top
 *  of the guide's column, neither of which scrolls): the hand-off starts there, also after a form's pop that ends the
 *  first run before List draws again. */
let markAt: { x: number; y: number; size: number } | undefined;
let handoffs = 0;

export function SetupPage({
  t,
  saved,
  save,
}: {
  t: SettingsStrings;
  saved: SetupSaved | undefined;
  save(s: SetupSaved): void;
}): ReactElement | null {
  const u = useUi();
  const s = t.setup;
  const shell = useStrings(shellStrings).profiles;
  const me = useProfile();
  const several = useProfiles((x) => x.list.length > 1);
  const entries = useSources((x) => x.entries);
  const steps = stepsOf(me);
  const step: SetupStep | undefined = me.setup;
  const at = step ? steps.indexOf(step) : -1;
  // A third of the ring per answer; a kids profile's Avatar is its last step: whole.
  const drawn = (at === steps.length - 1 ? 3 : at + 1) as 1 | 2 | 3;
  const [name, setName] = useState(me.name);
  // A wrong answer (an empty name, a photo that would not open): One eye open until the next keystroke or choice.
  const [wrong, setWrong] = useState(false);
  const field = useRef<TextFieldHandle>(null);
  // Back or forward since the page opened: the answer slides in from that side (phones) or fades (wide, TVs).
  const [moved, setMoved] = useState<0 | 1 | -1>(0);
  const go = (to: SetupStep, dir: 1 | -1): void => {
    setWrong(false);
    setMoved(dir);
    profiles.edit(me.id, { setup: to });
  };
  // Into Home in one commit: the first run done, Home mounted (it takes the focus), and over it the hand-off from where
  // the monk was (shell/App.tsx SetupHandoff: his Play stamped, he wakes, the page fades). None with motion off.
  const finish = (handoff = true): void => {
    if (handoff && animation.on && markAt) setupHandoff.setState({ at: { ...markAt, n: ++handoffs } });
    finishSetup();
    nav.reset('home');
  };
  // A step this profile has not (a kids profile left at List, made kids meanwhile): it is done, at once.
  const lost = !!step && at < 0;
  useEffect(() => {
    if (lost) finish(false);
  }, [lost]);
  // Back from a source's form with one more source than before: the first run ends there, before List draws again.
  const added = step === 'list' && saved?.had !== undefined && entries.length > saved.had;
  useLayoutEffect(() => {
    if (added) finish();
  }, [added]);
  const markRef = useRef<HostInstance>(null);
  const size = u.size(88, 160);
  const measure = (): void =>
    markRef.current?.measureInWindow((x, y) => {
      markAt = { x, y, size };
    });

  const back = (): boolean => {
    if (at > 0) {
      go(steps[at - 1]!, -1);
      return true;
    }
    if (isAdding()) {
      void cancelProfile(() => nav.restart());
      return true;
    }
    // A profile left on its Name beside others (the app closed there): "Who's watching?".
    if (several) {
      profiles.pick('start');
      return true;
    }
    // A new device's first question: the root's Back (the exit dialog, leaving, or nothing).
    return false;
  };
  useBack(back);
  // One monk per screen: the exit dialog's speaks over the first question.
  const exiting = useNav((x) => x.exitPrompt) && platform.rootBack === 'ask';
  if (lost || added || !step) return null;

  const next = (): void => {
    if (step === 'name') {
      const n = name.trim().slice(0, NAME_MAX);
      if (!n) {
        setWrong(true);
        void setFocus('setup-name');
        if (!u.tv) field.current?.focus();
        return;
      }
      setName(n);
      profiles.edit(me.id, { name: n, setup: 'avatar' });
      setWrong(false);
      setMoved(1);
      return;
    }
    const to = steps[at + 1];
    if (to) go(to, 1);
    else finish();
  };
  const shared = entries.filter((e) => playable(e) && !e.owner);
  const last = at === steps.length - 1;
  const title =
    step === 'name'
      ? isAdding() || several
        ? s.nameTitleAdded
        : s.nameTitle
      : step === 'avatar'
        ? s.avatarTitle
        : shared.length
          ? s.listTitleMore
          : s.listTitle;
  const help =
    step === 'list'
      ? shared.length
        ? s.listShared.replace('{names}', shared.map((e) => e.name).join(' · '))
        : s.listBody
      : undefined;
  // The Avatar step's subject: the picture as saved, stamped as it changes, and the name under it.
  const subject =
    step === 'avatar' ? (
      <View style={{ alignItems: u.stacked ? 'center' : 'flex-start' }} testID="setup-picture">
        <Chosen profile={me} size={u.size(96, 200)} />
        <Text
          variant="heading"
          numberOfLines={1}
          style={{ marginTop: u.size(8, 16), textAlign: u.stacked ? 'center' : 'left' }}
        >
          {me.name}
        </Text>
      </View>
    ) : null;
  const answer =
    step === 'name' ? (
      <NameAnswer
        ref={field}
        label={shell.name}
        value={name}
        placeholder={s.namePlaceholder}
        error={wrong ? s.nameNeeded : undefined}
        onChange={(v) => {
          setName(v.slice(0, NAME_MAX));
          setWrong(false);
        }}
      />
    ) : step === 'avatar' ? (
      <AvatarAnswer
        onPick={(ok) => setWrong(!ok)}
        // Phones: the picture heads the answer; wide screens put it in the guide's column.
        top={u.stacked ? <View style={{ marginBottom: u.size(16, 32) }}>{subject}</View> : null}
      />
    ) : (
      <KindList
        focus={saved?.focus}
        onPick={(kind, from) => pushFrom(save, { focus: from, had: entries.length }, 'settings', { page: 'add', kind })}
      />
    );
  // List: Later while nothing would play yet, Start watching once the profile sees sources (no Play glyph: it starts
  // no title); a kids profile's Avatar is its last step.
  const later = step === 'list' && !shared.length;
  const button = (
    <Button
      primary={!later}
      label={later ? s.later : last ? s.start : s.next}
      focusKey="setup-next"
      testID="setup-next"
      onPress={next}
    />
  );
  const backButton =
    at > 0 || isAdding() || several ? (
      <BackButton close={at === 0 && isAdding()} onPress={back} testID="setup-back" />
    ) : null;
  const mark = (
    <View
      ref={markRef}
      onLayout={measure}
      testID="setup-mark"
      accessibilityLabel={s.step.replace('{n}', String(at + 1)).replace('{of}', String(steps.length))}
      style={{ opacity: exiting ? 0 : 1, alignSelf: u.stacked ? 'center' : 'flex-start' }}
    >
      <Mark mood={wrong ? 'one-eye-open' : 'still'} drawn={drawn} size={size} />
    </View>
  );
  const question = (
    <Text variant="display" accessibilityRole="header" style={{ textAlign: u.stacked ? 'center' : 'left' }}>
      {title}
    </Text>
  );
  const helpLine = help ? (
    <Text
      variant="body"
      tone="ash"
      numberOfLines={1}
      style={{ marginTop: u.size(4, 16), textAlign: u.stacked ? 'center' : 'left' }}
      testID="setup-help"
    >
      {help}
    </Text>
  ) : null;
  const shown = (
    <Enter key={step} moved={moved} u={u}>
      {answer}
    </Enter>
  );
  return (
    <Frame
      step={step}
      back={backButton}
      mark={mark}
      markSize={size}
      onGuide={measure}
      question={question}
      help={helpLine}
      subject={u.stacked ? null : subject}
      answer={shown}
      button={button}
    />
  );
}

/** The page: on phones one centred column, a fixed band (the ‹ row, the monk, the question) over the answer, which
 *  scrolls, and the main button in a bar on the keyboard; on wide screens and TVs two columns side by side, the
 *  guide's (the monk, the question, the help line, the subject), which stands still, and the answer's with its button
 *  under it, which alone scrolls. */
function Frame({
  step,
  back,
  mark,
  markSize,
  onGuide,
  question,
  help,
  subject,
  answer,
  button,
}: {
  step: SetupStep;
  back: ReactNode;
  mark: ReactNode;
  markSize: number;
  /** The guide's column laid out (wide): the monk's place in the window is measured again. */
  onGuide(): void;
  question: ReactNode;
  help: ReactNode;
  subject: ReactNode;
  answer: ReactNode;
  button: ReactNode;
}): ReactElement {
  const u = useUi();
  const c = useChrome();
  const insets = useSafeAreaInsets();
  // The page has the whole screen (no menu).
  const { height } = useWindowDimensions();
  if (u.stacked)
    return (
      <View style={{ flex: 1 }} testID="screen-settings">
        <KeyboardAvoidingView
          enabled={!platform.keyboardOverlay}
          behavior="padding"
          keyboardVerticalOffset={-insets.bottom}
          style={{ flex: 1 }}
          testID={`setup-step-${step}`}
        >
          <View style={{ paddingTop: insets.top, paddingHorizontal: u.gutter, alignItems: 'center' }}>
            <View style={{ alignSelf: 'stretch', height: c.idiom === 'material' ? 64 : 56, justifyContent: 'center' }}>
              {back}
            </View>
            {mark}
            <View style={{ marginTop: 12, alignSelf: 'stretch' }}>
              {question}
              {help}
            </View>
          </View>
          <ScrollPage
            key={step}
            contentStyle={{ paddingHorizontal: u.gutter, paddingTop: u.size(24, 48), paddingBottom: u.size(24, 48) }}
          >
            {answer}
          </ScrollPage>
          <KeyBar>{button}</KeyBar>
        </KeyboardAvoidingView>
      </View>
    );
  // Wide: the guide's column stands still, the monk at the same place on every step (his foot just over the middle,
  // the question from just under it), and never scrolls; only the answer's column does, when it does not fit, inside
  // the TV safe area (60 pt tvOS, 27 dp Android TV, 5 % webOS and Tizen), centred while it fits.
  const tall = height - insets.top - insets.bottom;
  const safe = u.px(60);
  const room = ringRoom(u);
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingHorizontal: u.gutter,
        }}
        testID={`setup-step-${step}`}
      >
        <View style={{ flex: 1, flexDirection: 'row', width: u.px(1536), maxWidth: '100%' }}>
          {/* Not keyed by the step: the monk stays mounted and draws the next third. */}
          <View
            onLayout={onGuide}
            style={{
              width: u.px(560),
              flexShrink: 1,
              paddingTop: Math.max(safe, Math.round(tall / 2 - markSize - u.px(16))),
            }}
          >
            {mark}
            <View style={{ marginTop: u.px(32) }}>{question}</View>
            {help}
            {subject ? <View style={{ marginTop: u.px(32) }}>{subject}</View> : null}
          </View>
          <View style={{ width: u.px(880), flexShrink: 1, marginLeft: u.px(96) }}>
            {/* Keyed by the step: each answer starts at its top. Wider by the focus ring's room, which it insets. */}
            <ScrollPage
              key={step}
              style={{ marginHorizontal: -room }}
              contentStyle={{ minHeight: tall, justifyContent: 'center', paddingVertical: safe }}
            >
              {answer}
              <View style={{ marginTop: u.size(16, 32), alignItems: 'flex-start' }}>{button}</View>
            </ScrollPage>
          </View>
        </View>
        {/* The way back on touch and with a mouse, as every page's header; a TV has its remote's Back. */}
        {u.tv || !back ? null : (
          <View style={{ position: 'absolute', top: insets.top + 8, left: u.gutter }}>{back}</View>
        )}
      </View>
    </View>
  );
}

/** The answer as a step comes: from the side it was reached from on phones (a push's 24 pt, a pop's), a fade on wide
 *  screens and TVs; nothing on the step the page opened on. The band and the guide's column never move. */
function Enter({
  moved,
  u,
  children,
}: {
  moved: 0 | 1 | -1;
  u: ReturnType<typeof useUi>;
  children: ReactNode;
}): ReactElement {
  const from = !moved ? undefined : u.stacked ? { x: 24 * moved, opacity: 0 } : { opacity: 0 };
  const ms = !u.stacked ? motion.fadeMs : moved > 0 ? motion.enterMs : 200;
  return <MotionView style={useFrom(from, ms) as ViewStyle}>{children}</MotionView>;
}

/** Name: the one field, big, the remote's focus on it (OK opens the IME on a TV); phones open the keyboard with it.
 *  Return reads Done: the keyboard closes and the focus goes to Continue, which is what moves on. */
function NameAnswer({
  ref,
  label,
  value,
  placeholder,
  error,
  onChange,
}: {
  ref: Ref<TextFieldHandle>;
  label: string;
  value: string;
  placeholder: string;
  error: string | undefined;
  onChange(v: string): void;
}): ReactElement {
  const u = useUi();
  useInitialFocus('setup-name');
  return (
    <View style={{ width: u.stacked ? '100%' : u.px(720), maxWidth: '100%' }}>
      <TextField
        big
        ref={ref}
        label={label}
        value={value}
        placeholder={placeholder}
        onChangeText={onChange}
        autoFocus
        focusKey="setup-name"
        testID="setup-name"
        then="setup-next"
        {...(error ? { error } : {})}
      />
    </View>
  );
}

/** Avatar: the rows, each choice saved at once (a photo through the device's picker). `onPick`: false when a photo
 *  would not open. The remote starts on the chosen tile. */
function AvatarAnswer({ onPick, top }: { onPick(ok: boolean): void; top: ReactNode }): ReactElement {
  const me = useProfile();
  const t = useStrings(shellStrings).profiles;
  const value = choiceOf(me);
  useInitialFocus(avatarKey(value));
  return (
    <View>
      {top}
      <AvatarRows
        profile={me}
        value={value}
        onPick={(c) => {
          platform.haptic?.('select');
          chooseAvatar(me, c);
          onPick(true);
        }}
        onPhoto={() =>
          void askPhoto(t).then((got) => {
            if (got === 'failed') return onPick(false);
            if (!got) return undefined;
            platform.haptic?.('select');
            chooseAvatar(profiles.now(), 'photo', got);
            onPick(true);
            return undefined;
          })
        }
      />
    </View>
  );
}

/** The chosen picture, stamped as it changes: the new one laid over the last and pressed in (opacity 0 → 1, scale
 *  1.15 → 1, 220 ms STAMP, from its centre), so nothing waits; the last stays under it (opaque, the same size). */
function Chosen({ profile, size }: { profile: ReturnType<typeof useProfile>; size: number }): ReactElement {
  const id = `${profile.photo ?? ''}|${profile.photo ? '' : (profile.avatar ?? '')}|${profile.color}|${profile.name}`;
  const shown = useRef<{ id: string; under?: ReturnType<typeof useProfile>; top: ReturnType<typeof useProfile> }>({
    id,
    top: profile,
  });
  const changes = useRef(0);
  if (shown.current.id !== id) {
    shown.current = { id, under: shown.current.top, top: profile };
    changes.current += 1;
  } else shown.current.top = profile;
  const { under, top } = shown.current;
  return (
    <View style={{ width: size, height: size }}>
      {under ? (
        <View style={{ position: 'absolute', top: 0, left: 0 }}>
          <Avatar profile={under} size={size} />
        </View>
      ) : null}
      <Stamped key={changes.current} on={changes.current > 0}>
        <Avatar profile={top} size={size} />
      </Stamped>
    </View>
  );
}
function Stamped({ on, children }: { on: boolean; children: ReactNode }): ReactElement {
  const from = useFrom(on ? { opacity: 0, scale: 1.15 } : undefined, 220, 0, 'stamp');
  return <MotionView style={[{ transformOrigin: 'center' }, from as ViewStyle]}>{children}</MotionView>;
}
