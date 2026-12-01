// @monktv/source-jellyfin/resolver: UI-thread PlayResolver, pure, no request. Original files only.
//
// GET /Videos/{id}/stream?static=true&mediaSourceId={id} is documented as "the original file will be streamed statically
// without any encoding". In VideosController.cs every static case sends the file, refuses with 400 or proxies a remote
// file as it is, except one: a DVD or Blu-ray folder starts ffmpeg. Those never become rows or episodes (normalize.ts), so
// no such URL is ever built. Nothing else is in the URL: no container, codec, bitrate, size or session parameter.
// The media source id of a version is the id of that version's item (BaseItem.GetVersionInfo), so the item id always
// plays the item's own file, the one whose VideoType and container the sync read.
import { Ext, extName } from '@monktv/source-core';
import type { PlayerSource, SourceMeta } from '@monktv/player-core';
import type { BuildTarget, PlayRequest, PlayResolver, ResolveContext } from '@monktv/source-core';
import type { JellyfinCfg } from './descriptor';

// Shared with the root entry. They live here, not in a module of their own: a chunk shared by both entries would be in
// the UI bundle, where tests/preset-contents.mjs only allows descriptor.* and resolver.* files of a source package.
const CLIENT_VERSION = '0.1.0';
export const enc = encodeURIComponent;
export const baseOf = (cfg: JellyfinCfg): string => cfg.base.replace(/\/+$/, '');

/** `MediaBrowser Client="…", Device="…", DeviceId="…", Version="…"[, Token="…"]`, each value URI-encoded. */
export function authHeader(cfg: JellyfinCfg, target: Pick<BuildTarget, 'id'>, token?: string): string {
  const v: [string, string][] = [['Client', 'MonkTV'], ['Device', target.id], ['DeviceId', cfg.deviceId || ''], ['Version', CLIENT_VERSION]];
  if (token) v.push(['Token', token]);
  return `MediaBrowser ${v.map(([k, x]) => `${k}="${enc(x)}"`).join(', ')}`;
}

const MIME: Readonly<Record<number, string>> = {
  [Ext.mp4]: 'video/mp4', [Ext.mkv]: 'video/x-matroska', [Ext.ts]: 'video/mp2t', [Ext.avi]: 'video/x-msvideo',
};

export const jellyfinResolver: PlayResolver<JellyfinCfg> = {
  plugin: 'jellyfin',
  async resolve(req: PlayRequest, ctx: ResolveContext<JellyfinCfg>): Promise<PlayerSource> {
    const { ref, row, episode } = req;
    const { cfg, target } = ctx;
    // There is one file and no other format: an alternate could only be a transcoded stream.
    if (req.alternate) throw new Error('jellyfin: there is no alternate, only the original file');
    if (ref.kind === 'live' || req.catchup) throw new Error('jellyfin: there are no live streams');
    if (ref.kind === 'series' && !episode) throw new Error('jellyfin: a series play request needs an episode');
    if (!cfg.token) throw new Error('jellyfin: not signed in');
    const rid = String(ref.kind === 'series' ? episode!.rid : ref.rid);
    const ext = (ref.kind === 'series' ? episode!.ext : row.containerExt || row.ext) || Ext.none;
    let url = `${baseOf(cfg)}/Videos/${enc(rid)}/stream?static=true&mediaSourceId=${enc(rid)}`;
    const src: PlayerSource = {
      id: `${ref.source}|${ref.kind}|${ref.rid}${ref.kind === 'series' ? `|e|${rid}` : ''}`,
      url, live: false, metadata: { title: row.name }, meta: { monktv: ref } as SourceMeta,
      // No `refresh`: the URL is static, so after a 401 the same address would be opened again.
    };
    // Native players can send the header; a browser's media element cannot.
    if (target.canSetForbiddenHeaders) src.headers = { Authorization: authHeader(cfg, target, cfg.token) };
    else url += `&ApiKey=${enc(cfg.token)}`;
    src.url = url;
    // The URL has no extension: these are what the player's canPlay verdict reads. An unknown container gives no hint.
    const name = extName(ext), mime = MIME[ext];
    if (name) src.hints = { filename: `${rid}.${name}` };
    if (mime) src.mimeType = mime;
    if (row.logo && src.metadata) src.metadata.artworkUrl = row.logo;
    return src;
  },
};
