// Leaving the app after Back on the exit prompt.
import { BackHandler } from 'react-native';

export function exitApp(_target?: unknown): boolean { BackHandler.exitApp(); return true; }
