import { hash, mix, sstep } from './town-shared';
import { blade, blend, joinRows, unit, type Row, type Sheet, type Tone, type V3 } from './cuy-shapes';

/*
 * The zoo's trees in leaf. A crown is a few broad clouds, each a low dome of shade with rows of real
 * leaves laid over it like shingles, every row's tips over the next row's feet: layered and leafy in the
 * file view and from straight above, never a ball. The leaves' normals lean to their cloud's own round,
 * so the light reads one soft volume with leaves in it, not a heap of chips.
 */
const TAU = Math.PI * 2;
export type LeafLook = { body: Tone; body2: Tone; under: Tone; lit: Tone };
/**
 * A row of leaves on a cloud: how many, how far out their feet are, how long they are and how wide to
 * either side (shares of the cloud's reach), how much steeper than the dome
 * they leave it (`lift`) and how far they bend down over their length (`droop`, radians).
 */
export type LeafRow = { n: number; from: number; long: number; wide: number; lift: number; droop: number };
/**
 * A cloud of leaf: its rim's middle, its reach, how high it stands over its rim, the way it tips (its
 * fall a unit toward +x and +z), and how much longer than wide it is, along the bearing `turn`. `out` is
 * the bearing it stands on the crown's outline: there its rim's leaves are closed below too, because from
 * across the tree they are seen from behind.
 */
export type Cloud = { at: V3; r: number; h: number; tip?: readonly [number, number]; seed: number; stretch?: number; turn?: number; out?: number };
/** A broad leaf's outline: a foot, two rows across and a tip (4 faces); a fine crown's many small leaves have one row across (2 faces). */
const BROAD: readonly (readonly [number, number])[] = [[0, 0], [0.3, 1], [0.68, 0.76], [1, 0]],
  FINE: typeof BROAD = [[0, 0], [0.32, 1], [1, 0]];

/** One cloud of leaf in `S`. `shade` darkens a point for what stands over it; one that `lies` on the ground is open below. */
export function cloud(S: Sheet, k: Cloud, rows: readonly LeafRow[], look: LeafLook, o: { fine?: boolean; lies?: boolean; spokes?: number; round?: number; shade?: (p: V3) => number } = {}) {
  const h = (n: number) => hash(k.seed * 13.7 + n * 1.93),
    [px, py, pz] = k.at,
    [tx, tz] = k.tip ?? [0, 0],
    w1 = h(1) * TAU,
    w2 = h(2) * TAU,
    round = o.round ?? 1.05,
    shade = o.shade ?? (() => 1),
    m = o.spokes ?? 8,
    // A soft irregular rim, never a circle.
    long = k.stretch ?? 1,
    reach = (a: number) => (k.r * (1 + 0.08 * Math.sin(2 * a + w1) + 0.09 * Math.sin(3 * a + w2))) / Math.hypot(Math.cos(a - (k.turn ?? 0)) / long, Math.sin(a - (k.turn ?? 0)) * long),
    on = (a: number, q: number, sink = 0): V3 => {
      const d = q * reach(a),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d;
      return [px + x, py + k.h * (1 - q * q) - tx * x - tz * z - sink, pz + z];
    },
    // The cloud's round at a point near it: up in the middle, well over at the rim.
    normal = (p: V3): V3 => {
      const x = p[0] - px,
        z = p[2] - pz;
      return unit([(round * x) / k.r + tx, 1, (round * z) / k.r + tz]);
    };
  const body = blend(look.body, look.body2, h(3));
  // The dome of shade under the leaves, closed underneath (what casts its shadow).
  const inner = blend(body, look.under, o.fine ? 0.22 : 0.55, o.fine ? 0.88 : 0.8),
    outer = blend(body, look.under, o.fine ? 0.6 : 0.85, o.fine ? 0.8 : 0.72),
    dark = blend(look.under, look.body, 0.1, 0.6),
    ring = (q: number, c: Tone, sink: number) => {
      const out = Array.from({ length: m }, (_, j) => {
        const p = on((j / m) * TAU + w1, q, sink),
          f = shade(p);
        return S.corner(p, normal(p), [c[0] * f, c[1] * f, c[2] * f]);
      });
      out.push(out[0]);
      return out;
    },
    top = on(0, 0, 0.03),
    a = ring(0.55, inner, 0.03),
    b = ring(o.fine && !o.lies ? 0.87 : 0.84, outer, o.fine ? 0.03 : 0.05);
  joinRows(S, [S.corner(top, [tx, 1, tz], inner)], a);
  joinRows(S, a, b);
  // Below it is closed: by a leafy star where its shadow falls on the ground, not as a disc's would.
  if (!o.lies) {
    const n0 = o.fine ? 12 : k.out !== undefined ? m * 2 : m;
    const star = Array.from({ length: n0 }, (_, j) => {
      const p = on((j / n0) * TAU + w1, n0 > m ? (j % 2 ? 0.7 : 0.92) + 0.14 * h(60 + j) : 0.88, 0.07),
        n = normal(p);
      return S.corner(p, [n[0] * 0.3, -0.95, n[2] * 0.3], dark);
    });
    star.push(star[0]);
    joinRows(S, star, [S.corner([px, py - 0.06, pz], [0, -1, 0], dark)]);
  }
  // The rows of leaves, from the rim up.
  rows.forEach((row, j) => {
    for (let i = 0; i < row.n; i++) {
      const g = (n: number) => h(10 + j * 97 + i * 7 + n),
        bearing = ((i + 0.5 * (j % 2) + 0.55 * (g(1) - 0.5)) / row.n) * TAU + w2,
        q = row.from * (0.9 + 0.2 * g(2)),
        from = on(bearing, q),
        size = reach(bearing) * (o.fine ? 0.74 + 0.46 * g(3) : 0.86 + 0.28 * g(3)),
        fall = Math.atan((2 * k.h * q) / k.r + tx * Math.cos(bearing) + tz * Math.sin(bearing)),
        tint = 0.93 + 0.14 * g(4),
        f = shade(on(bearing, Math.min(1, q + row.long * 0.6))) * tint,
        foot = blend(body, look.under, o.fine ? 0.22 : 0.6, (o.fine ? 0.88 : 0.74) * f),
        mid = blend(body, look.lit, 0.16, f),
        tip = blend(body, look.lit, o.fine ? 0.2 + 0.42 * g(7) : 0.62, (o.fine ? 1.02 : 1.05) * f);
      blade(S, {
        from,
        heading: bearing + (g(5) - 0.5) * (o.fine ? 1.4 : 0.7),
        rise: row.lift - fall,
        droop: row.droop * (0.8 + 0.4 * g(6)),
        long: row.long * size,
        rows: (o.fine ? FINE : BROAD).map(([u, w]): Row => [u, w * row.wide * size]),
        paint: (u) => (u < 0.3 ? foot : u < 0.6 ? mid : tip),
        pillow: 0.35,
        soften: (n, p) => {
          const r = normal(p);
          return unit([r[0] * 0.68 + n[0] * 0.32, r[1] * 0.68 + n[1] * 0.32, r[2] * 0.68 + n[2] * 0.32]);
        },
        twoSided: j === 0 && k.out !== undefined && Math.cos(bearing - k.out) > 0.1,
      });
    }
  });
}
/** How much of its light a point of the cloud `k` keeps under the others of its crown. */
export const shadeOf = (clouds: readonly Cloud[], k: Cloud) => (p: V3) => {
  let f = 1;
  for (const over of clouds) {
    if (over === k || over.at[1] < p[1] + 0.05) continue;
    f *= mix(0.7, 1, sstep(Math.hypot(p[0] - over.at[0], p[2] - over.at[2]) / over.r, 0.55, 1.15));
  }
  return f;
};
/** A crown of clouds, each darker where another stands over it. */
export function crownOf(S: Sheet, clouds: readonly Cloud[], rows: (k: Cloud) => readonly LeafRow[], look: LeafLook, o: { fine?: boolean; spokes?: number; round?: number } = {}) {
  for (const k of clouds) cloud(S, k, rows(k), look, { ...o, shade: shadeOf(clouds, k) });
}
