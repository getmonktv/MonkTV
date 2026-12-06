/// <reference types="node" />
// Where the test media is (`pnpm fixtures` writes it to the repo's test-streams/, gitignored): MONKTV_TEST_STREAMS, else
// the nearest test-streams/ walking up, so a worktree finds the main checkout's copy. Undefined when there is none.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function find(): string | undefined {
  if (process.env.MONKTV_TEST_STREAMS) return process.env.MONKTV_TEST_STREAMS;
  for (let d = dirname(fileURLToPath(import.meta.url)); ; d = dirname(d)) {
    const p = join(d, 'test-streams');
    if (existsSync(join(p, 'mp4_h264_aac.mp4'))) return p;
    if (dirname(d) === d) return undefined;
  }
}

export const STREAMS = find();
