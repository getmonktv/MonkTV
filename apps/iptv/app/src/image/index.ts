// Image sizing per device class (DESIGN §4.5): provider TMDB-hosted art is rewritten to the slot width; other hosts are
// used as-is (no proxy). Never `original`.
import type { DeviceClass } from '@tuo/source-core';

export type ImageSlot = 'grid' | 'hero' | 'backdrop' | 'cast' | 'still';

const WIDTH: Record<ImageSlot, Record<DeviceClass, string>> = {
  grid: { 'tv-low': 'w185', tv: 'w342', phone: 'w342', tablet: 'w342', desktop: 'w342' },
  hero: { 'tv-low': 'w342', tv: 'w500', phone: 'w500', tablet: 'w500', desktop: 'w500' },
  backdrop: { 'tv-low': 'w780', tv: 'w1280', phone: 'w780', tablet: 'w780', desktop: 'w1280' },
  cast: { 'tv-low': 'w185', tv: 'w185', phone: 'w185', tablet: 'w185', desktop: 'w185' },
  still: { 'tv-low': 'w300', tv: 'w300', phone: 'w300', tablet: 'w300', desktop: 'w300' },
};

const TMDB_RE = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)([^/]+)(\/.+)$/i;

/** Rewrites an image.tmdb.org URL's size segment (e.g. w600_and_h900_bestv2) to the slot's width. */
export function sizedImage(url: string | undefined, slot: ImageSlot, dc: DeviceClass): string | undefined {
  if (!url) return undefined;
  const m = TMDB_RE.exec(url);
  return m ? `${m[1]}${WIDTH[slot][dc]}${m[3]}` : url;
}

/** Initials placeholder for dead or missing logos (§4.5). */
export function initials(name: string): string {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase() || '?';
}
