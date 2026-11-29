import type { Manifest } from './types';

/** Every chunk key a manifest references: a backend deletes only chunks outside this set. */
export function manifestChunkKeys(m: Manifest): string[] {
  const out: string[] = [];
  for (const s of Object.values(m.sections)) if (s) for (const keys of Object.values(s.chunks)) out.push(...keys);
  return out;
}
