// Android's status and navigation bars (phones): light icons on the app's dark background, hidden over full-screen video.
import type { ReactElement } from 'react';
import { Platform, StatusBar } from 'react-native';
import { NavigationBar } from 'expo-navigation-bar';

export function SystemBars({ hidden }: { hidden: boolean }): ReactElement | null {
  if (Platform.isTV) return null;
  return <><StatusBar hidden={hidden} barStyle="light-content" /><NavigationBar hidden={hidden} style="light" /></>;
}
