// An in-memory Kv for tests: JSON round trip, like the real stores.
import type { Kv } from '@monktv/platform/types';

export function testKv(): Kv & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async <T>(k: string) => {
      const v = data.get(k);
      return v === undefined ? undefined : (JSON.parse(v) as T);
    },
    set: async (k, v) => {
      data.set(k, JSON.stringify(v));
    },
    del: async (k) => {
      data.delete(k);
    },
  };
}
