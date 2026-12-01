// A stand-in for a screen that is not built yet: its name, a line of text and one focusable button.
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';
import { nav } from '../nav';
import { Button, FocusGroup, Text } from '../ui';
import { useFrame, useInitialFocus } from './screen';

export function Placeholder({
  id,
  title,
  body,
  back,
  children,
}: {
  id: string;
  title: string;
  body?: string;
  back: string;
  children?: ReactNode;
}): ReactElement {
  const { u, top, bottom } = useFrame();
  useInitialFocus(`${id}-back`);
  return (
    <View
      style={{
        flex: 1,
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
        paddingTop: top + (u.stacked ? 24 : u.px(96)),
        paddingBottom: bottom,
      }}
      testID={`screen-${id}`}
    >
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {body ? (
        <Text
          variant="body"
          tone="ash"
          style={{ marginTop: u.stacked ? 8 : u.px(16), maxWidth: u.stacked ? undefined : u.px(1000) }}
        >
          {body}
        </Text>
      ) : null}
      {children}
      <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 20 : u.px(40) }}>
        <Button
          icon="back"
          label={back}
          focusKey={`${id}-back`}
          onPress={() => {
            if (nav.getState().stack.length > 1) nav.back();
          }}
        />
      </FocusGroup>
    </View>
  );
}
