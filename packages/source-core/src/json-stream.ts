// @tuo/source-core/json-stream: wrapper of @streamparser/json@0.0.26 (DESIGN §2.8), used through its documented API:
// `new JSONParser({ paths: ['$.*'], keepStack: false })`, `onValue`, `write`, `end`, `isEnded`.
// The root entry never imports this module: callers pass `() => import('@tuo/source-core/json-stream')` to
// readJsonBounded, so UI-thread bundles never contain the parser (DESIGN §1.4).
import { JSONParser } from '@streamparser/json';

/** Streaming parser over the items of a top-level JSON array or object (`paths: ['$.*']`). */
export interface JsonItemStream {
  /** Throws a JsonStreamError ('invalid') on malformed input. */
  write(chunk: Uint8Array): void;
  /** Ends the stream; `truncated` is true when the input stopped inside the top-level value (or was empty). */
  end(): { truncated: boolean };
}

export class JsonStreamError extends Error {
  readonly kind!: 'invalid';
  constructor(message: string) { super(message); this.name = 'JsonStreamError'; (this as { kind: string }).kind = 'invalid'; }
}

export function createJsonItemStream(onItem: (value: unknown) => void): JsonItemStream {
  const parser = new JSONParser({ paths: ['$.*'], keepStack: false });
  let sawData = false;
  parser.onValue = ({ value }) => { onItem(value); };
  return {
    write(chunk) {
      if (!chunk.length) return;
      if (parser.isEnded) {
        // Only whitespace may follow the top-level value.
        for (let i = 0; i < chunk.length; i++) {
          const c = chunk[i];
          if (c !== 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09) throw new JsonStreamError('data after the end of the JSON value');
        }
        return;
      }
      if (!sawData) for (let i = 0; i < chunk.length; i++) { const c = chunk[i]; if (c !== 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09) { sawData = true; break; } }
      try { parser.write(chunk); } catch (e) { throw new JsonStreamError(e instanceof Error ? e.message : String(e)); }
    },
    end() {
      if (parser.isEnded) return { truncated: false };
      if (!sawData) return { truncated: true };
      try { parser.end(); } catch (_e) { return { truncated: true }; }
      return { truncated: false };
    },
  };
}
