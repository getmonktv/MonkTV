// Speech to text on Android and iOS: expo-speech-recognition (Android's SpeechRecognizer, iOS's SFSpeechRecognizer).
// One recognizer per device, and its events carry no run: one native run at a time, and a new one starts only after
// the last one's `end`. A run's events count only once it has opened (`start`, `audiostart` or a real error), so a
// late `end` of the run before is dropped. A stop or cancel before it opens waits for it: on iOS `start` and `abort`
// run in separate tasks, and an early abort would end nothing while the microphone opened anyway. iOS: the audio
// session is put back as it was and released at the run's `end`, once the recognizer has let go of the microphone, so
// the player's sound and other apps' music are not left in the recorder's mode.
import { Platform as RN } from 'react-native';
import { ExpoSpeechRecognitionModule as M, type ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
import type { Speech, SpeechError, SpeechSession } from '../types';

interface Run {
  /** The session it listens for; undefined once cancelled. */
  s: Listener | undefined;
  open: boolean;
  /** Asked before it opened. */
  want?: 'stop' | 'abort';
  audio?: ReturnType<typeof M.getAudioSessionCategoryAndOptionsIOS>;
}
interface Listener {
  heard(text: string): void;
  error(code: ExpoSpeechRecognitionErrorCode): void;
  end(): void;
}

/** The native run in flight. */
let run: Run | undefined;
/** A session waiting for the recognizer to be free. */
let next: (() => void) | undefined;
let active: SpeechSession | undefined;
let wired = false;

function open(r: Run): void {
  if (r.open) return;
  r.open = true;
  if (r.want === 'abort') M.abort();
  else if (r.want === 'stop') M.stop();
}

function wire(): void {
  if (wired) return;
  wired = true;
  M.addListener('start', () => run && open(run));
  M.addListener('audiostart', () => run && open(run));
  M.addListener('result', (e) => {
    const text = e.results[0]?.transcript?.trim();
    if (run?.open && text) run.s?.heard(text);
  });
  M.addListener('error', (e) => {
    // `aborted` is our own cancel, sent before the run ends.
    if (!run || e.error === 'aborted') return;
    open(run);
    run.s?.error(e.error);
  });
  M.addListener('end', () => {
    if (!run?.open) return;
    const r = run;
    run = undefined;
    if (r.audio) {
      try {
        M.setCategoryIOS(r.audio);
        M.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
      } catch (_e) {
        /* the session is the system's again anyway */
      }
    }
    r.s?.end();
    const n = next;
    next = undefined;
    n?.();
  });
}

function errorOf(code: ExpoSpeechRecognitionErrorCode): SpeechError {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied';
  if (code === 'no-speech' || code === 'speech-timeout') return 'no-speech';
  return 'failed';
}

function listen(
  lang: string,
  heard: (text: string) => void,
  done: (r: { text: string } | { error: SpeechError }) => void,
): SpeechSession {
  wire();
  active?.cancel();
  let over = false;
  let words = '';
  let error: SpeechError | undefined;
  let mine: Run | undefined;
  let stopped = false;
  const me: Listener = {
    heard(text) {
      words = text;
      heard(text);
    },
    error(code) {
      error = errorOf(code);
    },
    end() {
      if (over) return;
      over = true;
      if (active === session) active = undefined;
      done(words ? { text: words } : { error: error ?? 'no-speech' });
    },
  };
  const begin = (): void => {
    if (over) return;
    if (run) {
      next = begin;
      return;
    }
    mine = run = { s: me, open: false, ...(stopped ? { want: 'stop' as const } : {}) };
    try {
      if (RN.OS === 'ios') mine.audio = M.getAudioSessionCategoryAndOptionsIOS();
      M.start({ lang, interimResults: true, maxAlternatives: 1, continuous: false, iosTaskHint: 'search' });
    } catch (_e) {
      run = undefined;
      error = 'failed';
      me.end();
    }
  };
  void M.requestPermissionsAsync().then(
    (p) => {
      if (over) return;
      if (p.granted) return begin();
      error = 'denied';
      me.end();
    },
    () => {
      error = 'failed';
      me.end();
    },
  );
  const session: SpeechSession = {
    stop() {
      if (over) return;
      stopped = true;
      if (mine?.open) M.stop();
      else if (mine) mine.want ??= 'stop';
    },
    cancel() {
      if (over) return;
      over = true;
      if (active === session) active = undefined;
      if (next === begin) next = undefined;
      if (!mine) return;
      mine.s = undefined;
      if (mine.open) M.abort();
      else mine.want = 'abort';
    },
  };
  active = session;
  return session;
}

/** Android needs a recognition service (Google's app, Android TV's own); iOS always has one (it may need the network). */
function available(): boolean {
  try {
    return RN.OS !== 'android' || M.isRecognitionAvailable();
  } catch (_e) {
    return false;
  }
}

export const speech: Speech | undefined = available() ? { listen } : undefined;
