// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { playback } from '@monktv/player';
import { StreamError, type Subtitle } from '@monktv/player/types';
import {
  addSource,
  findAll,
  onChannelsChanged,
  openSource,
  releaseFit,
  releaseOf,
  releaseWords,
  removeSource,
} from '@monktv/sources';
import type { Candidate, Channel, Source, SourceEntry } from '@monktv/sources';

// Add a source from what the user typed. Probes API or playlist endpoints only: never a stream.
export async function add(signal: AbortSignal): Promise<SourceEntry | undefined> {
  const added = await addSource({ url: 'http://example.com:8080', user: 'user', pass: 'pass' }, signal);
  if (!('entry' in added)) return undefined; // ask the user for added.needs ('user', 'pass', 'mac', 'playlist'), add again
  return added.entry; // the app keeps the entries, in the user's order; the package keeps the rest
}

// Download its lists and guide. Call it only while nothing plays.
export async function sync(entry: SourceEntry, signal: AbortSignal): Promise<Source> {
  const source = await openSource(entry);
  await source.sync?.(signal, (p) =>
    console.log(p.list, p.saving ? 'storing' : 'downloading', Math.round(p.ratio * 100)),
  );
  return source;
}

// Find a film in every source at once: one answer per source, in any order.
export async function find(sources: Source[], signal: AbortSignal): Promise<Map<Source, Candidate[]>> {
  const found = new Map<Source, Candidate[]>();
  await findAll(sources, { type: 'movie', tmdb: 603, titles: ['The Matrix'], year: 1999 }, signal, (source, r) => {
    // Best first; each says what it is without opening it: c.resolution, c.hdr, c.audio, c.container, c.sizeBytes…
    if ('candidates' in r) found.set(source, r.candidates);
    else console.log(source.entry.name, r.error.reason); // 'not-ready', 'unreachable', 'auth'…
  });
  return found;
}

// Play a candidate: the stream is built inside `resolve`, after the player closed the previous one.
export async function play(source: Source, candidate: Candidate): Promise<void> {
  const result = await playback.open(async (signal) => {
    const use = await source.inUse?.(signal);
    if (use && use.active >= use.max) throw new StreamError('refused', 'The account is in use elsewhere.');
    return source.stream(candidate.key, signal);
  });
  if (!result.ok && 'failure' in result) console.log(result.failure.reason);
}

// Which add-on subtitle fits the candidate that plays: 0 none, higher better; and what it was made for, in a few words.
export function subtitleFit(candidate: Candidate, subtitle: Subtitle): { fit: number; words: string } {
  const made = releaseOf(subtitle.release); // its release, as OpenSubtitles names it
  return { fit: releaseFit(made, releaseOf(candidate.label)), words: releaseWords(made) }; // 'BluRay · EXAMPLE'
}

// Read channels page by page: the list keeps its header in memory and a few pages of channels.
export async function firstChannels(source: Source, signal: AbortSignal): Promise<Channel[]> {
  const list = await source.channels?.(signal);
  if (!list) return []; // no list stored yet: sync first
  const out: Channel[] = [];
  for (let pos = 0; pos < Math.min(list.count, 50); pos++) {
    const channel = list.peek(pos) ?? (await list.read(pos));
    if (channel) out.push(channel);
  }
  return out;
}

// What is on now: the guide reads a channel's programmes from storage first.
export async function onNow(source: Source, channel: Channel, signal: AbortSignal): Promise<string | undefined> {
  const guide = await source.guide?.(signal);
  if (!guide) return undefined;
  await guide.load([channel.id]);
  return guide.nowNext(channel.id, Date.now() / 1000)?.[0]?.title;
}

// A sync replaced the channel pages: a list read before can no longer read them.
export const stop = onChannelsChanged((sourceId) => console.log('open the channels of', sourceId, 'again'));

// Remove a source: its sync stops, its secrets and stored data go.
export const remove = (entry: SourceEntry): Promise<void> => removeSource(entry.id);
