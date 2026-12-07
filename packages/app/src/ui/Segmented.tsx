// A choice between a few views (Channels | Guide), docs/design.md › Segmented: a wash track with a line edge (the
// system's glass on iOS 26), the chosen option a surface pill with a 1.5 px text edge and text, the others text2; a
// remote's focus fills the option solid with the ring. Each option is a Focusable as tall as the track (44 pt on touch),
// so touch, the mouse and the remote pick it the same way. When every option has an icon, the track shows icons only
// and each label is what assistive technology reads.
import type { ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Surface, platform } from '../platform';
import { Icon, type IconName } from './Icon';
import { MotionView, useTo } from './motion';
import { FocusGroup, Focusable } from './press';
import { Inverted, color, font, scheme, useUi } from './theme';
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
          backgroundColor: color.stone,
          borderWidth: 1.5,
          borderColor: color.bone,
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
  hug,
  style,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange(id: T): void;
  focusKey?: string;
  /** Each option as wide as its label (in a chip row), instead of sharing the width. */
  hug?: boolean;
  style?: StyleProp<ViewStyle>;
}): ReactElement {
  const u = useUi();
  const icons = options.every((o) => !!o.icon);
  const h = u.stacked ? u.button : u.px(56);
  const pad = u.stacked ? 3 : u.px(4);
  return (
    // The remote enters on the chosen option.
    <FocusGroup focusKey={focusKey} preferred={focusKey && `${focusKey}-${value}`} style={style}>
      <Surface
        fill={color.wash}
        scheme={scheme()}
        style={[
          { flexDirection: 'row', height: h, paddingHorizontal: pad, borderRadius: u.radius.control },
          { borderWidth: 1, borderColor: color.hairline },
          icons || hug ? { alignSelf: 'flex-start' } : null,
        ]}
      >
        <View
          style={icons || hug ? { flexDirection: 'row' } : { flex: 1, flexDirection: 'row' }}
          accessibilityRole="tablist"
        >
          {options.map((o) => {
            const on = o.id === value;
            return (
              <Focusable
                key={o.id}
                focusKey={focusKey && `${focusKey}-${o.id}`}
                onPress={() => {
                  if (on) return;
                  platform.haptic?.('select');
                  onChange(o.id);
                }}
                role="tab"
                checked={on}
                label={o.label}
                ringRadius={u.radius.control}
                lift={false}
                holds
                focusStyle={u.tv ? { backgroundColor: color.solid } : null}
                testID={o.testID}
                style={[
                  { paddingVertical: pad, borderRadius: u.radius.control },
                  icons ? { width: u.stacked ? 52 : u.px(88) } : hug ? null : { flex: 1 },
                ]}
              >
                {(focused) => (
                  <Inverted.Provider value={u.tv && focused}>
                    <View
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingHorizontal: icons ? 0 : u.stacked ? 14 : u.px(28),
                        borderRadius: u.radius.control,
                      }}
                    >
                      <Pill on={on && !(u.tv && focused)} radius={u.radius.control} />
                      {o.icon && icons ? (
                        // A View, not the bare icon: on the DOM the absolute pill paints over unpositioned content.
                        <View>
                          <Icon
                            name={o.icon}
                            size={u.stacked ? 22 : u.px(32)}
                            color={u.tv && focused ? color.onSolid : on ? color.bone : color.ash}
                          />
                        </View>
                      ) : (
                        <Text
                          variant="caption"
                          tone={on || (u.tv && focused) ? 'bone' : 'ash'}
                          numberOfLines={1}
                          style={font('600')}
                        >
                          {o.label}
                        </Text>
                      )}
                    </View>
                  </Inverted.Provider>
                )}
              </Focusable>
            );
          })}
        </View>
      </Surface>
    </FocusGroup>
  );
}
