// @monktv/sources: add, open and search sources. Kinds load lazily; the app never branches on a kind.
import { kinds } from './core/registry';
import type { Claim, Probed } from './core/registry';
import { GUIDE_SHIFT, kvGet, kvSet, secretGet, wipe } from './core/store';
import { normalizeInputUrl, parseUrl, validHost } from './core/url';
import { abortError, childController, isAbort, randomId } from './core/util';
import { StreamError } from '@monktv/player/types';
import { SourceError } from './types';
import type {
  Added,
  CodeSignIn,
  FindListener,
  Offers,
  FindResult,
  SavedInput,
  Source,
  SourceEntry,
  SourceInput,
  SourceKind,
  TitleQuery,
} from './types';

export * from './types';
export { foldText } from './core/util';
export { builtinAddons } from './stremio/detect';
export { setTorrServer } from './stremio/torrent';
export { setYouTube } from './stremio/index';
export { communityAddons } from './stremio/community';
export { channelLabel, nameAndQuality } from './core/match';
export { qualityOf, releaseFit, releaseOf, releaseWords, setAudioLanguages } from './core/media';
export type { Release } from './core/media';
export { onChannelsChanged, syncPlace } from './core/library';

const FIND_TIMEOUT_MS = 8000;

/** A claim of the kind the user chose. A playlist chosen as such may be a panel's own (get.php with its login): that
 *  panel, with the playlist kept as its fallback. Emby's sign-in is Jellyfin's: the server says which it is. */
const accepts = (k: SourceKind, c: Claim): boolean =>
  c.kind === k || (k === 'm3u' && c.kind === 'xtream' && !!c.data.m3u) || (k === 'emby' && c.kind === 'jellyfin');

/**
 * Recognizes the input (only as the chosen `kind` when there is one), then probes the most likely kinds in turn (API or playlist endpoints only, never a stream)
 * until one works, or until a kind needs more input. Wrong credentials, an expired account or a blocked server end
 * the search: another kind on the same server would only fail the same way. With `replaceId` the source keeps its id (and the user's state) and its old
 * data is replaced once the new probe passed. Among `twins` (the entries the user has), one that is the same source
 * (same kind and key) is returned unsaved as `{ twin }`, for the user to replace or keep beside it.
 */
export async function addSource(
  input: SourceInput,
  signal: AbortSignal,
  replaceId?: string,
  twins?: readonly SourceEntry[],
): Promise<Added> {
  const url = normalizeInputUrl(input.url);
  const u = parseUrl(url);
  if (!u || !validHost(u)) throw new SourceError('not-a-source', 'This is not a link.');
  // A new link replaces the data, not the user's choices: their guide link and their guide shift stay.
  const old = replaceId ? await secretGet<Record<string, string>>(replaceId) : undefined;
  if (old?.epg && !input.epg) input = { ...input, epg: old.epg };
  let claims: Claim[] = [];
  for (const k of Object.keys(kinds) as Array<keyof typeof kinds>) {
    const kind = kinds[k];
    if (kind) claims.push(...kind.detect(input, url));
  }
  // The same panel and sign-in, saved again from its form: its playlist link, the fallback, stays.
  if (old?.m3u)
    for (const { kind, data } of claims)
      if (kind === 'xtream' && (['base', 'user', 'pass'] as const).every((k) => data[k] === old[k]))
        data.m3u ??= old.m3u;
  const chosen = input.kind;
  if (chosen) claims = claims.filter((c) => accepts(chosen, c));
  claims.sort((a, b) => b.score - a.score);
  if (!claims.length)
    throw new SourceError('not-a-source', 'This is not a playlist, a panel or a server this app knows.');
  /** The error to report: the first one, unless it only said "not this kind" and a later one says more. */
  let failure: unknown;
  const notThis = (e: unknown): boolean => e instanceof SourceError && e.reason === 'not-a-source';
  for (const c of claims) {
    // A kind this build cannot use is refused before asking for anything or loading its code.
    if (kinds[c.kind]!.available?.() === false) {
      if (failure === undefined || notThis(failure))
        failure = new SourceError('app-only', 'This kind of source needs request headers that this build cannot send.');
      break;
    }
    // A kind that still needs input is asked for it, unless a likelier kind already failed for another reason.
    if (c.needs) {
      if (failure === undefined || notThis(failure)) return { needs: c.needs };
      continue;
    }
    let probed: Probed;
    try {
      probed = await (await kinds[c.kind]!.load()).probe(c, signal);
    } catch (e) {
      if (isAbort(e) || signal.aborted) throw abortError();
      if (failure === undefined || (notThis(failure) && !notThis(e))) failure = e;
      if (
        e instanceof SourceError &&
        (e.reason === 'auth' || e.reason === 'expired' || e.reason === 'blocked-here' || e.reason === 'app-only')
      )
        break;
      continue;
    }
    const kind = probed.kind ?? c.kind;
    const twin = probed.key ? twins?.find((e) => e.kind === kind && e.key === probed.key) : undefined;
    if (twin) return { twin };
    // The server answered. Saving is the device's part: its failure (a keychain that refuses) is not the server's and
    // no other kind would fare better, so it is thrown as it is.
    const id = replaceId ?? randomId('src_', 12);
    const shift = replaceId ? await kvGet<number>(replaceId, GUIDE_SHIFT) : undefined;
    if (replaceId) await wipe(replaceId, true);
    await probed.save(id);
    if (shift) await kvSet(id, GUIDE_SHIFT, shift);
    const offers = probed.offers ?? kinds[kind]!.offers;
    return {
      entry: {
        id,
        kind,
        name: probed.name,
        enabled: probed.enabled ?? true,
        ...(offers ? { offers } : {}),
        ...(probed.key ? { key: probed.key } : {}),
      },
    };
  }
  // Only what the server said is a SourceError: anything else failed on this device and keeps its own error.
  throw failure;
}

/** Starts a sign-in with a code (Plex): the code to show at once; its `servers` then waits for the user. */
export async function codeSignIn(signal: AbortSignal): Promise<CodeSignIn> {
  return (await import('./plex/signin')).codeSignIn(signal);
}

/** The link and sign-in of a saved source, for the user to see, copy or change in its form: the only call that gives a
 *  credential to the app, which keeps it in that form alone. Jellyfin's and Emby's have no password: it is not kept.
 *  Plex's has nothing: its sign-in is on Plex's own page. */
export async function sourceInput(entry: SourceEntry): Promise<SavedInput> {
  const kind = kinds[entry.kind];
  if (!kind) throw new SourceError('not-a-source', 'This kind of source is not available in this build.');
  return (await kind.load()).input(entry.id);
}

/** Stops its sync, then wipes the source's secrets and every value it stored. */
export function removeSource(id: string): Promise<void> {
  return wipe(id);
}

/** What stream() and inUse() throw for `e`: a refused or expired login refuses the stream (StreamError 'refused');
 *  anything else (a StreamError, an abort, another source error, which the player ends as 'network') as it is. */
function streamError(e: unknown): unknown {
  return e instanceof SourceError && (e.reason === 'auth' || e.reason === 'expired')
    ? new StreamError('refused', e.message)
    : e;
}

/** The saved source, with the contract's errors applied once for every kind: a refused or expired login refuses
 *  its stream (streamError). */
export async function openSource(entry: SourceEntry): Promise<Source> {
  const kind = kinds[entry.kind];
  if (!kind) throw new SourceError('not-a-source', 'This kind of source is not available in this build.');
  const s = (await kind.load()).open(entry);
  const { stream, inUse } = s;
  s.stream = (key, signal, opts) =>
    stream(key, signal, opts).catch((e: unknown) => {
      throw streamError(e);
    });
  if (inUse)
    s.inUse = (signal) =>
      inUse(signal).catch((e: unknown) => {
        throw streamError(e);
      });
  return s;
}

/** Whether this build can add a source of `kind` and use it: false for a kind addSource refuses here ('app-only').
 *  Static, no request. */
export function kindAvailable(kind: SourceKind): boolean {
  const k = kinds[kind];
  return !!k && (k.available?.() ?? true);
}

/** What a source gives: as saved with it, else as its kind or its stored data says (an entry saved before `offers`).
 *  Reads no network. */
export async function offersOf(entry: SourceEntry): Promise<Offers> {
  if (entry.offers) return entry.offers;
  const kind = kinds[entry.kind];
  if (kind?.offers) return kind.offers;
  const s = await openSource(entry);
  return (await s.offers?.()) ?? { video: true };
}

/**
 * Searches every source in parallel. `onResult` is called once per source: its candidates, its error, or 'unreachable'
 * after 8 s. After `signal` aborts no further result is reported.
 */
export async function findAll(
  sources: Source[],
  query: TitleQuery,
  signal: AbortSignal,
  onResult: FindListener,
): Promise<void> {
  await Promise.all(
    sources.map(async (source) => {
      const { controller, done } = childController(signal);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_r, reject) => {
        timer = setTimeout(() => {
          reject(new SourceError('unreachable', 'The source did not answer in time.'));
          controller.abort();
        }, FIND_TIMEOUT_MS);
      });
      let result: FindResult;
      try {
        const asks = source.asks ? await Promise.race([source.asks(query, controller.signal), late]) : true;
        result = asks
          ? { candidates: await Promise.race([source.find(query, controller.signal), late]) }
          : { candidates: [], unasked: true };
      } catch (e) {
        result = {
          error: e instanceof SourceError ? e : new SourceError('unreachable', 'The source could not search.'),
        };
      } finally {
        clearTimeout(timer);
        done();
      }
      if (!signal.aborted) onResult(source, result);
    }),
  );
}
