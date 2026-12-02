// A choice between a few views (Channels | Guide): a pill track on the chrome's surface (glass where the device has
// it), the chosen option bone with ink text or icon. Each option is a Focusable as tall as the track (44 pt on touch),
// so touch, the mouse and the remote pick it the same way. When every option has an icon, the track shows icons only
// and each label is what assistive technology reads.
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { Surface } from '../platform';
import { Icon, type IconName } from './Icon';
import { MotionView, useTo } from './motion';
import { FocusGroup, Focusable } from './press';
import { color, useUi } from './theme';
import { Text } from './Text';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: IconName;
  testID?: string;
}

/** The chosen option's pill: it fades in and out with the choice. */
function Pill({ on, radius }: { on: boolean; radius: number }): ReactElement {
  const fade = useTo({ opacity: on ? 1 : 0 });
  return (
    <MotionView
      style={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          borderRadius: radius,
          backgroundColor: color.bone,
        },
        fade as object,
      ]}
    />
  );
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
  const icons = options.every((o) => !!o.icon);
  const h = u.stacked ? u.button : u.px(56);
  const pad = u.stacked ? 3 : u.px(4);
  return (
    <FocusGroup {...(focusKey ? { focusKey } : {})}>
      <Surface
        fill={color.stone}
        scheme={color.dark ? 'dark' : 'light'}
        style={[
          { flexDirection: 'row', height: h, paddingHorizontal: pad, borderRadius: u.radius.pill },
          icons ? { alignSelf: 'flex-start' } : null,
        ]}
      >
        <View style={icons ? { flexDirection: 'row' } : { flex: 1, flexDirection: 'row' }} accessibilityRole="tablist">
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
                style={[
                  { paddingVertical: pad, borderRadius: u.radius.pill },
                  icons ? { width: u.stacked ? 52 : u.px(88) } : { flex: 1 },
                ]}
              >
                <View
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: icons ? 0 : u.stacked ? 14 : u.px(28),
                    borderRadius: u.radius.pill,
                  }}
                >
                  <Pill on={on} radius={u.radius.pill} />
                  {o.icon && icons ? (
                    // A View, not the bare icon: on the DOM the absolute pill paints over unpositioned content.
                    <View>
                      <Icon name={o.icon} size={u.stacked ? 22 : u.px(32)} color={on ? color.ink : color.bone} />
                    </View>
                  ) : (
                    <Text
                      variant="caption"
                      numberOfLines={1}
                      style={{ color: on ? color.ink : color.bone, fontWeight: '600' }}
                    >
                      {o.label}
                    </Text>
                  )}
                </View>
              </Focusable>
            );
          })}
        </View>
      </Surface>
    </FocusGroup>
  );
}
