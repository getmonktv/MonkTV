// A screen's header. On touch a back button (‹, or ✕ for a form, which is a task to finish or leave) sits before the
// title whenever there is somewhere to go back to; a TV has no button (the remote has Back). It starts at the top of the
// screen and keeps clear of the status bar itself.
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../i18n';
import { useNav } from '../nav';
import { goBack } from '../shell/Stack';
import { shellStrings } from '../shell/strings';
import { IconButton } from './IconButton';
import { useChrome, useUi } from './theme';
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

/** The page's way back on touch: the idiom's glyph (‹, or Android's arrow), or ✕ for a form. `overArt`: over artwork
 *  or video. Default: goBack(). */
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
  return (
    <IconButton
      icon={close ? 'close' : c.backIcon}
      label={close ? t.close : t.back}
      onPress={onPress ?? goBack}
      focusKey={testID}
      testID={testID}
      size={44}
      {...(overArt ? { overVideo: true } : {})}
    />
  );
}

export function Header({ title, subtitle, close, onBack, right, testID }: HeaderProps): ReactElement {
  const u = useUi();
  const insets = useSafeAreaInsets();
  const deep = useNav((s) => s.stack.length > 1);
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
  const height = u.stacked ? 56 : u.px(96);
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
