// @tuo/epg-xmltv/gunzip: streaming gunzip adapters (DESIGN §1.4, §2.5). Skeleton (w0-scaffold).
// fflate@0.8.3 is imported only here, never by the root entry.
import type { GunzipLike } from './types';

/** fflate streaming `Gunzip` (TV, RN, Safari < 16.4). */
export function fflateGunzip(): GunzipLike {
  throw new Error('not implemented: fflateGunzip');
}

/** Native `DecompressionStream('gzip')`, feature-detected (Chromium 80+). */
export function nativeGunzip(): GunzipLike | undefined {
  throw new Error('not implemented: nativeGunzip');
}

/** Prefers native when present, else fflate. */
export function pickGunzip(): Promise<GunzipLike> {
  throw new Error('not implemented: pickGunzip');
}
