import * as C from './cuy-plan';

/* ------------------------------------------------------------------ */
/* The planting plan                                                    */
/* ------------------------------------------------------------------ */
/*
 * Where the zoo's plants stand. Its ground is laid from it too (the forest's shade, the lomas' green on the
 * sand), so it is apart from the plants themselves (cuy-plants), which come with the zoo's own file.
 */
/** Where a plant stands, how big it is, and its own seed. */
export type Spot = { x: number; z: number; s: number; seed: number };
const at = (x: number, z: number, s: number, seed: number): Spot => ({ x, z, s, seed });
const on = (phi: number, r: number, s: number, seed: number): Spot => at(...C.polar(phi, r), s, seed);
const pool = (along: number, out: number, s: number, seed: number): Spot => at(...C.poolPoint(along, out), s, seed);
/** Where everything grows: clear of the walks, the water, the built things and the sight lines to the keeper, the cuys' bridge and their town. */
export const PLANTING = {
  giant: at(10.1, -1.05, 1, 1),
  canopy: [at(8.6, -5.7, 0.95, 1), at(10.1, -4.05, 0.86, 2)],
  cecropia: [at(8.7, 4.58, 1.05, 2), at(6.85, 5.5, 0.84, 3), at(5.83, -2.89, 0.76, 1)],
  leaves: [
    // South, by the jetty: two loose groups with a gap between them, back from the lip.
    at(5.95, 6.25, 1.1, 1), at(5.4, 6.7, 0.75, 2), at(6.1, 6.85, 0.6, 3), at(6.6, 6.45, 0.7, 4),
    at(7.75, 6.15, 1.05, 5), at(8.3, 6.0, 0.7, 6), at(7.35, 6.55, 0.62, 7), at(8.05, 5.5, 0.85, 8),
    at(9.7, 4.85, 1, 9), at(10.15, 4.3, 0.75, 10), at(9.25, 5.3, 0.65, 11),
    // Behind the gate's wing, and under the cecropias.
    at(4.25, 3.5, 1, 12), at(4.82, 3.94, 0.8, 13), at(4.0, 4.1, 0.65, 14), at(4.75, 3.2, 0.6, 15), at(5.21, 3.39, 0.75, 16),
    at(6.5, 4.55, 1, 17), at(6.52, 3.61, 0.7, 19), at(7.85, 3.85, 0.95, 20), at(7.4, 3.45, 0.7, 21),
    // Inside the loop, and along the channel.
    at(6.75, -1.65, 0.95, 22), at(7.0, -1.1, 0.65, 23), at(6.6, -0.5, 0.75, 24), at(6.65, 0.1, 0.55, 25), at(5.55, -3.65, 0.8, 26), at(5.93, -3.98, 0.9, 27), at(5.85, -4.5, 0.6, 28),
    // At the giant's foot and north of it.
    at(9.45, -0.09, 0.8, 29), at(9.05, -0.45, 0.55, 30), at(11.0, -0.05, 0.8, 31), at(10.72, 0.42, 0.6, 32), at(10.7, -2.6, 0.85, 33), at(9.3, -2.6, 0.65, 34),
    at(8.9, -4.2, 0.95, 35), at(8.4, -4.6, 0.7, 36), at(9.25, -4.75, 0.75, 37), at(8, -5.66, 0.9, 38), at(7.75, -5.91, 0.6, 39),
  ],
  paddles: [at(5.63, 5.75, 0.85, 6), at(8.8, 5.5, 1, 2), at(6.27, 4.17, 0.95, 1), at(10.41, 3.84, 0.75, 5), at(7.64, -6.18, 0.83, 3), at(6.65, -2.3, 0.85, 7), at(4.77, 4.3, 0.9, 8)],
  quenua: [at(-6.99, -6.21, 1.12, 1), at(-5.02, -8.6, 0.98, 2), on(0.62, 10.2, 1.05, 3), on(-0.49, 9.65, 0.82, 4), at(3.46, -8.62, 0.84, 12)],
  ichu: [
    at(-6.95, -4.95, 1, 1), at(-6.55, -5.4, 0.85, 2), at(-6.27, -5.81, 1.05, 3), at(-5.84, -6.09, 0.8, 4), at(-7.35, -5.35, 0.75, 5),
    at(-2.95, -9.8, 0.9, 6), at(-2.5, -10.12, 0.75, 7), at(-2.2, -9.75, 1.05, 8), at(-0.72, -10.1, 1, 10), at(-0.3, -9.85, 0.75, 11),
    at(0.75, -8.85, 0.9, 12), at(2.55, -8.55, 1.05, 14), at(2.97, -8.37, 0.85, 15), at(2.75, -9.0, 0.8, 17), at(3.64, -8.12, 0.75, 18),
    at(2.45, -6.35, 0.95, 19), at(2.72, -5.98, 0.7, 20), at(3.24, -5.74, 1, 21), at(2.65, -4.99, 0.8, 22), at(2.95, -4.85, 0.65, 23), at(3.52, -5.42, 0.68, 24),
    at(-5.51, -3.39, 0.85, 25), at(-5.25, -3.05, 0.95, 26), at(-4.85, -2.75, 0.75, 27), at(-4.4, -2.5, 0.65, 28),
  ],
  cushions: [on(0.13, 10.65, 1.15, 1), on(-0.21, 10.35, 1, 2), on(0.47, 9.75, 0.85, 3), at(2.02, -6.62, 0.75, 4), at(-5.42, -3.68, 0.8, 5)],
  /** The coast's two cacti: Peru's tall columnar one in clumps, and one low golden one (cuy-plants' CLUMPS and GOLDEN are their columns). */
  cactus: [at(-3.75, 6.9, 1.12, 1), at(-10.6, 1.7, 1.12, 3), at(-10.1, 0.6, 0.82, 4), at(-0.75, 6.35, 0.76, 6)],
  golden: at(-2.95, 7.4, 0.8, 2),
  agave: [at(-4.5, 7.4, 1, 1), at(-2.3, 6.75, 0.85, 2), at(-9.85, 2.4, 0.9, 3), at(-9.75, -0.1, 0.8, 4), at(-0.1, 5.95, 0.8, 5)],
  /** The one low shrub of the lawn between the house and the Costa's walk, at the house's corner by the slabs to its stair. */
  shrub: at(-6.98, 0.68, 1, 1),
  totora: [pool(1.15, -1.02, 1, 1), pool(0.72, -1.38, 0.8, 2), pool(2.46, -0.42, 0.8, 3), pool(-2.75, -0.35, 0.75, 4)],
  /** The desert in flower: a drift of amancaes on the sand's seaward shoulder, along a line and so wide to either side. */
  lomas: { line: [[-5.0, 8.3], [-3.9, 8.6], [-2.8, 8.5], [-1.7, 8.1], [-0.9, 7.95]] as C.XZ[], wide: 0.46, count: 40 },
};

/** Where the forest's crowns keep the ground in shade: middle and reach (cuy-land paints its floor deeper there). */
export const FOREST_SHADE = [
  { x: PLANTING.giant.x + 0.35, z: PLANTING.giant.z + 0.1, r: 2.7 },
  ...PLANTING.canopy.map((s) => ({ x: s.x, z: s.z, r: 1.55 * s.s })),
  ...PLANTING.cecropia.map((s) => ({ x: s.x, z: s.z, r: 1.15 * s.s })),
];
let drift: C.XZ[] | undefined;
/** The way along the lomas' line, `u` of it: the place, and how full the drift is there (the land greens the sand under it: cuy-land's lomas). */
export const lomaDrift = (u: number) => {
  const line = (drift ??= C.spline(PLANTING.lomas.line, 0.1)),
    t = Math.min(1, Math.max(0, u));
  return { q: line[Math.round(t * (line.length - 1))], full: Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.05))) ** 0.8 };
};
