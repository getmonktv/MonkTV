// Appearance's pickers, drawn so a glance says what each choice does: the themes as small pages in their own colours,
// the accents as swatches, the layouts as small Homes in this device's shape (a phone's or a TV's). A tap or OK applies
// at once; the focus stays on the chosen tile.
import type { ReactElement, ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import {
  ACCENTS,
  ACCENT_TONES,
  Focusable,
  Icon,
  Text,
  accentFill,
  color,
  paletteOf,
  surface,
  tint,
  useUi,
  veil,
  type Palette,
  type ThemeId,
  type Ui,
} from '../../ui';
import { settings, useSettings } from '../../state';
import type { SettingsStrings } from './strings';

export const THEMES: readonly ThemeId[] = ['blue', 'oled', 'light'];
const LAYOUTS = ['monktv', 'cards'] as const;
type Keep = (focus: string) => void;

/** A choice drawn as a picture with its name under it; the chosen one has an accent edge and a check. */
function Tile({
  id,
  label,
  on,
  onPress,
  width,
  children,
}: {
  id: string;
  label: string;
  on: boolean;
  onPress(): void;
  /** Fixed width; none: its slot's (the tiles share a phone's row). */
  width?: number;
  children: ReactNode;
}): ReactElement {
  const u = useUi();
  const pad = u.stacked ? 8 : u.px(12);
  const check = u.stacked ? 20 : u.px(32);
  return (
    <Focusable
      focusKey={id}
      testID={id}
      label={label}
      role="button"
      checked={on}
      ringRadius={u.radius.panel}
      style={[
        surface(),
        {
          alignItems: 'center',
          padding: pad,
          borderRadius: u.radius.panel,
          borderWidth: u.stacked ? 2 : u.px(3),
          ...(on ? { borderColor: color.accent } : {}),
          ...(width ? { width } : {}),
        },
      ]}
      onPress={onPress}
    >
      {children}
      <Text
        variant="caption"
        tone={on ? 'bone' : 'ash'}
        numberOfLines={1}
        style={{ marginTop: u.stacked ? 6 : u.px(10), fontWeight: on ? '600' : undefined }}
      >
        {label}
      </Text>
      {on ? (
        <View
          style={[
            accentFill(),
            {
              position: 'absolute',
              top: pad / 2,
              right: pad / 2,
              width: check,
              height: check,
              borderRadius: check / 2,
              alignItems: 'center',
              justifyContent: 'center',
            },
          ]}
        >
          <Icon name="check" size={Math.round(check * 0.6)} color={color.onAccent} />
        </View>
      ) : null}
    </Focusable>
  );
}

const rowStyle = (u: Ui): ViewStyle => ({ flexDirection: 'row', marginBottom: u.stacked ? 8 : u.px(12) });
const between = (u: Ui, i: number): ViewStyle => (i ? { marginLeft: u.stacked ? 8 : u.px(16) } : {});

/** Each theme as a small page in its colours: a card with a title, a line and the accent. */
export function ThemeTiles({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const id = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const h = u.stacked ? 52 : u.px(96);
  const w = u.stacked ? undefined : u.px(220);
  return (
    <View style={rowStyle(u)}>
      {THEMES.map((v, i) => {
        const p = paletteOf(v, accent);
        return (
          <View key={v} style={[between(u, i), w ? {} : { flex: 1 }]}>
            <Tile
              id={`settings-theme-${v}`}
              label={t.themes[v]}
              on={id === v}
              {...(w ? { width: w } : {})}
              onPress={() => {
                keep(`settings-theme-${v}`);
                settings.update({ theme: v });
              }}
            >
              <ThemePage p={p} h={h} u={u} />
            </Tile>
          </View>
        );
      })}
    </View>
  );
}

function ThemePage({ p, h, u }: { p: Palette; h: number; u: Ui }): ReactElement {
  const r = u.stacked ? 8 : u.px(12);
  const bar = (width: `${number}%`, height: number, c: string): ReactElement => (
    <View style={{ width, height, borderRadius: height / 2, backgroundColor: c }} />
  );
  return (
    <View
      style={{
        alignSelf: 'stretch',
        height: h,
        borderRadius: r,
        backgroundColor: p.ink,
        borderWidth: 1,
        borderColor: veil(0.14, p),
        padding: Math.round(h * 0.14),
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      <View style={{ width: Math.round(h * 0.42), height: '100%', borderRadius: r / 2, backgroundColor: p.stone }} />
      <View style={{ flex: 1, marginLeft: Math.round(h * 0.12), justifyContent: 'center' }}>
        {bar('80%', Math.max(4, Math.round(h * 0.12)), p.bone)}
        <View style={{ height: Math.round(h * 0.08) }} />
        {bar('55%', Math.max(3, Math.round(h * 0.08)), p.ash)}
        <View style={{ height: Math.round(h * 0.1) }} />
        {bar('40%', Math.max(5, Math.round(h * 0.14)), p.accent)}
      </View>
    </View>
  );
}

/** One round swatch per accent (in this theme's tone), in a row; the chosen one has a check. */
export function Swatches({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const id = useSettings((s) => s.accent);
  const d = u.stacked ? 40 : u.px(72);
  return (
    // A phone: the six share one row.
    <View
      style={{ flexDirection: 'row', flexWrap: u.stacked ? 'nowrap' : 'wrap', marginBottom: u.stacked ? 8 : u.px(12) }}
    >
      {ACCENTS.map((a) => {
        const tone = ACCENT_TONES[a][color.dark ? 'dark' : 'light'];
        const on = a === id;
        return (
          <Focusable
            key={a}
            focusKey={`settings-accent-${a}`}
            testID={`settings-accent-${a}`}
            label={t.accents[a]}
            role="button"
            ringRadius={u.radius.panel}
            style={{
              alignItems: 'center',
              ...(u.stacked ? { flex: 1 } : { width: u.px(132), marginRight: u.px(12) }),
              paddingVertical: u.stacked ? 8 : u.px(14),
              borderRadius: u.radius.panel,
            }}
            onPress={() => {
              keep(`settings-accent-${a}`);
              settings.update({ accent: a });
            }}
          >
            <View
              style={{
                width: d,
                height: d,
                borderRadius: d / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: tone.accent,
                backgroundImage: `linear-gradient(to bottom, ${tone.accentHi}, ${tone.accent})`,
              }}
            >
              {on ? <Icon name="check" size={Math.round(d * 0.46)} color={tone.onAccent} /> : null}
            </View>
            <Text
              variant="caption"
              tone={on ? 'bone' : 'ash'}
              numberOfLines={1}
              style={{ marginTop: u.stacked ? 6 : u.px(10) }}
            >
              {t.accents[a]}
            </Text>
          </Focusable>
        );
      })}
    </View>
  );
}

/** Each layout as a small Home in this device's shape, in the theme and accent in use. */
export function LayoutTiles({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const layout = useSettings((s) => (s.layout === 'cards' ? 'cards' : 'monktv'));
  // A phone: a portrait screen; wider ones: a 16:9 one.
  const size = u.stacked ? { w: 64, h: 120 } : { w: u.px(240), h: u.px(135) };
  return (
    <View style={rowStyle(u)}>
      {LAYOUTS.map((v, i) => (
        <View key={v} style={[between(u, i), u.stacked ? { flex: 1 } : {}]}>
          <Tile
            id={`settings-layout-${v}`}
            label={t.layouts[v]}
            on={layout === v}
            {...(u.stacked ? {} : { width: size.w + 2 * u.px(12) + 2 * u.px(3) })}
            onPress={() => {
              keep(`settings-layout-${v}`);
              settings.update({ layout: v });
            }}
          >
            <MiniHome cards={v === 'cards'} phone={u.stacked} on={layout === v} w={size.w} h={size.h} />
          </Tile>
        </View>
      ))}
    </View>
  );
}

/** A small wireframe of Home: MonkTV = a billboard over rows of small posters (a rail on the left on wide screens);
 *  Cards = rows of large cards, no billboard (a bar along the top on wide screens). A phone has its bar at the bottom in
 *  both. The chosen one is drawn in the accent, the other in the theme's greys. */
function MiniHome({
  cards,
  phone,
  on,
  w,
  h,
}: {
  cards: boolean;
  phone: boolean;
  on: boolean;
  w: number;
  h: number;
}): ReactElement {
  const k = h / 100;
  const r = Math.max(2, Math.round(2.5 * k));
  const fill = on ? tint(0.45) : veil(0.14);
  const strong = on ? color.accent : veil(0.3);
  const gap = Math.max(2, Math.round(4 * k));
  const block = (style: ViewStyle, key?: number): ReactElement => (
    <View key={key} style={[{ borderRadius: r, backgroundColor: fill }, style]} />
  );
  // A row of posters cut by the edge: `n` of them across the room, as many as fit.
  const row = (n: number, height: number): ReactElement => (
    <View style={{ flexDirection: 'row', marginTop: gap, height }}>
      {Array.from({ length: Math.ceil(n) }, (_, i) =>
        block({ width: Math.round(height / 1.5), marginRight: gap, height }, i),
      )}
    </View>
  );
  const bar = (style: ViewStyle): ReactElement => (
    <View style={[{ borderRadius: r, backgroundColor: strong }, style]} />
  );
  return (
    <View
      style={{
        width: w,
        height: h,
        padding: gap,
        borderRadius: phone ? Math.round(10 * k) : Math.round(5 * k),
        backgroundColor: color.ink,
        borderWidth: 1,
        borderColor: veil(0.16),
        overflow: 'hidden',
        flexDirection: phone ? 'column' : 'row',
      }}
    >
      {!phone && !cards ? bar({ width: Math.round(4 * k), marginRight: gap }) : null}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {!phone && cards ? bar({ width: '40%', height: Math.round(5 * k), marginBottom: 0 }) : null}
        {cards
          ? null
          : block({ height: Math.round((phone ? 36 : 44) * k), backgroundColor: on ? tint(0.7) : veil(0.22) })}
        {cards
          ? row(phone ? 2.3 : 4.3, Math.round((phone ? 38 : 52) * k))
          : row(phone ? 3 : 6, Math.round((phone ? 22 : 28) * k))}
        {cards
          ? row(phone ? 2.3 : 4.3, Math.round((phone ? 38 : 52) * k))
          : row(phone ? 3 : 6, Math.round((phone ? 22 : 28) * k))}
      </View>
      {phone ? bar({ height: Math.round(7 * k), marginTop: gap, marginHorizontal: '15%' }) : null}
    </View>
  );
}
