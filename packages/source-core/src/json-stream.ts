// @tuo/source-core/json-stream: lazy wrapper of @streamparser/json@0.0.26 (DESIGN §2.8). Skeleton (w0-scaffold).
// The real implementation imports @streamparser/json here and only here; the root entry never does.

/** Streaming parser over the items of a top-level JSON array (`paths: ['$.*']`). */
export interface JsonItemStream {
  write(chunk: Uint8Array): void;
  /** Ends the stream; `truncated` is true when the input stopped inside a value. */
  end(): { truncated: boolean };
}

export function createJsonItemStream(onItem: (value: unknown) => void): JsonItemStream {
  void onItem;
  throw new Error('not implemented: createJsonItemStream');
}
