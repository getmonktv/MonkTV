// What a screen shows when it has nothing yet: a title, one ash line saying what to do, and at most one primary button.
// It sits on the screen's gutter, where every other screen starts its title.
import type { ReactElement, ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';
import type { IconName } from './Icon';
import { FocusGroup } from './press';
import { useUi } from './theme';
import { Text } from './Text';

export interface EmptyStateProps {
  title: string;
  body?: string;
  action?: { label: string; icon?: IconName; focusKey: string; testID?: string; onPress(): void };
  /** Under the text (skeletons while loading). */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function EmptyState({ title, body, action, children, style, testID }: EmptyStateProps): ReactElement {
  const u = useUi();
  return (
    <View style={[{ paddingHorizontal: u.gutter }, style]} testID={testID}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {body ? (
        <Text
          variant="body"
          tone="ash"
          style={{ marginTop: u.stacked ? 6 : u.px(12), maxWidth: u.stacked ? undefined : u.px(900) }}
        >
          {body}
        </Text>
      ) : null}
      {action ? (
        <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 20 : u.px(40) }}>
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
