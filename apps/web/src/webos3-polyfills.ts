// webOS 3.x runs Chromium 38: web APIs core-js does not cover. Loaded first, in plugin-legacy's polyfill chunk.
import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only';
import 'whatwg-fetch';
import { ResizeObserver } from '@juggle/resize-observer';

// react-native-web measures layouts (onLayout) with ResizeObserver; without it lists never learn their size.
if (!('ResizeObserver' in window)) (window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserver;
