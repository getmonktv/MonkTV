import { describe, expect, it } from 'vitest';
import { buildFromTemplate, Ext, TEMPLATE_PATTERNS } from '../src/index';
import type { CatalogSinks, FetchLike, LiveRow, PlayResolver, SourceContext, SourcePlugin, SyncReport } from '../src/index';
import { runSourceConformance } from '../src/testing';
import { fakeResponse } from './helpers';

interface Cfg { base: string; user: string; pass: string }
const CFG: Cfg = { base: 'http://panel.example.test', user: 'u1', pass: 'p@ss/1' };
const SECRETS = ['u1', 'p@ss/1'];
const N = 2500;

/** In-memory "panel": answers immediately, honours the abort signal. */
const fetch: FetchLike = (url, init) => {
  if (init?.signal?.aborted) return Promise.reject(new Error('aborted'));
  const body = url.includes('get_live_streams')
    ? JSON.stringify(Array.from({ length: N }, (_, i) => ({ stream_id: i + 1, name: `Channel ${i + 1}` })))
    : JSON.stringify({ user_info: { auth: 1, status: 'Active' } });
  return Promise.resolve(fakeResponse({ body }, url));
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const apiUrl = (c: Cfg, action?: string): string =>
  `${c.base}/player_api.php?username=${encodeURIComponent(c.user)}&password=${encodeURIComponent(c.pass)}${action ? `&action=${action}` : ''}`;
const base = {
  apiVersion: 1 as const, label: 'Fake', priority: 1, form: [], secrets: ['user', 'pass'] as ('user' | 'pass')[],
  capabilities: { kinds: ['live' as const], detail: [], epg: [], catchup: false, account: true, ids: 'numeric' as const, needs: {} },
};

const good: SourcePlugin<Cfg> = {
  ...base,
  id: 'good',
  detect: (i) => (i.text?.startsWith('fake://') ? { plugin: 'good', cfg: CFG, score: 50 } : null),
  probe: async (cfg, ctx) => {
    const r = await ctx.http.for(cfg.base).get(apiUrl(cfg), { lane: 'foreground', signal: ctx.signal });
    return r.status === 200 ? { ok: true, cfg } : { ok: false, reason: 'network' };
  },
  open: (cfg, ctx: SourceContext) => ({
    dispose() {},
    async sync(kinds, sinks, opts): Promise<SyncReport[]> {
      const t0 = Date.now();
      while (opts.paused()) { if (opts.signal.aborted) throw new Error('aborted'); await sleep(10); }
      ctx.log.info('sync', apiUrl(cfg, 'get_live_streams'));
      const r = await ctx.http.for(cfg.base).get(apiUrl(cfg, 'get_live_streams'), { lane: 'background', signal: opts.signal });
      const list = r.json as { stream_id: number; name: string }[];
      const sink = sinks.live!;
      sink.categories([{ rid: '1', name: 'All', order: 0 }]);
      const cap = opts.limits.maxRows.live, size = Math.min(1000, opts.limits.batchRows);
      let emitted = 0, batch: LiveRow[] = [];
      for (const s of list) {
        if (opts.signal.aborted) throw new Error('aborted');
        if (emitted >= cap) break;
        batch.push({ rid: s.stream_id, name: s.name, cats: [0], ext: Ext.ts, loc: { k: 'tpl', tpl: 1, id: s.stream_id, ext: Ext.ts } });
        emitted++;
        if (batch.length >= size) { await sink.rows(batch); batch = []; await sleep(0); }
      }
      if (batch.length) await sink.rows(batch);
      await sink.checkpoint('live:done');
      const rep: SyncReport = { kind: 'live', rows: emitted, changed: emitted, ms: Date.now() - t0, partial: emitted < list.length,
        templates: [{ id: 1, pattern: TEMPLATE_PATTERNS.live, base: cfg.base, secret: 'xtream-pair', pair: { u: cfg.user, p: cfg.pass } }] };
      if (emitted < list.length) rep.capped = { cap, seen: list.length };
      void kinds;
      return [rep];
    },
  }),
};
const goodResolver: PlayResolver<Cfg> = {
  plugin: 'good',
  resolve: async (req, ctx) => ({ url: buildFromTemplate({ pattern: TEMPLATE_PATTERNS.live, base: ctx.cfg.base }, req.ref.rid, Ext.ts, { u: ctx.cfg.user, p: ctx.cfg.pass }), live: true }),
};

/** Breaks every rule once. */
const bad: SourcePlugin<Cfg> = {
  ...base,
  id: 'bad',
  detect: (i) => ({ plugin: 'bad', cfg: CFG, score: Math.random(), fallback: i }), // not deterministic
  probe: async (cfg, ctx) => {
    await ctx.http.for(cfg.base).get(apiUrl(cfg), { lane: 'foreground' });
    await ctx.http.for(cfg.base).get(apiUrl(cfg, 'get_live_categories'), { lane: 'foreground' }); // 2 requests
    return { ok: true, cfg };
  },
  open: (cfg, ctx) => ({
    dispose() {},
    async sync(_kinds, sinks, opts) {
      const r = await ctx.http.for(cfg.base).get(apiUrl(cfg, 'get_live_streams'), { lane: 'background' }); // ignores paused() and the signal
      await sleep(250); // ignores abort
      const list = r.json as { stream_id: number; name: string }[];
      const rows: LiveRow[] = list.map((s) => ({ rid: s.stream_id, name: s.name, cats: [0], loc: { k: 'url', url: `${cfg.base}/live/${cfg.user}/${cfg.pass}/${s.stream_id}.ts` } }));
      await sinks.live!.rows(rows.slice(0, 1500)); // one batch > 1000, caps ignored, credentials in the locator
      await sinks.live!.rows(rows.slice(1500));
      void opts;
      return [{ kind: 'live', rows: rows.length, changed: rows.length, ms: 0, partial: false }];
    },
  }),
};
const badResolver: PlayResolver<Cfg> = {
  plugin: 'bad',
  resolve: async (req, ctx) => {
    await ctx.http!.for(ctx.cfg.base).get(apiUrl(ctx.cfg, 'create_link'), { lane: 'foreground' }); // network per zap
    return { url: `${ctx.cfg.base}/${String(req.ref.rid)}`, live: true };
  },
};

describe('runSourceConformance', () => {
  it('a conforming plugin has 0 failures', async () => {
    const f = await runSourceConformance({ plugin: good, resolver: goodResolver, cfg: CFG, secrets: SECRETS, fetch, detectInputs: [{ text: 'fake://x' }, { text: 'other' }] });
    expect(f).toEqual([]);
  }, 30_000);

  it('flags every violation of the deliberately bad plugin', async () => {
    const f = await runSourceConformance({ plugin: bad, resolver: badResolver, cfg: CFG, secrets: SECRETS, fetch, detectInputs: [{ text: 'fake://x' }],
      mockStats: async () => ({ maxApiConcurrent: 3 }) });
    const checks = new Set(f.map((x) => x.check));
    // The 7 rules of DESIGN §2.3 (detect purity and resolve-without-network are reported separately) plus the mock's stats.
    for (const c of ['probe-requests', 'batch-size', 'paused', 'abort', 'secret-leak', 'detect-pure', 'resolve-network', 'limits', 'categories', 'mock-concurrency']) {
      expect(checks, `missing ${c}: ${JSON.stringify(f)}`).toContain(c);
    }
    // Failure messages never echo a secret.
    expect(JSON.stringify(f)).not.toContain('p@ss/1');
  }, 30_000);

  it('probeRequests: the declared number is the limit, and it is 1 when nothing is declared', async () => {
    const probing = (n: number, declared?: number): SourcePlugin<Cfg> => ({
      ...good,
      capabilities: { ...good.capabilities, ...(declared !== undefined ? { probeRequests: declared } : {}) },
      probe: async (cfg, ctx) => {
        for (let i = 0; i < n; i++) await ctx.http.for(cfg.base).get(apiUrl(cfg), { lane: 'foreground' });
        return { ok: true, cfg };
      },
    });
    const run = async (plugin: SourcePlugin<Cfg>) =>
      (await runSourceConformance({ plugin, cfg: CFG, secrets: SECRETS, fetch })).filter((x) => x.check === 'probe-requests').map((x) => x.message);
    expect(await run(probing(3, 3))).toEqual([]);
    expect(await run(probing(4, 3))).toEqual(['probe made 4 requests (max 3)']);
    expect(await run(probing(2))).toEqual(['probe made 2 requests (max 1)']);
  }, 30_000);

  it('flags a category list that is sent again, and a row that refers to a category not sent yet', async () => {
    const withSync = (edit: (sink: NonNullable<CatalogSinks['live']>) => NonNullable<CatalogSinks['live']>): SourcePlugin<Cfg> => ({
      ...good,
      open: (cfg, ctx) => {
        const s = good.open(cfg, ctx);
        return { ...s, sync: (kinds, sinks, opts) => s.sync(kinds, { ...sinks, live: edit(sinks.live!) }, opts) };
      },
    });
    const run = async (plugin: SourcePlugin<Cfg>) =>
      (await runSourceConformance({ plugin, cfg: CFG, secrets: SECRETS, fetch })).filter((x) => x.check === 'categories').map((x) => x.message);
    const all = [{ rid: '1', name: 'All', order: 0 }];
    // Cumulative: the list comes again before each batch.
    expect(await run(withSync((sink) => ({ ...sink, rows: (b, x) => { sink.categories(all); return sink.rows(b, x); } }))))
      .toEqual(['live: a category was sent more than once (categories() appends)']);
    // Late: the only category comes after the rows.
    expect(await run(withSync((sink) => ({ ...sink, categories: () => undefined, checkpoint: (c) => { sink.categories(all); return sink.checkpoint(c); } }))))
      .toEqual(['live: a row refers to a category not sent yet']);
  }, 30_000);
});
