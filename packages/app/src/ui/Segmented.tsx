// A choice between a few views (Channels | Guide): a pill track on stone, the chosen option bone with ink text. Each
// option is a Focusable as tall as the track (44 pt on touch), so touch, the mouse and the remote pick it the same way.
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { FocusGroup, Focusable } from './press';
import { color, useUi } from './theme';
import { Text } from './Text';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  testID?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  focusKey,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange(id: T): void;
  focusKey?: string;
}): ReactElement {
  const u = useUi();
  const h = u.stacked ? u.button : u.px(56);
  const pad = u.stacked ? 3 : u.px(4);
  return (
    <FocusGroup {...(focusKey ? { focusKey } : {})}>
      <View
        style={{
          flexDirection: 'row',
          height: h,
          paddingHorizontal: pad,
          borderRadius: u.radius.pill,
          backgroundColor: color.stone,
        }}
        accessibilityRole="tablist"
      >
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Focusable
              key={o.id}
              {...(focusKey ? { focusKey: `${focusKey}-${o.id}` } : {})}
              onPress={() => {
                if (!on) onChange(o.id);
              }}
              role="tab"
              checked={on}
              label={o.label}
              ringRadius={u.radius.pill}
              lift={false}
              {...(o.testID ? { testID: o.testID } : {})}
              style={{ flex: 1, paddingVertical: pad, borderRadius: u.radius.pill }}
            >
              <View
                style={{
                  flex: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: u.stacked ? 14 : u.px(28),
                  borderRadius: u.radius.pill,
                  backgroundColor: on ? color.bone : 'transparent',
                }}
              >
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: on ? color.ink : color.bone, fontWeight: '600' }}
                >
                  {o.label}
                </Text>
              </View>
            </Focusable>
          );
        })}
      </View>
    </FocusGroup>
  );
}
