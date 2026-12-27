import * as T from 'three';
import { hash, mix, sstep, type Steps, type TownContext } from './town-shared';
import type { SurfaceKind } from './city-materials';
import { noise3 } from './town-nature';
import { PLANTING, lomaDrift, type Spot } from './cuy-planting';
import { cloud, crownOf, shadeOf, type Cloud, type LeafLook, type LeafRow } from './cuy-leafy';
import { blade, blend, createSheet, joinRows, limb, skin, spike, toneOf, unit, type Row, type Sheet, type Tone, type V3 } from './cuy-shapes';

/*
 * CUY island's planting: Peru's three landscapes, each plant in its real form. Costa: clumps of its own
 * columnar cactus, a low golden one and agaves on open sand, totora rushes at the pool, and the lomas, the
 * fog's green flush of golden amancaes that comes over the coast's desert. Sierra: golden ichu in drifts,
 * quenua trees, cushion plants. Selva: one ceiba over cecropias, a lower canopy, heliconias and big leaves.
 * Evergreen: nothing here reads the season.
 *
 * Every plant goes straight into one of five sheets of shared corners (wood, crowns, low plants, stiff blades,
 * blooms), so the island's planting is five meshes and is built a plant or a few at a time (plantSteps). The
 * blades, ichu and agave, are painted and not foliage: on a leaf that stands steep and narrow the leaf
 * pattern's bump turned the light round, in near-black patches (so they are in the garden's one painted mesh
 * with its masonry). Triangles go
 * where the island's file and Inspect see them: leaves are shingled over a dome of shade that is closed
 * below only for its shadow, and what lies on the ground or stands behind a crown is left open.
 */
const PLANT_LOOK = {
  cactus: '#9bb18a', cactusLit: '#cdd8ba', cactusDark: '#6d8a69', cactusFoot: '#b0956f', golden: '#63824f', goldenRib: '#c4ad5e', goldenTip: '#f2d88f',
  agave: '#6d8f80', agaveLit: '#a8c0a6', agaveFoot: '#42625a', agaveEdge: '#cfd3a2',
  ichu: '#cf9f42', ichuTip: '#f2d88f', ichuFoot: '#a0843a',
  quenuaBark: '#b56c4a', quenuaDeep: '#86483a', quenuaPale: '#e6c09e', quenuaLeaf: '#84976c', quenuaLeaf2: '#90a27a', quenuaTop: '#b9c49d', quenuaUnder: '#46553a',
  ceibaBark: '#b3aa98', ceibaPale: '#cbc3b0', ceibaLeaf: '#4f8039', ceibaLeaf2: '#5b8c43', ceibaTop: '#9dbf63', ceibaUnder: '#234220',
  shadeLeaf: '#447844', shadeLeaf2: '#4c8049', shadeTop: '#7ba65e', shadeUnder: '#213e26', shadeBark: '#8a7c68',
  cecropiaBark: '#c2b8a4', cecropiaRing: '#968a76', cecropiaLeaf: '#73a254', cecropiaLit: '#aac87c', cecropiaUnder: '#a9b79a', cecropiaDeep: '#47713a',
  leaf: '#42773f', leafLit: '#78a654', leafFoot: '#223f26', paddle: '#5f9046', paddleLit: '#a3bf62', bract: '#b9604c', bractTip: '#d9a857',
  totora: '#7f9c55', totoraTip: '#cbc67c', totoraHead: '#87603f',
  cushion: '#8bab58', cushion2: '#98b664', cushionLit: '#c3d389', cushionUnder: '#55703c', cushionBloom: '#efe0d6', cushionBloom2: '#d99a92', cushionHeart: '#d9a857',
  shrub: '#6c8a52', shrub2: '#7b985b', shrubLit: '#b3c386', shrubUnder: '#3f5637', heliotrope: '#8f82bd', heliotropeHeart: '#cfc6e4',
  amancay: '#e3cf3f', amancayHeart: '#a9922b', nolana: '#9a89c4', nolanaHeart: '#e4dcee', lomaLeaf: '#87a34f', lomaFoot: '#5f7a3a',
};
type Name = keyof typeof PLANT_LOOK;
const P = (name: Name) => toneOf(PLANT_LOOK[name]);
const TAU = Math.PI * 2;
/** The height of the ground at a place, in the island's own frame. */
type Ground = (x: number, z: number) => number;

/* ------------------------------------------------------------------ */
/* Selva                                                                */
/* ------------------------------------------------------------------ */
const BIG: LeafRow[] = [
    { n: 15, from: 0.66, long: 0.48, wide: 0.13, lift: 0.3, droop: 1.0 },
    { n: 11, from: 0.36, long: 0.46, wide: 0.13, lift: 0.32, droop: 0.8 },
    { n: 6, from: 0.07, long: 0.46, wide: 0.135, lift: 0.4, droop: 0.7 },
  ],
  SMALL: LeafRow[] = [
    { n: 11, from: 0.58, long: 0.58, wide: 0.165, lift: 0.3, droop: 1.0 },
    { n: 6, from: 0.14, long: 0.58, wide: 0.17, lift: 0.4, droop: 0.8 },
  ];
/** The forest's one giant, a ceiba (lupuna): a pale trunk on five plank buttresses, level limbs, a broad crown in tiers of leafy clouds. Stepped: its wood, then its crown a few clouds at a time. */
export function* ceiba(wood: Sheet, leaf: Sheet, s: Spot, ground: Ground): Steps {
  const h = (n: number) => hash(s.seed * 31.3 + n * 2.3),
    k = s.s,
    y = ground(s.x, s.z) - 0.02,
    F = 3.85 * k,
    spin = -0.15,
    bark = (p: V3, f = 1) => blend(P('ceibaBark'), P('ceibaPale'), sstep(p[1] - y, 0.3, 2.4) * 0.8 + 0.25 * noise3(p[0] * 3, p[1] * 1.2, p[2] * 3), f);
  // The foot: five planks run out from the trunk, each a blunt fin that sinks to the ground, and with it, in one long curve.
  const fins = 5,
    core = (yy: number) => k * mix(0.41, 0.3, sstep(yy / k, 0, 2.6)),
    offs = [-0.5, -0.17, -0.055, 0.055, 0.17],
    share = [0, 0.3, 1, 1, 0.3];
  const foot = skin(
    wood,
    [-0.12, 0.1, 0.38, 0.75, 1.2, 1.7].map((t) => {
      const yy = t * k,
        reach = 0.98 * k * Math.max(0, 1 - Math.max(0, t) / 1.7) ** 1.9;
      return Array.from({ length: fins * 5 }, (_, j) => {
        const fin = Math.floor(j / 5),
          own = 0.8 + 0.4 * h(fin + 3),
          a = spin + ((fin + offs[j % 5] + 0.16 * (h(fin + 9) - 0.5)) / fins) * TAU + 0.16 * (h(fin + 15) - 0.5) * reach,
          r = core(yy) + reach * own * share[j % 5],
          x = s.x + Math.cos(a) * r,
          z = s.z + Math.sin(a) * r;
        return [x, y + yy + (ground(x, z) - y) * (1 - sstep(t, 0.3, 1.2)), z] as V3;
      });
    }),
    (p, j) => bark(p, mix(share[j % 5] === 0 ? 0.72 : share[j % 5] < 1 ? 0.92 : 1.04, 1, sstep(p[1] - y, 0.7 * k, 1.7 * k)) * mix(0.9, 1, sstep(p[1] - y, 0, 0.5))),
  );
  // It leans out to the light over the beach, and off the sight lines to the cuys' meadow.
  const lean = [0.35 * k, 0.1 * k],
    trunk = (t: number): V3 => [s.x + lean[0] * t * t, y + F * t, s.z + lean[1] * t * t];
  limb(wood, [trunk(0.56), trunk(0.78), trunk(1), [s.x + lean[0] * 1.3, y + 5.2 * k, s.z + lean[1] * 1.3]], [0.325 * k, 0.305 * k, 0.28 * k, 0.11 * k], 10, 3, (_t, _r, p) => bark(p, mix(1, 0.74, sstep(p[1] - y, F - 0.5, F + 0.7))), { onto: foot });
  // Its clouds: a wide lower tier on level limbs, a second over it, a small top; shade and limbs between them.
  const clouds: Cloud[] = [],
    cx = s.x + lean[0],
    cz = s.z + lean[1],
    lower = 6;
  for (let i = 0; i < lower; i++) {
    const a = spin + 0.3 + (i / lower) * TAU + (h(20 + i) - 0.5) * 0.35,
      d = (1.74 + 0.22 * h(30 + i)) * k,
      yy = y + (4.2 + 0.32 * h(50 + i)) * k,
      p: V3 = [cx + Math.cos(a) * d, yy, cz + Math.sin(a) * d];
    clouds.push({ at: p, r: (0.92 + 0.16 * h(40 + i)) * k, h: 0.34 * k, tip: [Math.cos(a) * 0.1, Math.sin(a) * 0.1], seed: 100 + i, stretch: 1.12, turn: a, out: a });
    limb(wood, [trunk(0.92), [mix(s.x, p[0], 0.3), y + F + 0.16 * k, mix(s.z, p[2], 0.3)], [mix(s.x, p[0], 0.68), yy - 0.14 * k, mix(s.z, p[2], 0.68)], [p[0], yy, p[2]]], [0.17 * k, 0.135 * k, 0.09 * k, 0.05 * k], 5, 3, (_t, _r, q) => bark(q, 0.82));
  }
  for (let i = 0; i < 4; i++) {
    const a = spin + 0.85 + (i / 4) * TAU + (h(60 + i) - 0.5) * 0.4,
      d = (0.98 + 0.16 * h(65 + i)) * k,
      p: V3 = [cx + Math.cos(a) * d, y + (4.98 + 0.22 * h(70 + i)) * k, cz + Math.sin(a) * d];
    clouds.push({ at: p, r: (0.84 + 0.14 * h(75 + i)) * k, h: 0.33 * k, tip: [Math.cos(a) * 0.09, Math.sin(a) * 0.09], seed: 120 + i, stretch: 1.12, turn: a });
  }
  clouds.push({ at: [cx - 0.15 * k, y + 5.62 * k, cz + 0.12 * k], r: 0.86 * k, h: 0.34 * k, seed: 140, stretch: 1.15, turn: 0.5 });
  yield;
  const look: LeafLook = { body: P('ceibaLeaf'), body2: P('ceibaLeaf2'), under: P('ceibaUnder'), lit: P('ceibaTop') };
  for (const [i, q] of clouds.entries()) {
    cloud(leaf, q, BIG, look, { round: 1.25, shade: shadeOf(clouds, q) });
    if (i % 4 === 3) yield;
  }
}
/** A tree of the canopy under it: a slim trunk and a round, deeper crown of a few clouds. */
export function canopyTree(wood: Sheet, leaf: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 27.1 + n * 3.3),
    k = s.s,
    spin = h(1) * TAU,
    bark = (p: V3, f = 1) => blend(P('shadeBark'), P('ceibaPale'), 0.3 * noise3(p[0] * 4, p[1] * 2, p[2] * 4), f * mix(0.85, 1.05, sstep(p[1] - y, 0, 0.7)));
  limb(wood, [[s.x, y - 0.1, s.z], [s.x + 0.05, y + 0.9 * k, s.z - 0.04], [s.x - 0.02, y + 1.75 * k, s.z + 0.03], [s.x, y + 2.5 * k, s.z]], [0.24 * k, 0.15 * k, 0.13 * k, 0.07 * k], 6, 3, (_t, _r, p) => bark(p, mix(1, 0.75, sstep(p[1] - y, 1.2 * k, 2 * k))));
  const clouds: Cloud[] = [];
  for (let i = 0; i < 3; i++) {
    const a = spin + (i / 3) * TAU + (h(5 + i) - 0.5) * 0.4,
      d = 0.72 * k,
      p: V3 = [s.x + Math.cos(a) * d, y + (2.2 + 0.22 * i) * k, s.z + Math.sin(a) * d];
    clouds.push({ at: p, r: (0.86 + 0.12 * h(15 + i)) * k, h: 0.44 * k, tip: [Math.cos(a) * 0.2, Math.sin(a) * 0.2], seed: 200 + s.seed * 10 + i, stretch: 1.12, turn: a + 1.3, out: a });
    if (i < 2) limb(wood, [[s.x, y + 1.6 * k, s.z], [mix(s.x, p[0], 0.5), y + 2.0 * k, mix(s.z, p[2], 0.5)], [p[0], p[1], p[2]]], [0.09 * k, 0.07 * k, 0.04 * k], 4, 2, (_t, _r, q) => bark(q, 0.8));
  }
  clouds.push({ at: [s.x + 0.08, y + 2.9 * k, s.z + 0.05], r: 0.84 * k, h: 0.44 * k, seed: 240 + s.seed, stretch: 1.1, turn: spin });
  crownOf(leaf, clouds, () => SMALL, { body: P('shadeLeaf'), body2: P('shadeLeaf2'), under: P('shadeUnder'), lit: P('shadeTop') }, { round: 1.25, spokes: 7 });
}
/** A big hand-shaped leaf: blunt pointed lobes round a shallow umbrella, green above, silvery and closed below. */
function hand(S: Sheet, at: V3, up: V3, R: number, seed: number, lobes = 7) {
  const [ux, uy, uz] = unit(up),
    q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(ux, uy, uz)),
    v = new T.Vector3(),
    f = 0.92 + 0.16 * hash(seed * 3.3),
    heart = blend(P('cecropiaLeaf'), P('cecropiaDeep'), 0.25, f),
    valley = blend(P('cecropiaLeaf'), P('cecropiaDeep'), 0.75, f * 0.9),
    broad = blend(P('cecropiaLeaf'), P('cecropiaLit'), 0.5, f * 1.02),
    tip = blend(P('cecropiaLeaf'), P('cecropiaLit'), 0.95, f * 1.05),
    under = blend(P('cecropiaUnder'), P('cecropiaDeep'), 0.35, 0.72),
    down: V3 = [-ux, -uy, -uz],
    // A corner `r` out on the bearing `b`, `drop` down the umbrella; its normal leans out with it.
    put = (b: number, r: number, drop: number, c: Tone, n?: V3) => {
      v.set(Math.cos(b) * r * R, -drop * R, Math.sin(b) * r * R).applyQuaternion(q);
      const p: V3 = [at[0] + v.x, at[1] + v.y, at[2] + v.z];
      v.set(Math.cos(b) * r * 0.8, 1, Math.sin(b) * r * 0.8).applyQuaternion(q);
      return S.corner(p, n ?? unit([v.x, v.y, v.z]), c);
    },
    centre = put(0, 0, -0.03, heart),
    below = put(0, 0, 0.14, under, down),
    step = TAU / lobes,
    foot: number[] = [],
    low: number[] = [];
  for (let i = 0; i < lobes; i++) {
    foot.push(put(seed + i * step, 0.4, 0.08, valley));
    low.push(put(seed + (i + 0.5) * step, 0.92, 0.4, under, down));
  }
  for (let i = 0; i < lobes; i++) {
    const j = (i + 1) % lobes,
      b = seed + i * step,
      l = put(b + 0.2 * step, 0.78, 0.22, broad),
      r = put(b + 0.8 * step, 0.78, 0.22, broad);
    S.face(centre, foot[i], foot[j]);
    S.face(foot[i], l, r);
    S.face(foot[i], r, foot[j]);
    S.face(l, put(b + 0.5 * step, 1.04, 0.4, tip), r);
    S.face(below, low[i], low[j]);
  }
}
/** A cecropia: a slim pale ringed stem, a few candelabra arms, and at each tip an umbrella of big hand-shaped leaves. */
export function cecropia(wood: Sheet, leaf: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 17.9 + n * 2.9),
    k = s.s,
    H = 3.0 * k,
    fork = 0.55 * H,
    bend = (h(1) - 0.5) * 0.3,
    spin = h(2) * TAU,
    bark = (p: V3, ring: boolean) => blend(P('cecropiaBark'), P('cecropiaRing'), ring ? 0.55 : 0, mix(0.86, 1.04, sstep(p[1] - y, 0, 1)));
  limb(wood, [[s.x, y - 0.08, s.z], [s.x + bend * 0.5, y + fork * 0.5, s.z + 0.03], [s.x + bend, y + fork, s.z], [s.x + bend * 1.1, y + H * 0.93, s.z + 0.02]], [0.1 * k, 0.078 * k, 0.07 * k, 0.045 * k], 6, 5, (t, _r, p) => bark(p, Math.round(t * 5) % 2 === 1));
  const tips: { p: V3; a: number; n: number }[] = [{ p: [s.x + bend * 1.1, y + H * 0.94, s.z + 0.02], a: spin, n: 4 }],
    arms = 3;
  for (let i = 0; i < arms; i++) {
    const a = spin + (i / arms) * TAU + (h(3 + i) - 0.5) * 0.4,
      d = (0.78 + 0.12 * h(8 + i)) * k,
      base: V3 = [s.x + bend * 0.95, y + fork * (0.84 + 0.1 * (i % 2)), s.z],
      tip: V3 = [s.x + bend + Math.cos(a) * d, y + H * (0.64 + 0.07 * i), s.z + Math.sin(a) * d];
    limb(wood, [base, [mix(base[0], tip[0], 0.72), base[1] + 0.1 * k, mix(base[2], tip[2], 0.72)], tip], [0.064 * k, 0.056 * k, 0.05 * k], 4, 3, (t, _r, p) => bark(p, t > 0.3 && t < 0.4));
    tips.push({ p: tip, a, n: 3 });
  }
  tips.forEach((t, i) => {
    const R = (0.46 + 0.05 * h(20 + i)) * k * (i ? 1 : 1.06);
    for (let j = 0; j < t.n; j++) {
      // One flat on top, the others round it and tipped well out: an umbrella, its leaves apart.
      const over = j === t.n - 1,
        a = t.a + 0.5 + (j / (t.n - 1)) * TAU + h(30 + i),
        c = over ? 0 : Math.cos(a),
        q = over ? 0 : Math.sin(a);
      hand(leaf, [t.p[0] + c * R * 0.86, t.p[1] + (over ? 0.16 : 0.02 - 0.05 * h(40 + i * 6 + j)) * k, t.p[2] + q * R * 0.86], [c * 0.5 + 0.05, 1, q * 0.5 + 0.03], R * (over ? 0.92 : 1), s.seed * 9 + i * 7 + j);
    }
  });
}
const LEAF_ROWS: readonly (readonly [number, number])[] = [[0, 0], [0.32, 1], [0.7, 0.82], [1, 0]];
/** A clump of the forest floor's big leaves: broad blades on hidden stalks, the inner ones up, the outer ones arching over. */
export function bigLeaves(S: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 13.9 + n * 2.1),
    k = s.s,
    n = k > 0.88 ? 8 : 7;
  for (let i = 0; i < n; i++) {
    const inner = i < 3,
      a = i * 2.39996 + h(1) * 6 + 0.3 * (h(i + 30) - 0.5),
      long = (inner ? 0.62 : 0.72) * k * (0.85 + 0.3 * h(i + 5)),
      W = 0.2 * k * (0.9 + 0.2 * h(i + 12)),
      f = 0.92 + 0.16 * h(i + 15),
      foot = blend(P('leafFoot'), P('leaf'), 0.45, f),
      mid = blend(P('leaf'), P('leafLit'), 0.3, f),
      tip = blend(P('leaf'), P('leafLit'), 0.85, f * 1.03),
      from: V3 = [s.x + Math.cos(a) * 0.07 * k, y + (inner ? 0.2 : 0.1) * k, s.z + Math.sin(a) * 0.07 * k],
      o = { heading: a, rise: inner ? 0.95 : 0.62, droop: inner ? 1.25 : 1.3, long };
    blade(S, { ...o, from, rows: LEAF_ROWS.map(([u, w]): Row => [u, w * W]), paint: (u) => (u < 0.2 ? foot : u < 0.5 ? mid : tip), soften: (m) => unit([m[0] * 0.6, m[1] * 0.6 + 0.5, m[2] * 0.6]) });
    // Its closed underside, plain and dark: what casts its shadow.
    blade(S, { ...o, from: [from[0], from[1] - 0.012, from[2]], rows: [[0, 0], [0.5, W * 0.95], [1, 0]], paint: () => foot, soften: (m) => [-m[0], -m[1], -m[2]] });
  }
}
/** A heliconia: tall paddle leaves and one hanging crimson claw of bracts. */
export function paddles(S: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 19.1 + n * 2.7),
    k = s.s,
    n = 6;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + h(1) * 6,
      long = 1.18 * k * (0.8 + 0.3 * h(i + 5)),
      f = 0.92 + 0.16 * h(i + 15),
      foot = blend(P('leafFoot'), P('paddle'), 0.6, f),
      mid = blend(P('paddle'), P('paddleLit'), 0.25, f),
      tip = blend(P('paddle'), P('paddleLit'), 0.8, f * 1.03);
    blade(S, {
      from: [s.x + Math.cos(a) * 0.05, y - 0.02, s.z + Math.sin(a) * 0.05],
      heading: a,
      rise: 1.42 - 0.3 * (i / n),
      droop: 0.75 + 0.55 * (i / n),
      long,
      rows: [[0, 0.035 * k], [0.34, 0.045 * k], [0.56, 0.155 * k], [0.82, 0.135 * k], [1, 0]],
      paint: (u) => (u < 0.4 ? foot : u < 0.7 ? mid : tip),
      soften: (m) => unit([m[0] * 0.6 + Math.cos(a) * 0.25, Math.abs(m[1]) * 0.6 + 0.4, m[2] * 0.6 + Math.sin(a) * 0.25]),
      twoSided: true,
    });
  }
  const a = h(50) * TAU,
    c = Math.cos(a),
    q = Math.sin(a),
    top: V3 = [s.x + c * 0.42 * k, y + 0.92 * k, s.z + q * 0.42 * k];
  limb(S, [[s.x, y, s.z], [s.x + c * 0.14 * k, y + 0.62 * k, s.z + q * 0.14 * k], top], [0.042, 0.04, 0.036], 3, 2, () => P('paddle'));
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    blade(S, { from: [top[0], top[1] - 0.09 * i * k, top[2]], heading: a + side * 1.2, rise: 0.3, droop: 0.5, long: 0.24 * k, rows: [[0, 0.04 * k], [0.45, 0.05 * k], [1, 0]], paint: (u) => blend(P('bract'), P('bractTip'), sstep(u, 0.5, 1)), soften: (m) => unit([m[0], Math.abs(m[1]) + 0.3, m[2]]), twoSided: true });
  }
}
/**
 * A climber of the forest on something built: a stem out of the ground at a post's `foot` and up it, `high`,
 * broad pointed leaves turned out all round it, each over the next one's foot; from the post's head on along
 * the top of a `beam`, over it and down either side, fewer and smaller to its end; and a few shoots that hang
 * from it. `middle` is what the beam goes round. (Those that hang are seen from both sides, and closed below.)
 */
export function climber(S: Sheet, foot: V3, high: number, beam: readonly V3[], middle: V3) {
  const h = (n: number) => hash(n * 3.7 + 11.3),
    leaf = (from: V3, heading: number, rise: number, droop: number, long: number, f: number, hangs = false) => {
      const o = { heading, rise, droop, long },
        deep = blend(P('leafFoot'), P('leaf'), 0.5, 0.95 * f),
        mid = blend(P('leaf'), P('leafLit'), 0.3, f),
        tip = blend(P('leaf'), P('leafLit'), 0.85, 1.04 * f);
      blade(S, { ...o, from, rows: ([[0, 0], [0.26, 0.34], [0.62, 0.26], [1, 0]] as const).map(([u, w]): Row => [u, w * long]), paint: (u) => (u < 0.2 ? deep : u < 0.5 ? mid : tip), soften: (n) => unit([n[0] * 0.75, n[1] * 0.75 + 0.3, n[2] * 0.75]) });
      if (hangs) blade(S, { ...o, from: [from[0], from[1] - 0.012, from[2]], rows: [[0, 0], [0.4, 0.32 * long], [1, 0]], paint: () => blend(P('leaf'), P('leafLit'), 0.2, 0.9 * f), soften: (n) => unit([-n[0], -0.4 * n[1], -n[2]]) });
    };
  // Its stem, winding once round the post from the soil beside it.
  limb(S, [[-0.19, -0.08, 0.13], [-0.14, 0.18, 0.1], [0.0, 0.5, 0.1], [0.1, 0.86, 0], [0, 1.24, -0.1], [-0.1, 1.62, 0], [0, high, 0.09]].map(([x, y, z]): V3 => [foot[0] + x, foot[1] + y, foot[2] + z]), [0.04, 0.034, 0.028], 3, 7, () => P('shadeBark'));
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996 + 0.5,
      u = (i + 0.5) / 18,
      y = foot[1] + mix(0.42, high - 0.06, u) + 0.05 * (h(i) - 0.5);
    leaf([foot[0] + Math.cos(a) * 0.07, y, foot[2] + Math.sin(a) * 0.07], a + 0.5 * (h(i + 20) - 0.5), -0.1, 1.05, 0.25 + 0.06 * h(i + 40), 0.94 + 0.12 * h(i + 60));
  }
  // Along the beam: places on its top by how far along it they are.
  const runs = beam.slice(1).map((q, i) => Math.hypot(q[0] - beam[i][0], q[2] - beam[i][2])),
    all = runs.reduce((x, y) => x + y, 0),
    on = (d: number) => {
      let i = 0;
      while (i + 1 < runs.length && d > runs[i]) d -= runs[i++];
      const [p, q] = [beam[i], beam[i + 1]],
        f = d / runs[i];
      return { p: [mix(p[0], q[0], f), mix(p[1], q[1], f), mix(p[2], q[2], f)] as V3, way: Math.atan2(q[2] - p[2], q[0] - p[0]) };
    },
    /** The bearing out from the middle at a place. */
    out = (p: V3) => Math.atan2(p[2] - middle[2], p[0] - middle[0]);
  for (let i = 0; i < 29; i++) {
    const u = (i + 0.4 * h(i + 80)) / 29,
      { p, way } = on(all * u),
      side = i % 3,
      a = side === 0 ? way + 1.6 * (h(i + 100) - 0.5) : out(p) + (side === 1 ? 0 : Math.PI) + 1.3 * (h(i + 100) - 0.5),
      off = side === 0 ? 0 : 0.05;
    leaf([p[0] + Math.cos(a) * off, p[1] + (side === 0 ? 0.02 : 0.005), p[2] + Math.sin(a) * off], a, (side === 0 ? 0.45 : 0.15) + 0.35 * (h(i + 160) - 0.5), side === 0 ? 0.9 : 1.35, (0.29 + 0.07 * h(i + 120)) * mix(1.08, 0.75, u), 0.94 + 0.12 * h(i + 140));
  }
  for (const [u, side, n] of [[0.17, 1, 3], [0.43, 0, 4], [0.7, 1, 4], [0.97, 1, 3]] as const) {
    const { p } = on(all * u),
      a = out(p) + side * Math.PI;
    for (let j = 0; j < n; j++) leaf([p[0] + Math.cos(a) * 0.08, p[1] - 0.05 - 0.115 * j, p[2] + Math.sin(a) * 0.08], a + (j % 2 ? 1 : -1) * (0.45 + 0.3 * h(j + n * 9)), -0.45, 0.85, (0.27 - 0.025 * j) * (0.95 + 0.1 * h(j)), 0.96 + 0.1 * h(j + 170), true);
  }
}

/* ------------------------------------------------------------------ */
/* Sierra                                                               */
/* ------------------------------------------------------------------ */
/** A tussock of ichu, the highlands' bunch grass: stiff fine blades in three layers, a skirt on the ground (however it falls), a golden mop and a paler spray standing out of it. The further in, the nearer the middle a layer's feet: all of them in one ring left a hole there. */
export function ichu(S: Sheet, s: Spot, ground: Ground) {
  const h = (n: number) => hash(s.seed * 11.1 + n * 1.3),
    k = s.s,
    y = ground(s.x, s.z),
    e = 0.2,
    fallX = (ground(s.x + e, s.z) - ground(s.x - e, s.z)) / (2 * e),
    fallZ = (ground(s.x, s.z + e) - ground(s.x, s.z - e)) / (2 * e),
    soften = (p: V3, u: number): V3 => unit([(p[0] - s.x) * 1.3, u ? 0.75 : 0.55, (p[2] - s.z) * 1.3]);
  let i = 0;
  for (const [n, rise, long, half, up, off, both] of [[12, 0.36, 0.5, 0.062, 0.1, 0.05, false], [13, 0.82, 0.57, 0.054, 0.04, 0.03, true], [8, 1.22, 0.66, 0.044, 0.02, 0, true]] as const)
    for (let j = 0; j < n; j++, i++) {
      const a = ((j + (h(i) - 0.5) * 0.8) / n) * TAU + rise * 3,
        f = 0.93 + 0.14 * h(i + 60),
        fall = fallX * Math.cos(a) + fallZ * Math.sin(a);
      spike(S, [s.x + Math.cos(a) * off * k, y + (up + off * fall) * k, s.z + Math.sin(a) * off * k], a, rise + (h(i + 40) - 0.5) * 0.3 + Math.atan(fall) * (1.1 - 0.65 * rise), long * k * (0.8 + 0.35 * h(i + 20)), half * k, blend(P('ichuFoot'), P('ichu'), rise > 1 ? 0.8 : 0.5, f), blend(P('ichu'), P('ichuTip'), rise < 0.5 ? 0.2 : rise < 1 ? 0.55 : 1, f), soften, both);
    }
}
const FINE_BIG: LeafRow[] = [
    { n: 17, from: 0.62, long: 0.43, wide: 0.092, lift: 0.1, droop: 0.4 },
    { n: 12, from: 0.38, long: 0.38, wide: 0.084, lift: 0.3, droop: 0.8 },
    { n: 7, from: 0.15, long: 0.38, wide: 0.084, lift: 0.4, droop: 0.8 },
  ],
  FINE_SMALL: LeafRow[] = [
    { n: 13, from: 0.57, long: 0.5, wide: 0.112, lift: 0.1, droop: 0.4 },
    { n: 8, from: 0.28, long: 0.46, wide: 0.1, lift: 0.36, droop: 0.8 },
  ];
/** A quenua: a low gnarled tree, its few red-brown limbs twisted and flaking pale, out of one foot that spreads into the ground, under small layered clouds of fine grey-green leaf. */
export function quenua(wood: Sheet, leaf: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 23.7 + n * 3.1),
    k = s.s,
    spin = h(1) * TAU,
    big = k > 0.9,
    stems = big ? 3 : 2,
    clouds: Cloud[] = [],
    bark = (t: number, ridge: boolean, p: V3): Tone => {
      const flake = sstep(noise3(p[0] * 7 + s.seed, p[1] * 5, p[2] * 7), 0.5, 0.62);
      return blend(blend(P('quenuaDeep'), P('quenuaBark'), ridge ? 1 : 0.35), P('quenuaPale'), (ridge ? 0.8 : 0.25) * flake, mix(1.06, 0.82, sstep(t, 0.75, 1)));
    };
  // Their foot, in their own shade between them. (Without it they left one point in the grass, and from behind the tree stood on that.)
  limb(wood, [[s.x, y - 0.12 * k, s.z], [s.x, y + 0.05 * k, s.z], [s.x, y + 0.11 * k, s.z]], [0.25 * k, 0.175 * k, 0.08 * k], 7, 2, (t, ridge, p) => (t < 0.8 ? bark(0.6, ridge, p) : blend(P('quenuaDeep'), P('quenuaDeep'), 0, 0.62)), { rib: 0.08 });
  for (let i = 0; i < stems; i++) {
    const a = spin + (i / stems) * TAU + (h(3 + i) - 0.5) * 0.7,
      c = Math.cos(a),
      q = Math.sin(a),
      side = h(6 + i) < 0.5 ? 1 : -1,
      out = (0.47 + 0.16 * h(9 + i)) * k,
      top = (1.28 + 0.42 * h(12 + i)) * k,
      p = (d: number, yy: number, w: number): V3 => [s.x + c * d * out - q * w * side * k, y + yy, s.z + q * d * out + c * w * side * k];
    // Out, back over itself and up: an elbow and a kink in every limb.
    limb(wood, [p(0.06, -0.12 * k, 0), p(0.5, top * 0.26, 0.13), p(0.42, top * 0.52, -0.12), p(0.82, top * 0.76, 0.08), p(1, top, 0)], [0.165 * k, 0.106 * k, 0.086 * k, 0.062 * k, 0.04 * k], 6, 5, bark, { rib: 0.16, twist: 2.2 });
    const tip = p(1, top, 0);
    clouds.push({ at: [tip[0], tip[1] + 0.02 * k, tip[2]], r: (0.49 + 0.07 * h(15 + i)) * k, h: 0.16 * k, tip: [c * 0.12, q * 0.12], seed: 300 + s.seed * 20 + i, stretch: 1.24, turn: a + 0.6 });
    // A lower branch with a smaller cloud, and one more against the limb.
    const b = a + side * 1.05,
      from = p(0.6, top * 0.62, 0),
      to: V3 = [from[0] + Math.cos(b) * 0.46 * k, y + top * 0.73, from[2] + Math.sin(b) * 0.46 * k];
    limb(wood, [from, [mix(from[0], to[0], 0.6), to[1] - 0.12 * k, mix(from[2], to[2], 0.6)], to], [0.055 * k, 0.045 * k, 0.034 * k], 4, 2, bark);
    clouds.push({ at: [to[0], to[1] + 0.02 * k, to[2]], r: (0.38 + 0.06 * h(18 + i)) * k, h: 0.13 * k, tip: [Math.cos(b) * 0.15, Math.sin(b) * 0.15], seed: 310 + s.seed * 20 + i, stretch: 1.15, turn: b });
  }
  if (big) clouds.push({ at: [s.x + 0.05 * k, y + 1.74 * k, s.z], r: 0.44 * k, h: 0.17 * k, seed: 330 + s.seed, stretch: 1.2, turn: spin });
  crownOf(leaf, clouds, (q) => (q.r > 0.45 * k ? FINE_BIG : FINE_SMALL), { body: P('quenuaLeaf'), body2: P('quenuaLeaf2'), under: P('quenuaUnder'), lit: P('quenuaTop') }, { fine: true, spokes: 7, round: 1.25 });
}
const CUSHION: LeafRow[] = [
  { n: 14, from: 0.7, long: 0.36, wide: 0.09, lift: 0.3, droop: 0.8 },
  { n: 11, from: 0.42, long: 0.36, wide: 0.09, lift: 0.4, droop: 0.9 },
  { n: 5, from: 0.14, long: 0.36, wide: 0.09, lift: 0.4, droop: 0.9 },
];
/** A cushion plant of the high meadows: a tight leafy mat grown low over the ground, a few pale stars open on it. */
export function cushion(S: Sheet, bloom: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 9.7 + n * 2.3),
    r = 0.42 * s.s;
  cloud(S, { at: [s.x, y - 0.01, s.z], r, h: 0.2 * s.s, seed: 400 + s.seed, stretch: 1.25, turn: h(1) * TAU }, CUSHION, { body: P('cushion'), body2: P('cushion2'), under: P('cushionUnder'), lit: P('cushionLit') }, { fine: true, lies: true, spokes: 6, round: 0.9 });
  for (let i = 0; i < 4; i++) {
    const a = h(2) * 6 + i * 2.2,
      d = r * (0.2 + 0.45 * h(5 + i)),
      q = d / r;
    flower(bloom, [s.x + Math.cos(a) * d, y + 0.2 * s.s * (1 - q * q) + 0.045, s.z + Math.sin(a) * d], 0.06, 5, P(i % 2 ? 'cushionBloom2' : 'cushionBloom'), P('cushionHeart'), i, [Math.cos(a) * q * 0.5, 1, Math.sin(a) * q * 0.5]);
  }
}

/* ------------------------------------------------------------------ */
/* Costa                                                                */
/* ------------------------------------------------------------------ */
/**
 * A column of a cactus: where its foot stands from the plant's middle, how high it is, how thick (its
 * radius), and how far it leans out, the way its foot lies, before it goes straight up (radians).
 */
type Column = readonly [x: number, z: number, up: number, r: number, lean: number];
/**
 * The coast's big cactus is Peru's own, Neoraimondia arequipensis: no trunk and no arms, but a clump of
 * columns that all rise from one foot in the sand. Each plant's columns, by its seed: the tallest off
 * the middle, two or three about it of half to three quarters of its height, the young ones at the edge.
 */
const CLUMPS: Record<number, readonly Column[]> = {
  1: [[-0.09, -0.01, 2.24, 0.13, 0.05], [0.09, -0.22, 1.64, 0.122, 0.13], [-0.22, 0.19, 1.34, 0.12, 0.16], [0.17, 0.07, 1.06, 0.118, 0.12], [0.03, 0.29, 0.45, 0.1, 0.17], [0.34, -0.09, 0.31, 0.095, 0.17]],
  3: [[0.14, -0.04, 2.2, 0.13, 0.08], [-0.13, 0.07, 1.62, 0.125, 0.14], [0.13, 0.22, 1.14, 0.12, 0.15], [-0.1, -0.21, 1.38, 0.118, 0.16], [-0.12, 0.33, 0.42, 0.1, 0.17], [0.36, 0.12, 0.56, 0.1, 0.17]],
  4: [[-0.08, -0.05, 1.62, 0.115, 0.07], [0.15, -0.1, 1.14, 0.11, 0.14], [0.06, 0.17, 0.84, 0.105, 0.14], [-0.2, 0.16, 0.34, 0.09, 0.17]],
  6: [[0.07, -0.09, 1.52, 0.115, 0.06], [-0.16, -0.05, 1.08, 0.11, 0.14], [-0.03, 0.16, 0.8, 0.105, 0.14], [0.2, 0.13, 0.36, 0.09, 0.17], [0.27, -0.12, 0.27, 0.088, 0.17]],
};
/** The low one before them, a Haageocereus: short stout stems that lean out on all sides, golden with spines along their ribs and at their tips. */
const GOLDEN: readonly Column[] = [[-0.05, -0.02, 0.5, 0.078, 0.1], [0.1, -0.07, 0.43, 0.075, 0.3], [-0.11, 0.1, 0.39, 0.075, 0.36], [0.09, 0.08, 0.33, 0.072, 0.34], [-0.01, -0.17, 0.37, 0.072, 0.4], [0.0, 0.18, 0.26, 0.07, 0.5]];
/** A clump of columns, each out of the sand by itself: deep ribs, round over their crests, that run up it and over its head. No flowers: they would be specks in the air. */
export function cactus(S: Sheet, s: Spot, ground: Ground, golden = false) {
  const h = (n: number) => hash(s.seed * 19.3 + n * 2.7),
    ribs = 6,
    half = Math.PI / ribs,
    [skinOf, furrow, lit, foot] = (golden ? (['goldenRib', 'golden', 'goldenTip', 'cactusFoot'] as const) : (['cactus', 'cactusDark', 'cactusLit', 'cactusFoot'] as const)).map(P);
  (golden ? GOLDEN : CLUMPS[s.seed]).forEach(([x0, z0, up, r, lean], k) => {
    const a = Math.atan2(z0, x0),
      [c, q] = [Math.cos(a), Math.sin(a)],
      turn = h(k) * TAU,
      y0 = ground(s.x + x0, s.z + z0),
      // Straight up from its knee, or, a short stem, still leaning out a little.
      [knee, rest] = golden ? [up, lean] : [Math.min(0.46, 0.5 * up), 0.035 * h(k + 9)],
      young = up < 0.6,
      // How much of the skin's own colour is left in its corky foot (a short stem has less of it).
      cork = golden ? 0.75 : young ? 0.45 : 0,
      /** A ring: its height, how thick it is there, and how far its light leans up. */
      rows: (readonly [y: number, w: number, lift: number])[] = [[-0.05 - r * Math.sin(lean), 0.9, 0], ...(young ? [] : [[knee, 1, 0] as const]), [up - 0.95 * r, 1.02, 0.12], [up - 0.3 * r, 0.72, 0.8]];
    let last: number[][] = [];
    const out = (y: number) => Math.tan(lean) * Math.min(y, knee) + Math.tan(rest) * Math.max(0, y - knee);
    for (const [i, [y, w, lift]] of rows.entries()) {
      const tilt = y < knee ? lean : y === knee ? (lean + rest) / 2 : rest,
        [ct, st] = [Math.cos(tilt), Math.sin(tilt)],
        d = out(y),
        high = y / up,
        paint = (crest: boolean) => blend(blend(foot, crest ? skinOf : furrow, y > 0 ? 1 : cork), lit, (crest ? 0.7 : 0.3) * sstep(high, 0.15, 1), 0.96 + 0.08 * high),
        put = (b: number, rr: number, n: number, crest: boolean) => {
          const e1 = Math.cos(b) * rr * w * r,
            e2 = Math.sin(b) * rr * w * r,
            [n1, n2] = [Math.cos(n), Math.sin(n)];
          // Its own axes: level across the way it leans, square to both, and along it.
          return S.corner(
            [s.x + x0 + c * (d + e2 * ct) - q * e1, y0 + y - e2 * st, s.z + z0 + q * (d + e2 * ct) + c * e1],
            unit([-q * n1 + c * (n2 * ct + lift * st), lift * ct - n2 * st, c * n1 + q * (n2 * ct + lift * st)]),
            paint(crest),
          );
        },
        ring = Array.from({ length: ribs }, (_, j) => {
          const b = turn + 2 * half * j;
          return [put(b - half, 0.78, b - 1.1, false), put(b, 1.12, b, true), put(b + half, 0.78, b + 1.1, false)];
        });
      if (i) ring.forEach((rib, j) => joinRows(S, last[j], rib));
      last = ring;
    }
    const d = out(up),
      crown = S.corner([s.x + x0 + c * d, y0 + up, s.z + z0 + q * d], unit([c * Math.sin(rest), Math.cos(rest), q * Math.sin(rest)]), blend(skinOf, lit, 0.85));
    for (const rib of last) joinRows(S, rib, [crown]);
  });
}
/** A small open flower: narrow pointed petals that cross in its heart, a shallow star facing up. */
function flower(S: Sheet, p: V3, r: number, petals: number, tip: Tone, heart: Tone, seed: number, lean: V3 = [0, 1, 0]) {
  const put = (b: number, q: number, up: number, c: Tone) => {
    const x = Math.cos(b) * q * r,
      z = Math.sin(b) * q * r;
    return S.corner([p[0] + x, p[1] + up * r - lean[0] * x - lean[2] * z, p[2] + z], unit([lean[0] + Math.cos(b) * 0.25, 1, lean[2] + Math.sin(b) * 0.25]), c);
  };
  for (let i = 0; i < petals; i++) {
    const a = seed * 1.7 + (i / petals) * TAU;
    S.face(put(a, 1, 0.32, tip), put(a + 1.75, 0.34, -0.02 * i, heart), put(a - 1.75, 0.34, -0.02 * i, heart));
  }
}
/** An agave: a rosette of thick pointed leaves, troughed, pale at their edges, the inner ones closed and upright round the furled spindle of its heart. */
export function agave(S: Sheet, s: Spot, y: number, count = 12) {
  const h = (n: number) => hash(s.seed * 7.7 + n * 1.9),
    k = s.s;
  limb(S, [[s.x, y, s.z], [s.x, y + 0.2 * k, s.z], [s.x + 0.01, y + 0.4 * k, s.z + 0.01]], [0.085 * k, 0.07 * k, 0.018 * k], 5, 1, (t) => blend(P('agave'), P('agaveLit'), 0.25 + 0.6 * t));
  for (let i = 0; i < count; i++) {
    const tier = i / (count + 1),
      a = i * 2.39996 + h(1) * 6,
      long = (0.56 - 0.14 * tier) * k,
      inner = tier > 0.55,
      f = 0.94 + 0.12 * h(i + 9),
      foot = blend(P('agaveFoot'), P('agave'), 0.3, f),
      edge = blend(P('agave'), P('agaveEdge'), 0.5, f),
      mid = blend(P('agave'), P('agaveLit'), 0.2, f),
      tip = blend(P('agave'), P('agaveLit'), 0.85, f),
      out = inner ? blend(P('agave'), P('agaveLit'), 0.35, 1.25 * f) : foot,
      o = { from: [s.x + Math.cos(a) * 0.05 * k, y + 0.02 + 0.05 * tier, s.z + Math.sin(a) * 0.05 * k] as V3, heading: a, rise: 0.34 + 1.0 * tier, droop: 0.3 - 0.35 * tier, long };
    // Its two halves, each from the midrib up to an edge.
    const c = Math.cos(a),
      q = Math.sin(a),
      rows = ([[0, 0.055], [0.42, 0.085], [0.78, 0.05]] as const).map(([u, w]) => {
        const e = o.rise - o.droop * u,
          mid2 = o.rise - (o.droop * u) / 2,
          d = u * long * Math.cos(mid2),
          yy = u * long * Math.sin(mid2),
          up: V3 = [-Math.sin(e) * c, Math.cos(e), -Math.sin(e) * q],
          p: V3 = [o.from[0] + c * d, o.from[1] + yy, o.from[2] + q * d],
          put = (side: number, lift: number, t: Tone, down = false) => {
            const n: V3 = [up[0] + q * side * 0.4, up[1], up[2] - c * side * 0.4];
            return S.corner([p[0] - q * side * w * k + up[0] * lift * k, p[1] + up[1] * lift * k, p[2] + c * side * w * k + up[2] * lift * k], down ? unit([-up[0] - q * side * 0.5, -up[1] + 0.1, -up[2] + c * side * 0.5]) : unit([n[0] * 0.7, n[1] * 0.7 + 0.35, n[2] * 0.7]), t);
          };
        return { top: [put(-1, 0.022, u ? edge : foot), put(0, 0, u ? mid : foot), put(1, 0.022, u ? edge : foot)], under: [put(-1, 0.018, out, true), put(1, 0.018, out, true)] };
      }),
      e1 = o.rise - o.droop,
      em = o.rise - o.droop / 2,
      end: V3 = [o.from[0] + c * long * Math.cos(em), o.from[1] + long * Math.sin(em), o.from[2] + q * long * Math.cos(em)],
      n1 = unit([-Math.sin(e1) * c * 0.7, Math.cos(e1) * 0.7 + 0.35, -Math.sin(e1) * q * 0.7]),
      point = S.corner(end, n1, tip);
    joinRows(S, rows[0].top, rows[1].top);
    joinRows(S, rows[1].top, rows[2].top);
    joinRows(S, rows[2].top, [point]);
    if (inner) joinRows(S, rows[0].under, rows[1].under);
    joinRows(S, rows[1].under, [S.corner(end, unit([-n1[0], -n1[1], -n1[2]]), out)]);
  }
}
/**
 * Totora: the coast's tall rushes at the pool's edge, upright round stems. The three tallest of a clump
 * carry their seed as the plant does: a small loose brown tuft that nods outward from just under the
 * stem's point, a cap over the stem and three or four spikelets hanging from it.
 */
export function totora(S: Sheet, s: Spot, y: number) {
  const k = s.s,
    h = (i: number, n: number) => hash(s.seed * 5.3 + i * 2.9 + n),
    seeding = Array.from({ length: 16 }, (_, i) => i)
      .sort((i, j) => h(j, 1) - h(i, 1))
      .slice(0, 3),
    fingers = k < 0.78 ? 3 : 4,
    seed = (toward: Tone, t: number, f: number) => blend(P('totoraHead'), toward, t, f);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.39996,
      c = Math.cos(a),
      q = Math.sin(a),
      d = 0.08 * Math.sqrt(i) * k,
      tall = (0.6 + 0.44 * h(i, 1)) * k,
      lean = 0.07 + 0.1 * h(i, 2),
      x = s.x + c * d,
      z = s.z + q * d,
      f = 1.1 + 0.16 * h(i, 3),
      tip: V3 = [x + c * lean, y + tall, z + q * lean];
    limb(S, [[x, y - 0.12, z], [x + c * lean * 0.35, y + tall * 0.55, z + q * lean * 0.35], tip], [0.046, 0.041, 0.012], 3, 1, (t) => blend(P('totora'), P('totoraTip'), t, f));
    if (!seeding.includes(i)) continue;
    // Its axis, outward and steeply down, and the two ways across it; a corner of it is so far along, so far off the axis and so far round.
    const at = 1 - 0.035 / tall,
      b = a + 0.9 * (h(i, 4) - 0.5),
      long = (0.14 + 0.03 * h(i, 5)) * (0.5 + 0.5 * k),
      [m, w] = [Math.cos(b), Math.sin(b)],
      put = (u: number, r: number, turn: number, tint: Tone) => {
        const [over, side] = [Math.cos(turn), Math.sin(turn)],
          off: V3 = [m * 0.93 * over - w * side, 0.36 * over, w * 0.93 * over + m * side];
        return S.corner([x + c * lean * at + m * 0.36 * u * long + off[0] * r, y + tall * at - 0.93 * u * long + off[1] * r, z + q * lean * at + w * 0.36 * u * long + off[2] * r], unit([off[0], off[1] + 0.3, off[2]]), tint);
      },
      cap = Array.from({ length: fingers }, (_, j) => put(0.24, 0.03, ((j + 0.5) / fingers) * TAU, seed(P('totoraTip'), 0.16, f)));
    joinRows(S, [put(0, 0, 0, seed(P('totora'), 0.35, f))], [...cap, cap[0]]);
    for (let j = 0; j < fingers; j++) S.face(cap[j], cap[(j + 1) % fingers], put(0.72 + 0.5 * h(i, 6 + j), 0.024 + 0.03 * h(i, 10 + j), ((j + 1 + 0.5 * (h(i, 14 + j) - 0.5)) / fingers) * TAU, seed(P('totoraTip'), 0.5, f)));
  }
}
/** One amancay of it: a few strap leaves and an open golden flower or two, thick in the drift's middle and single at its ends. */
export function loma(S: Sheet, i: number, ground: Ground) {
  const L = PLANTING.lomas,
    h = (n: number) => hash(i * 17.3 + n * 3.7),
    { q, full } = lomaDrift((i + 0.5) / L.count),
    x = q[0] + (h(1) - 0.5) * 0.35,
    z = q[1] + (((i * 0.618) % 1) * 2 - 1 + 0.3 * (h(2) - 0.5)) * L.wide * full,
    y = ground(x, z),
    k = 0.85 + 0.4 * h(3);
  // At the pool's end a few lilac nolanas among them.
  const lilac = h(6) < 0.75 && i % 3 === 1 && i < L.count * 0.45;
  for (let j = 0; j < 3; j++)
    blade(S, {
      from: [x, y + 0.01, z],
      heading: (j / 3) * TAU + h(5) * 6 + (h(10 + j) - 0.5) * 0.8,
      rise: 0.75 + 0.35 * h(14 + j),
      droop: 1.3,
      long: 0.24 * k,
      rows: [[0, 0.028], [0.5, 0.045], [1, 0]],
      paint: (u) => blend(P('lomaFoot'), P('lomaLeaf'), u * 1.4),
      soften: (n) => unit([n[0] * 0.5, 1, n[2] * 0.5]),
    });
  const blooms = h(4) < 0.12 ? 0 : h(4) < 0.6 ? 1 : 2;
  for (let j = 0; j < blooms; j++) {
    const a = h(20 + j) * TAU,
      d = 0.05 + 0.08 * j,
      up = (lilac ? 0.09 : 0.15 + 0.06 * h(22 + j)) * k;
    if (!lilac) spike(S, [x, y, z], a, Math.atan2(up, d), Math.hypot(up, d), 0.014, P('lomaFoot'), P('lomaLeaf'), () => [0, 1, 0], true);
    flower(S, [x + Math.cos(a) * d, y + up, z + Math.sin(a) * d], (lilac ? 0.115 : 0.15) * k, lilac ? 5 : 6, P(lilac ? 'nolana' : 'amancay'), P(lilac ? 'nolanaHeart' : 'amancayHeart'), i + j, [Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25]);
  }
}

/* ------------------------------------------------------------------ */
/* The house                                                            */
/* ------------------------------------------------------------------ */
const SHRUB: LeafRow[] = [
  { n: 11, from: 0.66, long: 0.56, wide: 0.17, lift: 0.75, droop: 0.9 },
  { n: 8, from: 0.4, long: 0.54, wide: 0.17, lift: 0.7, droop: 0.9 },
  { n: 5, from: 0.12, long: 0.5, wide: 0.16, lift: 0.75, droop: 0.9 },
];
/** A heliotrope, a garden shrub of Peru's own: low and spreading, one side of it lower than the other, flat violet heads among its leaves. */
export function heliotrope(S: Sheet, bloom: Sheet, s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 12.3 + n * 2.9),
    k = s.s,
    look: LeafLook = { body: P('shrub'), body2: P('shrub2'), under: P('shrubUnder'), lit: P('shrubLit') },
    // (Along the house's wall.)
    sides: Cloud[] = [
      { at: [s.x, y, s.z], r: 0.34 * k, h: 0.28 * k, seed: 451, stretch: 1.1, turn: TAU / 4 },
      { at: [s.x - 0.09 * k, y, s.z + 0.33 * k], r: 0.26 * k, h: 0.17 * k, seed: 457, stretch: 1.1, turn: 0.4 },
    ];
  sides.forEach((q, i) => {
    cloud(S, q, i ? [SHRUB[0], SHRUB[2]] : SHRUB, look, { fine: true, lies: true, spokes: 6, round: 1.1 });
    for (let j = 0; j < 4 - i; j++) {
      const a = h(3 + i) * 6 + j * 2.1,
        u = j ? 0.46 + 0.2 * h(10 + i * 7 + j) : 0.12,
        c: V3 = [q.at[0] + Math.cos(a) * u * q.r, y + q.h * (1 - u * u) + 0.05 * k, q.at[2] + Math.sin(a) * u * q.r],
        lean: V3 = [Math.cos(a) * u, 1, Math.sin(a) * u],
        rim = Array.from({ length: 6 }, (_, n) => {
          const b = a + (n / 6) * TAU,
            r = (0.05 + 0.022 * h(20 + i * 30 + j * 7 + n)) * k,
            [dx, dz] = [Math.cos(b) * r, Math.sin(b) * r];
          return bloom.corner([c[0] + dx, c[1] - 0.02 - lean[0] * dx - lean[2] * dz, c[2] + dz], unit([lean[0] + Math.cos(b) * 0.7, 1, lean[2] + Math.sin(b) * 0.7]), P('heliotrope'));
        });
      joinRows(bloom, [bloom.corner(c, unit(lean), P('heliotropeHeart'))], [...rim, rim[0]]);
    }
  });
}

/* ------------------------------------------------------------------ */
/* The planting, a few plants at a time                                 */
/* ------------------------------------------------------------------ */
/** Grows a list of plants, a step after every few of them. */
function* grow<S>(list: readonly S[], every: number, one: (s: S, i: number) => void): Steps {
  for (const [i, s] of list.entries()) {
    one(s, i);
    if (i % every === every - 1) yield;
  }
}
/**
 * The whole planting into `g`, in steps of about a millisecond, so that it can be built between two frames.
 * `ground` is the ground's height at a place of the island. (The two agaves on the terrace are the house's.)
 */
export function* plantSteps(ctx: TownContext, g: T.Object3D, ground: Ground): Steps {
  const wood = createSheet(),
    crowns = createSheet(),
    low = createSheet(),
    blades = createSheet(),
    bloom = createSheet(),
    N = PLANTING,
    y = (s: Spot) => ground(s.x, s.z);
  yield* ceiba(wood, crowns, N.giant, ground);
  yield* grow(N.canopy, 1, (s) => canopyTree(wood, crowns, s, y(s) - 0.02));
  yield* grow(N.cecropia, 1, (s) => cecropia(wood, crowns, s, y(s) - 0.02));
  yield* grow(N.quenua, 1, (s) => quenua(wood, crowns, s, y(s) - 0.02));
  yield* grow(N.leaves, 10, (s) => bigLeaves(low, s, y(s)));
  yield* grow(N.paddles, 4, (s) => paddles(low, s, y(s)));
  yield* grow(N.ichu, 7, (s) => ichu(blades, s, ground));
  yield* grow(N.cushions, 3, (s) => cushion(low, bloom, s, y(s)));
  yield* grow(N.cactus, 2, (s) => cactus(low, s, ground));
  cactus(low, N.golden, ground, true);
  yield;
  yield* grow(N.agave, 3, (s) => agave(blades, s, y(s)));
  heliotrope(low, bloom, N.shrub, y(N.shrub));
  yield* grow(N.totora, 2, (s) => totora(low, s, Math.min(y(s), 0.05)));
  yield* grow(Array.from({ length: N.lomas.count }), 14, (_, i) => loma(bloom, i, ground));
  for (const [name, S, kind, shadow] of [['cuy-wood', wood, 'bark', true], ['cuy-crowns', crowns, 'foliage', true], ['cuy-low', low, 'foliage', true], ['cuy-blades', blades, 'paint', true], ['cuy-bloom', bloom, 'foliage', false]] as [string, Sheet, SurfaceKind, boolean][]) {
    const m = new T.Mesh(S.geometry(), ctx.material('#ffffff', kind));
    m.name = name;
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (!shadow) m.userData.noShadow = true;
    // (A sheet of blades is no roof over what stands under it: see batch().)
    m.userData.band = true;
    g.add(m);
    yield;
  }
}
