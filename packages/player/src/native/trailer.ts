// The trailer's box on phones, tablets and TVs: the device's own player (direct.ts) first, and on phones and tablets
// YouTube's player in a WebView (embed.ts) when that has no stream. TVs have no WebView (`embed` absent): the direct
// player or the art. Loaded only through the lazy import in index.ts. Only the picture shows: the box fades in once it
// plays, and no touch reaches it.
import { animation, platform } from '@monktv/platform';
import { createElement, type ReactElement, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { type Driver, type DriverEvent, type MakeDriver, type Run, runTrailer } from '../trailer';
import type { TrailerProps } from '../types';
import type { DirectDriver } from './direct';
import type * as Embed from './embed';
import { playback } from './index';

/** A page that died never answers 'stopped'. */
const STOP_ACK_MS = 1000;
const Box = animation.animatable(View);

/** `direct`: absent in store builds; `embed`: absent on TVs (index.ts). */
export default function Trailer(
  p: TrailerProps & { direct: DirectDriver | undefined; embed: typeof Embed | undefined },
) {
  const [html, setHtml] = useState<string | null>(null);
  const [video, setVideo] = useState<ReactElement | null>(null);
  const [shown, setShown] = useState(false);
  /** Bumped when the WebView is asked to go: the effect after that commit confirms it is gone. */
  const [cleared, setCleared] = useState(0);
  const web = useRef<Embed.EmbedHandle>(null);
  const on = useRef<(e: DriverEvent) => void>(() => undefined);
  const live = useRef(false); // the page answered: it can confirm a stop
  const acks = useRef<Array<() => void>>([]);
  const gone = useRef<Array<() => void>>([]);
  const run = useRef<Run | undefined>(undefined);
  const props = useRef(p);
  props.current = p;
  const flush = (list: { current: Array<() => void> }) => {
    const all = list.current;
    list.current = [];
    all.forEach((f) => f());
  };

  useEffect(() => {
    let mounted = true;
    const cmd = (c: string, a?: string) =>
      web.current?.injectJavaScript(
        `cmd(${JSON.stringify(c)}${a === undefined ? '' : `, ${JSON.stringify(a)}`});true;`,
      );
    const unmount = () =>
      new Promise<void>((done) => {
        if (!mounted) return done(); // the component goes, and the WebView with it, in this commit
        gone.current.push(done);
        live.current = false;
        setShown(false);
        setHtml(null);
        setVideo(null);
        setCleared((n) => n + 1);
      });
    const reveal = () => setShown(true);
    const { direct, embed } = p;
    const driver: Driver | undefined = embed && {
      load: (id, muted) => setHtml(embed.page(id, muted, p.language, p.width, p.height)),
      reveal,
      play: () => cmd('play'),
      next: (id) => cmd('next', id),
      mute: (m) => cmd(m ? 'mute' : 'unmute'),
      async destroy() {
        if (live.current)
          await new Promise<void>((ok) => {
            const t = setTimeout(ok, STOP_ACK_MS);
            acks.current.push(() => {
              clearTimeout(t);
              ok();
            });
            cmd('stop');
          });
        await unmount();
      },
    };
    const own: MakeDriver | undefined =
      direct &&
      ((cb) => {
        const d = direct(cb, setVideo);
        return {
          ...d,
          reveal,
          async destroy() {
            await d.destroy();
            await unmount();
          },
        };
      });
    const r = runTrailer(
      { ...p, onState: (s) => props.current.onState(s) },
      driver &&
        ((cb) => {
          on.current = cb;
          return driver;
        }),
      playback,
      platform,
      own,
    );
    run.current = r;
    return () => {
      mounted = false;
      r.stop();
      flush(acks);
      flush(gone);
    };
  }, []);
  useEffect(() => flush(gone), [cleared]);
  useEffect(() => run.current?.mute(p.muted), [p.muted]);

  const fade = animation.useTo({ opacity: shown ? 1 : 0 }, 200); // the kit makes it a cut where animations are off
  const message = (data: string) => {
    let m: { t?: string; code?: number };
    try {
      m = JSON.parse(data) as typeof m;
    } catch {
      return;
    }
    live.current = true;
    if (m.t === 'stopped') flush(acks);
    else if (m.t === 'ready' || m.t === 'playing' || m.t === 'ended') on.current({ type: m.t });
    else if (m.t === 'error') on.current({ type: 'error', code: Number(m.code) });
  };
  const died = () => on.current({ type: 'error', code: -1 });

  return createElement(
    Box,
    {
      // No colour of its own: once the player goes, the art under the box shows at once. No touch reaches YouTube's
      // player (it would show its chrome) nor the device's.
      style: [{ width: p.width, height: p.height, overflow: 'hidden' }, fade as object],
      pointerEvents: 'none',
    },
    video,
    html && p.embed && createElement(p.embed.EmbedView, { html, web, onMessage: message, onDied: died }),
  );
}
