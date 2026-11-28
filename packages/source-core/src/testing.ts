// @tuo/source-core/testing: plugin conformance kit (DESIGN §2.3). Framework-agnostic: returns failures, never imports
// a test runner. Skeleton (w0-scaffold).
import type { FetchLike, PlayResolver, SourcePlugin } from './types';

export interface ConformanceFailure { check: string; message: string }

export interface ConformanceOptions<Cfg extends object = object> {
  plugin: SourcePlugin<Cfg>;
  resolver?: PlayResolver<Cfg>;
  cfg: Cfg;
  /** Secret values that must never appear in logs, rows or locators. */
  secrets: readonly string[];
  fetch: FetchLike;
  /** Reads the mock's /__stats when the kit runs against tests/iptv-mock. */
  mockStats?: () => Promise<unknown>;
}

export function runSourceConformance<Cfg extends object>(o: ConformanceOptions<Cfg>): Promise<ConformanceFailure[]> {
  void o;
  throw new Error('not implemented: runSourceConformance');
}
