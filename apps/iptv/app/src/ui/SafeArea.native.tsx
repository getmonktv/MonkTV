// Android draws the status and navigation bars, and the camera cutout, over the app: the screens keep clear of them. The
// video (PlayerLayer) is outside and fills the whole screen. TVs have no such insets.
import type { ReactElement, ReactNode } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export function SafeArea({ children }: { children: ReactNode }): ReactElement {
  if (Platform.isTV) return <>{children}</>;
  return <SafeAreaProvider style={fill}><SafeAreaView style={fill}>{children}</SafeAreaView></SafeAreaProvider>;
}
const fill = { flex: 1, backgroundColor: 'transparent' } as const;
