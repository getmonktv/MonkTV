// Stored commands through the real catalogue store (the store is only used here, never changed).
import { describe, expect, it } from 'vitest';
import { createCatalogStore } from '../../catalog-store/src/index';
import { createMemoryBackend } from '../../catalog-store/src/memory';
import { readCmd } from '../src/cmd';
import type { StalkerCfg } from '../src/descriptor';
import { liveRow } from '../src/normalize';
import { MAC } from './helpers';

const cfg: StalkerCfg = { portal: 'http://h.example.test/c', mac: MAC };
const c = { cfg, endpoint: 'http://h.example.test/server/load.php' };

describe('commands in the catalogue store', () => {
  it('come back as the portal gave them, and no chunk holds a credential of their path or query', async () => {
    const CMDS: [cmd: string, tmp: boolean][] = [
      ['ffmpeg http://localhost/ch/7_', true], ['auto /media/1.mpg', false], ['eyJ0eXBlIjoibW92aWUifQ==', false], ['ffrt3 matrix channel 5', false],
      ['ffmpeg http://s.example.test/live/pathuser/pathpass/8.ts', true], ['ffmpeg http://s.example.test/live/pathuser/pathpass/9.ts', false],
      ['ffmpeg http://s.example.test/x.ts?token=querytoken&id=1', false],
    ];
    const backend = createMemoryBackend();
    const chunks: string[] = [];
    const put = backend.putGeneration.bind(backend);
    backend.putGeneration = (source, manifest, map) => {
      map.forEach((b: ArrayBuffer) => chunks.push(new TextDecoder().decode(b)));
      return put(source, manifest, map);
    };
    const store = createCatalogStore(backend, { deviceClass: 'desktop', now: () => Date.UTC(2026, 10, 30) });
    await store.open();
    const w = store.writer('src_stalker', ['live']);
    w.live!.categories([]);
    await w.live!.rows(CMDS.map(([cmd, tmp], i) => liveRow({ id: i + 1, name: `C${i}`, cmd, use_http_tmp_link: tmp ? 1 : 0 }, [], c)!));
    await w.commit();
    const back: string[] = [];
    for (let i = 0; i < CMDS.length; i++) {
      const loc = (await store.row('src_stalker', 'live', i)).loc!;
      back.push(loc.k === 'url' ? readCmd(loc.url, cfg).cmd : '');
    }
    // Direct rows are played, so they come back without the solution.
    expect(back).toEqual(CMDS.map(([cmd, tmp]) => (!tmp && cmd.includes('http://') ? cmd.replace('ffmpeg ', '') : cmd)));
    const all = chunks.join('\n');
    expect(all).toContain('matrix channel');
    for (const secret of ['pathuser', 'pathpass', 'querytoken']) expect(all).not.toContain(secret);
  });
});
