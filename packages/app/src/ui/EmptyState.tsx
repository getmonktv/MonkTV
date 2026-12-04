// What a screen shows when it has nothing yet: an icon in a round tile, a title, one ash line saying what to do, and at
// most one primary button, centred in the space the screen gives it (on the screen's gutter), or in a page or a sheet
// that has its own.
import type { ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { FocusGroup } from './press';
import { color, useUi, veil } from './theme';
import { Text } from './Text';

export interface EmptyStateProps {
  title: string;
  body?: string;
  icon: IconName;
  action?: { label: string; icon?: IconName; focusKey: string; testID?: string; onPress(): void };
  /** In a page or a sheet: its height and its gutter are theirs. */
  inline?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const CENTER = { textAlign: 'center' } as const;

export function EmptyState({ title, body, icon, action, inline, style, testID }: EmptyStateProps): ReactElement {
  const u = useUi();
  const tile = u.stacked ? 88 : u.px(176);
  return (
    <View
      style={[
        { alignItems: 'center', justifyContent: 'center', paddingBottom: u.stacked ? 48 : u.px(96) },
        inline ? null : { flex: 1, paddingHorizontal: u.gutter },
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
          marginBottom: u.stacked ? 24 : u.px(48),
        }}
      >
        <Icon name={icon} size={tile * 0.44} color={color.sky} />
      </View>
      <Text variant="title" accessibilityRole="header" style={CENTER}>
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
        <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 24 : u.px(48) }}>
          <Button
            primary
            label={action.label}
            focusKey={action.focusKey}
            onPress={action.onPress}
            {...(action.icon ? { icon: action.icon } : {})}
            {...(action.testID ? { testID: action.testID } : {})}
          />
        </FocusGroup>
      ) : null}
    </View>
  );
}
