// What a screen shows when it has nothing yet (docs/design.md › Moods and states): the monk in a mood (`mood`: No
// sources is Still with the red Play, not an error) or, for a list's own empty state, an icon disc (`icon`: raised
// fill, line edge, a text-coloured icon); then a title, one text2 line saying what to do and at most one primary
// button, centred in the space the screen gives it (on the screen's gutter), or in a page, a sheet or a card that has
// its own. The monk's ensō is wiped in the first time an empty state shows in a session (once per title).
import type { ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Mark, type Mood } from './Mark';
import { FocusGroup } from './press';
import { color, surface, useUi } from './theme';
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
  const tile = small ? u.size(48, 72) : u.size(88, 176);
  const space = small ? u.size(12, 24) : u.size(24, 48);
  const first = !!mood && !shown.has(title);
  if (mood) shown.add(title);
  return (
    <View
      style={[
        { alignItems: 'center', justifyContent: 'center', paddingBottom: small ? space : u.size(48, 96) },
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
        <Text variant="body" tone="ash" style={[{ marginTop: u.size(8, 16), maxWidth: u.size(300, 820) }, CENTER]}>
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
  retry,
  onRetry,
  style,
  testID,
}: {
  mood: Mood;
  text: string;
  /** The button under it, and what it does. */
  retry: string;
  onRetry(): void;
  style?: StyleProp<ViewStyle>;
  testID: string;
}): ReactElement {
  const u = useUi();
  return (
    <View style={style} testID={testID}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          maxWidth: u.stacked ? '100%' : u.px(900),
          paddingVertical: u.size(10, 18),
          paddingLeft: u.size(10, 18),
          paddingRight: u.size(16, 32),
          borderRadius: u.radius.panel,
          ...surface(),
        }}
      >
        <View style={{ marginRight: u.size(10, 16) }}>
          <Mark mood={mood} size={u.size(29, 48)} />
        </View>
        <Text variant="body" style={{ flexShrink: 1 }}>
          {text}
        </Text>
      </View>
      <FocusGroup style={{ flexDirection: 'row', marginTop: u.size(12, 24) }}>
        <Button
          icon="refresh"
          label={retry}
          focusKey={`${testID}-retry`}
          testID={`${testID}-retry`}
          onPress={onRetry}
        />
      </FocusGroup>
    </View>
  );
}
