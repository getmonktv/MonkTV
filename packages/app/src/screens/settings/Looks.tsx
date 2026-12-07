// Appearance's pickers (docs/design.md › Grounds and pigments), drawn so a glance says what each choice does: the
// grounds as their day and night tones side by side, the pigments as Play buttons in their colour, the mode as Auto |
// Day | Night with Pure black, the layouts as small Homes in this device's shape (a phone's or a TV's). Every device
// has every choice. A tap or OK applies at once; the focus stays on the chosen tile.
import type { ReactElement, ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import {
  Focusable,
  GROUND,
  GROUNDS,
  Icon,
  Line,
  PIGMENT,
  PIGMENTS,
  Segmented,
  Text,
  color,
  font,
  groundOf,
  pigmentOf,
  useUi,
  type Ui,
} from '../../ui';
import { settings, useSettings } from '../../state';
import type { SettingsStrings } from './strings';

const MODES = ['auto', 'light', 'dark'] as const;
const LAYOUTS = ['monktv', 'cards'] as const;
type Keep = (focus: string) => void;

/** A choice drawn as a picture with its name under it (card rules: the ring and ×1.05 under the focus); the chosen one
 *  has a 1.5 px text edge. */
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
  return (
    <Focusable
      focusKey={id}
      testID={id}
      label={label}
      role="button"
      checked={on}
      ringRadius={u.radius.panel}
      style={{
        alignItems: 'center',
        padding: pad,
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
        borderWidth: 1.5,
        borderColor: on ? color.bone : color.hairline,
        width,
      }}
      onPress={onPress}
    >
      {children}
      <Text
        variant="caption"
        tone={on ? 'bone' : 'ash'}
        numberOfLines={1}
        style={{ marginTop: u.stacked ? 6 : u.px(10) }}
      >
        {label}
      </Text>
    </Focusable>
  );
}

const rowStyle = (u: Ui): ViewStyle => ({ flexDirection: 'row', marginBottom: u.stacked ? 8 : u.px(12) });
const between = (u: Ui, i: number): ViewStyle => (i ? { marginLeft: u.stacked ? 8 : u.px(16) } : {});

/** Each ground as its Paper and Night pages side by side, a line of text on each and the Play on the Night one. A
 *  wide screen: one row; a phone: two and two. */
export function GroundTiles({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const id = groundOf(useSettings((s) => s.theme));
  const h = u.stacked ? 52 : u.px(84);
  const rows = u.stacked ? [GROUNDS.slice(0, 2), GROUNDS.slice(2)] : [GROUNDS];
  return (
    <>
      {rows.map((row, r) => (
        <View key={r} style={rowStyle(u)}>
          {row.map((v, i) => (
            <View key={v} style={[between(u, i), { flex: 1 }]}>
              <Tile
                id={`settings-theme-${v}`}
                label={t.themes[v]}
                on={id === v}
                onPress={() => {
                  keep(`settings-theme-${v}`);
                  settings.update({ theme: v });
                }}
              >
                <GroundPage v={v} h={h} />
              </Tile>
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

function GroundPage({ v, h }: { v: (typeof GROUNDS)[number]; h: number }): ReactElement {
  const u = useUi();
  const g = GROUND[v];
  const pad = Math.round(h * 0.16);
  const half = (page: string, ink: string, play: boolean): ReactElement => (
    <View style={{ flex: 1, backgroundColor: page, padding: pad, justifyContent: 'space-between' }}>
      <View>
        <View
          style={{ width: '70%', height: Math.max(3, Math.round(h * 0.09)), borderRadius: 2, backgroundColor: ink }}
        />
        <View
          style={{
            width: '90%',
            height: Math.max(2, Math.round(h * 0.06)),
            borderRadius: 2,
            marginTop: Math.round(h * 0.08),
            backgroundColor: ink,
            opacity: 0.62,
          }}
        />
      </View>
      {play ? <Icon name="seal" size={Math.round(h * 0.28)} color={PIGMENT[pigmentOf(undefined)].night} /> : null}
    </View>
  );
  return (
    <View
      style={{
        alignSelf: 'stretch',
        height: h,
        flexDirection: 'row',
        borderRadius: u.radius.poster,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: color.hairline,
      }}
    >
      {half(g.paper[0]!, g.night[1]!, false)}
      {half(g.night[0]!, g.paper[0]!, true)}
    </View>
  );
}

/** Auto, Day, Night; under them, while Night may show, Pure black. */
export function ModePicker({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const mode = useSettings((s) => s.mode);
  const oled = useSettings((s) => s.oled);
  return (
    <>
      <View style={{ marginBottom: u.stacked ? 8 : u.px(12), width: u.stacked ? undefined : u.px(600) }}>
        <Segmented
          focusKey="settings-mode"
          value={mode}
          options={MODES.map((m) => ({ id: m, label: t.modes[m], testID: `settings-mode-${m}` }))}
          onChange={(m) => {
            keep(`settings-mode-${m}`);
            settings.update({ mode: m });
          }}
        />
      </View>
      {mode === 'light' ? null : (
        <Line
          label={t.oled}
          note={t.oledNote}
          checked={oled}
          focusKey="settings-oled"
          testID="settings-oled"
          onPress={() => {
            keep('settings-oled');
            settings.update({ oled: !settings.getState().oled });
          }}
        />
      )}
    </>
  );
}

/** One Play button per pigment, in its colour (its night tone, with a Night label) in a row; the chosen one has a 1.5 px
 *  text edge. The mark, the app icon and the splash stay vermilion whatever is chosen. */
export function Swatches({ t, keep }: { t: SettingsStrings; keep: Keep }): ReactElement {
  const u = useUi();
  const id = pigmentOf(useSettings((s) => s.accent));
  const h = u.stacked ? 36 : u.px(56);
  return (
    <View style={rowStyle(u)}>
      {PIGMENTS.map((a, i) => {
        const on = a === id;
        const fill = color.dark ? PIGMENT[a].night : PIGMENT[a].paper;
        return (
          <View key={a} style={[between(u, i), { flex: 1 }]}>
            <Tile
              id={`settings-accent-${a}`}
              label={t.accents[a]}
              on={on}
              onPress={() => {
                keep(`settings-accent-${a}`);
                settings.update({ accent: a });
              }}
            >
              <View
                style={{
                  alignSelf: 'stretch',
                  height: h,
                  borderRadius: Math.round(0.22 * h),
                  backgroundColor: fill,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="seal" size={Math.round(h * 0.42)} color={color.onAccent} />
                {u.stacked ? null : (
                  <Text variant="caption" style={[{ color: color.onAccent, marginLeft: u.px(8) }, font('600')]}>
                    {t.play}
                  </Text>
                )}
              </View>
            </Tile>
          </View>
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
            width={u.stacked ? undefined : size.w + 2 * u.px(12) + 2 * u.px(3)}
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
 *  both. The chosen one is drawn in the text colour, the other in the line tones. */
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
  const fill = on ? color.line2 : color.hairline;
  const strong = on ? color.bone : color.line2;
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
  const posters = cards
    ? row(phone ? 2.3 : 4.3, Math.round((phone ? 38 : 52) * k))
    : row(phone ? 3 : 6, Math.round((phone ? 22 : 28) * k));
  return (
    <View
      style={{
        width: w,
        height: h,
        padding: gap,
        borderRadius: phone ? Math.round(10 * k) : Math.round(5 * k),
        backgroundColor: color.ink,
        borderWidth: 1,
        borderColor: color.hairline,
        overflow: 'hidden',
        flexDirection: phone ? 'column' : 'row',
      }}
    >
      {!phone && !cards ? bar({ width: Math.round(4 * k), marginRight: gap }) : null}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {!phone && cards ? bar({ width: '40%', height: Math.round(5 * k), marginBottom: 0 }) : null}
        {cards
          ? null
          : block({ height: Math.round((phone ? 36 : 44) * k), backgroundColor: on ? color.numeral : color.line2 })}
        {posters}
        {posters}
      </View>
      {phone ? bar({ height: Math.round(7 * k), marginTop: gap, marginHorizontal: '15%' }) : null}
    </View>
  );
}
