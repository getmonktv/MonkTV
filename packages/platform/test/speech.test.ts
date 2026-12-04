// @vitest-environment jsdom
// Speech to text: which builds have it, and the native recognizer's one-session rules (expo-speech-recognition mocked).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: (p: { children: unknown }) => p.children }));

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.doUnmock('react-native');
  vi.doUnmock('expo-speech-recognition');
});

class Recognition {}

describe('which builds listen', () => {
  it('the web where the Web Speech API is and the page is secure; never Tizen, webOS, VIDAA or Node', async () => {
    vi.stubGlobal('webkitSpeechRecognition', Recognition);
    vi.stubGlobal('isSecureContext', true);
    expect((await import('../src/web')).platform.speech).toBeDefined();
    for (const load of [
      () => import('../src/tizen'),
      () => import('../src/webos'),
      () => import('../src/vidaa'),
      () => import('../src/memory'),
    ])
      expect('speech' in (await load()).platform).toBe(false);
    vi.resetModules();
    vi.stubGlobal('isSecureContext', false);
    expect('speech' in (await import('../src/web')).platform).toBe(false);
    vi.resetModules();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    expect('speech' in (await import('../src/web')).platform).toBe(false);
  });
});

type Handler = (e?: unknown) => void;

/** The recognizer module: one set of events for the device, as expo-speech-recognition has. */
async function nativeSpeech(os: 'ios' | 'android', opts: { granted?: boolean; available?: boolean } = {}) {
  const on: Record<string, Handler[]> = {};
  const M = {
    addListener: vi.fn((name: string, h: Handler) => {
      (on[name] ||= []).push(h);
      return { remove: () => undefined };
    }),
    requestPermissionsAsync: vi.fn(async () => ({ granted: opts.granted !== false })),
    isRecognitionAvailable: vi.fn(() => opts.available !== false),
    getAudioSessionCategoryAndOptionsIOS: vi.fn(() => ({
      category: 'playback',
      categoryOptions: [],
      mode: 'moviePlayback',
    })),
    setCategoryIOS: vi.fn(),
    setAudioSessionActiveIOS: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  };
  vi.doMock('react-native', () => ({ Platform: { OS: os } }));
  vi.doMock('expo-speech-recognition', () => ({ ExpoSpeechRecognitionModule: M }));
  const { speech } = await import('../src/native/speech');
  const emit = (name: string, e?: unknown): void => on[name]?.forEach((h) => h(e));
  const result = (text: string, isFinal: boolean): void => emit('result', { isFinal, results: [{ transcript: text }] });
  return { speech, M, emit, result };
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('native', () => {
  it('Android without a recognition service has none; iOS always has one', async () => {
    expect((await nativeSpeech('android', { available: false })).speech).toBeUndefined();
    vi.resetModules();
    expect((await nativeSpeech('ios', { available: false })).speech).toBeDefined();
  });

  it('asks for the microphone, gives the words while spoken and the phrase at the end, then restores the iOS audio', async () => {
    const { speech, M, emit, result } = await nativeSpeech('ios');
    const heard: string[] = [];
    const done = vi.fn();
    speech!.listen('it-IT', (t) => heard.push(t), done);
    expect(done).not.toHaveBeenCalled();
    await tick();
    expect(M.start).toHaveBeenCalledWith(expect.objectContaining({ lang: 'it-IT', interimResults: true }));
    emit('start');
    result('la ca', false);
    result('la casa ', true);
    expect(M.setCategoryIOS).not.toHaveBeenCalled();
    emit('end');
    expect(heard).toEqual(['la ca', 'la casa']);
    expect(done).toHaveBeenCalledExactlyOnceWith({ text: 'la casa' });
    expect(M.setCategoryIOS).toHaveBeenCalledWith({ category: 'playback', categoryOptions: [], mode: 'moviePlayback' });
    expect(M.setAudioSessionActiveIOS).toHaveBeenCalledWith(false, { notifyOthersOnDeactivation: true });
  });

  it('a refused microphone never starts the recognizer; silence and failures are told apart', async () => {
    const refused = await nativeSpeech('android', { granted: false });
    const done = vi.fn();
    refused.speech!.listen('en-US', () => undefined, done);
    await tick();
    expect(refused.M.start).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith({ error: 'denied' });
    vi.resetModules();
    const { speech, emit } = await nativeSpeech('android');
    for (const [code, error] of [
      ['no-speech', 'no-speech'],
      ['speech-timeout', 'no-speech'],
      ['network', 'failed'],
      ['not-allowed', 'denied'],
    ] as const) {
      const d = vi.fn();
      speech!.listen('en-US', () => undefined, d);
      await tick();
      // A failure before the recognizer started still ends the run.
      emit('error', { error: code });
      emit('end');
      expect(d).toHaveBeenCalledExactlyOnceWith({ error });
    }
  });

  it('Android: a cancelled session says nothing; the next starts after its end, and a late second end is dropped', async () => {
    const { speech, M, emit, result } = await nativeSpeech('android');
    const first = vi.fn();
    const a = speech!.listen('en-US', () => undefined, first);
    await tick();
    emit('audiostart');
    result('du', false);
    a.cancel();
    expect(M.abort).toHaveBeenCalledOnce();
    const heard: string[] = [];
    const second = vi.fn();
    const b = speech!.listen('en-US', (t) => heard.push(t), second);
    await tick();
    // The recognizer is still busy with the first: the second waits.
    expect(M.start).toHaveBeenCalledOnce();
    emit('error', { error: 'aborted' });
    emit('end');
    expect(M.start).toHaveBeenCalledTimes(2);
    // The abort crossed the first run's own end: its second `end` comes before the next run opens.
    emit('end');
    expect(second).not.toHaveBeenCalled();
    emit('audiostart');
    emit('start');
    result('dune', false);
    b.stop();
    expect(M.stop).toHaveBeenCalledOnce();
    result('dune', true);
    emit('end');
    expect(first).not.toHaveBeenCalled();
    expect(heard).toEqual(['dune', 'dune']);
    expect(second).toHaveBeenCalledExactlyOnceWith({ text: 'dune' });
  });

  it('iOS: a cancel before the recognizer started aborts once it starts, and the audio is put back at its end', async () => {
    const { speech, M, emit, result } = await nativeSpeech('ios');
    const first = vi.fn();
    const a = speech!.listen('en-US', () => undefined, first);
    await tick();
    a.cancel();
    // An abort now would end nothing on iOS while the start went on and opened the microphone.
    expect(M.abort).not.toHaveBeenCalled();
    const second = vi.fn();
    const b = speech!.listen('en-US', () => undefined, second);
    await tick();
    b.stop();
    expect(M.stop).not.toHaveBeenCalled();
    emit('start');
    expect(M.abort).toHaveBeenCalledOnce();
    emit('audiostart');
    result('zombie', true);
    emit('error', { error: 'aborted' });
    expect(M.setCategoryIOS).not.toHaveBeenCalled();
    emit('end');
    expect(M.setCategoryIOS).toHaveBeenCalledOnce();
    expect(M.setAudioSessionActiveIOS).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    // The second starts now, and its early stop waits for it to start too.
    expect(M.start).toHaveBeenCalledTimes(2);
    expect(M.stop).not.toHaveBeenCalled();
    emit('start');
    expect(M.stop).toHaveBeenCalledOnce();
    emit('end');
    expect(second).toHaveBeenCalledExactlyOnceWith({ error: 'no-speech' });
    expect(M.setCategoryIOS).toHaveBeenCalledTimes(2);
  });

  it('a new listen cancels the one before', async () => {
    const { speech, M, emit } = await nativeSpeech('android');
    const first = vi.fn();
    speech!.listen('en-US', () => undefined, first);
    await tick();
    emit('audiostart');
    speech!.listen(
      'en-US',
      () => undefined,
      () => undefined,
    );
    expect(M.abort).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
