// The web build's trailer: YouTube's official IFrame Player API (youtube-nocookie.com) in the page, showing only the
// picture: no controls, its frame larger than the box so that its title, channel, logo and buttons lie outside it
// (embedFrame), no pointer reaching it, shown once it plays and gone before its end screen. Only browser.ts imports
// it, so the Tizen and webOS bundles never carry it.
import type { Platform } from '@monktv/platform/types';
import { type ComponentType, createElement, useEffect, useRef } from 'react';
import { type Driver, type DriverEvent, END_SCREEN_S, embedFrame, type Run, runTrailer } from '../trailer';
import type { Playback, TrailerProps } from '../types';

/** The part of YouTube's API this uses (https://developers.google.com/youtube/iframe_api_reference). */
interface YTPlayer {
  playVideo(): void;
  cueVideoById(id: string): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
  getIframe(): HTMLIFrameElement;
  getDuration?(): number;
  getCurrentTime?(): number;
}
interface YTApi {
  Player: new (
    el: HTMLElement,
    o: {
      host: string;
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady(): void;
        onStateChange(e: { data: number }): void;
        onError(e: { data: number }): void;
      };
    },
  ) => YTPlayer;
}
type YTWindow = Window & { YT?: Partial<YTApi>; onYouTubeIframeAPIReady?: () => void };

let api: Promise<YTApi> | undefined;
/** Loads the API once, as a classic script (works from file://). A failed load is forgotten: a later title tries again. */
function loadApi(): Promise<YTApi> {
  const w = window as YTWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT as YTApi);
  return (api ??= new Promise<YTApi>((ok, ko) => {
    const s = document.createElement('script');
    w.onYouTubeIframeAPIReady = () => ok(w.YT as YTApi);
    s.onerror = () => {
      api = undefined;
      s.remove();
      ko(new Error('The YouTube player could not be loaded'));
    };
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  }));
}

const PLAYING = 1,
  ENDED = 0,
  CUED = 5;

function domDriver(
  box: HTMLDivElement,
  size: { width: number; height: number },
  on: (e: DriverEvent) => void,
  language: string,
  fade: boolean,
): Driver {
  let player: YTPlayer | undefined;
  let gone = false;
  let cueing = false;
  let quiet = true;
  let ending: ReturnType<typeof setTimeout> | undefined;
  /** Ends the trailer END_SCREEN_S before the video's end (where the player knows its length). */
  const endEarly = () => {
    if (ending !== undefined || !player?.getDuration || !player.getCurrentTime) return;
    const left = player.getDuration() - END_SCREEN_S - player.getCurrentTime();
    if (player.getDuration() > 3 * END_SCREEN_S)
      ending = setTimeout(
        () => {
          if (!gone) on({ type: 'ended' });
        },
        Math.max(0, left) * 1000,
      );
  };
  return {
    load(id, muted) {
      quiet = muted;
      loadApi().then(
        (YT) => {
          if (gone) return;
          const f = embedFrame(size.width, size.height);
          const holder = document.createElement('div');
          holder.style.cssText = `position:absolute;left:${f.left}px;top:${f.top}px;width:${f.width}px;height:${f.height}px`;
          const el = document.createElement('div');
          holder.appendChild(el);
          box.appendChild(holder);
          player = new YT.Player(el, {
            host: 'https://www.youtube-nocookie.com',
            videoId: id,
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: 0,
              mute: quiet ? 1 : 0,
              controls: 0,
              playsinline: 1,
              rel: 0,
              iv_load_policy: 3,
              fs: 0,
              disablekb: 1,
              cc_load_policy: 0,
              hl: language,
              enablejsapi: 1,
              ...(location.origin !== 'null' ? { origin: location.origin } : {}),
            },
            events: {
              onReady() {
                if (gone || !player) return;
                player.getIframe().tabIndex = -1; // the remote and the focus engine never reach it
                on({ type: 'ready' });
              },
              onStateChange(e) {
                if (e.data === PLAYING) {
                  endEarly();
                  on({ type: 'playing' });
                } else if (e.data === ENDED) on({ type: 'ended' });
                else if (e.data === CUED && cueing) {
                  cueing = false;
                  on({ type: 'ready' });
                }
              },
              onError: (e) => on({ type: 'error', code: e.data }),
            },
          });
        },
        () => undefined, // the runner's ready limit ends it
      );
    },
    reveal() {
      box.style.transition = fade ? 'opacity 200ms ease-out' : '';
      box.style.opacity = '1';
    },
    play: () => player?.playVideo(),
    next(id) {
      cueing = true;
      if (ending !== undefined) clearTimeout(ending);
      ending = undefined;
      player?.cueVideoById(id);
    },
    mute(m) {
      quiet = m;
      if (m) player?.mute();
      else player?.unMute();
    },
    destroy() {
      gone = true;
      if (ending !== undefined) clearTimeout(ending);
      box.style.transition = '';
      box.style.opacity = '0';
      player?.destroy(); // removes the iframe at once, and with it every request of the player
      player = undefined;
      box.textContent = '';
      return Promise.resolve();
    },
  };
}

/** `fade`: read when a trailer shows (animations can be turned off meanwhile). */
export function createTrailer(
  playback: Pick<Playback, 'lend'>,
  platform: Pick<Platform, 'onVisibility'>,
  fade: () => boolean,
): ComponentType<TrailerProps> {
  return function Trailer(p: TrailerProps) {
    const box = useRef<HTMLDivElement>(null);
    const run = useRef<Run | undefined>(undefined);
    const props = useRef(p);
    props.current = p;
    // One run per mount: the app keys the component by title (ids and box size are fixed while it is mounted).
    useEffect(() => {
      const r = runTrailer(
        { ...p, onState: (s) => props.current.onState(s) },
        (on) => domDriver(box.current!, p, on, p.language, fade()),
        playback,
        platform,
      );
      run.current = r;
      return () => r.stop();
    }, []);
    useEffect(() => run.current?.mute(p.muted), [p.muted]);
    return createElement('div', {
      ref: box,
      // Positioned, so it paints over the art under it even when that art is absolutely placed (CSS paints positioned
      // boxes over static ones whatever their order). No pointer reaches YouTube's player: it would show its chrome.
      style: {
        position: 'relative',
        pointerEvents: 'none',
        width: p.width,
        height: p.height,
        opacity: 0,
        overflow: 'hidden',
        backgroundColor: '#000',
      },
    });
  };
}
