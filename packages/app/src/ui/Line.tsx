// A full-width line (docs/design.md › Components: the surface with its line edge, radius panel; a remote's focus
// inverts it to the solid fill with onSolid text and the ring, never moving it): an icon, a name (and a note), then a
// value, a switch, a check or a chevron (it opens a page). Inside a Group it is a band of the block (ui/Group.tsx).
// Settings, choice lists and the player's audio and subtitle sheet use it. Also the on/off Switch it draws, and
// SettingSwitch, a line bound to an on/off setting.
import { memo, type ReactElement, type ReactNode } from 'react';
import { Switch as RNSwitch, View } from 'react-native';
import { platform } from '../platform';
import { settings, useSettings, type Settings } from '../state';
import { Rule, useRowFrame } from './Group';
import { Icon, type IconName } from './Icon';
import { MotionView, useTo } from './motion';
import { Progress } from './Progress';
import { Focusable, Ring } from './press';
import { Inverted, color, font, surface, themed, useChrome, usePalette, useUi } from './theme';
import { Text } from './Text';

export const lineStyles = themed((u) => {
  const gap = u.size(10, 16);
  const switchW = u.size(44, 72),
    switchH = u.size(26, 40);
  const knob = switchH - u.size(6, 10);
  return {
    gap,
    line: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      minHeight: u.size(56, 88),
      paddingHorizontal: u.size(16, 32),
      paddingVertical: u.size(10, 16),
      marginBottom: u.size(8, 12),
      borderRadius: u.radius.panel,
      ...surface(color),
    },
    lineText: { flex: 1, minWidth: 0, marginRight: gap },
    value: { flexShrink: 1, maxWidth: '50%' as const },
    valueRow: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'flex-end' as const },
    track: {
      width: switchW,
      height: switchH,
      borderRadius: u.radius.pill,
      justifyContent: 'center' as const,
      flexShrink: 0,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    knob: { width: knob, height: knob, borderRadius: u.radius.pill },
    switchW,
    knobTravel: switchW - knob - (switchH - knob),
    knobInset: (switchH - knob) / 2,
    focused: { backgroundColor: color.solid, borderColor: color.solid },
    // In a block: over the rows under it (its fill covers their rule; its ring shows whole).
    filledRaised: { backgroundColor: color.solid, borderColor: color.solid, zIndex: 1 },
    check: { width: u.size(22, 32), marginLeft: gap },
    icon: u.size(22, 36),
    chevron: u.size(18, 28),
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

/** UISwitch (glass on iOS 26), tinted with the text colour: on is Ink by day, Paper by night; never the accent. */
function SystemSwitch({ on }: { on: boolean }): ReactElement {
  const p = usePalette();
  return (
    <View style={{ flexShrink: 0, pointerEvents: 'none' }} testID="switch" {...PICTURE}>
      <RNSwitch
        value={on}
        ios_backgroundColor={p.cardFocus}
        trackColor={{ false: p.cardFocus, true: p.solid }}
        thumbColor={on ? p.onSolid : undefined}
      />
    </View>
  );
}

/** Material 3: a 52×32 track, outlined when off; the thumb grows from 16 to 24 dp as it moves (a transform). */
function M3Switch({ on }: { on: boolean }): ReactElement {
  const p = usePalette();
  const thumb = useTo({ x: on ? 20 : 0, scale: on ? 1 : 16 / 24 });
  return (
    <View
      style={{
        width: 52,
        height: 32,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: on ? p.solid : p.line2,
        backgroundColor: on ? p.solid : p.cardFocus,
        flexShrink: 0,
      }}
      testID="switch"
      {...PICTURE}
    >
      <MotionView
        style={[
          { position: 'absolute', left: 2, top: 2, width: 24, height: 24, borderRadius: 12 },
          { backgroundColor: on ? p.onSolid : p.ash },
          thumb as object,
        ]}
      />
    </View>
  );
}

/** The app's track: on is solid with an onSolid knob; off is washHi with a line2 edge and a text2 knob. */
function PlainSwitch({ on }: { on: boolean }): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = lineStyles(u);
  const knob = useTo({ x: on ? st.knobTravel : 0 });
  return (
    <View
      style={[st.track, on ? { backgroundColor: p.solid } : { backgroundColor: p.cardFocus, borderColor: p.line2 }]}
      testID="switch"
      {...PICTURE}
    >
      <MotionView
        style={[st.knob, { marginLeft: st.knobInset, backgroundColor: on ? p.onSolid : p.ash }, knob as object]}
      />
    </View>
  );
}

export interface LineProps {
  label: string;
  /** What a screen reader says, where the label is short. */
  a11y?: string;
  note?: string;
  /** The note's lines at most (all of it otherwise). */
  noteLines?: number;
  /** 0..1: a bar between the label and the note (a download). */
  progress?: number;
  /** Before the label. */
  icon?: IconName;
  /** In the icon's place: an avatar. */
  lead?: ReactNode;
  /** After the value: an avatar, a lock. */
  tail?: ReactNode;
  /** Shown on the right (a choice). */
  value?: string;
  /** The value needs checking: text colour, weight 600, after the info icon; never a colour. */
  attention?: boolean;
  /** It opens a page or a dialog: a chevron on the right; 'down': it shows more rows here. */
  chevron?: boolean | 'down';
  /** Nothing happens now (an update that is running): text2, still focusable; OK visibly does nothing. */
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
  a11y,
  note,
  noteLines,
  progress,
  icon,
  lead,
  tail,
  value,
  attention,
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
  const frame = useRowFrame();
  const fills = u.tv && !dim;
  return (
    <Focusable
      // A switch ticks as it turns, as the system's own do.
      onPress={checked === undefined ? onPress : toggled(onPress)}
      ringRadius={frame.corners}
      ripple="bounded"
      lift={false}
      style={frame.band ? [st.line, frame.band] : st.line}
      focusStyle={fills ? (frame.band ? st.filledRaised : st.focused) : frame.raised}
      label={a11y ?? (value && checked === undefined ? `${label}: ${value}` : label)}
      role={checked !== undefined ? 'switch' : 'button'}
      checked={checked}
      selected={selected}
      focusKey={focusKey}
      testID={testID}
    >
      {(focused) => (
        <Inverted.Provider value={fills && focused}>
          {frame.rule ? <Rule inset={st.line.paddingHorizontal} hidden={focused} /> : null}
          <LineBody
            {...{
              label,
              note,
              noteLines,
              progress,
              icon,
              lead,
              tail,
              value,
              attention,
              chevron,
              dim,
              checked,
              selected,
            }}
          />
        </Inverted.Provider>
      )}
    </Focusable>
  );
});

/** The box of a Line in a list that presses its cells (FocusList): `height` fixed; `focused`, a remote's focus fills it
 *  (`fills`) and the ring is around it. */
export function LineBox({
  focused,
  fills = focused,
  height,
  children,
}: {
  focused: boolean;
  fills?: boolean;
  height: number;
  children: ReactNode;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const on = u.tv && fills;
  return (
    <View style={[st.line, { height, minHeight: 0, marginBottom: 0, paddingVertical: 0 }, on ? st.focused : null]}>
      <Inverted.Provider value={on}>{children}</Inverted.Provider>
      <Ring u={u} radius={u.radius.panel} on={focused} />
    </View>
  );
}

/** A Line's look without its own press, in a LineBox: one line of label and one of note. */
export const LineLook = memo(function LineLook({
  focused,
  height,
  ...body
}: Omit<LineProps, 'a11y' | 'onPress' | 'focusKey' | 'testID' | 'checked'> & {
  focused: boolean;
  height: number;
}): ReactElement {
  return (
    <LineBox focused={focused} fills={focused && !body.dim} height={height}>
      <LineBody {...body} oneLine />
    </LineBox>
  );
});

function LineBody({
  label,
  note,
  noteLines,
  progress,
  icon,
  lead,
  tail,
  value,
  attention,
  chevron,
  dim,
  checked,
  selected,
  oneLine,
}: Omit<LineProps, 'a11y' | 'onPress' | 'focusKey' | 'testID'> & { oneLine?: boolean }): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = lineStyles(u);
  return (
    <>
      {icon ? (
        <View style={{ marginRight: st.gap + u.size(2, 4) }}>
          <Icon name={icon} size={st.icon} color={dim ? p.ash : p.bone} />
        </View>
      ) : null}
      {lead ? <View style={{ marginRight: st.gap }}>{lead}</View> : null}
      <View style={st.lineText}>
        <Text variant="body" tone={dim ? 'ash' : 'bone'} numberOfLines={oneLine ? 1 : 2} style={font('500')}>
          {label}
        </Text>
        {progress === undefined ? null : (
          <View style={{ marginVertical: u.size(4, 8) }}>
            <Progress value={progress} />
          </View>
        )}
        {note ? (
          <Text
            variant="caption"
            tone="ash"
            numberOfLines={oneLine ? 1 : noteLines}
            style={{ marginTop: u.size(2, 4) }}
          >
            {note}
          </Text>
        ) : null}
      </View>
      {value !== undefined ? (
        <View style={[st.valueRow, st.value]}>
          {attention ? <Icon name="info" size={st.chevron} color={p.bone} /> : null}
          <Text
            variant="body"
            tone={attention ? 'bone' : 'ash'}
            numberOfLines={1}
            style={attention ? [font('600'), { marginLeft: st.gap / 2, flexShrink: 1 }] : { flexShrink: 1 }}
          >
            {value}
          </Text>
        </View>
      ) : null}
      {tail ? <View style={{ marginLeft: st.gap / 2 }}>{tail}</View> : null}
      {chevron ? (
        <View style={{ marginLeft: st.gap / 2, marginRight: u.stacked ? -4 : -u.px(6) }}>
          <Icon name={chevron === 'down' ? 'chevron-down' : 'chevron-right'} size={st.chevron} color={p.ash} />
        </View>
      ) : null}
      {checked !== undefined ? <Switch on={checked} /> : null}
      {selected || (selected !== undefined && !chevron) ? (
        <View style={st.check}>{selected ? <Icon name="check" size={u.size(22, 32)} color={p.bone} /> : null}</View>
      ) : null}
    </>
  );
}

/** The settings that are on or off. */
type OnOff = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** A line that turns a setting on or off, the same wherever it shows (Settings, the player's sheets). */
export function SettingSwitch({ name, label, id }: { name: OnOff; label: string; id: string }): ReactElement {
  const on = useSettings((s) => s[name]);
  return (
    <Line
      label={label}
      checked={on}
      focusKey={id}
      testID={id}
      onPress={() => settings.update({ [name]: !settings.getState()[name] })}
    />
  );
}
