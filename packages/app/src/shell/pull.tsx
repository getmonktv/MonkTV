// A phone's shortcut to Search: a section's page pulled down from its top opens Search, scoped to that page (the
// device's own overscroll: iOS's rubber band with a selection haptic at the threshold, Android's stretch, a browser's
// touches; platform.usePullDown). The only way in that scopes it: Search's button always starts on everything. Only a
// section's root on a phone, never a pushed page, the player, a sheet or a dialog. Told once (docs/design.md "Told
// once"), after the held card's hint.
import { useCallback, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { PullDownOptions } from '@monktv/platform/types';
import { useStrings } from '../i18n';
import { usePushed } from '../nav';
import { platform } from '../platform';
import { useHint } from '../state';
import { Icon } from '../ui/Icon';
import { color } from '../ui/theme';
import { useHintToast } from './hints';
import { scopeHere } from './scope';
import { openSearch } from './sections';
import { useFrame } from './screen';
import { shellStrings } from './strings';

/** Builds without touch (TVs): nothing pulls. */
const noPull = (o: PullDownOptions): object => (o.onScroll ? { onScroll: o.onScroll } : {});
const usePullDown = platform.usePullDown ?? noPull;
/** react-native-web applies pointerEvents from created styles. */
const pe = StyleSheet.create({ none: { pointerEvents: 'none' }, fill: { flexGrow: 1 } });

/** The page's pull-down to Search. `top`: the page is the top of the section shown (ScreenProps.top). `onScroll`: the
 *  page's own. `leave`: what the page saves before another section shows (its focus, its place). Gives the `handlers`
 *  to spread on the page's vertical scroll view in place of its onScroll, `area` for what has no scroll view (an empty
 *  state: it pulls too, in one of its size), and the `cue` to draw over the page (the magnifier that shows past the
 *  threshold). */
export function usePullSearch(o: {
  top: boolean;
  onScroll?(e: { nativeEvent: { contentOffset: { y: number } } }): void;
  leave?(): void;
  /** What covers the page's top (Browse's words): the cue shows under it. Default: the status bar. */
  below?: number | undefined;
}): { handlers: object; area(el: ReactElement): ReactElement; cue: ReactElement | null } {
  const { u, top: inset } = useFrame();
  const t = useStrings(shellStrings);
  const pushed = usePushed();
  const on = u.stacked && !u.tv && o.top && !pushed && !!platform.usePullDown;
  const [armed, setArmed] = useState(false);
  const { leave } = o;
  const onArm = useCallback((a: boolean) => {
    setArmed(a);
    if (a) platform.haptic?.('select');
  }, []);
  const onPull = useCallback(() => {
    leave?.();
    openSearch({}, scopeHere());
  }, [leave]);
  const handlers = usePullDown({ enabled: on, onArm, onPull, ...(o.onScroll ? { onScroll: o.onScroll } : {}) });
  // After the held card's hint: two hints at once would cover each other.
  const [cardHint] = useHint('home-hold');
  useHintToast('pull-search', t.pullSearch, on && !cardHint);
  const d = 44;
  const cue =
    armed && on ? (
      <View
        style={[
          pe.none,
          {
            position: 'absolute',
            top: (o.below ?? inset) + 8,
            left: (u.width - d) / 2,
            width: d,
            height: d,
            borderRadius: d / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.cardFocus,
            borderWidth: 1,
            borderColor: color.line2,
            zIndex: 5,
          },
        ]}
        testID="pull-search"
      >
        <Icon name="search" size={22} color={color.bone} />
      </View>
    ) : null;
  const area = useCallback(
    (el: ReactElement): ReactElement =>
      on ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={pe.fill} {...handlers}>
          {el}
        </ScrollView>
      ) : (
        el
      ),
    [on, handlers],
  );
  return { handlers, area, cue };
}
