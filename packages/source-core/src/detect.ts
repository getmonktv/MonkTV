// detectInput (DESIGN §2.3, §3): runs every descriptor's pure `detect`, sorted by score desc, then priority desc.
import type { BuildTarget, DetectResult, SourceDescriptor, SourceInput } from './types';

export interface DetectOptions {
  /** Plugin ids whose root entry this build contains. Omitted: every descriptor counts as in the build. */
  inBuild?: ReadonlySet<string>;
}

export function detectInput(input: SourceInput, descriptors: readonly SourceDescriptor[], target: BuildTarget, o: DetectOptions = {}): DetectResult[] {
  const out: { r: DetectResult; i: number }[] = [];
  descriptors.forEach((descriptor, i) => {
    let detection;
    try { detection = descriptor.detect(input); } catch (_e) { detection = null; }
    if (!detection) return;
    let r: DetectResult;
    if (descriptor.capabilities.needs.forbiddenHeaders && !target.canSetForbiddenHeaders) {
      r = { descriptor, detection, available: false, reason: 'transport-unsupported' };
    } else if (o.inBuild && !o.inBuild.has(descriptor.id)) {
      r = { descriptor, detection, available: false, reason: 'plugin-not-in-build' };
    } else {
      r = { descriptor, detection, available: true };
    }
    out.push({ r, i });
  });
  out.sort((a, b) => (b.r.detection.score - a.r.detection.score) || (b.r.descriptor.priority - a.r.descriptor.priority) || (a.i - b.i));
  return out.map((x) => x.r);
}
