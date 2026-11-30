// Test only (ENTRY_FILE=spike.tsx): VLC driven by a local test server, to see when a stopped player has closed its requests.
import { registerRootComponent } from 'expo';
import { VlcView, type VlcRef, type VlcSource } from './modules/vlc-player';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

const BASE = 'http://localhost:8097';
interface Cmd { op: 'open' | 'stop' | 'unmount' | 'seek' | 'pause' | 'play'; source?: VlcSource; ms?: number }
const say = (type: string, data?: unknown) => { void fetch(`${BASE}/ev`, { method: 'POST', body: JSON.stringify({ type, data }) }).catch(() => undefined); };

function Spike() {
  const [src, setSrc] = useState<{ source: VlcSource; key: number } | null>(null);
  const ref = useRef<VlcRef>(null);
  useEffect(() => {
    const app = AppState.addEventListener('change', (s) => say('app', s));
    let on = true;
    const loop = async () => {
      say('ready');
      while (on) {
        try {
          const c = await (await fetch(`${BASE}/next`)).json() as Cmd | null;
          if (!c) continue;
          if (c.op === 'open') setSrc((s) => ({ source: { ...c.source!, options: [':no-audio', ...(c.source!.options ?? [])] }, key: (s?.key ?? 0) + 1 }));
          else if (c.op === 'unmount') setSrc(null);
          else if (c.op === 'seek') await ref.current?.seek(c.ms!);
          // The driver's 'stopped' is what stop() promises: VLC has stopped and its request has ended.
          else if (c.op === 'stop') say('stopped', await ref.current?.stop());
          else await ref.current?.[c.op]();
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
        <VlcView
          key={src.key} ref={ref} style={styles.fill} source={src.source} muted // and ':no-audio': the simulator would play it on the Mac
          onState={(e) => say(e.nativeEvent.state === 'stopped' ? 'vlc-stopped' : e.nativeEvent.state, src.key)}
          onFailure={(e) => say('failure', e.nativeEvent)} onTime={(e) => say('time', e.nativeEvent.ms)}
          onLength={(e) => say('first', e.nativeEvent.ms)} onTracks={(e) => say('tracks', e.nativeEvent)}
        />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: 'black' }, fill: { flex: 1 } });
registerRootComponent(Spike);
