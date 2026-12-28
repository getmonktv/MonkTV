import { dict } from '../../i18n/dict';

export const strings = dict<{
  play: string;
  resume: string;
  moreInfo: string;
  continueWatching: string;
  favouriteChannels: string;
  myList: string;
  services: string;
  live: string;
  catalogFailed: string;
  retry: string;
  sourceGone: string;
  resumeEp: string;
  playEp: string;
  heroPage: string;
}>('home', {
  play: 'Play',
  resume: 'Resume',
  moreInfo: 'More info',
  continueWatching: 'Continue watching',
  favouriteChannels: 'Favourite channels',
  myList: 'Watchlist',
  services: 'Streaming services',
  live: 'Live',
  catalogFailed: 'Catalogue not loaded',
  retry: 'Try again',
  sourceGone: 'Source removed',
  resumeEp: 'Resume {ep}',
  playEp: 'Play {ep}',
  heroPage: 'Title {n} of {total}',
});
