// What a screen shows when it has nothing yet (docs/design.md › Moods and states): the monk in a mood (`mood`: No
// sources is Still with the red Play, not an error) or, for a list's own empty state, ARVIO's icon disc (`icon`: raised
// fill, line edge, a text-coloured icon); then a title, one text2 line saying what to do and at most one primary
// button, centred in the space the screen gives it (on the screen's gutter), or in a page, a sheet or a card that has
// its own. The monk's ensō is wiped in the first time an empty state shows in a session (once per title).
import type { ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Mark, type Mood } from './Mark';
import { FocusGroup } from './press';
import { color, useUi } from './theme';
import { Text } from './Text';

interface EmptyStateAction {
  label: string;
  icon?: IconName;
  focusKey: string;
  testID?: string;
  onPress(): void;
}

type EmptyStateProps = {
  title: string;
  body?: string;
  action?: EmptyStateAction;
  /** In a page or a sheet: its height and its gutter are theirs. */
  inline?: boolean;
  /** Among other content (a sheet's list): the monk 48 / 72 and a heading. */
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
} & ({ mood: Mood; icon?: undefined } | { icon: IconName; mood?: undefined });

const CENTER = { textAlign: 'center' } as const;
/** Titles whose empty state already showed this session: the wipe plays once. */
const shown = new Set<string>();

export function EmptyState({
  title,
  body,
  icon,
  mood,
  action,
  inline,
  small,
  style,
  testID,
}: EmptyStateProps): ReactElement {
  const u = useUi();
  const tile = small ? (u.stacked ? 48 : u.px(72)) : u.stacked ? 88 : u.px(176);
  const space = small ? (u.stacked ? 12 : u.px(24)) : u.stacked ? 24 : u.px(48);
  const first = !!mood && !shown.has(title);
  if (mood) shown.add(title);
  return (
    <View
      style={[
        { alignItems: 'center', justifyContent: 'center', paddingBottom: small ? space : u.stacked ? 48 : u.px(96) },
        inline ? null : { flex: 1, paddingHorizontal: u.gutter },
        style,
      ]}
      testID={testID}
    >
      <View style={{ marginBottom: space }}>
        {mood ? (
          <Mark mood={mood} size={tile} wipe={first && !u.low} />
        ) : (
          <View
            style={{
              width: tile,
              height: tile,
              borderRadius: tile / 2,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: color.card,
              borderWidth: 1,
              borderColor: color.hairline,
            }}
          >
            <Icon name={icon!} size={tile * 0.44} color={color.bone} />
          </View>
        )}
      </View>
      <Text variant={small ? 'heading' : 'title'} accessibilityRole="header" style={CENTER}>
        {title}
      </Text>
      {body ? (
        <Text
          variant="body"
          tone="ash"
          style={[{ marginTop: u.stacked ? 8 : u.px(16), maxWidth: u.stacked ? 300 : u.px(820) }, CENTER]}
        >
          {body}
        </Text>
      ) : null}
      {action ? (
        <FocusGroup style={{ flexDirection: 'row', marginTop: space }}>
          <Button
            primary
            label={action.label}
            focusKey={action.focusKey}
            onPress={action.onPress}
            icon={action.icon}
            testID={action.testID}
          />
        </FocusGroup>
      ) : null}
    </View>
  );
}

/** One line the app says about itself in a page (docs/design.md › Catalogue failed): the small monk in a mood before
 *  it, on a surface with its line edge, as wide as its text. */
export function Notice({
  mood,
  text,
  style,
  testID,
}: {
  mood: Mood;
  text: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): ReactElement {
  const u = useUi();
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          maxWidth: u.stacked ? '100%' : u.px(900),
          paddingVertical: u.stacked ? 10 : u.px(18),
          paddingLeft: u.stacked ? 10 : u.px(18),
          paddingRight: u.stacked ? 16 : u.px(32),
          borderRadius: u.radius.panel,
          backgroundColor: color.stone,
          borderWidth: 1,
          borderColor: color.hairline,
        },
        style,
      ]}
      testID={testID}
    >
      <View style={{ marginRight: u.stacked ? 10 : u.px(16) }}>
        <Mark mood={mood} size={u.stacked ? 29 : u.px(48)} small />
      </View>
      <Text variant="body" style={{ flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}
