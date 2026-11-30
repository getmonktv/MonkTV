// Test only (ENTRY_FILE=spike.tsx): mpv driven by a local test server, to see when a stopped player has closed its requests.
import { registerRootComponent } from 'expo';
import { MpvView, type MpvRef, type MpvSource } from './modules/mpv-player';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

const BASE = 'http://localhost:8097';
interface Cmd { op: 'open' | 'stop' | 'unmount' | 'seek' | 'pause' | 'play'; source?: MpvSource; ms?: number }
const say = (type: string, data?: unknown) => { void fetch(`${BASE}/ev`, { method: 'POST', body: JSON.stringify({ type, data }) }).catch(() => undefined); };

function Spike() {
  const [src, setSrc] = useState<{ source: MpvSource; key: number } | null>(null);
  const ref = useRef<MpvRef>(null);
  useEffect(() => {
    const app = AppState.addEventListener('change', (s) => {
      say('app', s);
      if (s === 'background') void ref.current?.stop().then((ok) => say('stopped-hidden', ok)); // as the app's controller does
    });
    let on = true;
    const loop = async () => {
      say('ready');
      while (on) {
        try {
          const c = await (await fetch(`${BASE}/next`)).json() as Cmd | null;
          if (!c) continue;
          if (c.op === 'open') setSrc((s) => ({ source: { ...c.source!, options: { ao: 'null', ...c.source!.options } }, key: (s?.key ?? 0) + 1 }));
          else if (c.op === 'unmount') setSrc(null);
          else if (c.op === 'seek') await ref.current?.seek(c.ms! / 1000);
          // The driver's 'stopped' is what stop() promises: mpv has ended the file and its requests are closed.
          else if (c.op === 'stop') say('stopped', await ref.current?.stop());
          else await ref.current?.setPaused(c.op === 'pause');
          say(`done:${c.op}`);
        } catch (e) { say('loop-error', String(e)); await new Promise((r) => setTimeout(r, 1000)); }
      }
    };
    void loop();
    return () => { on = false; app.remove(); };
  }, []);
  return (
    <View style={styles.root}>
      {src ? (
        <MpvView
          key={src.key} ref={ref} style={styles.fill} source={src.source} muted // and no audio output: the simulator would play it on the Mac
          onState={(e) => say(e.nativeEvent.state, src.key)} onFailure={(e) => say('failure', e.nativeEvent)}
          onTime={(e) => say('time', Math.round(e.nativeEvent.seconds * 1000))} onDuration={(e) => say('first', Math.round(e.nativeEvent.seconds * 1000))}
          onTracks={(e) => say('tracks', (JSON.parse(e.nativeEvent.json) as { type: string; lang?: string; codec?: string }[]).map((t) => `${t.type}:${t.codec ?? ''}:${t.lang ?? ''}`))}
        />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: 'black' }, fill: { flex: 1 } });
registerRootComponent(Spike);
