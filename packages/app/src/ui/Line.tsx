// A full-width line on a card (a translucent fill with a hairline edge; lighter with the focus, which never moves it):
// an icon, a name (and a note), then a value, a switch, a check or a chevron (it opens a page). Settings, choice lists and the player's audio and subtitle sheet use it. Also the on/off Switch it draws.
import { memo, type ReactElement } from 'react';
import { Switch as RNSwitch, View } from 'react-native';
import { platform } from '../platform';
import { Icon, type IconName } from './Icon';
import { MotionView, useTo } from './motion';
import { Focusable } from './press';
import { accentFill, color, surface, themed, useChrome, useUi, veil } from './theme';
import { Text, type Tone } from './Text';

export const lineStyles = themed((u) => {
  const gap = u.stacked ? 10 : u.px(16);
  const switchW = u.stacked ? 44 : u.px(72),
    switchH = u.stacked ? 26 : u.px(40);
  const knob = switchH - (u.stacked ? 6 : u.px(10));
  return {
    gap,
    line: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      minHeight: u.stacked ? 56 : u.px(88),
      paddingHorizontal: u.stacked ? 16 : u.px(32),
      paddingVertical: u.stacked ? 10 : u.px(16),
      marginBottom: u.stacked ? 8 : u.px(12),
      borderRadius: u.radius.panel,
      ...surface(color, true),
    },
    lineText: { flex: 1, minWidth: 0, marginRight: gap },
    value: { flexShrink: 1, maxWidth: '50%' as const, textAlign: 'right' as const },
    track: {
      width: switchW,
      height: switchH,
      borderRadius: u.radius.pill,
      justifyContent: 'center' as const,
      flexShrink: 0,
    },
    knob: { width: knob, height: knob, borderRadius: u.radius.pill },
    switchW,
    knobTravel: switchW - knob - (switchH - knob),
    knobInset: (switchH - knob) / 2,
    focused: { backgroundColor: color.cardFocus },
    check: { width: u.stacked ? 22 : u.px(32), marginLeft: gap },
    icon: u.stacked ? 22 : u.px(36),
    chevron: u.stacked ? 18 : u.px(28),
  };
});

/** The on/off switch the device draws: the system's own on iOS (UISwitch, glass on iOS 26), Material 3's geometry on
 *  Android, the app's track elsewhere. Only a picture: the line around it is the control (role switch). */
export function Switch({ on }: { on: boolean }): ReactElement {
  const kind = useChrome().switch;
  return kind === 'system' ? <SystemSwitch on={on} /> : kind === 'm3' ? <M3Switch on={on} /> : <PlainSwitch on={on} />;
}

/** Hidden from assistive technology: the line already says what it is and whether it is on. */
const PICTURE = { 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' } as const;

function SystemSwitch({ on }: { on: boolean }): ReactElement {
  return (
    <View style={{ flexShrink: 0, pointerEvents: 'none' }} testID="switch" {...PICTURE}>
      <RNSwitch value={on} ios_backgroundColor={veil(0.16)} trackColor={{ false: veil(0.16), true: color.accent }} />
    </View>
  );
}

/** Material 3: a 52×32 track, outlined when off; the thumb grows from 16 to 24 dp as it moves (a transform). */
function M3Switch({ on }: { on: boolean }): ReactElement {
  const c = useChrome();
  const thumb = useTo({ x: on ? 20 : 0, scale: on ? 1 : 16 / 24 });
  return (
    <View
      style={{
        width: 52,
        height: 32,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: on ? color.accent : c.colors.outline,
        backgroundColor: on ? color.accent : c.colors.chrome,
        flexShrink: 0,
      }}
      testID="switch"
      {...PICTURE}
    >
      <MotionView
        style={[
          { position: 'absolute', left: 2, top: 2, width: 24, height: 24, borderRadius: 12 },
          { backgroundColor: on ? color.onAccent : c.colors.outline },
          thumb as object,
        ]}
      />
    </View>
  );
}

/** The app's track: on is the accent with an onAccent knob; off is a faint track with an ash knob. */
function PlainSwitch({ on }: { on: boolean }): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const knob = useTo({ x: on ? st.knobTravel : 0 });
  return (
    <View style={[st.track, on ? accentFill() : { backgroundColor: veil(0.16) }]} testID="switch" {...PICTURE}>
      <MotionView
        style={[
          st.knob,
          { marginLeft: st.knobInset, backgroundColor: on ? color.onAccent : color.ash },
          knob as object,
        ]}
      />
    </View>
  );
}

export interface LineProps {
  label: string;
  note?: string;
  /** Before the label. */
  icon?: IconName;
  /** Shown on the right (a choice). */
  value?: string;
  /** The value's colour (ember: something to check). Default ash. */
  valueTone?: Tone;
  /** It opens a page or a dialog: a chevron on the right. */
  chevron?: boolean;
  /** Nothing happens now (an update that is running): faded, still focusable. */
  dim?: boolean;
  /** A switch on the right. */
  checked?: boolean;
  /** A check mark on the right (an option of a list). */
  selected?: boolean;
  onPress(): void;
  focusKey?: string;
  testID?: string;
}

/** A switch's press: the system's selection tick, then the change. */
const toggled =
  (onPress: () => void): (() => void) =>
  () => {
    platform.haptic?.('select');
    onPress();
  };

export const Line = memo(function Line({
  label,
  note,
  icon,
  value,
  valueTone = 'ash',
  chevron,
  dim,
  checked,
  selected,
  onPress,
  focusKey,
  testID,
}: LineProps): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const a11y = checked !== undefined ? `${label}` : value ? `${label}: ${value}` : label;
  return (
    <Focusable
      // A switch ticks as it turns, as the system's own do.
      onPress={checked === undefined ? onPress : toggled(onPress)}
      ringRadius={u.radius.panel}
      ripple="bounded"
      lift={false}
      style={[st.line, dim ? { opacity: 0.5 } : null]}
      focusStyle={st.focused}
      label={a11y}
      role={checked !== undefined ? 'switch' : 'button'}
      {...(checked !== undefined ? { checked } : {})}
      {...(selected !== undefined ? { selected } : {})}
      {...(focusKey ? { focusKey } : {})}
      {...(testID ? { testID } : {})}
    >
      {icon ? (
        <View style={{ marginRight: st.gap + (u.stacked ? 2 : u.px(4)) }}>
          <Icon name={icon} size={st.icon} color={color.bone} />
        </View>
      ) : null}
      <View style={st.lineText}>
        <Text variant="body" numberOfLines={2} style={{ fontWeight: '500' }}>
          {label}
        </Text>
        {note ? (
          <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 2 : u.px(4) }}>
            {note}
          </Text>
        ) : null}
      </View>
      {value !== undefined ? (
        <Text variant="body" tone={valueTone} numberOfLines={1} style={st.value}>
          {value}
        </Text>
      ) : null}
      {chevron ? (
        <View style={{ marginLeft: st.gap / 2, marginRight: u.stacked ? -4 : -u.px(6) }}>
          <Icon name="chevron-right" size={st.chevron} color={color.ash} />
        </View>
      ) : null}
      {checked !== undefined ? <Switch on={checked} /> : null}
      {selected !== undefined ? (
        <View style={st.check}>
          {selected ? <Icon name="check" size={u.stacked ? 22 : u.px(32)} color={color.accent} /> : null}
        </View>
      ) : null}
    </Focusable>
  );
});
