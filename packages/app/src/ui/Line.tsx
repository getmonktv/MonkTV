// A full-width line on stone: an icon, a name (and a note), then a value, a switch, a check or a chevron (it opens a
// page). Settings, choice lists and the player's audio and subtitle sheet use it. Also the on/off Switch it draws.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Focusable } from './press';
import { color, themed, transition, useUi, veil } from './theme';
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
      backgroundColor: color.stone,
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
    check: { width: u.stacked ? 22 : u.px(32), marginLeft: gap },
    icon: u.stacked ? 22 : u.px(36),
    chevron: u.stacked ? 18 : u.px(28),
  };
});

/** The on/off track. On is bone with an ink knob; off is a faint track with an ash knob. */
export function Switch({ on }: { on: boolean }): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  return (
    <View style={[st.track, { backgroundColor: on ? color.bone : veil(0.16) }]}>
      <View
        style={[
          st.knob,
          {
            marginLeft: st.knobInset,
            backgroundColor: on ? color.ink : color.ash,
            transform: [{ translateX: on ? st.knobTravel : 0 }],
          },
          transition(u, 'transform'),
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
      onPress={onPress}
      ringRadius={u.radius.panel}
      style={[st.line, dim ? { opacity: 0.5 } : null]}
      label={a11y}
      role={checked !== undefined ? 'switch' : 'button'}
      {...(checked !== undefined ? { checked } : {})}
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
          {selected ? <Icon name="check" size={u.stacked ? 22 : u.px(32)} color={color.bone} /> : null}
        </View>
      ) : null}
    </Focusable>
  );
});
