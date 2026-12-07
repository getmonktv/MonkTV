// Draws the profile avatars (packages/app/src/ui/avatars/): 18 brush subjects on tinted grounds, each a few filled
// shapes in a 100-unit square. Brush strokes are outlines of a centreline with a pressed width, rough edges and, where
// asked, a dry tail of strands; every irregularity comes from a fixed seed, so a run writes the same files. Writes
// each avatar's SVG (no filter, mask or stroke) and art.ts, the same shapes as path data for ui/avatars.
// Run after changing a drawing: node scripts/avatars.ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type P = readonly [number, number];
/** ink: the drawing; ground: a cut-out in it, which shows the disc; wash: the disc; seal: the one red. */
type Fill = 'ink' | 'ground' | 'seal' | 'wash';
interface Shape {
  fill: Fill;
  d: string;
}
interface Avatar {
  id: string;
  ground: string;
  ink: string;
  shapes: Shape[];
}

const SEAL = '#E0432A';
const PAPER = '#F2EBDD';
const INK = '#1B1713';
/** Grounds: light washes carry Ink, dark ones Paper. */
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

/** A closed outline through `pts`, smoothed: quadratic curves through the midpoints, the points as controls (relative
 *  coordinates, a tenth of a unit, so the data stays small). */
function smooth(pts: readonly P[]): string {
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
const even = (): number => 1;
/** Pressed hard at the start (a round, heavy entry), thin at the end. */
const heavy = (t: number): number => 1 - 0.75 * t ** 1.4;

/** A brush stroke along the control points, `w` wide: its outline (and its dry strands). */
function stroke(c: readonly P[], w: number, o: StrokeOpts = {}): string[] {
  const n = o.n ?? 40;
  const s = spline(c, n);
  const prof = o.profile ?? pressed;
  const seed = o.seed ?? 1;
  const rough = o.rough ?? 0.16;
  const wl = wobble(seed);
  const wr = wobble(seed + 101);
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
    const l = half * (1 + rough * wl(t));
    const r = half * (1 + rough * wr(t));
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
      out.push(smooth([...L, s[i1]! && lerp(L[L.length - 1]!, R[R.length - 1]!, 0.5), ...R.reverse()]));
    }
  }
  return out;
}

/** An ink drop: an ellipse with a soft irregular edge, turned by `rot` degrees. */
function blob(cx: number, cy: number, rx: number, ry: number, o: { rot?: number; seed?: number; rough?: number } = {}) {
  const w = wobble(o.seed ?? 3);
  const rough = o.rough ?? 0.07;
  const rot = ((o.rot ?? 0) * Math.PI) / 180;
  const pts: P[] = [];
  const N = 36;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + rough * w(i / N);
    const x = Math.cos(a) * rx * k;
    const y = Math.sin(a) * ry * k;
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return smooth(pts);
}
/** A shape with brushed sides: each side bends slightly and the corners stay soft. */
function brushed(pts: readonly P[], seed = 5, rough0 = 0.6): string {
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
    out.push(lerp(a, prev, 0.05), a, lerp(a, b, 0.05));
    for (const t of [0.3, 0.55, 0.8]) {
      const e = (r() - 0.5) * rough;
      const p = lerp(a, b, t);
      out.push([p[0] + nx * e, p[1] + ny * e]);
    }
  }
  // Each corner is a control between two points close to it: a soft corner where it is.
  return smooth(out);
}
/** Points around a circle (for shapes cut from one). */
const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 16): P[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as P;
  });

/** Each avatar's disc: a wash of its ground's other tone, brushed round, its tail running dry at the lower left. */
function disc(seed: number): string[] {
  return [blob(50, 50, 41, 41, { seed, rough: 0.035 })];
}

const S = (fill: Fill, ...ds: (string | string[])[]): Shape[] => ds.flat().map((d) => ({ fill, d }));

// ── The subjects, by category; the order is the picker's ──
const ANIMALS: Avatar[] = [
  {
    // A cat asleep: a round head, two ears, closed lids.
    id: 'cat',
    ground: G.ochre,
    ink: INK,
    shapes: [
      ...S('ink', blob(50, 58, 27, 22, { seed: 11 })),
      ...S(
        'ink',
        brushed(
          [
            [25, 52],
            [27, 21],
            [47, 38],
          ],
          12,
          1,
        ),
        brushed(
          [
            [75, 52],
            [73, 21],
            [53, 38],
          ],
          13,
          1,
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [34, 56],
            [39.5, 60],
            [45, 56],
          ],
          3.2,
          { profile: even, seed: 14 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [55, 56],
            [60.5, 60],
            [66, 56],
          ],
          3.2,
          { profile: even, seed: 15 },
        ),
      ),
      ...S('ground', blob(50, 66, 2.6, 1.8, { seed: 16 })),
    ],
  },
  {
    // A hare in the moon.
    id: 'rabbit',
    ground: G.indigoNight,
    ink: PAPER,
    shapes: [
      ...S('ink', blob(50, 52, 33, 33, { seed: 21, rough: 0.025 })),
      ...S('ground', blob(55, 68, 16, 11, { seed: 22 })),
      ...S('ground', blob(42, 56, 8.5, 7.5, { seed: 23 })),
      ...S(
        'ground',
        stroke(
          [
            [40, 52],
            [35, 40],
            [33, 28],
          ],
          6,
          { profile: (t) => 1 - 0.4 * t, seed: 24 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [45, 51],
            [45, 39],
            [47, 27],
          ],
          6,
          { profile: (t) => 1 - 0.4 * t, seed: 25 },
        ),
      ),
      ...S('ground', blob(71, 65, 3.6, 3.4, { seed: 26 })),
      ...S(
        'ground',
        stroke(
          [
            [44, 76],
            [52, 79],
            [62, 78],
          ],
          3,
          { profile: even, seed: 27 },
        ),
      ),
    ],
  },
  {
    // A fox's face: tall ears, a pointed chin, light cheeks, closed lids.
    id: 'fox',
    ground: G.clay,
    ink: INK,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [21, 17],
            [40, 36],
            [60, 36],
            [79, 17],
            [77, 50],
            [50, 82],
            [23, 50],
          ],
          31,
          1.2,
        ),
      ),
      ...S(
        'ground',
        brushed(
          [
            [27, 52],
            [41, 56],
            [50, 61],
            [59, 56],
            [73, 52],
            [61, 67],
            [50, 79],
            [39, 67],
          ],
          32,
          0.5,
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [35, 47],
            [40, 50],
            [45, 48],
          ],
          3,
          { profile: even, seed: 33 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [55, 48],
            [60, 50],
            [65, 47],
          ],
          3,
          { profile: even, seed: 34 },
        ),
      ),
      ...S('ink', blob(50, 77, 3.4, 2.8, { seed: 35 })),
    ],
  },
  {
    // An owl: ear tufts, two wide eyes, folded wings.
    id: 'owl',
    ground: G.night,
    ink: PAPER,
    shapes: [
      ...S('ink', blob(50, 58, 25, 28, { seed: 41 })),
      ...S(
        'ink',
        brushed(
          [
            [26, 44],
            [28, 24],
            [42, 36],
          ],
          42,
          1,
        ),
        brushed(
          [
            [74, 44],
            [72, 24],
            [58, 36],
          ],
          43,
          1,
        ),
      ),
      ...S('ground', blob(39.5, 49, 9, 9, { seed: 44, rough: 0.03 }), blob(60.5, 49, 9, 9, { seed: 45, rough: 0.03 })),
      ...S('ink', blob(40.5, 49.5, 3.2, 3.2, { seed: 46 }), blob(59.5, 49.5, 3.2, 3.2, { seed: 47 })),
      ...S(
        'ground',
        brushed(
          [
            [46.5, 57],
            [53.5, 57],
            [50, 64],
          ],
          48,
          0.3,
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [31, 62],
            [36, 74],
            [44, 82],
          ],
          2.6,
          { profile: even, seed: 49 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [69, 62],
            [64, 74],
            [56, 82],
          ],
          2.6,
          { profile: even, seed: 50 },
        ),
      ),
    ],
  },
  {
    // A red-crowned crane standing: the one red is its crown.
    id: 'crane',
    ground: G.indigoWash,
    ink: INK,
    shapes: [
      ...S('ink', blob(58, 57, 19, 10.5, { rot: -18, seed: 51 })),
      ...S(
        'ink',
        stroke(
          [
            [72, 56],
            [80, 64],
            [84, 72],
          ],
          10,
          { profile: heavy, seed: 52, dry: 0.45, strands: 3 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [47, 56],
            [39, 44],
            [40, 33],
            [45, 24],
          ],
          5.5,
          { profile: (t) => 1.3 - 0.5 * t, seed: 53 },
        ),
      ),
      ...S('ink', blob(46, 22, 4.6, 4, { seed: 54 })),
      ...S(
        'ink',
        stroke(
          [
            [49, 22.5],
            [56, 24.5],
            [62, 27],
          ],
          2.8,
          { profile: (t) => 1 - 0.8 * t, seed: 55 },
        ),
      ),
      ...S('seal', blob(45.5, 18.6, 2.6, 2.2, { seed: 56 })),
      ...S(
        'ink',
        stroke(
          [
            [55, 66],
            [54, 77],
            [53, 88],
          ],
          2.2,
          { profile: even, seed: 57 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [61, 65],
            [63, 76],
            [66, 87],
          ],
          2.2,
          { profile: even, seed: 58 },
        ),
      ),
    ],
  },
  {
    // A koi seen from above, turning: a full body, a fanned tail, red patches.
    id: 'koi',
    ground: G.mossNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [38, 70],
            [22, 84],
            [33, 82],
            [38, 90],
            [44, 80],
            [52, 90],
            [48, 74],
          ],
          62,
          0.6,
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [66, 22],
            [57, 38],
            [48, 56],
            [41, 76],
          ],
          25,
          { profile: (t) => (t < 0.1 ? 0.75 + 2.5 * t : 1 - 0.62 * ((t - 0.1) / 0.9) ** 1.2), seed: 61, n: 56 },
        ),
      ),
      ...S('ink', blob(48, 38, 7, 3.6, { rot: 20, seed: 64 }), blob(68, 50, 7, 3.6, { rot: 70, seed: 65 })),
      ...S('seal', blob(63, 29, 6.5, 5, { rot: -30, seed: 66 }), blob(50, 52, 5, 3.6, { rot: -55, seed: 67 })),
    ],
  },
];

const MEDIA: Avatar[] = [
  {
    // Popcorn in a striped tub.
    id: 'popcorn',
    ground: G.clayNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [30, 48],
            [70, 48],
            [64, 86],
            [36, 86],
          ],
          71,
          0.8,
        ),
      ),
      ...S(
        'seal',
        brushed(
          [
            [39, 48],
            [45, 48],
            [44.5, 86],
            [40.5, 86],
          ],
          72,
          0.3,
        ),
      ),
      ...S(
        'seal',
        brushed(
          [
            [55, 48],
            [61, 48],
            [59.5, 86],
            [55.5, 86],
          ],
          73,
          0.3,
        ),
      ),
      ...S(
        'ink',
        blob(36, 42, 8.5, 7.5, { seed: 74 }),
        blob(50, 38, 9.5, 8.5, { seed: 75 }),
        blob(64, 42, 8.5, 7.5, { seed: 76 }),
        blob(43, 29, 7, 6.5, { seed: 77 }),
        blob(57, 28, 7.5, 6.5, { seed: 78 }),
      ),
      ...S(
        'ground',
        stroke(
          [
            [29, 49],
            [50, 50],
            [71, 49],
          ],
          2.2,
          { profile: even, seed: 79 },
        ),
      ),
    ],
  },
  {
    // A clapperboard, its stick lifted.
    id: 'clapper',
    ground: G.sage,
    ink: INK,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [22, 46],
            [78, 46],
            [78, 82],
            [22, 82],
          ],
          81,
          0.8,
        ),
      ),
      ...S(
        'ink',
        brushed(
          [
            [22, 41],
            [76, 29],
            [78, 37],
            [24, 49],
          ],
          82,
          0.5,
        ),
      ),
      ...S(
        'ground',
        brushed(
          [
            [31, 39.5],
            [38, 38],
            [35, 46],
            [28, 47.5],
          ],
          83,
          0.2,
        ),
        brushed(
          [
            [45, 36.5],
            [52, 35],
            [49, 43],
            [42, 44.5],
          ],
          84,
          0.2,
        ),
        brushed(
          [
            [59, 33.5],
            [66, 32],
            [63, 40],
            [56, 41.5],
          ],
          85,
          0.2,
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [28, 58],
            [72, 58],
          ],
          2.2,
          { profile: even, seed: 86 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          [
            [28, 70],
            [56, 70],
          ],
          2.2,
          { profile: even, seed: 87 },
        ),
      ),
    ],
  },
  {
    // A film reel with its film running out.
    id: 'reel',
    ground: G.night,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        stroke(
          [
            [56, 70],
            [70, 80],
            [88, 80],
          ],
          9,
          { profile: (t) => 1 - 0.35 * t, seed: 91, dry: 0.3, strands: 3 },
        ),
      ),
      ...S('ink', blob(46, 46, 29, 29, { seed: 92, rough: 0.03 })),
      ...S(
        'ground',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          return blob(46 + Math.cos(r) * 15.5, 46 + Math.sin(r) * 15.5, 6.6, 6.6, { seed: 93 + i, rough: 0.03 });
        }),
      ),
      ...S('ground', blob(46, 46, 3, 3, { seed: 99 })),
    ],
  },
  {
    // A torn ticket, tilted.
    id: 'ticket',
    ground: G.stone,
    ink: INK,
    shapes: [
      ...S(
        'ink',
        brushed(
          rot(
            [
              [18, 36],
              [82, 36],
              [82, 64],
              [18, 64],
            ],
            -12,
          ),
          101,
          0.6,
        ),
      ),
      ...S(
        'ground',
        blob(...rotP([18, 50], -12), 6, 6, { seed: 102 }),
        blob(...rotP([82, 50], -12), 6, 6, { seed: 103 }),
      ),
      ...S('ground', ...[40, 45, 50, 55, 60].map((y, i) => blob(...rotP([64, y], -12), 1.4, 1.4, { seed: 104 + i }))),
      ...S(
        'ground',
        stroke(
          rot(
            [
              [28, 45],
              [54, 45],
            ],
            -12,
          ),
          3,
          { profile: even, seed: 110 },
        ),
      ),
      ...S(
        'ground',
        stroke(
          rot(
            [
              [28, 55],
              [46, 55],
            ],
            -12,
          ),
          3,
          { profile: even, seed: 111 },
        ),
      ),
    ],
  },
  {
    // A paper lantern on its cord.
    id: 'lantern',
    ground: G.indigoNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        stroke(
          [
            [50, 6],
            [50, 26],
          ],
          2,
          { profile: even, seed: 121 },
        ),
      ),
      ...S('ink', blob(50, 53, 23, 25, { seed: 122, rough: 0.03 })),
      ...S(
        'ink',
        brushed(
          [
            [40, 24],
            [60, 24],
            [60, 31],
            [40, 31],
          ],
          123,
          0.3,
        ),
      ),
      ...S(
        'ink',
        brushed(
          [
            [40, 75],
            [60, 75],
            [60, 82],
            [40, 82],
          ],
          124,
          0.3,
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [50, 82],
            [50, 94],
          ],
          3,
          { profile: heavy, seed: 125, dry: 0.6, strands: 3 },
        ),
      ),
      ...S(
        'ground',
        ...[40, 49, 58, 67].map((y, i) => {
          const half = 23 * Math.sqrt(Math.max(0, 1 - ((y - 53) / 25) ** 2)) - 2;
          return stroke(
            [
              [50 - half, y - 1],
              [50, y + 1.5],
              [50 + half, y - 1],
            ],
            1.8,
            { profile: even, seed: 126 + i },
          );
        }),
      ),
    ],
  },
  {
    // A film camera: two reels on a box, a lens.
    id: 'camera',
    ground: G.indigoWash,
    ink: INK,
    shapes: [
      ...S('ink', blob(34, 34, 12, 12, { seed: 131 }), blob(58, 33, 11, 11, { seed: 132 })),
      ...S('ground', blob(34, 34, 3, 3, { seed: 133 }), blob(58, 33, 2.8, 2.8, { seed: 134 })),
      ...S(
        'ink',
        brushed(
          [
            [20, 48],
            [66, 48],
            [66, 78],
            [20, 78],
          ],
          135,
          0.8,
        ),
      ),
      ...S(
        'ink',
        brushed(
          [
            [66, 56],
            [84, 47],
            [84, 79],
            [66, 70],
          ],
          136,
          0.6,
        ),
      ),
    ],
  },
];

const NATURE: Avatar[] = [
  {
    // Bamboo: two stalks with their joints, leaves in single strokes.
    id: 'bamboo',
    ground: G.sage,
    ink: INK,
    shapes: [
      ...S(
        'ink',
        stroke(
          [
            [38, 96],
            [38, 52],
            [39, 8],
          ],
          8,
          { profile: even, seed: 141, rough: 0.05 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [57, 96],
            [58, 60],
            [59, 30],
          ],
          6,
          { profile: even, seed: 142, rough: 0.05 },
        ),
      ),
      ...S(
        'ground',
        ...[78, 56, 32].map((y, i) =>
          stroke(
            [
              [33, y],
              [43, y - 0.6],
            ],
            1.6,
            { profile: even, seed: 143 + i },
          ),
        ),
      ),
      ...S(
        'ground',
        ...[80, 56].map((y, i) =>
          stroke(
            [
              [53, y],
              [62, y - 0.6],
            ],
            1.4,
            { profile: even, seed: 147 + i },
          ),
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [60, 40],
            [72, 30],
            [86, 26],
          ],
          7,
          { profile: pressed, seed: 150 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [60, 42],
            [74, 42],
            [88, 47],
          ],
          6.5,
          { profile: pressed, seed: 151 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [60, 38],
            [66, 26],
            [68, 14],
          ],
          6,
          { profile: pressed, seed: 152 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [40, 30],
            [28, 22],
            [14, 20],
          ],
          6,
          { profile: pressed, seed: 153 },
        ),
      ),
    ],
  },
  {
    // A wave curling over.
    id: 'wave',
    ground: G.indigoNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        stroke(
          [
            [14, 80],
            [26, 52],
            [48, 32],
            [72, 32],
            [80, 46],
            [70, 56],
            [60, 50],
          ],
          11,
          {
            profile: (t) => (t < 0.08 ? 0.5 + t / 0.16 : t > 0.75 ? 1 - ((t - 0.75) / 0.25) * 0.8 : 1),
            seed: 161,
            n: 72,
          },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [54, 30],
            [60, 22],
            [70, 20],
          ],
          4,
          { profile: heavy, seed: 162 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [68, 30],
            [76, 24],
            [84, 24],
          ],
          3.5,
          { profile: heavy, seed: 163 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [30, 84],
            [56, 80],
            [86, 82],
          ],
          4,
          { profile: pressed, seed: 164, dry: 0.3, strands: 3 },
        ),
      ),
    ],
  },
  {
    // A mountain with snow on its peak and a red sun.
    id: 'mountain',
    ground: G.stone,
    ink: INK,
    shapes: [
      ...S('seal', blob(72, 28, 9, 9, { seed: 171, rough: 0.02 })),
      ...S(
        'ink',
        brushed(
          [
            [10, 84],
            [50, 30],
            [90, 84],
          ],
          172,
          1.4,
        ),
      ),
      ...S(
        'ground',
        brushed(
          [
            [37, 48],
            [50, 31],
            [63, 48],
            [58, 45],
            [53.5, 51],
            [49, 45.5],
            [44, 50.5],
          ],
          173,
          0.4,
        ),
      ),
    ],
  },
  {
    // A cherry blossom: five notched petals.
    id: 'blossom',
    ground: G.clayNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          return blob(50 + Math.cos(r) * 17, 52 + Math.sin(r) * 17, 13, 11, { rot: a - 90, seed: 181 + i });
        }),
      ),
      ...S(
        'ground',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 90) * Math.PI) / 180;
          const tip: P = [50 + Math.cos(r) * 30, 52 + Math.sin(r) * 30];
          return blob(tip[0], tip[1], 3, 3, { seed: 186 + i });
        }),
      ),
      ...S('ground', blob(50, 52, 6, 6, { seed: 191 })),
      ...S(
        'ink',
        ...[0, 72, 144, 216, 288].map((a, i) => {
          const r = ((a - 54) * Math.PI) / 180;
          return blob(50 + Math.cos(r) * 3.6, 52 + Math.sin(r) * 3.6, 1.2, 1.2, { seed: 192 + i });
        }),
      ),
    ],
  },
  {
    // A ginkgo leaf, split at its edge.
    id: 'ginkgo',
    ground: G.ochre,
    ink: INK,
    shapes: [
      ...S('ink', brushed([[50, 70], ...arc(50, 72, 38, 208, 332, 12)], 201, 0.8)),
      ...S(
        'ground',
        brushed(
          [
            [50, 50],
            [46, 33],
            [54, 33],
          ],
          202,
          0.3,
        ),
      ),
      ...S(
        'ground',
        ...[232, 256, 284, 308].map((a, i) => {
          const r = (a * Math.PI) / 180;
          return stroke(
            [
              [50 + Math.cos(r) * 8, 72 + Math.sin(r) * 8],
              [50 + Math.cos(r) * 30, 72 + Math.sin(r) * 30],
            ],
            1.4,
            {
              profile: (t) => 1 - 0.6 * t,
              seed: 203 + i,
            },
          );
        }),
      ),
      ...S(
        'ink',
        stroke(
          [
            [50, 68],
            [47, 80],
            [40, 92],
          ],
          3.6,
          { profile: heavy, seed: 208 },
        ),
      ),
    ],
  },
  {
    // A bonsai pine: a bent trunk, three pads, a low pot.
    id: 'bonsai',
    ground: G.mossNight,
    ink: PAPER,
    shapes: [
      ...S(
        'ink',
        brushed(
          [
            [28, 78],
            [72, 78],
            [66, 90],
            [34, 90],
          ],
          211,
          0.5,
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [52, 78],
            [44, 64],
            [56, 52],
            [48, 40],
          ],
          7,
          { profile: (t) => 1.2 - 0.6 * t, seed: 212 },
        ),
      ),
      ...S(
        'ink',
        stroke(
          [
            [52, 54],
            [64, 48],
            [70, 46],
          ],
          3,
          { profile: heavy, seed: 213 },
        ),
      ),
      ...S(
        'ink',
        blob(34, 46, 15, 7.5, { rot: -6, seed: 214 }),
        blob(66, 42, 15, 7.5, { rot: 5, seed: 215 }),
        blob(49, 30, 14, 7.5, { seed: 216 }),
      ),
    ],
  },
];

function rotP(p: P, deg: number, c: P = [50, 50]): [number, number] {
  const a = (deg * Math.PI) / 180;
  const x = p[0] - c[0];
  const y = p[1] - c[1];
  return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)];
}
function rot(ps: readonly P[], deg: number): P[] {
  return ps.map((p) => rotP(p, deg));
}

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
const wash = (a: Avatar): string => mix(a.ground, a.ink, 0.09);
const colour = (a: Avatar, f: Fill): string => ({ ink: a.ink, ground: wash(a), seal: SEAL, wash: wash(a) })[f];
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
  // Shapes of one colour are joined into one path.
  const art = ALL.map((a) => {
    const layers: { fill: Fill; d: string }[] = [];
    for (const s of withDisc(a)) {
      const fill = s.fill === 'ground' ? 'wash' : s.fill;
      const top = layers[layers.length - 1];
      if (top && top.fill === fill) top.d += s.d;
      else layers.push({ fill, d: s.d });
    }
    return { id: a.id, ground: a.ground, ink: a.ink, wash: wash(a), layers: layers.map((l) => [l.fill, l.d]) };
  });
  writeFileSync(
    new URL('art.ts', dir),
    `// Generated by scripts/avatars.ts: do not edit. Each avatar's ground, its ink and its shapes (fill role, path data
// in a 100-unit square: ink, the drawing's colour; wash, the disc and the cut-outs that show it; seal), in the
// picker's order. The SVG files beside this one draw the same.
export const AVATAR_ART = ${JSON.stringify(art)} as const;
export const AVATAR_SEAL = '${SEAL}';
`,
  );
  // As the repo formats it (pnpm check).
  execFileSync(fileURLToPath(new URL('../node_modules/.bin/oxfmt', import.meta.url)), [
    fileURLToPath(new URL('art.ts', dir)),
  ]);
}
