// A screen's header. On touch a back button (‹, or ✕ for a form, which is a task to finish or leave) sits before the
// title whenever its page sits above the root of its own stack (usePushed); a TV has no button (the remote has Back). It
// starts at the top of the screen and keeps clear of the status bar itself.
import { useContext, type ReactElement, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { EntryContext, usePushed } from '../nav';
import { goBack } from '../shell/Stack';
import { shellStrings } from '../shell/strings';
import { Surface } from '../platform';
import { Brush } from './Brush';
import { ScrollPage, ringRoom } from './ScrollPage';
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
        overVideo={overArt}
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
  const { ref, focused, pressed, press, onPressIn, onPressOut, onHoverIn, onHoverOut } = usePress({
    onPress,
    focusKey: focusKey ?? testID,
  });
  const moved = useLift(u, focused, pressed);
  const d = c.backSize;
  const round = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, borderRadius: d / 2 };
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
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
          fill={color.stone}
          interactive
          scheme={scheme()}
          tint={overArt ? scrim(0.25) : undefined}
          style={round}
        />
      ) : overArt ? (
        // Material: transparent, with a tonal disc over art so the arrow stays legible.
        <View style={[round, { backgroundColor: color.stone, opacity: 0.7 }]} />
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
        <View style={{ marginRight: u.size(8, 16) }}>
          <BackButton close={close} onPress={onBack} />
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

/** A page's title (docs/design.md › Texture): the title, and under it the brush rule as wide as the column (12 pt on
 *  phones, 10 px on wide screens, in the text colour); a 1 px line on a TV. */
export function PageTitle({
  title,
  right,
  style,
  testID,
}: {
  title: string;
  /** On the title's line, over the rule (Sport's days). */
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): ReactElement {
  const u = useUi();
  return (
    <View style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="title" numberOfLines={1} accessibilityRole="header" testID={testID} style={{ flexShrink: 1 }}>
          {title}
        </Text>
        {right}
      </View>
      {u.tv ? (
        <View style={{ height: 1, marginTop: u.px(12), backgroundColor: color.hairline }} />
      ) : (
        <View style={{ marginTop: u.size(2, 6) }} testID="page-rule">
          <Brush kind="rule" width="100%" height={u.size(12, 10)} color={color.bone} />
        </View>
      )}
    </View>
  );
}

/** A pushed page with no header (a person, a service). Touch screens have no Back key on iOS: a bar above the page on a
 *  phone, the button at the top left on wide screens (as the title page); a TV has the remote's Back. The page stays at
 *  its top while the focused row fits there. `top`, `bottom`: the frame's. */
export function BackPage({
  top,
  bottom,
  testID,
  children,
}: {
  top: number;
  bottom: number;
  testID: string;
  children: ReactNode;
}): ReactElement {
  const u = useUi();
  return (
    <View style={{ flex: 1 }} testID={testID}>
      {u.stacked ? (
        <View style={{ height: top + 56, paddingTop: top, paddingLeft: u.gutter, justifyContent: 'center' }}>
          <BackButton />
        </View>
      ) : null}
      <ScrollPage
        keepTop
        bleed
        contentStyle={{
          paddingTop: u.stacked ? 0 : top + Math.max(u.px(64), u.tv ? 0 : ringRoom(u) + 52),
          paddingBottom: bottom + u.size(24, 64),
        }}
      >
        {children}
      </ScrollPage>
      {u.tv || u.stacked ? null : (
        <View style={{ position: 'absolute', top: top + ringRoom(u), left: 12 }}>
          <BackButton />
        </View>
      )}
    </View>
  );
}
