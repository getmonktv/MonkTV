// Image sizes per device class (DESIGN §4.5). TMDB widths from its configuration: posters 92/154/185/342/500/780,
// backdrops 300/780/1280; never 'original'. Provider art on image.tmdb.org is rewritten by swapping the size segment;
// every other host is returned unchanged (no proxy, no resizing).
import type { DeviceClass } from '@tuo/source-core';
import type { ImageRef, ImageSlot } from './types';

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/';
export const TMDB_POSTER_WIDTHS = [92, 154, 185, 342, 500, 780] as const;
export const TMDB_BACKDROP_WIDTHS = [300, 780, 1280] as const;

type Row = readonly [tvLow: number, tv: number, phoneTablet: number, desktop: number];
const TABLE: Record<ImageSlot, Row> = {
  poster: [185, 342, 342, 342],
  'poster-focused': [342, 500, 500, 500],
  backdrop: [780, 1280, 780, 1280],
  cast: [185, 185, 185, 185],
  still: [300, 300, 300, 300],
  logo: [300, 300, 300, 500],
};
const COL: Record<DeviceClass, 0 | 1 | 2 | 3> = { 'tv-low': 0, tv: 1, phone: 2, tablet: 2, desktop: 3 };

export interface ImageSizeHints {
  /** Phone/tablet grid posters: rendered slot width in layout pixels and the device pixel ratio (§4.5 "PixelRatio × slot"). */
  slotWidth?: number;
  pixelRatio?: number;
}

/** TMDB width for a slot and device class. Phone/tablet posters with hints pick the smallest poster width ≥ slot × ratio, kept in w185-w342. */
export function imageWidth(slot: ImageSlot, deviceClass: DeviceClass, hints?: ImageSizeHints): number {
  const col = deviceClass in COL ? COL[deviceClass] : 3;
  if (slot === 'poster' && col === 2 && hints && hints.slotWidth) {
    const need = hints.slotWidth * (hints.pixelRatio || 1);
    let w = 342;
    for (const x of TMDB_POSTER_WIDTHS) if (x >= need) { w = x; break; }
    return Math.min(342, Math.max(185, w));
  }
  return (TABLE[slot] || TABLE.poster)[col];
}

const TMDB_URL_RE = /^((?:https?:)?\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/.+)$/i;

/** Image URL for a slot and device class. A string is a provider URL. */
export function imageUrl(ref: ImageRef | string, slot: ImageSlot, deviceClass: DeviceClass, hints?: ImageSizeHints): string {
  const size = `w${imageWidth(slot, deviceClass, hints)}`;
  if (typeof ref !== 'string' && ref.host === 'tmdb') {
    const p = ref.path.charAt(0) === '/' ? ref.path : `/${ref.path}`;
    return `${TMDB_IMAGE_BASE}${size}${p}`;
  }
  const url = typeof ref === 'string' ? ref : ref.path;
  const m = TMDB_URL_RE.exec(url);
  return m ? `${m[1]}${size}${m[2]}` : url;
}
