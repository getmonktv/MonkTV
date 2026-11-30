// A Pressable for touch that never takes Android's own focus: the remote's focus belongs to norigin (focus/index.native.ts).
// With both, one OK would press a button twice (two plays, two streams).
import { Pressable as Base, type PressableProps } from 'react-native';
import type { Ref } from 'react';

export function Pressable({ ref, ...p }: PressableProps & { ref?: Ref<unknown> }) {
  return <Base {...p} ref={ref as never} focusable={false} />;
}
