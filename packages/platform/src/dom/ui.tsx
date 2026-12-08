// Root, Gradient, Picture and Surface of the DOM targets (react-native-web; Picture is a plain react-dom <img>).
import { memo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GetBoundingClientRectAdapter, init } from '@noriginmedia/norigin-spatial-navigation';
import type {
  GradientComponent,
  GradientProps,
  PictureComponent,
  PictureProps,
  RootComponent,
  SurfaceComponent,
  SurfaceProps,
} from '../types';
import { imageFailed, noteImageFailed } from '../common';

let focusReady = false;

export function domRoot(o: { lowEnd: boolean; start(): void }): RootComponent {
  return function Root(props: { children: ReactNode }): ReactNode {
    // During the first render: children register focusables in their effects, which run before ours.
    if (!focusReady) {
      focusReady = true;
      o.start();
      // Fewer layout passes on slow TVs, as norigin's performance notes advise. A measure is one getBoundingClientRect,
      // not a walk up the offsetParent chain (norigin re-measures siblings on every press).
      init({
        layoutAdapter: GetBoundingClientRectAdapter,
        ...(o.lowEnd ? { throttle: 100, throttleKeypresses: true } : {}),
      });
    }
    return <SafeAreaProvider>{props.children}</SafeAreaProvider>;
  };
}

const TO = { up: 'to top', down: 'to bottom', left: 'to left', right: 'to right' } as const;

export const Gradient: GradientComponent = function Gradient(props: GradientProps): ReactNode {
  // react-native-web passes backgroundImage through to CSS.
  const d = props.direction;
  const bg = {
    pointerEvents: 'none',
    backgroundImage:
      d === 'radial'
        ? `radial-gradient(closest-side, ${props.colors.join(', ')})`
        : `linear-gradient(${TO[d]}, ${props.colors.join(', ')})`,
  };
  return <View style={[bg as never, props.style as never]} />;
};

/** URLs an <img> or a prefetch loaded in this page: the browser's memory cache has them, so they show without a fade. */
const loaded = new Set<string>();
const remember = (u: string): void => {
  if (loaded.size > 2000) loaded.clear();
  loaded.add(u);
};
const POSITION = { center: '50% 50%', 'bottom left': 'left bottom', 'bottom center': 'center bottom' } as const;
const PRIORITY = { low: 'low', normal: 'auto', high: 'high' } as const;
const FADE = 'opacity 150ms ease-out';
const CROSSFADE_MS = 300;

/** An image the browser already decoded at mount (same page) shows at once, without the fade. */
function reveal(img: HTMLImageElement | null): void {
  if (img && img.complete && img.naturalWidth > 0) {
    img.style.transition = 'none';
    img.style.opacity = '1';
  }
}

/** The <img> of a Picture, placed like every react-native-web view. */
const imgStyle = (p: PictureProps) =>
  ({
    // Positioned like every react-native-web view, so it stacks in tree order over an earlier absolute sibling
    // (the name on a card's stone).
    position: 'relative',
    display: 'block',
    flexShrink: 0,
    width: p.width,
    height: p.height,
    objectFit: p.fit,
    objectPosition: POSITION[p.position ?? 'center'],
    pointerEvents: 'none',
  }) as const;

/** One <img> with async decode, faded in only when this page has not loaded the URL yet. No crossorigin: TV builds run
 *  from file://, and the prefetch below must share the cache entry. */
export const Picture: PictureComponent = memo(function Picture(props: PictureProps): ReactNode {
  // An image of the build is a URL here (Vite's import).
  const p =
    typeof props.uri === 'string' ? (props as PictureProps & { uri: string }) : { ...props, uri: String(props.uri) };
  if (p.crossfade) return <Crossfade {...p} />;
  const hidden = p.fade && !loaded.has(p.uri);
  return (
    <img
      // A new URL is a new element: no old pixels, no inherited opacity.
      key={p.uri}
      src={p.uri}
      alt=""
      draggable={false}
      decoding="async"
      fetchPriority={PRIORITY[p.priority ?? 'normal']}
      width={p.width}
      height={p.height}
      ref={hidden ? reveal : undefined}
      onLoad={(e) => {
        remember(p.uri);
        e.currentTarget.style.opacity = '1';
        p.onLoad?.();
      }}
      onError={p.onError}
      style={{ ...imgStyle(p), ...(hidden ? { opacity: 0, transition: FADE } : null) }}
    />
  );
});

/** The last image that was fully shown stays under a new one until the new one has loaded and faded in (or at once
 *  without `fade`). Two images at most. */
function Crossfade(p: PictureProps & { uri: string }): ReactNode {
  const [base, setBase] = useState<string | undefined>(() => (loaded.has(p.uri) ? p.uri : undefined));
  const fresh = base !== p.uri;
  const shown = (): void => setBase(p.uri);
  return (
    <div style={{ position: 'relative', width: p.width, height: p.height, flexShrink: 0, pointerEvents: 'none' }}>
      {base && fresh ? (
        <img key={base} src={base} alt="" draggable={false} style={{ ...imgStyle(p), position: 'absolute' }} />
      ) : null}
      <img
        key={p.uri}
        src={p.uri}
        alt=""
        draggable={false}
        decoding="async"
        fetchPriority={PRIORITY[p.priority ?? 'normal']}
        width={p.width}
        height={p.height}
        onLoad={(e) => {
          remember(p.uri);
          p.onLoad?.();
          if (!fresh) return;
          const img = e.currentTarget;
          if (p.fade) img.style.transition = `opacity ${CROSSFADE_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
          img.style.opacity = '1';
          if (!p.fade) shown();
        }}
        onTransitionEnd={shown}
        onError={p.onError}
        style={{ ...imgStyle(p), position: 'absolute', ...(fresh ? { opacity: 0 } : null) }}
      />
    </div>
  );
}

/** The chrome's material: always the app's solid colour here (the dev looks draw glass solid). */
export const Surface: SurfaceComponent = function Surface(p: SurfaceProps): ReactNode {
  return (
    <View
      style={[p.style as never, { backgroundColor: p.fill }]}
      {...(p.testID ? { testID: p.testID } : {})}
      {...(p.pointerEvents ? { pointerEvents: p.pointerEvents } : {})}
    >
      {p.children}
    </View>
  );
};

/** Loaded by an <img> or a prefetch in this page. */
export const imageCached = (u: string): boolean => loaded.has(u);

const asked = new Set<string>();
/** Plain Image objects: the browser shares their response (memory and HTTP cache) with a later <img> of the same URL.
 *  All start now (no queue of ours), so a request never starts later, while a key is held. */
export function prefetchImages(urls: readonly string[]): void {
  if (typeof Image === 'undefined') return;
  for (const u of urls) {
    if (!u || loaded.has(u) || asked.has(u) || imageFailed(u)) continue;
    if (asked.size > 500) asked.clear();
    asked.add(u);
    const img = new Image();
    img.decoding = 'async';
    img.setAttribute('fetchpriority', 'low');
    img.onload = () => {
      remember(u);
      asked.delete(u);
    };
    img.onerror = () => {
      asked.delete(u);
      noteImageFailed(u);
    };
    img.src = u;
  }
}
