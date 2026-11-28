// Shared snapshot loading plus the UI-thread paths (DESIGN §2.2 ownership table, §5.8 startup): readHotDirect reads
// the manifest and the hot columns straight from the backend; exportHot/sectionFromExport move hot columns from the
// worker to the UI as transferable copies.
import type { MediaKind, SourceId } from '@tuo/source-core';
import { bufToJson } from './bytes';
import { colType, colsOfTier, loadColumns, toBuf, view, type ColValue, type Tier } from './columns';
import { SectionImpl, type Cols } from './section';
import { SNAPSHOT_FORMAT, type Backend, type Manifest, type ManifestSection } from './types';

/** backend.secrets key of a source's secret table: one JSON record `{ [prefix-table id]: value }` holding every secret
 *  prefix and secret value of the source, written once per commit and read once per section load (no per-row records). */
export const secretTableKey = (source: SourceId): string => `secrets:${source}`;

/** Resolves the persisted prefix table: `null` entries are secret and come from the source's secret table. */
export async function resolvePrefixes(backend: Backend, source: SourceId, list: readonly (string | null)[]): Promise<string[]> {
  const out = list.map((p) => p ?? '');
  if (list.indexOf(null) < 0) return out;
  const raw = await backend.secrets.get(secretTableKey(source));
  let table: Record<string, string> = {};
  try { if (raw) table = JSON.parse(raw) as Record<string, string>; } catch { /* corrupt record: secret entries stay '' */ }
  list.forEach((p, i) => { if (p === null) out[i] = table[i] ?? ''; });
  return out;
}

/** Ids of the secret entries of a persisted prefix table (null in the `pfx` column). */
export function secretIdsOf(list: readonly (string | null)[]): number[] {
  const out: number[] = [];
  list.forEach((p, i) => { if (p === null) out.push(i); });
  return out;
}

export async function loadSection(backend: Backend, m: Manifest, kind: MediaKind, tiers: readonly Tier[],
  read: (keys: readonly string[]) => Promise<(ArrayBuffer | undefined)[]> = (k) => backend.getChunks(k)): Promise<SectionImpl | undefined> {
  const sec = m.sections[kind];
  if (!sec) return undefined;
  const cols = await loadColumns(read, sec, colsOfTier(sec, tiers));
  const pj = cols.get('pfx') as ArrayBuffer | undefined;
  const prefixes = pj ? await resolvePrefixes(backend, m.source, bufToJson<(string | null)[]>(pj)) : [];
  const lazy = (names: readonly string[]): Promise<Cols> => {
    const want = names.filter((n) => !cols.has(n));
    return want.length ? loadColumns(read, sec, want) : Promise.resolve(new Map());
  };
  return new SectionImpl(kind, sec, cols, prefixes, m.gen, m.rev, lazy);
}

/** UI-thread start path (§5.8): manifest + hot columns of one section, no worker needed. rid/locators are not loaded. */
export async function readHotDirect(backend: Backend, source: SourceId, kind: MediaKind): Promise<SectionImpl | undefined> {
  const m = (await backend.manifests()).filter((x) => x.source === source && x.format === SNAPSHOT_FORMAT)[0];
  if (!m) return undefined;
  const s = await loadSection(backend, m, kind, ['hot']);
  if (!s) return undefined;
  return new SectionImpl(kind, s.meta, s.cols, s.prefixes, s.gen, s.rev);
}

/** Plain data + ArrayBuffers: post it with `transfer`. */
export interface HotExport {
  source: SourceId; kind: MediaKind; gen: number; rev: number;
  meta: ManifestSection; prefixes: string[]; columns: Record<string, ArrayBuffer>; transfer: ArrayBuffer[];
}

export function exportSection(source: SourceId, sec: SectionImpl, only?: readonly string[]): HotExport {
  const columns: Record<string, ArrayBuffer> = {};
  const transfer: ArrayBuffer[] = [];
  sec.cols.forEach((v, name) => {
    if (only ? only.indexOf(name) < 0 : colsOfTier(sec.meta, ['hot']).indexOf(name) < 0) return;
    const b = toBuf(v).slice(0);
    columns[name] = b; transfer.push(b);
  });
  return { source, kind: sec.kind, gen: sec.gen, rev: sec.rev, meta: sec.meta, prefixes: sec.prefixes.slice(), columns, transfer };
}

/** Builds (or, with `base`, updates) a hot Section on the UI thread from an export. */
export function sectionFromExport(x: HotExport, base?: SectionImpl): SectionImpl {
  const cols: Cols = new Map<string, ColValue>(base && base.gen === x.gen ? base.cols : undefined);
  for (const name of Object.keys(x.columns)) cols.set(name, view(colType(name, x.meta.widths), x.columns[name]!));
  return new SectionImpl(x.kind, x.meta, cols, x.prefixes, x.gen, x.rev);
}

/** Opens the primary backend (IDB); on failure (missing IDB, blocked, packaged-origin errors) falls back to `fallback`
 *  (normally ./memory: resync on every start plus a banner, DESIGN §2.2). */
export async function openBackendWithFallback(primary: () => Promise<Backend>, fallback: () => Backend | Promise<Backend>,
  o: { timeoutMs?: number } = {}): Promise<{ backend: Backend; fellBack: boolean; error?: unknown }> {
  try {
    const t = o.timeoutMs ?? 5000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = (): void => { if (timer !== undefined) clearTimeout(timer); };
    const backend = await Promise.race([
      primary(),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('backend open timed out')), t); }),
    ]).then((b) => { clear(); return b; }, (e: unknown) => { clear(); throw e; });
    return { backend, fellBack: false };
  } catch (error) {
    return { backend: await fallback(), fellBack: true, error };
  }
}
