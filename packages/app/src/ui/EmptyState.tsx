// What a screen shows when it has nothing yet: a title, one ash line saying what to do, and at most one primary button.
// It sits on the screen's gutter, where every other screen starts its title. With an icon it is a whole screen's state:
// the icon in a round tile, centred in the space the screen gives it.
import type { ReactElement, ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { FocusGroup } from './press';
import { color, useUi, veil } from './theme';
import { Text } from './Text';

export interface EmptyStateProps {
  title: string;
  body?: string;
  /** A whole screen with nothing in it: centred, under this icon. */
  icon?: IconName;
  action?: { label: string; icon?: IconName; focusKey: string; testID?: string; onPress(): void };
  /** Under the text (skeletons while loading). */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function EmptyState({ title, body, icon, action, children, style, testID }: EmptyStateProps): ReactElement {
  const u = useUi();
  const tile = u.stacked ? 88 : u.px(176);
  const center = icon ? ({ textAlign: 'center' } as const) : null;
  return (
    <View
      style={[
        { paddingHorizontal: u.gutter },
        icon
          ? { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: u.stacked ? 48 : u.px(96) }
          : null,
        style,
      ]}
      testID={testID}
    >
      {icon ? (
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
      ) : null}
      <Text variant="title" accessibilityRole="header" style={center}>
        {title}
      </Text>
      {body ? (
        <Text
          variant="body"
          tone="ash"
          style={[
            {
              marginTop: u.stacked ? 8 : u.px(16),
              maxWidth: icon ? (u.stacked ? 300 : u.px(820)) : u.stacked ? undefined : u.px(900),
            },
            center,
          ]}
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
      {children}
    </View>
  );
}
