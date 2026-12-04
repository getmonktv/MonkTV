// What the shared packages use and React Native for Vega's Hermes lacks: TextDecoder (playlists, guides, subtitles;
// streaming, every WHATWG encoding).
import { TextDecoder } from '@sinonjs/text-encoding';

(globalThis as { TextDecoder?: unknown }).TextDecoder = TextDecoder;
