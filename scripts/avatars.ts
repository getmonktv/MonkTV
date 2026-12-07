// Draws the profile avatars (packages/app/src/ui/avatars/): 18 friendly brush subjects on tinted discs, each a few
// filled shapes in a 100-unit square. Every subject is painted the same way: a light paper body, ink brush strokes for
// its edge and features (a pressed width, tapered ends, bristled edges and, where asked, a dry tail of strands), light
// ink washes, and vermilion only as a small accent. Every irregularity comes from a fixed seed, so a run writes the same
// files. Writes each avatar's SVG (no filter, mask or stroke) and art.ts, the same shapes as path data for ui/avatars.
// Run after changing a drawing: node scripts/avatars.ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type P = readonly [number, number];
/** ink: the strokes; body: the light paper a subject is painted on; soft: a light ink wash; blush: the seal thinned on
 *  paper; seal: the one red; ground: a cut-out that shows the disc; wash: the disc. */
type Fill = 'ink' | 'body' | 'soft' | 'blush' | 'seal' | 'ground' | 'wash';
interface Shape {
  fill: Fill;
  d: string;
}
interface Avatar {
  id: string;
  ground: string;
  shapes: Shape[];
}

const SEAL = '#E0432A';
const PAPER = '#F2EBDD';
const INK = '#1B1713';
/** The body: paper a little lighter than the app's, so it stays apart from the light discs. */
const BODY = '#FAF5EA';
/** Grounds. The disc and the soft wash lean towards Ink on a light ground, towards Paper on a dark one. */
const G = {
  ochre: '#E4CD9C',
  clay: '#E0B9A2',
  sage: '#C7D2BC',
  indigoWash: '#CAD3DF',
  stone: '#D9D0BF',
  night: '#211C17',
  indigoNight: '#1A2231',
  mossNight: '#1C271F',
  clayNight: '#38231C',
};

// ── Fixed randomness ──
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A smooth wobble in −1…1 along t (a few sines with seeded phases). */
function wobble(seed: number): (t: number) => number {
  const r = rng(seed);
  const w = [1, 2.3, 4.7, 9.1, 17.3, 29.9].map((f) => ({ f, p: r() * 6.283, a: 1 / Math.sqrt(f) }));
  const sum = w.reduce((s, x) => s + x.a, 0);
  return (t) => w.reduce((s, x) => s + x.a * Math.sin(x.f * t * 6.283 + x.p), 0) / sum;
}

const n1 = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return (Object.is(r, -0) ? '0' : String(r)).replace(/^(-?)0\./, '$1.');
};

/** A closed outline through `outline`, smoothed: quadratic curves through the midpoints, the points as controls (relative
 *  coordinates, a tenth of a unit, so the data stays small). */
function smooth(outline: readonly P[]): string {
  // Every outline turns the same way, so shapes of one colour joined into one path add up and never cut each other.
  const area = outline.reduce((sum, p, i) => {
    const o = outline[(i + 1) % outline.length]!;
    return sum + p[0] * o[1] - o[0] * p[1];
  }, 0);
  const pts = area < 0 ? [...outline].reverse() : outline;
  const q = (v: number): number => Math.round(v * 10);
  const m = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  const start = m(pts[n - 1]!, pts[0]!);
  let at: [number, number] = [q(start[0]), q(start[1])];
  let d = `M${n1(at[0] / 10)} ${n1(at[1] / 10)}q`;
  const rel = (p: P): string => {
    const x = q(p[0]) - at[0];
    const y = q(p[1]) - at[1];
    return `${n1(x / 10)} ${n1(y / 10)}`.replace(/ -/g, '-');
  };
  for (let i = 0; i < n; i++) {
    const c = pts[i]!;
    const e = m(c, pts[(i + 1) % n]!);
    const seg = `${rel(c)} ${rel(e)}`.replace(/ -/g, '-');
    at = [q(e[0]), q(e[1])];
    d += (i && !seg.startsWith('-') ? ' ' : '') + seg;
  }
  return d + 'z';
}
/** Catmull-Rom through the control points, `n` samples. */
function spline(c: readonly P[], n: number): P[] {
  if (c.length === 2) return Array.from({ length: n }, (_, i) => lerp(c[0]!, c[1]!, i / (n - 1)));
  const out: P[] = [];
  const segs = c.length - 1;
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * segs;
    const k = Math.min(segs - 1, Math.floor(u));
    const t = u - k;
    const p0 = c[Math.max(0, k - 1)]!;
    const p1 = c[k]!;
    const p2 = c[k + 1]!;
    const p3 = c[Math.min(c.length - 1, k + 2)]!;
    const f = (a: number, b: number, cc: number, d: number): number =>
      0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t);
    out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
  }
  return out;
}
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

interface StrokeOpts {
  /** Width along t (0…1) as a share of `w`; default: pressed in fast, lifted over the last quarter. */
  profile?: (t: number) => number;
  seed?: number;
  /** Edge roughness, a share of the width. */
  rough?: number;
  /** Bristles: a fine seeded jitter on each edge, a share of the width. */
  bristle?: number;
  /** A dry tail: the last `dry` of the stroke splits into strands. */
  dry?: number;
  strands?: number;
  n?: number;
}
const pressed = (t: number): number => {
  const inn = Math.min(1, 0.45 + t / 0.12);
  const out = t > 0.72 ? Math.max(0.18, 1 - ((t - 0.72) / 0.28) * 0.85) : 1;
  return Math.min(inn, out);
};
/** Thin at both ends, full in the middle: a lid, a whisker, a petal's line. */
const taper = (t: number): number => 0.35 + 0.65 * Math.sin(Math.PI * t);
const even = (): number => 1;
/** Pressed hard at the start (a round, heavy entry), thin at the end. */
const heavy = (t: number): number => 1 - 0.75 * t ** 1.4;

/** A brush stroke along the control points, `w` wide: its outline (and its dry strands). */
function stroke(c: readonly P[], w: number, o: StrokeOpts = {}): string[] {
  // Samples: enough for the stroke's length (a lid needs few), so the data stays small.
  const len = c.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - c[i]![0], p[1] - c[i]![1]), 0);
  const n = o.n ?? Math.max(12, Math.min(40, Math.round(len * 0.9)));
  const s = spline(c, n);
  const prof = o.profile ?? pressed;
  const seed = o.seed ?? 1;
  const rough = o.rough ?? 0.16;
  const bristle = o.bristle ?? 0.08;
  const wl = wobble(seed);
  const wr = wobble(seed + 101);
  const jr = rng(seed + 33);
  const normal = (i: number): P => {
    const a = s[Math.max(0, i - 1)]!;
    const b = s[Math.min(n - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  const dryFrom = o.dry ? 1 - o.dry : 1;
  const last = o.dry ? Math.round(dryFrom * (n - 1)) : n - 1;
  const left: P[] = [];
  const right: P[] = [];
  for (let i = 0; i <= last; i++) {
    const t = i / (n - 1);
    const nn = normal(i);
    const half = (w * prof(t)) / 2;
    const l = half * (1 + rough * wl(t) + bristle * (jr() - 0.5) * 2);
    const r = half * (1 + rough * wr(t) + bristle * (jr() - 0.5) * 2);
    left.push([s[i]![0] + nn[0] * l, s[i]![1] + nn[1] * l]);
    right.push([s[i]![0] - nn[0] * r, s[i]![1] - nn[1] * r]);
  }
  // A round entry: the outline goes back around the first point.
  const n0 = normal(0);
  const h0 = (w * prof(0)) / 2;
  const cap: P[] = [];
  for (let k = 1; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // From the right side, behind the start, to the left side.
    const bx = -n0[1];
    const by = n0[0];
    cap.push([s[0]![0] - n0[0] * h0 * ca - bx * h0 * sa, s[0]![1] - n0[1] * h0 * ca - by * h0 * sa]);
  }
  const body: P[] = [...left, ...(o.dry ? [] : [s[n - 1]!]), ...right.reverse(), ...cap];
  const out = [smooth(body)];
  if (o.dry) {
    const k = o.strands ?? 4;
    const r = rng(seed + 7);
    for (let j = 0; j < k; j++) {
      const lane = (j + 0.5) / k - 0.5;
      const end = 1 - r() * o.dry * 0.55;
      const from = dryFrom - 0.03;
      const L: P[] = [];
      const R: P[] = [];
      const i0 = Math.round(from * (n - 1));
      const i1 = Math.round(end * (n - 1));
      for (let i = i0; i <= i1; i++) {
        const t = i / (n - 1);
        const nn = normal(i);
        const width = w * prof(t);
        const off = lane * width * 0.95;
        const sw = ((width / k) * 0.62 * (1 - ((t - from) / (end - from + 1e-6)) * 0.6)) / 2;
        L.push([s[i]![0] + nn[0] * (off + sw), s[i]![1] + nn[1] * (off + sw)]);
        R.push([s[i]![0] + nn[0] * (off - sw), s[i]![1] + nn[1] * (off - sw)]);
      }
      out.push(smooth([...L, lerp(L[L.length - 1]!, R[R.length - 1]!, 0.5), ...R.reverse()]));
    }
  }
  return out;
}

/** An ink drop or a wash: an ellipse with a soft irregular edge, turned by `rot` degrees. */
function blob(cx: number, cy: number, rx: number, ry: number, o: { rot?: number; seed?: number; rough?: number } = {}) {
  const w = wobble(o.seed ?? 3);
  const rough = o.rough ?? 0.05;
  const rot = ((o.rot ?? 0) * Math.PI) / 180;
  const pts: P[] = [];
  const N = 32;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + rough * w(i / N);
    const x = Math.cos(a) * rx * k;
    const y = Math.sin(a) * ry * k;
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return smooth(pts);
}
/** A shape with brushed sides: each side bends slightly; `round` (a share of each side) rounds the corners. */
function brushed(pts: readonly P[], seed = 5, rough0 = 0.6, round = 0.05): string {
  const rough = rough0 * 1.6;
  const r = rng(seed);
  const out: P[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i + pts.length - 1) % pts.length]!;
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    // The corner, then three points along the side, pushed out or in a little.
    out.push(lerp(a, prev, round), a, lerp(a, b, round));
    for (const t of [0.35, 0.5, 0.65]) {
      const e = (r() - 0.5) * rough;
      const p = lerp(a, b, t);
      out.push([p[0] + nx * e, p[1] + ny * e]);
    }
  }
  return smooth(out);
}
/** Points along an ellipse, from `from` to `to` degrees (0 is right, 90 down). */
const ell = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n = 9): P[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as P;
  });
/** Mirrored across the vertical middle. */
const mx = (ps: readonly P[]): P[] => ps.map(([x, y]) => [100 - x, y] as P);
/** Turned `deg` degrees around `c`. */
const turn = (ps: readonly P[], deg: number, c: P = [50, 50]): P[] => {
  const a = (deg * Math.PI) / 180;
  return ps.map(([x, y]) => {
    const dx = x - c[0];
    const dy = y - c[1];
    return [c[0] + dx * Math.cos(a) - dy * Math.sin(a), c[1] + dx * Math.sin(a) + dy * Math.cos(a)] as P;
  });
};

/** A closed, smiling eye: a short arch, thin at both ends (never open, never a slit). */
const lid = (cx: number, cy: number, w: number, seed: number, h = w * 0.36, sw = 2.5): string[] =>
  stroke(
    [
      [cx - w / 2, cy + h / 2],
      [cx, cy - h / 2],
      [cx + w / 2, cy + h / 2],
    ],
    sw,
    { profile: taper, seed, rough: 0.08, bristle: 0.03 },
  );
/** A small smiling mouth: ‿‿ under a nose. */
const mouth = (cx: number, cy: number, w: number, seed: number, sw = 1.6): string[] => [
  ...stroke(
    [
      [cx - w, cy],
      [cx - w / 2, cy + w * 0.5],
      [cx, cy],
    ],
    sw,
    { profile: taper, seed, rough: 0.06, bristle: 0.02 },
  ),
  ...stroke(
    [
      [cx, cy],
      [cx + w / 2, cy + w * 0.5],
      [cx + w, cy],
    ],
    sw,
    { profile: taper, seed: seed + 1, rough: 0.06, bristle: 0.02 },
  ),
];

/** Each avatar's disc: a wash of its ground's other tone, its rim one brush stroke round, as the ensō's, running dry
 *  at its end. */
function disc(seed: number): string[] {
  return [
    blob(50, 50, 38, 38, { seed, rough: 0.02 }),
    ...stroke(ell(50, 50, 38, 38, 125, 445, 24), 7, {
      seed: seed + 1,
      profile: heavy,
      rough: 0.12,
      dry: 0.16,
      strands: 4,
      n: 36,
    }),
  ];
}

const S = (fill: Fill, ...ds: (string | string[])[]): Shape[] => ds.flat().map((d) => ({ fill, d }));

// ── The subjects, by category; the order is the picker's ──
const ANIMALS: Avatar[] = [
  {
    // A white cat, smiling with closed eyes: rounded ears, a vermilion nose, pink cheeks, whiskers.
    id: 'cat',
    ground: G.clay,
    shapes: [
      ...S(
        'body',
        blob(50, 58, 25, 20.5, { seed: 11 }),
        brushed(
          [
            [27, 52],
            [29, 25],
            [48, 40],
          ],
          12,
          0.4,
          0.22,
        ),
        brushed(
          mx([
            [27, 52],
            [29, 25],
            [48, 40],
          ]),
          13,
          0.4,
          0.22,
        ),
      ),
      ...S(
        'blush',
        brushed(
          [
            [31.5, 44],
            [32, 32],
            [41, 40],
          ],
          14,
          0.2,
          0.25,
        ),
        brushed(
          mx([
            [31.5, 44],
            [32, 32],
            [41, 40],
          ]),
          15,
          0.2,
          0.25,
        ),
        blob(34, 65, 4.6, 3, { seed: 16 }),
        blob(66, 65, 4.6, 3, { seed: 17 }),
      ),
      ...S(
        'ink',
        stroke(ell(50, 58, 25.5, 21, 172, 8, 14), 3.6, { seed: 18, dry: 0.22, strands: 4 }),
        stroke(
          [
            [26.5, 50],
            [28.5, 25.5],
            [44.5, 37],
          ],
          3,
          { seed: 19, profile: heavy },
        ),
        stroke(
          mx([
            [26.5, 50],
            [28.5, 25.5],
            [44.5, 37],
          ]),
          3,
          { seed: 20, profile: heavy },
        ),
        lid(39.5, 57, 9, 21),
        lid(60.5, 57, 9, 22),
        mouth(50, 65.5, 4.2, 23),
        ...[
          [21.5, 59, 12, 57],
          [22, 64, 13, 66],
        ].flatMap(([x0, y0, x1, y1], i) => [
          stroke(
            [
              [x0!, y0!],
              [x1!, y1!],
            ],
            1.5,
            { profile: heavy, seed: 25 + i },
          ),
          stroke(
            mx([
              [x0!, y0!],
              [x1!, y1!],
            ]),
            1.5,
            { profile: heavy, seed: 27 + i },
          ),
        ]),
      ),
      ...S('seal', blob(50, 62.6, 2.6, 1.9, { seed: 29 })),
    ],
  },
  {
    // A puppy: floppy ears, closed smiling eyes, a round nose, a little tongue.
    id: 'dog',
    ground: G.sage,
    shapes: [
      ...S('body', blob(50, 56, 23, 21, { seed: 31 })),
      ...S('soft', blob(30.5, 51, 7, 14, { rot: 24, seed: 32 }), blob(69.5, 51, 7, 14, { rot: -24, seed: 33 })),
      ...S('seal', blob(50, 70.5, 3.2, 3.6, { seed: 34 })),
      ...S('blush', blob(37, 63, 4, 2.6, { seed: 35 }), blob(63, 63, 4, 2.6, { seed: 36 })),
      ...S(
        'ink',
        stroke(ell(50, 56, 23.5, 21.5, 150, 30, 12), 3.4, { seed: 37, dry: 0.22, strands: 4 }),
        lid(41, 53, 8, 39),
        lid(59, 53, 8, 40),
        blob(50, 60.5, 4.6, 3.3, { seed: 41 }),
        mouth(50, 65, 4, 42),
      ),
    ],
  },
  {
    // A white bunny: long ears with pink insides, closed smiling eyes.
    id: 'rabbit',
    ground: G.indigoNight,
    shapes: [
      ...S(
        'body',
        blob(40.5, 33, 6.8, 17, { rot: -12, seed: 51 }),
        blob(59.5, 33, 6.8, 17, { rot: 12, seed: 52 }),
        blob(50, 61, 22.5, 18.5, { seed: 53 }),
      ),
      ...S(
        'blush',
        blob(40.8, 34, 3, 11.5, { rot: -12, seed: 54 }),
        blob(59.2, 34, 3, 11.5, { rot: 12, seed: 55 }),
        blob(36, 67, 4, 2.6, { seed: 56 }),
        blob(64, 67, 4, 2.6, { seed: 57 }),
      ),
      ...S(
        'ink',
        stroke(ell(50, 61, 23, 19, 165, 15, 12), 3, { seed: 58, dry: 0.2, strands: 3 }),
        lid(41.5, 60, 7.5, 59),
        lid(58.5, 60, 7.5, 60),
        mouth(50, 67, 3.4, 61),
      ),
      ...S('seal', blob(50, 64.6, 2.3, 1.7, { seed: 63 })),
    ],
  },
  {
    // A round little bird in profile: a soft wing, a short tail, a vermilion beak, a closed eye.
    id: 'bird',
    ground: G.indigoWash,
    shapes: [
      ...S(
        'soft',
        stroke(
          [
            [34, 56],
            [24, 50],
            [16, 47],
          ],
          9,
          { profile: heavy, seed: 71 },
        ),
        stroke(
          [
            [34, 60],
            [25, 60],
            [17, 62],
          ],
          7.5,
          { profile: heavy, seed: 72 },
        ),
      ),
      ...S('body', blob(50, 56, 23.5, 20.5, { rot: -6, seed: 73 })),
      ...S(
        'seal',
        brushed(
          [
            [71.5, 48.5],
            [80.5, 52],
            [71.5, 55],
          ],
          74,
          0.2,
          0.18,
        ),
      ),
      ...S(
        'soft',
        stroke(
          [
            [56, 59],
            [46, 61],
            [35, 58],
          ],
          11,
          { profile: (t) => 1 - 0.6 * t, seed: 75, rough: 0.06, bristle: 0.02 },
        ),
      ),
      ...S('blush', blob(64, 57.5, 3.8, 2.6, { seed: 76 })),
      ...S(
        'ink',
        stroke(ell(50, 56, 24, 21, 195, 290, 9), 3.2, { seed: 77, profile: heavy, dry: 0.25, strands: 3 }),
        lid(62.5, 49.5, 7, 78),
        stroke(
          [
            [45, 76],
            [44, 83],
          ],
          2.2,
          { profile: even, seed: 79 },
        ),
        stroke(
          [
            [54, 76],
            [54.5, 83],
          ],
          2.2,
          { profile: even, seed: 80 },
        ),
      ),
    ],
  },
  {
    // A round koi, swimming calmly: vermilion patches, a soft flowing tail, two bubbles.
    id: 'koi',
    ground: G.mossNight,
    shapes: [
      ...S('soft', blob(52, 40, 8, 4.5, { rot: -12, seed: 83 })),
      ...S(
        'body',
        stroke(
          [
            [36, 51],
            [27, 43],
            [18, 38],
          ],
          12,
          { profile: (t) => 0.55 + 0.45 * t, seed: 81, rough: 0.1, bristle: 0.03 },
        ),
        stroke(
          [
            [36, 54],
            [27, 62],
            [18, 67],
          ],
          12,
          { profile: (t) => 0.55 + 0.45 * t, seed: 82, rough: 0.1, bristle: 0.03 },
        ),
      ),
      ...S(
        'body',
        // A round head tapering to the tail.
        smooth([...ell(60, 52, 16.5, 14, -100, 100, 12), [46, 64], [36, 57], [33, 52.5], [36, 48], [46, 40]]),
        blob(77, 33, 2.4, 2.4, { seed: 86 }),
        blob(82, 25.5, 1.7, 1.7, { seed: 87 }),
      ),
      ...S('seal', blob(51, 47, 6.5, 4, { rot: -8, seed: 88 }), blob(44, 55, 3.4, 2.4, { rot: 10, seed: 89 })),
      ...S(
        'ink',
        stroke(
          [
            [74, 62],
            [60, 65],
            [44, 60],
          ],
          2.4,
          { seed: 90, profile: taper },
        ),
        lid(70.5, 49, 5.5, 91, 2, 2.2),
      ),
    ],
  },
  {
    // A teddy-bear cub: round ears, a light muzzle, closed smiling eyes, pink cheeks.
    id: 'bear',
    ground: G.ochre,
    shapes: [
      ...S('soft', blob(29.5, 36, 9, 9, { seed: 101 }), blob(70.5, 36, 9, 9, { seed: 102 })),
      ...S('blush', blob(30, 37, 4.6, 4.6, { seed: 103 }), blob(70, 37, 4.6, 4.6, { seed: 104 })),
      ...S('soft', blob(50, 57, 25, 21.5, { seed: 105 })),
      ...S('body', blob(50, 64, 11.5, 8.5, { seed: 106 })),
      ...S('blush', blob(33.5, 63, 4.4, 2.8, { seed: 107 }), blob(66.5, 63, 4.4, 2.8, { seed: 108 })),
      ...S(
        'ink',
        stroke(ell(50, 57, 25.5, 22, 160, 20, 12), 3.4, { seed: 109, dry: 0.22, strands: 4 }),
        lid(39, 54, 7.5, 110),
        lid(61, 54, 7.5, 111),
        blob(50, 61, 4, 2.8, { seed: 112 }),
        mouth(50, 65, 3.4, 113),
      ),
    ],
  },
];

const MEDIA: Avatar[] = [
  {
    // Popcorn: white puffs over a striped paper box.
    id: 'popcorn',
    ground: G.clayNight,
    shapes: [
      ...S(
        'body',
        blob(37, 44, 9, 8, { seed: 121 }),
        blob(50, 38, 10, 9, { seed: 122 }),
        blob(63, 44, 9, 8, { seed: 123 }),
        blob(44, 32, 7, 6.5, { seed: 124 }),
        blob(57, 31, 6.5, 6, { seed: 125 }),
      ),
      ...S(
        'body',
        brushed(
          [
            [31, 48],
            [69, 48],
            [64, 86],
            [36, 86],
          ],
          129,
          0.3,
          0.06,
        ),
      ),
      ...S(
        'seal',
        ...[0.25, 0.5, 0.75].map((u, i) =>
          brushed(
            [
              [31 + 38 * u - 3, 48],
              [31 + 38 * u + 3, 48],
              [36 + 28 * u + 2.3, 86],
              [36 + 28 * u - 2.3, 86],
            ],
            130 + i,
            0.2,
            0.06,
          ),
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [30, 48.5],
            [50, 47.5],
            [70, 48.5],
          ],
          2.6,
          { seed: 134, profile: heavy },
        ),
        stroke(
          [
            [31, 49],
            [36, 86],
          ],
          2.6,
          { seed: 135, profile: heavy, dry: 0.25, strands: 3 },
        ),
      ),
    ],
  },
  {
    // A clapperboard: the board in ink with two chalk lines, its striped arm lifted.
    id: 'clapper',
    ground: G.sage,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [25, 50],
            [75, 50],
            [75, 81],
            [25, 81],
          ],
          141,
          0.6,
          0.08,
        ),
        brushed(
          turn(
            [
              [25, 37],
              [75, 37],
              [75, 46],
              [25, 46],
            ],
            -12,
            [25, 46],
          ),
          142,
          0.4,
          0.06,
        ),
      ),
      ...S(
        'body',
        ...[0, 1, 2, 3].map((i) =>
          brushed(
            turn(
              [
                [30 + i * 12, 37.8],
                [36 + i * 12, 37.8],
                [32 + i * 12, 45.2],
                [26 + i * 12, 45.2],
              ],
              -12,
              [25, 46],
            ),
            143 + i,
            0.1,
            0.1,
          ),
        ),
        brushed(
          [
            [30, 51.5],
            [37, 51.5],
            [34, 56.5],
            [27, 56.5],
          ],
          147,
          0.1,
          0.1,
        ),
        ...[0, 1, 2].map((i) =>
          brushed(
            [
              [43 + i * 12, 51.5],
              [49 + i * 12, 51.5],
              [45 + i * 12, 56.5],
              [39 + i * 12, 56.5],
            ],
            148 + i,
            0.1,
            0.1,
          ),
        ),
        stroke(
          [
            [32, 66],
            [50, 65.5],
            [66, 66],
          ],
          2.4,
          { seed: 151, dry: 0.3, strands: 3 },
        ),
        stroke(
          [
            [32, 73.5],
            [44, 73],
            [52, 73.5],
          ],
          2.4,
          { seed: 152, dry: 0.3, strands: 3 },
        ),
      ),
    ],
  },
  {
    // A film reel: a paper disc with five round windows, its film unrolling in a soft wash.
    id: 'reel',
    ground: G.night,
    shapes: [
      ...S(
        'soft',
        stroke(
          [
            [44, 70],
            [60, 73],
            [72, 79],
            [82, 89],
          ],
          8,
          { profile: even, seed: 161 },
        ),
      ),
      ...S(
        'ground',
        ...spline(
          [
            [52, 72],
            [62, 74],
            [71, 79],
            [78, 85],
          ],
          5,
        ).map(([x, y], i) => blob(x, y, 1.2, 1.2, { seed: 170 + i })),
      ),
      ...S('body', blob(46, 46, 26, 26, { seed: 162, rough: 0.03 })),
      ...S(
        'soft',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          return blob(46 + Math.cos(r) * 14, 46 + Math.sin(r) * 14, 6, 6, { seed: 163 + i });
        }),
      ),
      ...S('ink', blob(46, 46, 2.6, 2.6, { seed: 168 })),
      ...S('ink', stroke(ell(46, 46, 26.5, 26.5, 120, 250, 10), 3, { seed: 169, profile: heavy, dry: 0.25 })),
    ],
  },
  {
    // A cinema ticket, tilted: notched ends, a dotted tear line, a vermilion stamp.
    id: 'ticket',
    ground: G.stone,
    shapes: [
      ...S(
        'body',
        brushed(
          turn(
            [
              [17, 36],
              [83, 36],
              [83, 64],
              [17, 64],
            ],
            -12,
          ),
          171,
          0.4,
          0.05,
        ),
      ),
      ...S(
        'ground',
        ...turn(
          [
            [17, 50],
            [83, 50],
          ],
          -12,
        ).map(([x, y], i) => blob(x, y, 5, 5, { seed: 172 + i })),
      ),
      ...S(
        'ink',
        stroke(
          turn(
            [
              [17, 36],
              [50, 35.5],
              [83, 36],
            ],
            -12,
          ),
          2.6,
          { seed: 174, dry: 0.2, strands: 3 },
        ),
        stroke(
          turn(
            [
              [83, 64],
              [50, 64.5],
              [17, 64],
            ],
            -12,
          ),
          2.6,
          { seed: 175, dry: 0.2, strands: 3 },
        ),
        ...turn(
          [40, 45, 50, 55, 60].map((y) => [67, y] as P),
          -12,
        ).map(([x, y], i) => blob(x, y, 1.3, 1.3, { seed: 176 + i })),
        stroke(
          turn(
            [
              [43, 46],
              [58, 46],
            ],
            -12,
          ),
          2.4,
          { seed: 181, profile: heavy },
        ),
        stroke(
          turn(
            [
              [43, 54],
              [54, 54],
            ],
            -12,
          ),
          2.4,
          { seed: 182, profile: heavy },
        ),
      ),
      ...S('seal', ...turn([[31, 50]], -12).map(([x, y]) => blob(x, y, 5.5, 5.5, { seed: 183 }))),
    ],
  },
  {
    // An old television: a paper cabinet, a soft screen, two antennas, a vermilion knob.
    id: 'tv',
    ground: G.indigoWash,
    shapes: [
      ...S(
        'ink',
        stroke(
          [
            [50, 39],
            [42, 29],
            [35, 21],
          ],
          2.6,
          { seed: 191, profile: heavy },
        ),
        stroke(
          [
            [50, 39],
            [57, 30],
            [63, 23],
          ],
          2.6,
          { seed: 192, profile: heavy },
        ),
        stroke(
          [
            [33, 79],
            [31, 86],
          ],
          3,
          { seed: 193, profile: even },
        ),
        stroke(
          [
            [67, 79],
            [69, 86],
          ],
          3,
          { seed: 194, profile: even },
        ),
      ),
      ...S(
        'body',
        brushed(
          [
            [23, 38],
            [77, 38],
            [77, 80],
            [23, 80],
          ],
          195,
          0.5,
          0.16,
        ),
      ),
      ...S(
        'soft',
        brushed(
          [
            [29, 44],
            [64, 44],
            [64, 74],
            [29, 74],
          ],
          196,
          0.4,
          0.2,
        ),
      ),
      ...S(
        'body',
        stroke(
          [
            [33, 55],
            [35, 49],
            [41, 47.5],
          ],
          2.2,
          { seed: 197, profile: taper },
        ),
      ),
      ...S('seal', blob(70.5, 52, 2.8, 2.8, { seed: 198 })),
      ...S(
        'ink',
        blob(70.5, 61, 2.2, 2.2, { seed: 199 }),
        stroke(
          [
            [23.5, 41],
            [22.5, 60],
            [24, 79.5],
            [50, 80.5],
            [76, 79.5],
          ],
          3.2,
          { seed: 200, dry: 0.2, strands: 4 },
        ),
      ),
    ],
  },
  {
    // A star, as on a cinema's sign: five round points, two small sparkles.
    id: 'star',
    ground: G.indigoNight,
    shapes: [
      ...S(
        'body',
        brushed(
          Array.from({ length: 10 }, (_, i) => {
            const a = ((i * 36 - 90) * Math.PI) / 180;
            const r = i % 2 ? 13.5 : 30;
            return [50 + Math.cos(a) * r, 53 + Math.sin(a) * r] as P;
          }),
          211,
          0.4,
          0.16,
        ),
      ),
      ...S(
        'soft',
        ...(
          [
            [24, 28, 5],
            [79, 74, 4],
          ] as const
        ).map(([x, y, r], i) =>
          brushed(
            [
              [x, y - r],
              [x + r * 0.25, y - r * 0.25],
              [x + r, y],
              [x + r * 0.25, y + r * 0.25],
              [x, y + r],
              [x - r * 0.25, y + r * 0.25],
              [x - r, y],
              [x - r * 0.25, y - r * 0.25],
            ],
            212 + i,
            0.05,
            0.12,
          ),
        ),
      ),
      ...S('seal', blob(76, 27, 2, 2, { seed: 214 })),
    ],
  },
];

const NATURE: Avatar[] = [
  {
    // Bamboo: an ink stalk and a soft one behind, jointed, with tapered leaves.
    id: 'bamboo',
    ground: G.sage,
    shapes: [
      ...S(
        'soft',
        stroke(
          [
            [61, 88],
            [60, 56],
            [62, 22],
          ],
          6,
          { profile: even, seed: 221 },
        ),
        stroke(
          [
            [61, 41],
            [70, 34],
            [80, 32],
          ],
          5.5,
          { profile: heavy, seed: 222, dry: 0.3, strands: 3 },
        ),
        stroke(
          [
            [61, 42],
            [71, 45],
            [79, 50],
          ],
          5,
          { profile: heavy, seed: 223, dry: 0.3, strands: 3 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [42, 90],
            [41, 52],
            [43, 13],
          ],
          7.5,
          { profile: even, seed: 224 },
        ),
        stroke(
          [
            [42, 31],
            [32, 25],
            [21, 25],
          ],
          6,
          { profile: heavy, seed: 225, dry: 0.3, strands: 3 },
        ),
        stroke(
          [
            [42, 32],
            [31, 36],
            [22, 42],
          ],
          5.5,
          { profile: heavy, seed: 226, dry: 0.3, strands: 3 },
        ),
        stroke(
          [
            [43, 53],
            [52, 50],
            [60, 52],
          ],
          5,
          { profile: heavy, seed: 227, dry: 0.3, strands: 3 },
        ),
      ),
      ...S(
        'ground',
        ...[70, 50, 31].map((y, i) =>
          stroke(
            [
              [37.5, y + 0.6],
              [42, y],
              [46.5, y - 0.4],
            ],
            1.3,
            { profile: taper, seed: 228 + i },
          ),
        ),
        ...[72, 47].map((y, i) =>
          stroke(
            [
              [57.5, y + 0.5],
              [61, y],
              [64.5, y - 0.3],
            ],
            1.2,
            { profile: taper, seed: 231 + i },
          ),
        ),
      ),
    ],
  },
  {
    // A calm wave rolling in, and a little paper boat riding it.
    id: 'wave',
    ground: G.indigoNight,
    shapes: [
      ...S(
        'soft',
        // The sea: a wavy top over the disc's lower edge.
        smooth([
          ...spline(
            [
              [9.5, 62],
              [22, 56],
              [34, 61],
              [48, 64],
              [62, 59],
              [76, 56],
              [90.5, 62],
            ],
            28,
          ),
          ...ell(50, 50, 41.2, 41.2, 17, 163, 14),
        ]),
      ),
      ...S(
        'body',
        stroke(
          [
            [18, 72],
            [32, 68],
            [46, 72],
            [60, 68],
            [74, 72],
          ],
          3.4,
          { profile: taper, seed: 246 },
        ),
        stroke(
          [
            [30, 81],
            [42, 78],
            [56, 81],
            [70, 78],
          ],
          3,
          { profile: taper, seed: 247 },
        ),
      ),
      ...S(
        'body',
        brushed(
          [
            [40, 54],
            [70, 54],
            [64, 62],
            [46, 62],
          ],
          243,
          0.2,
          0.12,
        ),
      ),
      ...S(
        'seal',
        brushed(
          [
            [56, 50],
            [56, 29],
            [70, 50],
          ],
          244,
          0.2,
          0.1,
        ),
      ),
      ...S(
        'body',
        brushed(
          [
            [54, 50],
            [54, 33],
            [43, 50],
          ],
          245,
          0.2,
          0.1,
        ),
      ),
    ],
  },
  {
    // A mountain with snow on its top, and the sun.
    id: 'mountain',
    ground: G.stone,
    shapes: [
      ...S('seal', blob(71, 29, 8, 8, { seed: 251 })),
      ...S(
        'soft',
        brushed(
          [
            [13, 80],
            [41, 35],
            [59, 35],
            [87, 80],
          ],
          252,
          0.6,
          0.08,
        ),
      ),
      ...S(
        'body',
        brushed(
          [
            [41, 35],
            [59, 35],
            [66, 47],
            [60, 44],
            [55, 49],
            [50, 44],
            [45, 49],
            [40, 44],
            [34, 47],
          ],
          253,
          0.3,
          0.14,
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [41, 35],
            [27, 57],
            [13, 80],
          ],
          3.2,
          { seed: 254, dry: 0.3, strands: 4 },
        ),
        stroke(
          [
            [59, 35],
            [71, 55],
            [86, 79],
          ],
          2.6,
          { seed: 255, dry: 0.35, strands: 3 },
        ),
        stroke(
          [
            [12, 81],
            [50, 80],
            [88, 81],
          ],
          2.2,
          { seed: 256, profile: taper },
        ),
      ),
    ],
  },
  {
    // A cherry blossom: five round petals, each notched, a pink heart and vermilion stamens.
    id: 'blossom',
    ground: G.clayNight,
    shapes: [
      ...S(
        'body',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          return blob(50 + Math.cos(r) * 15, 52 + Math.sin(r) * 15, 13, 11.5, { rot: a - 90, seed: 261 + i });
        }),
      ),
      ...S(
        'ground',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          return blob(50 + Math.cos(r) * 28.5, 52 + Math.sin(r) * 28.5, 2.6, 2.6, { seed: 266 + i });
        }),
      ),
      ...S('blush', blob(50, 52, 9.5, 9.5, { seed: 271 })),
      ...S(
        'seal',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 54) * Math.PI) / 180;
          return blob(50 + Math.cos(r) * 5, 52 + Math.sin(r) * 5, 1.3, 1.3, { seed: 272 + i });
        }),
      ),
    ],
  },
  {
    // A leaf: a paper blade with an ink midrib and edge, soft veins, a short stem.
    id: 'leaf',
    ground: G.ochre,
    shapes: [
      ...S(
        'body',
        smooth([
          ...spline(
            [
              [30, 76],
              [27, 54],
              [42, 33],
              [72, 22],
            ],
            14,
          ),
          ...spline(
            [
              [72, 22],
              [74, 46],
              [60, 68],
              [30, 76],
            ],
            14,
          ),
        ]),
      ),
      ...S(
        'soft',
        ...[0.3, 0.5, 0.7].flatMap((u, i) => {
          const m = lerp([31, 75], [70, 25], u);
          return [
            stroke([m, [m[0] - 9 + i * 2, m[1] - 10 + i * 1.5]], 1.5, { profile: (t) => 1 - 0.6 * t, seed: 282 + i }),
            stroke([m, [m[0] + 10 - i, m[1] + 6 - i]], 1.5, { profile: (t) => 1 - 0.6 * t, seed: 285 + i }),
          ];
        }),
      ),
      ...S(
        'ink',
        stroke(
          [
            [22, 86],
            [31, 75],
            [50, 51],
            [70, 25],
          ],
          3.2,
          { profile: heavy, seed: 288, dry: 0.25, strands: 3 },
        ),
        stroke(
          [
            [30, 76],
            [27, 54],
            [42, 33],
          ],
          2.6,
          { profile: taper, seed: 289 },
        ),
      ),
    ],
  },
  {
    // A bonsai pine: a bent paper trunk, three soft pads, a low vermilion-rimmed pot.
    id: 'bonsai',
    ground: G.mossNight,
    shapes: [
      ...S(
        'body',
        stroke(
          [
            [51, 77],
            [44, 64],
            [56, 52],
            [49, 38],
          ],
          7,
          { profile: (t) => 1.2 - 0.6 * t, seed: 291 },
        ),
        stroke(
          [
            [52, 54],
            [63, 48],
            [69, 46],
          ],
          3,
          { profile: heavy, seed: 292 },
        ),
      ),
      ...S(
        'soft',
        stroke(
          [
            [19, 49],
            [32, 44],
            [45, 48],
          ],
          11,
          { profile: (t) => 0.3 + 0.7 * Math.sin(Math.PI * t) ** 0.6, seed: 293, rough: 0.14, bristle: 0.05 },
        ),
        stroke(
          [
            [56, 45],
            [69, 40],
            [82, 44],
          ],
          11,
          { profile: (t) => 0.3 + 0.7 * Math.sin(Math.PI * t) ** 0.6, seed: 294, rough: 0.14, bristle: 0.05 },
        ),
        stroke(
          [
            [37, 30],
            [49, 24],
            [61, 28],
          ],
          11,
          { profile: (t) => 0.3 + 0.7 * Math.sin(Math.PI * t) ** 0.6, seed: 295, rough: 0.14, bristle: 0.05 },
        ),
      ),
      ...S(
        'body',
        brushed(
          [
            [28, 77],
            [72, 77],
            [66, 89],
            [34, 89],
          ],
          299,
          0.4,
          0.1,
        ),
      ),
      ...S(
        'seal',
        stroke(
          [
            [28, 77.5],
            [50, 76.5],
            [72, 77.5],
          ],
          2.6,
          { profile: taper, seed: 300 },
        ),
      ),
    ],
  },
];

const ALL = [...ANIMALS, ...MEDIA, ...NATURE];

/** `a` moved `k` of the way to `b`. */
function mix(a: string, b: string, k: number): string {
  const c = (h: string, i: number): number => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(c(a, i) + (c(b, i) - c(a, i)) * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  );
}
const dark = (hex: string): boolean => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) < 200;
/** Each role's colour in an avatar. */
function colour(a: Avatar, f: Fill): string {
  const other = dark(a.ground) ? PAPER : INK;
  if (f === 'wash' || f === 'ground') return mix(a.ground, other, 0.09);
  if (f === 'soft') return mix(a.ground, other, dark(a.ground) ? 0.45 : 0.3);
  return { ink: INK, body: BODY, blush: mix(BODY, SEAL, 0.38), seal: SEAL }[f];
}
const withDisc = (a: Avatar): Shape[] => [...S('wash', disc(ALL.indexOf(a) * 13 + 5)), ...a.shapes];
function svg(a: Avatar): string {
  const paths = withDisc(a)
    .map((s) => `<path fill="${colour(a, s.fill)}" d="${s.d}"/>`)
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
<title>MonkTV avatar: ${a.id}</title>
<rect width="100" height="100" fill="${a.ground}"/>
${paths}
</svg>
`;
}

{
  const dir = new URL('../packages/app/src/ui/avatars/', import.meta.url);
  for (const a of ALL) writeFileSync(new URL(`${a.id}.svg`, dir), svg(a));
  // Shapes of one colour in a row are joined into one path.
  const art = ALL.map((a) => {
    const layers: [string, string][] = [];
    for (const s of withDisc(a)) {
      const c = colour(a, s.fill);
      const top = layers[layers.length - 1];
      if (top && top[0] === c) top[1] += s.d;
      else layers.push([c, s.d]);
    }
    return { id: a.id, ground: a.ground, layers };
  });
  writeFileSync(
    new URL('art.ts', dir),
    `// Generated by scripts/avatars.ts: do not edit. Each avatar's ground and its shapes (a colour and its path data in a
// 100-unit square: the disc, then the subject), in the picker's order. The SVG files beside this one draw the same.
export const AVATAR_ART = ${JSON.stringify(art)} as const;
`,
  );
  // As the repo formats it (pnpm check).
  execFileSync(fileURLToPath(new URL('../node_modules/.bin/oxfmt', import.meta.url)), [
    fileURLToPath(new URL('art.ts', dir)),
  ]);
}
