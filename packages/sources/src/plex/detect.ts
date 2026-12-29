// Plex is never recognized from a link: the user signs in on Plex's own page (signin.ts), which gives the server.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';

export const detectPlex = (input: SourceInput): Claim[] =>
  input.plex ? [{ kind: 'plex', score: 100, data: { ...input.plex } }] : [];
