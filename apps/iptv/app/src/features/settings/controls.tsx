// Remote-friendly controls shared by Settings and Onboarding (DESIGN §5.4, §5.15), with the look of design A. Every control
// is a norigin focusable (ui/press.tsx); OK presses it, and the page it is on scrolls to it. TextField implements the TV
// text-input rules: the IME opens on OK (not on focus), Back closes the IME before anything else, and spatial navigation is
// suspended while it is open (norigin's documented `onArrowPress` returning false), so arrows move the caret.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { FocusContext, useFocusable } from '../../focus';
import type { KeyAction } from '../../contracts';
import { useServices } from '../../services';
import { RevealContext, focusScale, usePress, type Measurable } from '../../ui/press';
import { color, themed, useUi, type Ui } from '../../ui/theme';
import { Pressable } from '../../ui/Pressable';
import { noOutline } from '../../ui/css';

/** TOKENS §2 `ok` (ui/theme.ts has no such token yet). */
const OK = '#2FD27F';

export const controlStyles = themed((u) => {
  const gap = u.stacked ? 10 : u.px(16);
  const switchW = u.stacked ? 44 : u.px(76), switchH = u.stacked ? 26 : u.px(42), knob = switchH - 2 * Math.max(2, u.px(5));
  const lineH = u.stacked ? 56 : u.px(84);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: color.bg },
    // No flex `gap`: Chromium 68 (Tizen/webOS floor) lacks it; spacing comes from margins.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: gap * 0.5 },
    panel: { backgroundColor: color.s1, borderRadius: u.stacked ? 12 : u.px(20), padding: u.stacked ? 16 : u.px(32), paddingBottom: u.stacked ? 8 : u.px(20), marginBottom: u.stacked ? 12 : u.px(24) },
    title: { ...u.type.h1, color: color.text },
    heading: { ...u.type.h2, color: color.text, marginBottom: gap },
    label: { ...u.type.meta, color: color.text2, marginBottom: gap * 0.5 },
    text: { ...u.type.title, color: color.text, flexShrink: 1, marginRight: gap },
    para: { ...u.type.body, marginBottom: gap * 0.75 },
    // ── button ──
    button: { justifyContent: 'center', minHeight: u.button, paddingHorizontal: u.stacked ? 18 : u.px(34), paddingVertical: u.stacked ? 8 : u.px(12), marginRight: gap, marginBottom: gap, borderRadius: 999, backgroundColor: color.pill, maxWidth: '100%' },
    small: { minHeight: u.stacked ? 48 : u.px(60), paddingHorizontal: u.stacked ? 14 : u.px(26), marginRight: gap * 0.75, marginBottom: gap * 0.75 },
    primary: { backgroundColor: color.pillHover },
    selected: { boxShadow: `inset 0 0 0 ${Math.max(2, u.px(3))}px ${color.accent}` },
    buttonText: { ...u.type.title, color: color.text },
    danger: { color: color.danger },
    dangerFocused: { color: '#B3261E' },
    // ── setting row ──
    line: { flexDirection: 'row', alignItems: 'center', minHeight: lineH, paddingHorizontal: u.stacked ? 14 : u.px(28), paddingVertical: u.stacked ? 8 : u.px(14), marginBottom: u.stacked ? 8 : u.px(12), borderRadius: u.radius.card, backgroundColor: color.s2, width: '100%' },
    lineLabel: { ...u.type.title, color: color.text, flex: 1, minWidth: 0, marginRight: gap },
    value: { ...u.type.title, color: color.text2, textAlign: 'right', flexShrink: 1, maxWidth: '50%' },
    more: { ...u.type.title, color: color.text3, marginLeft: gap },
    track: { width: switchW, height: switchH, borderRadius: switchH / 2, marginLeft: gap, backgroundColor: color.s3, justifyContent: 'center', flexShrink: 0, boxShadow: `inset 0 0 0 ${Math.max(1, u.px(2))}px ${color.text3}` },
    trackOn: { backgroundColor: color.accent, boxShadow: 'none' },
    trackOnFocused: { backgroundColor: color.accentOnWhite, boxShadow: 'none' },
    knob: { width: knob, height: knob, borderRadius: knob / 2, marginLeft: (switchH - knob) / 2, backgroundColor: color.text2 },
    knobOn: { marginLeft: switchW - knob - (switchH - knob) / 2, backgroundColor: color.focus },
    // ── states ──
    hover: { backgroundColor: color.s3 },
    hoverPill: { backgroundColor: 'rgba(255,255,255,.2)' },
    focused: { backgroundColor: color.focus },
    onFocus: { color: color.onFocus },
    onFocus2: { color: color.onFocus2 },
    // Solid colours, not `opacity` (TOKENS §9).
    disabled: { backgroundColor: color.s1, boxShadow: `inset 0 0 0 1px ${color.line}` },
    disabledText: { color: color.text3 },
    // ── text field ──
    field: { marginBottom: gap, width: '100%', maxWidth: u.stacked ? '100%' : u.px(1100) },
    input: { ...u.type.title, fontWeight: '400', color: color.text, backgroundColor: color.s2, minHeight: u.button, width: '100%', minWidth: 0, borderRadius: u.radius.card, paddingVertical: u.stacked ? 8 : u.px(12), paddingHorizontal: u.stacked ? 14 : u.px(28), ...noOutline },
    inputFocused: { boxShadow: u.ring },
    inputOpen: { boxShadow: u.ring, backgroundColor: color.s3 },
    note: { ...u.type.meta, color: color.text3, marginTop: gap * 0.5 },
    error: { ...u.type.meta, color: color.danger, marginTop: gap * 0.5 },
    // ── list of sections (Settings): the look of the category rail ──
    tab: { flexDirection: 'row', alignItems: 'center', height: u.stacked ? 48 : u.px(72), paddingHorizontal: u.stacked ? 16 : u.px(26), marginRight: u.stacked ? 6 : 0, borderRadius: u.stacked ? 999 : u.px(12) },
    tabSelected: u.stacked ? { backgroundColor: color.pill } : {},
    tabBar: { position: 'absolute', left: 0, top: u.px(14), width: Math.max(3, u.px(6)), height: u.px(44), borderRadius: u.px(3), backgroundColor: color.accent },
    tabText: { ...u.type.title, fontWeight: '500', color: color.text2 },
    tabTextSelected: { color: color.text, fontWeight: '700' },
    mono: { ...u.type.label, fontWeight: '400', letterSpacing: 0, lineHeight: Math.round(u.type.label.fontSize * 1.5), color: color.text2, fontFamily: 'monospace' },
  });
});
/** The styles and sizes for this viewport. */
export function useControls(): { u: Ui; st: ReturnType<typeof controlStyles> } {
  const u = useUi(useServices().target.deviceClass);
  return { u, st: controlStyles(u) };
}

/** A focus container: children navigate inside it, the last focused child is restored. `autoFocus` focuses it on mount. */
export function FocusGroup(p: { children: ReactNode; focusKey?: string; autoFocus?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { ref, focusKey, focusSelf } = useFocusable({ trackChildren: true, saveLastFocusedChild: true, ...(p.focusKey ? { focusKey: p.focusKey } : {}) });
  useEffect(() => { if (p.autoFocus) focusSelf(); }, [p.autoFocus, focusSelf]);
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={p.style} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</View>
    </FocusContext.Provider>
  );
}

/** A page that scrolls to the control the remote focuses (a click never moves it). */
export function ScrollPage(p: { children: ReactNode; testID?: string; contentStyle?: StyleProp<ViewStyle> }) {
  const { u } = useControls();
  const scroll = useRef<ScrollView>(null);
  const body = useRef<View>(null);
  const height = useRef(0);
  const reveal = useCallback((node: Measurable) => {
    if (!body.current) return;
    node.measureLayout(body.current, (_x, top, _w, h) => {
      scroll.current?.scrollTo({ y: Math.max(0, top + h / 2 - (height.current || u.height - u.bar) / 2), animated: false });
    }, () => undefined);
  }, [u]);
  return (
    <ScrollView ref={scroll} style={{ flex: 1, minWidth: 0 }} onLayout={(e) => { height.current = e.nativeEvent.layout.height; }} {...(p.testID ? { testID: p.testID } : {})}>
      <RevealContext.Provider value={reveal}>
        <View ref={body} style={p.contentStyle}>{p.children}</View>
      </RevealContext.Provider>
    </ScrollView>
  );
}

export function Panel(p: { children: ReactNode; testID?: string }) {
  const { st } = useControls();
  return <View style={st.panel} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</View>;
}
export function Row(p: { children: ReactNode; testID?: string; role?: 'tablist' }) {
  const { st } = useControls();
  return <View style={st.row} {...(p.testID ? { testID: p.testID } : {})} {...(p.role ? { accessibilityRole: p.role } : {})}>{p.children}</View>;
}

export function Button(p: { label: string; onPress: () => void; testID?: string; disabled?: boolean; tone?: 'normal' | 'danger' | 'primary'; selected?: boolean; role?: 'button' | 'tab'; small?: boolean }) {
  const { u, st } = useControls();
  const press = () => { if (!p.disabled) p.onPress(); };
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ focusable: !p.disabled, onPress: press });
  return (
    <Pressable
      ref={ref}
      onPress={p.disabled ? undefined : p.onPress}
      disabled={!!p.disabled}
      onHoverIn={hoverIn}
      onHoverOut={hoverOut}
      accessibilityRole={p.role || 'button'}
      accessibilityLabel={p.label}
      {...(p.selected !== undefined ? { 'aria-selected': p.selected } : {})}
      {...(p.testID ? { testID: p.testID } : {})}
      style={[st.button, p.small ? st.small : null, p.tone === 'primary' ? st.primary : null, hovered && !p.disabled ? st.hoverPill : null, p.selected ? st.selected : null,
        p.disabled ? st.disabled : focused ? st.focused : null, focusScale(u, focused)]}
    >
      <Text style={[st.buttonText, p.tone === 'danger' ? st.danger : null, p.disabled ? st.disabledText : focused ? (p.tone === 'danger' ? st.dangerFocused : st.onFocus) : null]}>{p.label}</Text>
    </Pressable>
  );
}

/** A full-width setting: its name, then its value. Read out as "name: value". */
function Line(p: { label: string; value: string; onPress: () => void; checked?: boolean; testID?: string; disabled?: boolean | undefined }) {
  const { st } = useControls();
  const press = () => { if (!p.disabled) p.onPress(); };
  const { ref, focused: focus, hovered, hoverIn, hoverOut } = usePress({ focusable: !p.disabled, onPress: press });
  const focused = focus && !p.disabled;
  const on = p.checked && !p.disabled;
  return (
    <Pressable
      ref={ref}
      onPress={p.disabled ? undefined : p.onPress}
      disabled={!!p.disabled}
      onHoverIn={hoverIn}
      onHoverOut={hoverOut}
      accessibilityRole={p.checked === undefined ? 'button' : 'switch'}
      accessibilityLabel={`${p.label}: ${p.value}`}
      {...(p.checked !== undefined ? { 'aria-checked': p.checked } : {})}
      {...(p.testID ? { testID: p.testID } : {})}
      style={[st.line, hovered && !p.disabled ? st.hover : null, p.disabled ? st.disabled : focused ? st.focused : null]}
    >
      <Text style={[st.lineLabel, p.disabled ? st.disabledText : focused ? st.onFocus : null]}>{p.label}</Text>
      <Text style={[st.value, p.disabled ? st.disabledText : focused ? st.onFocus2 : null]}>{p.value}</Text>
      {p.checked !== undefined
        ? <View style={[st.track, on ? (focused ? st.trackOnFocused : st.trackOn) : null]}><View style={[st.knob, p.checked ? st.knobOn : null]} /></View>
        : <Text aria-hidden style={[st.more, focused ? st.onFocus2 : null]}>›</Text>}
    </Pressable>
  );
}

export function Toggle(p: { label: string; value: boolean; onChange: (v: boolean) => void; testID?: string; onText: string; offText: string; disabled?: boolean }) {
  return <Line label={p.label} value={p.value ? p.onText : p.offText} checked={p.value} onPress={() => p.onChange(!p.value)} disabled={p.disabled} {...(p.testID ? { testID: p.testID } : {})} />;
}

/** A select for a D-pad: OK cycles through the options. */
export function Choice(p: { label: string; value: string; options: readonly string[]; display?: (v: string) => string; onChange: (v: string) => void; testID?: string; disabled?: boolean }) {
  const show = p.display || ((v: string) => v);
  const next = () => { const i = p.options.indexOf(p.value); p.onChange(p.options[(i + 1) % p.options.length] ?? p.value); };
  return <Line label={p.label} value={show(p.value)} onPress={next} disabled={p.disabled} {...(p.testID ? { testID: p.testID } : {})} />;
}

/** One section of Settings: accent bar when selected, white fill when focused. */
export function SectionTab(p: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  const { u, st } = useControls();
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ onPress: p.onPress });
  return (
    <Pressable ref={ref} testID={p.testID} onPress={p.onPress} onHoverIn={hoverIn} onHoverOut={hoverOut} accessibilityRole="tab" accessibilityLabel={p.label} aria-selected={p.selected}
      style={[st.tab, p.selected ? st.tabSelected : null, hovered ? st.hover : null, focused ? st.focused : null]}>
      {p.selected && !focused && !u.stacked ? <View style={st.tabBar} /> : null}
      <Text style={[st.tabText, p.selected ? st.tabTextSelected : null, focused ? st.onFocus : null]} numberOfLines={1}>{p.label}</Text>
    </Pressable>
  );
}

/** What a key does while the IME is open: Backspace edits text (it is also "Back" on web), Back/Escape closes the IME. */
export function imeKey(key: string | undefined, action: KeyAction | undefined): 'close' | 'pass' {
  if (key === 'Backspace') return 'pass';
  if (action === 'back' || key === 'Escape') return 'close';
  return 'pass';
}

export interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  testID?: string;
  secret?: boolean;
  disabled?: boolean;
  /** Shown under a disabled field. */
  note?: string;
  error?: string;
  placeholder?: string;
  keyboard?: 'default' | 'url' | 'numeric';
  onSubmit?: () => void;
}

export function TextField(p: TextFieldProps) {
  const { keys } = useServices();
  const { st } = useControls();
  const input = useRef<TextInput>(null);
  const imeOpen = useRef(false);
  const [ime, setIme] = useState(false);
  const open = (v: boolean) => { imeOpen.current = v; setIme(v); };
  const { ref, focused } = usePress({
    focusable: !p.disabled,
    // OK opens the IME; while it is open, OK (Enter) is the IME's own "done" and arrows stay inside the field.
    onPress: () => { if (!imeOpen.current && input.current) input.current.focus(); },
    onArrow: () => !imeOpen.current,
  });
  const id = p.testID || `field-${p.label}`;
  return (
    <View ref={ref} style={st.field}>
      <Text style={st.label}>{p.label}</Text>
      <TextInput
        ref={input}
        testID={id}
        accessibilityLabel={p.label}
        value={p.value}
        editable={!p.disabled}
        secureTextEntry={!!p.secret}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        {...(p.placeholder ? { placeholder: p.placeholder } : {})}
        placeholderTextColor={color.text3}
        keyboardType={p.keyboard === 'url' ? 'url' : p.keyboard === 'numeric' ? 'number-pad' : 'default'}
        // The focus engine never moves DOM focus into the input: tabIndex -1 keeps the IME closed until OK.
        tabIndex={-1}
        aria-invalid={!!p.error}
        {...(p.disabled ? { 'aria-disabled': true } : {})}
        style={[st.input, p.disabled ? st.disabled : ime ? st.inputOpen : focused ? st.inputFocused : null, p.disabled ? st.disabledText : null]}
        onChangeText={p.onChangeText}
        onFocus={() => open(true)}
        onBlur={() => open(false)}
        onSubmitEditing={() => { if (input.current) input.current.blur(); if (p.onSubmit) p.onSubmit(); }}
        onKeyPress={(e) => {
          const ne = e.nativeEvent;
          if (imeKey(ne.key, keys.action({ key: ne.key, ...(ne.keyCode !== undefined ? { keyCode: ne.keyCode } : {}) })) === 'close') {
            // Back closes the IME first and goes no further (the shell's Back ladder never sees it).
            e.preventDefault();
            e.stopPropagation();
            if (input.current) input.current.blur();
          }
        }}
      />
      {p.note ? <Text style={st.note} testID={`${id}-note`}>{p.note}</Text> : null}
      {p.error ? <Text style={st.error} testID={`${id}-error`}>{p.error}</Text> : null}
    </View>
  );
}

export function Heading(p: { children: ReactNode; testID?: string }) {
  const { st } = useControls();
  return <Text accessibilityRole="header" style={st.heading} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</Text>;
}

const TONES = { dim: color.text2, ok: OK, warn: color.warn, err: color.danger } as const;
export function Para(p: { children: ReactNode; tone?: keyof typeof TONES; testID?: string }) {
  const { st } = useControls();
  return <Text style={[st.para, { color: p.tone ? TONES[p.tone] : color.text }]} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</Text>;
}
/** The plain name of something on its own line (a key, a guide address, a group). */
export function Label(p: { children: ReactNode; testID?: string }) {
  const { st } = useControls();
  return <Text style={st.text} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</Text>;
}
