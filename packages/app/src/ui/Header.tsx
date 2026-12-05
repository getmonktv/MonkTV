// A screen's header. On touch a back button (‹, or ✕ for a form, which is a task to finish or leave) sits before the
// title whenever its page sits above the root of its own stack (usePushed); a TV has no button (the remote has Back). It
// starts at the top of the screen and keeps clear of the status bar itself.
import { useContext, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { EntryContext, usePushed } from '../nav';
import { goBack } from '../shell/Stack';
import { shellStrings } from '../shell/strings';
import { Surface } from '../platform';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { useLift } from './motion';
import { MotionPressable, Ring, usePress } from './press';
import { color, scheme, scrim, useChrome, useUi, type Chrome } from './theme';
import { Text } from './Text';

export interface HeaderProps {
  title: string;
  /** Under the title, one line, ash (the source of a group list). */
  subtitle?: string;
  /** ✕ instead of ‹. */
  close?: boolean;
  /** Default: goBack() (the same slide as the edge swipe where the device has one). */
  onBack?(): void;
  /** One small action on the right. */
  right?: ReactNode;
  testID?: string;
}

/** The page's way back on touch, as the device draws its own: a 44 pt glass circle with the chevron (iOS), a 48 dp
 *  arrow with a ripple (Android), the app's round button elsewhere; ✕ for a form. `overArt`: over artwork or video.
 *  Default: goBack(). */
export function BackButton({
  close,
  overArt,
  onPress,
  testID = 'header-back',
}: {
  close?: boolean;
  overArt?: boolean;
  onPress?(): void;
  testID?: string;
}): ReactElement {
  const t = useStrings(shellStrings);
  const c = useChrome();
  const icon = close ? 'close' : c.backIcon;
  const label = close ? t.close : t.back;
  const press = onPress ?? goBack;
  // Every page has its back button: its focus key is the page's own, so a page fading out (shell/Stack.tsx) never
  // unregisters the next page's.
  const focusKey = `${testID}@${useContext(EntryContext)}`;
  if (c.idiom === 'plain')
    return (
      <IconButton
        icon={icon}
        label={label}
        onPress={press}
        focusKey={focusKey}
        testID={testID}
        size={44}
        {...(overArt ? { overVideo: true } : {})}
      />
    );
  return (
    <ChromeButton
      c={c}
      icon={icon}
      label={label}
      onPress={press}
      testID={testID}
      focusKey={focusKey}
      overArt={!!overArt}
    />
  );
}

/** A round button of the device's chrome (apple or material idiom), the size of its back button: a glass circle on
 *  iOS, a tonal disc over art on Android. `glyph`: the icon's size (default the back chevron's). */
export function ChromeButton({
  c,
  icon,
  label,
  onPress,
  testID,
  focusKey,
  overArt,
  glyph,
}: {
  c: Chrome;
  icon: IconName;
  label: string;
  onPress(): void;
  testID: string;
  /** Default: the test id. */
  focusKey?: string;
  overArt: boolean;
  glyph?: number;
}): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, press, onPressIn, onPressOut } = usePress({ onPress, focusKey: focusKey ?? testID });
  const moved = useLift(u, focused, pressed);
  const d = c.backSize;
  const round = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, borderRadius: d / 2 };
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="borderless"
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={[{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }, moved as object]}
    >
      {c.idiom === 'apple' ? (
        <Surface
          fill={c.colors.chrome}
          interactive
          scheme={scheme()}
          {...(overArt ? { tint: scrim(0.25) } : {})}
          style={round}
        />
      ) : overArt ? (
        // Material: transparent, with a tonal disc over art so the arrow stays legible.
        <View style={[round, { backgroundColor: c.colors.chrome, opacity: 0.7 }]} />
      ) : null}
      {/* A view of its own: it paints over the disc behind it on every renderer (a bare svg would not). */}
      <View>
        <Icon name={icon} size={glyph ?? (c.idiom === 'apple' ? 18 : 24)} color={color.bone} />
      </View>
      <Ring u={u} radius={d / 2} on={focused} />
    </MotionPressable>
  );
}

export function Header({ title, subtitle, close, onBack, right, testID }: HeaderProps): ReactElement {
  const u = useUi();
  const c = useChrome();
  const insets = useSafeAreaInsets();
  const deep = usePushed();
  const sub = subtitle ? (
    <Text variant="caption" tone="ash" numberOfLines={1}>
      {subtitle}
    </Text>
  ) : null;
  if (u.tv)
    return (
      <View
        style={{ flexDirection: 'row', alignItems: 'flex-end', paddingTop: u.px(72), marginBottom: u.px(32) }}
        testID={testID}
      >
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={1}>
            {title}
          </Text>
          {sub}
        </View>
        {right}
      </View>
    );
  // Material's small top app bar is 64 dp.
  const height = u.stacked ? (c.idiom === 'material' ? 64 : 56) : u.px(96);
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', paddingTop: insets.top, height: height + insets.top }}
      testID={testID}
    >
      {deep || onBack ? (
        <View style={{ marginRight: u.stacked ? 8 : u.px(16) }}>
          <BackButton {...(close ? { close } : {})} {...(onBack ? { onPress: onBack } : {})} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text variant="heading" numberOfLines={1}>
          {title}
        </Text>
        {sub}
      </View>
      {right}
    </View>
  );
}
