// What a screen shows when it has nothing yet: an icon in a round tile, a title, one ash line saying what to do, and at
// most one primary button (and a quieter one beside it), centred in the space the screen gives it (on the screen's
// gutter), or in a page, a sheet or a card that has its own. `side` lays it out as a card among rows on wide screens:
// the tile on the left, the text and buttons beside it.
import type { ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { FocusGroup } from './press';
import { color, useUi, veil } from './theme';
import { Text } from './Text';

export interface EmptyStateAction {
  label: string;
  icon?: IconName;
  focusKey: string;
  testID?: string;
  onPress(): void;
}

export interface EmptyStateProps {
  title: string;
  body?: string;
  icon: IconName;
  action?: EmptyStateAction;
  /** A second, quieter button after the primary one ("Not now"). */
  secondary?: EmptyStateAction;
  /** In a page or a sheet: its height and its gutter are theirs. */
  inline?: boolean;
  /** A card among rows: on wide screens the tile on the left, the text and buttons beside it, left-aligned; on phones a
   *  tighter column. */
  side?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const CENTER = { textAlign: 'center' } as const;

const button = (a: EmptyStateAction, primary: boolean): ReactElement => (
  <Button
    primary={primary}
    label={a.label}
    focusKey={a.focusKey}
    onPress={a.onPress}
    {...(a.icon ? { icon: a.icon } : {})}
    {...(a.testID ? { testID: a.testID } : {})}
  />
);

export function EmptyState({
  title,
  body,
  icon,
  action,
  secondary,
  inline,
  side,
  style,
  testID,
}: EmptyStateProps): ReactElement {
  const u = useUi();
  const row = !!side && !u.stacked;
  const tile = u.stacked ? (side ? 56 : 88) : u.px(row ? 128 : 176);
  const space = u.stacked ? (side ? 16 : 24) : u.px(row ? 32 : 48);
  const text = row ? null : CENTER;
  // The title, the line and the buttons: under the tile, or beside it.
  const words = (
    <>
      <Text variant="title" accessibilityRole="header" style={text}>
        {title}
      </Text>
      {body ? (
        <Text
          variant="body"
          tone="ash"
          style={[{ marginTop: u.stacked ? 8 : u.px(16), maxWidth: u.stacked ? 300 : u.px(820) }, text]}
        >
          {body}
        </Text>
      ) : null}
      {action ? (
        <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? space : u.px(row ? 28 : 48) }}>
          {button(action, true)}
          {secondary ? (
            <>
              <View style={{ width: u.stacked ? 10 : u.px(20) }} />
              {button(secondary, false)}
            </>
          ) : null}
        </FocusGroup>
      ) : null}
    </>
  );
  return (
    <View
      style={[
        row
          ? { flexDirection: 'row', alignItems: 'center' }
          : { alignItems: 'center', justifyContent: 'center', paddingBottom: side ? 0 : u.stacked ? 48 : u.px(96) },
        inline || row ? null : { flex: 1, paddingHorizontal: u.gutter },
        style,
      ]}
      testID={testID}
    >
      <View
        style={{
          width: tile,
          height: tile,
          borderRadius: tile / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.stone,
          borderWidth: 1,
          borderColor: veil(0.08),
          ...(row ? { marginRight: space } : { marginBottom: space }),
        }}
      >
        <Icon name={icon} size={tile * 0.44} color={color.sky} />
      </View>
      {row ? <View style={{ flex: 1, alignItems: 'flex-start' }}>{words}</View> : words}
    </View>
  );
}
