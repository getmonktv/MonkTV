// Films kept on a phone, a tablet or an Android TV: the system's own downloads (Downloads.swift: a background session)
// or a foreground service (Downloads.kt), both of which go on while the app is not on screen. The same functions and
// events on both.
import { requireNativeModule } from 'expo';
import { AppRegistry, PermissionsAndroid, Platform } from 'react-native';
import type { DownloadEvent, DownloadJob, Downloads } from '../types';

interface DownloadsModule {
  start(job: DownloadJob): Promise<void>;
  stop(): Promise<boolean>;
  files(): Promise<Awaited<ReturnType<Downloads['files']>>>;
  remove(ids: readonly string[]): Promise<void>;
  url(id: string): Promise<string | null>;
  free(): Promise<number | null>;
  /** iOS's: Android's service runs as long as a file is saved. */
  left?(files: number, name: string): Promise<void>;
  addListener(name: 'download', h: (e: DownloadEvent) => void): { remove(): void };
}

const native = requireNativeModule<DownloadsModule>('Downloads');

/** Downloads.kt runs it while files are saved, and ends it: JavaScript's timers go on while the app is not on screen. */
if (Platform.OS === 'android')
  AppRegistry.registerHeadlessTask('downloads', () => () => new Promise<void>(() => undefined));

/** Android 13+ asks the user before the service's notification shows; it runs all the same without it. Once per run. */
let asked = false;
function askToNotify(): void {
  if (asked || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  asked = true;
  void PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => undefined);
}

export const nativeDownloads: Downloads = {
  start(job) {
    askToNotify();
    return native.start({ ...job, headers: job.headers ?? {} });
  },
  stop: () => native.stop(),
  files: () => native.files(),
  remove: (ids) => native.remove(ids),
  async url(id) {
    const url = await native.url(id);
    if (!url) throw new Error('file not whole');
    return url;
  },
  free: async () => (await native.free()) ?? undefined,
  watch(h) {
    const s = native.addListener('download', h);
    return () => s.remove();
  },
  left: (files, name) => void native.left?.(files, name).catch(() => undefined),
};
