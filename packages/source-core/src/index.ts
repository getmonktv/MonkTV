// @tuo/source-core root entry. Skeleton (w0-scaffold): contract types are final, functions are stubs that throw.
// The root entry has zero runtime dependencies and never touches DOM globals at import time.
import type {
  AddSourceResult, ActiveSource, BuildTarget, CleanTitle, DetectResult, SourceDeps, SourceDescriptor, SourceInput, SourceRecord,
} from './types';

export * from './types';

const notImplemented = (name: string): never => { throw new Error(`not implemented: ${name}`); };

/** Runs every descriptor's pure `detect`, sorted by score desc, then priority desc (DESIGN §2.3, §3). */
export function detectInput(input: SourceInput, descriptors: readonly SourceDescriptor[], target: BuildTarget): DetectResult[] {
  void input; void descriptors; void target;
  return notImplemented('detectInput');
}

/** detect → probe → record (DESIGN §3 probe-outcome table). */
export function addSource(input: SourceInput, deps: SourceDeps): Promise<AddSourceResult> {
  void input; void deps;
  return notImplemented('addSource');
}

/** Picks primary/degraded for a stored record and schedules the re-probe (DESIGN §2.3, §3). */
export function resolveSourceRecord(rec: SourceRecord, deps: SourceDeps): Promise<ActiveSource> {
  void rec; void deps;
  return notImplemented('resolveSourceRecord');
}

/** Shared title cleaner used at ingest and by metadata matching (DESIGN §1.1 `names`, §4.2 step 3). */
export function cleanTitle(raw: string): CleanTitle {
  void raw;
  return notImplemented('cleanTitle');
}

/** Version-grouping guard: token Dice ≥ 0.8 or Jaro-Winkler ≥ 0.92 on cleaned titles (DESIGN §4.2 step 5). */
export function titlesAgree(a: string, b: string): boolean {
  void a; void b;
  return notImplemented('titlesAgree');
}
