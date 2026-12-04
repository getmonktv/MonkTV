// Speech to text in browsers: the Web Speech API (Chrome, Edge, Safari), only on a secure page (https, localhost): the
// microphone is refused on http://. Imported only by the web entry: TV builds have none.
import type { Speech, SpeechError, SpeechSession } from '../types';

interface Alternative {
  transcript: string;
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<Alternative> & { isFinal: boolean }>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

const w =
  typeof window !== 'undefined'
    ? (window as unknown as {
        isSecureContext?: boolean;
        SpeechRecognition?: RecognitionClass;
        webkitSpeechRecognition?: RecognitionClass;
      })
    : undefined;
const Recognizer = w?.isSecureContext ? w.SpeechRecognition || w.webkitSpeechRecognition : undefined;

function errorOf(code: string): SpeechError {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied';
  if (code === 'no-speech') return 'no-speech';
  return 'failed';
}

let active: SpeechSession | undefined;

function listen(
  lang: string,
  heard: (text: string) => void,
  done: (r: { text: string } | { error: SpeechError }) => void,
): SpeechSession {
  active?.cancel();
  let over = false;
  let words = '';
  let error: SpeechError | undefined;
  let r: Recognition | undefined;
  const finish = (): void => {
    if (over) return;
    over = true;
    if (active === session) active = undefined;
    done(words ? { text: words } : { error: error ?? 'no-speech' });
  };
  const session: SpeechSession = {
    stop: () => r?.stop(),
    cancel() {
      if (over) return;
      over = true;
      if (active === session) active = undefined;
      if (r) {
        r.onresult = r.onerror = r.onend = null;
        r.abort();
      }
    },
  };
  active = session;
  try {
    r = new Recognizer!();
    r.lang = lang;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.continuous = false;
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]?.transcript ?? '';
      words = text.trim();
      if (words) heard(words);
    };
    r.onerror = (e) => {
      if (e.error !== 'aborted') error = errorOf(e.error);
    };
    r.onend = finish;
    r.start();
  } catch (_e) {
    // `done` is never synchronous.
    error = 'failed';
    void Promise.resolve().then(finish);
  }
  return session;
}

export const speech: Speech | undefined = Recognizer ? { listen } : undefined;
