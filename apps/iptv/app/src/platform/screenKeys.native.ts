// Native keys for the open screen: the first listeners of the remote (remote.ts).
import { remote } from './remote-source.native';
import type { ScreenKeyListener } from './types';

export function listenScreenKeys(_host: unknown, l: ScreenKeyListener): () => void {
  return remote.onScreen({ down: (e) => l.down?.(e) ?? false, up: (key) => l.up?.({ key }) });
}
