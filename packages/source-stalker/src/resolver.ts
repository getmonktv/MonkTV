// @monktv/source-stalker/resolver: one create_link per attempt of the PlaybackController, asked right before the stream opens.
// The old stream is closed and the new lease is held by then (the controller's order). The answer is a temporary link:
// it is returned, never kept, reused or logged. Each attempt asks for its own.
// - No `refresh`: the player would call it by itself after a 401/403, outside the controller's checks.
// - No portal header goes to the stream: the player follows redirects, which could take them to another origin. The
//   stream gets the User-Agent only.
import { extFromString, extName, parseQuery, parseUrl, serverLocalParts } from '@monktv/source-core';
import type { PlayRequest, PlayResolver, ResolveContext } from '@monktv/source-core';
import { playableUrl, readCmd } from './cmd';
import type { StalkerCfg } from './descriptor';
import { int, str } from './normalize';
import { StalkerError, portalOf, timeZone, userAgentOf } from './portal';
import type { J, Params } from './portal';
import { episodeCmd, readList } from './series';

type PlayerSource = Awaited<ReturnType<PlayResolver['resolve']>>;

const LINK_ERRORS: Readonly<Record<string, StalkerError['code']>> = { nothing_to_play: 'STALKER_NOTHING_TO_PLAY', link_fault: 'STALKER_LINK_FAULT' };
const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** The portal's id of the programme on air at `start`: an archive link is asked by it (OwnTV StreamUrlResolver). */
async function programmeId(ask: (p: Params) => Promise<unknown>, channel: string, start: number): Promise<string> {
  const d = serverLocalParts(start, { tz: timeZone(), offsetMin: 0 });
  const { hit } = await readList(ask, { type: 'epg', action: 'get_simple_data_table', ch_id: channel, date: `${d.year}-${pad(d.month)}-${pad(d.day)}` }, {
    hit: (o: J) => (int(o.start_timestamp) ?? Infinity) <= start && start < (int(o.stop_timestamp) ?? 0),
  });
  const id = hit && str(hit.id);
  if (!id || !/^[\w.-]{1,64}$/.test(id)) throw new StalkerError('STALKER_NO_ARCHIVE', 'the portal has no recording for this time');
  return id;
}

async function resolve(req: PlayRequest, ctx: ResolveContext<StalkerCfg>): Promise<PlayerSource> {
  const { ref, row, episode, catchup } = req;
  const { cfg, http, signal } = ctx;
  // There is no other format to ask for, and an alternate would cost a second link.
  if (req.alternate) throw new StalkerError('STALKER_UNSUPPORTED', 'there is no alternate format');
  if (!http || !ctx.target.canSetForbiddenHeaders || ctx.target.corsApplies) throw new StalkerError('STALKER_UNSUPPORTED', 'portals need the Android/iOS app');
  if (catchup && (ref.kind !== 'live' || catchup.start * 1000 > Date.now())) throw new StalkerError('STALKER_NO_ARCHIVE', 'there is no recording for this time');
  if (ref.kind === 'series' && !episode) throw new StalkerError('STALKER_NOTHING_TO_PLAY', 'a series needs an episode');

  const portal = portalOf(cfg);
  const net = { http, signal };
  const s = await portal.session(net);
  const ask = (params: Params): Promise<unknown> => portal.call(net, params);
  const link = async (type: string, cmd: string, series = 0): Promise<string> => {
    const js = await portal.call(net, { type, action: 'create_link', cmd, series, forced_storage: type === 'itv' ? 'undefined' : 0, disable_ad: 0, download: 0 }, { once: true });
    const o = js && typeof js === 'object' ? js as J : {};
    const error = str(o.error);
    if (error && error !== '0' && error !== 'false') throw new StalkerError(LINK_ERRORS[error.toLowerCase()] || 'STALKER_LINK_REFUSED', 'the portal refused a link');
    if (!str(o.cmd)) {
      portal.drop(); // often a dead token (OwnTV): the next attempt signs in again
      throw new StalkerError('STALKER_NO_LINK', 'the portal answered without a link');
    }
    return o.cmd as string;
  };

  let raw: string;
  if (catchup) {
    raw = await link('tv_archive', `auto /media/${await programmeId(ask, String(ref.rid), catchup.start)}.mpg`);
  } else if (episode) {
    const e = await episodeCmd(ref.rid, episode.rid, ask);
    raw = await link('vod', e.cmd, e.series);
  } else {
    const stored = row.loc && row.loc.k === 'url' ? readCmd(row.loc.url, cfg) : undefined;
    if (!stored) throw new StalkerError('STALKER_NOTHING_TO_PLAY', 'the portal gave no command for this item');
    raw = stored.direct ? stored.cmd : await link(ref.kind === 'live' ? 'itv' : 'vod', stored.cmd);
  }
  const url = playableUrl(raw, cfg, s.endpoint);

  const src: PlayerSource = {
    id: `${ref.source}|${ref.kind}|${ref.rid}${episode ? `|e|${episode.rid}` : ''}`,
    url, live: ref.kind === 'live' && !catchup, userAgent: userAgentOf(cfg), metadata: { title: row.name }, meta: { monktv: ref } as PlayerSource['meta'],
  };
  // `…/play/live.php?…&extension=ts`: the path does not name the format.
  const ext = extName(extFromString(parseQuery(parseUrl(url)!.query).extension));
  if (ext) src.hints = { filename: `${ref.rid}.${ext}` };
  if (row.logo && src.metadata) src.metadata.artworkUrl = row.logo;
  return src;
}

export const stalkerResolver: PlayResolver<StalkerCfg> = { plugin: 'stalker', resolve };
