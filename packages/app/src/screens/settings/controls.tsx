// Settings controls: a pane heading, a switch button, a choice sheet and a row of actions. Lines, chips and round
// buttons come from ui. Everything is a norigin focusable through ui/press (no system focus, a held OK counts once).
import { Children, memo, useEffect, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import {
  Line,
  Pressable,
  Ring,
  ScrollPage,
  Sheet,
  Switch,
  Text,
  color,
  lifted,
  lineStyles,
  setFocus,
  themed,
  usePress,
  useUi,
  veil,
} from '../../ui';

export const styles = themed((u) => {
  const st = lineStyles(u);
  return {
    gap: st.gap,
    line: st.line,
    lineText: st.lineText,
    /** A row that holds buttons: no fill (stone buttons would vanish on stone), a hairline between rows. */
    plainRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      minHeight: u.stacked ? 56 : u.px(112),
      paddingVertical: u.stacked ? 12 : u.px(16),
      borderTopWidth: 1,
      borderTopColor: veil(0.08),
    },
    switchButton: {
      flexDirection: 'row' as const,
      height: u.button,
      paddingHorizontal: u.stacked ? 12 : u.px(20),
      borderRadius: u.radius.pill,
      backgroundColor: color.stone,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      marginLeft: st.gap,
    },
    head: { marginBottom: u.stacked ? 16 : u.px(32) },
    headTitle: { marginBottom: u.stacked ? 4 : u.px(8) },
  };
});

/** The pane's lead. The selected tab already names the section: a title only where it says something else. */
export function PaneHead({ title, body }: { title?: string; body?: string }): ReactElement {
  const u = useUi();
  const st = styles(u);
  return (
    <View style={st.head}>
      {title ? (
        <Text variant="heading" style={st.headTitle}>
          {title}
        </Text>
      ) : null}
      {body ? (
        <Text variant="body" tone="ash">
          {body}
        </Text>
      ) : null}
    </View>
  );
}

/** A switch button on its own (the source rows). */
export const SwitchButton = memo(function SwitchButton({
  on,
  label,
  state,
  onPress,
  focusKey,
  testID,
}: {
  on: boolean;
  label: string;
  /** "On" or "Off", shown beside the switch. */ state: string;
  onPress(): void;
  focusKey?: string;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  const { ref, focused, press } = usePress({ onPress, ...(focusKey ? { focusKey } : {}) });
  return (
    <Pressable
      ref={ref}
      onPress={press}
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={on}
      testID={testID}
      style={[st.switchButton, lifted(u, focused)]}
    >
      <Text variant="caption" tone={on ? 'bone' : 'ash'} style={{ marginRight: u.stacked ? 8 : u.px(14) }}>
        {state}
      </Text>
      <Switch on={on} />
      <Ring u={u} radius={u.radius.pill} on={focused} />
    </Pressable>
  );
});

export interface ChoiceOption {
  value: string;
  label: string;
}

/** Picks one option. The focus starts on the current one. */
export function ChoiceSheet({
  title,
  options,
  value,
  onPick,
  onClose,
}: {
  title: string;
  options: readonly ChoiceOption[];
  value: string;
  onPick(v: string): void;
  onClose(): void;
}): ReactElement {
  const at = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  // After the sheet focused its first option.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void setFocus(`choice-${at}`);
    });
    return () => cancelAnimationFrame(raf);
  }, [at]);
  return (
    <Sheet title={title} focusKey="settings-choice" onClose={onClose} testID="settings-choice">
      <ScrollPage fit>
        {options.map((o, i) => (
          <Line
            key={o.value}
            label={o.label}
            selected={o.value === value}
            focusKey={`choice-${i}`}
            testID={`choice-${o.value || 'device'}`}
            onPress={() => {
              onPick(o.value);
              onClose();
            }}
          />
        ))}
      </ScrollPage>
    </Sheet>
  );
}

/** Children in a row with the controls' spacing (no flex gap: Chromium 68 lacks it). */
export function Actions({ children, top }: { children: ReactNode; top?: boolean }): ReactElement {
  const u = useUi();
  const gap = styles(u).gap;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: top ? gap : 0 }}>
      {Children.map(children, (c) => (c ? <View style={{ marginRight: gap, marginBottom: gap }}>{c}</View> : null))}
    </View>
  );
}
