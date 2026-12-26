import { mix, smooth } from './figure-rig';
import { hash } from './town-shared';

/*
 * What goes on round the keeper's hand while he feeds the cuys, laid down once, one thing after another, and
 * read by both sides of it: by the eight, who do it (cuy-herd.ts), and by him (cuy-figure.ts), who leans the
 * greens to whoever pulls at them, feels each tug and looks at whoever stirs. So a leaf goes where he holds one
 * out, and what he holds grows less by what they pull off it.
 *
 * There is room for four at the leaves, side by side; the others wait a step behind them, each looking in
 * between two, and come in as one gives way: in the end all eight have had their turn. Something happens every
 * second or three, never two things in the same half second; and once there are three seconds and more in which
 * only noses move.
 *
 * Times are in seconds from when he is down on his knee.
 */
/** How long he feeds them. */
export const FEED = 34;
/** A place by him: how far round (degrees, from straight ahead of him to his left) and how far off. A cuy there faces his hand. */
export type Round = readonly [way: number, off: number];
/** The hand they face, how far ahead of him; and how near a place is from which a cuy reaches the leaves in it. */
export const HAND = 0.14,
  REACH = 0.95;
/** Where each of the eight (cuy-herd's HERD) comes to: three are there when he kneels down, the others come over the bridge to him, past his right side, and the farther round a place is the sooner it is taken. None stands on the plaza's kerb, which cuts the meadow short on his right. */
export const FIRST: readonly Round[] = [
  [-25, 1.24],
  [10, 1.27],
  [37, 1.25],
  [66, 1.2],
  [50, 0.78],
  [-6, 0.78],
  [24, 0.79],
  [-34, 0.74],
];
/** Something one of them does: it goes `to` another place (edging in, giving way; past `by` and at a `run`), pulls a leaf off, sits back on its haunches for so long and looks up at him, turns its head to a neighbour (`nose`: to which), or hops on the spot. */
export type Stir = { readonly k: number; readonly t: number } & ({ readonly to: Round; readonly by?: readonly Round[]; readonly run?: true } | { readonly pull: true } | { readonly sit: number } | { readonly nose: number } | { readonly hop: true });
export const STIRS: readonly Stir[] = [
  { t: 1.3, k: 6, pull: true },
  { t: 3.0, k: 7, hop: true },
  { t: 4.8, k: 5, sit: 2.0 },
  { t: 5.6, k: 7, nose: 5 },
  { t: 8.3, k: 4, pull: true },
  // The pup runs round behind the last to come, who takes its place.
  { t: 10.4, k: 7, to: [-11, 1.27], by: [[-54, 0.98], [-30, 1.47], [-16, 1.5]], run: true },
  { t: 11.0, k: 0, to: [-34, 0.76] },
  // (And two behind them, the last just come, have a look at each other.)
  { t: 11.7, k: 3, nose: 2 },
  { t: 12.3, k: 2, nose: 3 },
  { t: 12.8, k: 0, pull: true },
  // (Three seconds of noses.) It comes in between two, who give way, and slips to the front.
  { t: 17.9, k: 7, to: [-20, 1.06] },
  { t: 18.5, k: 5, to: [1, 0.78] },
  { t: 19.1, k: 0, to: [-44, 0.77] },
  { t: 19.7, k: 7, to: [-22, 0.68], run: true },
  { t: 20.8, k: 7, pull: true },
  { t: 22.2, k: 5, to: [-11, 1.28], by: [[-8, 1.0]] },
  { t: 23.0, k: 1, to: [0, 0.74] },
  { t: 24.5, k: 1, pull: true },
  { t: 25.9, k: 6, to: [13, 1.28], by: [[22, 1.05]] },
  { t: 26.6, k: 2, to: [25.5, 0.74] },
  { t: 27.9, k: 2, pull: true },
  { t: 29.1, k: 4, to: [39, 1.28], by: [[48, 1.05]] },
  { t: 29.8, k: 3, to: [51, 0.74], by: [[61, 0.98]] },
  { t: 31.4, k: 3, pull: true },
];
/** How long a pull at a leaf takes; and how it tugs at it `since` seconds into one: three times, and the leaf comes off. */
export const PULL = 1.4;
export const tugging = (since: number) => Math.sin(Math.PI * 6.2 * (since - 0.3)) * smooth(since / PULL, 0.2, 0.3) * (1 - smooth(since / PULL, 0.62, 0.72));
/** Where he looks meanwhile: from when, how far round and how far off: to whoever stirs, and to those who come over the bridge. (While only noses move he looks on at the pup.) */
const LOOKS: readonly (readonly [t: number, ...at: Round])[] = [
  [-1, 0, 0.95],
  [0.3, 24, 0.79],
  [2.4, -42, 0.95],
  [4.9, -6, 0.78],
  [6.7, 50, 0.78],
  [9.8, -28, 1.15],
  [10.7, -46, 0.9],
  [11.7, -34, 0.76],
  [14.4, -9, 1.2],
  [18.1, -18, 1.1],
  [19.6, -22, 0.7],
  [22.4, -6, 1.0],
  [23.3, 1, 0.8],
  [26.1, 20, 1.0],
  [26.9, 27, 0.8],
  [29.3, 44, 1.0],
  [30.2, 54, 0.8],
  [32.7, 28, 0.42],
  [33.6, 0, 0.95],
];

const RAD = Math.PI / 180;
/** Where one of them is, or is going, at `t`. */
const roundOf = (k: number, t: number): Round => {
  let at = FIRST[k];
  for (const s of STIRS) if (s.k === k && 'to' in s && s.t <= t) at = s.to;
  return at;
};
/** The pulls, one after another: when, and how far round he leans the greens for it (he turns no farther than half a radian either way: a cuy at his side stretches for them). */
const PULLS = STIRS.filter((s) => 'pull' in s).map(({ k, t }) => ({ t, lean: Math.max(-0.5, Math.min(0.5, roundOf(k, t)[0] * RAD)) }));
/** How far round he holds the greens at `t` (radians, to his left): straight ahead as he kneels down; then to each that pulls at them, in time for it. (He lays the rest where the last one had its leaf, and turns back as he gets up.) */
export function leanAt(t: number) {
  let lean = 0;
  for (const p of PULLS) lean = mix(lean, p.lean, smooth(t, Math.max(0, p.t - 1.5), p.t - 0.1));
  return lean;
}
/** How he is tugged at (as `tugging`), and which way he looks (radians, to his left) and how far off: from one to the next in under half a second. */
export const tugAt = (t: number) => PULLS.reduce((n, p) => n + (t > p.t && t < p.t + PULL ? tugging(t - p.t) : 0), 0);
export function lookAt(t: number) {
  let way = 0,
    off = 0;
  for (const [at, to, far] of LOOKS) {
    const e = smooth(t, at, at + 0.45);
    way = mix(way, to * RAD, e);
    off = mix(off, far, e);
  }
  return { way, off };
}
/**
 * What becomes of the greens. His bunch's eight leaves (cuy-figure-look's, by number) in the order they go, each
 * the one before the nose that pulls: a pull leaves a `stub` of it, and the last, which nobody pulls, they nibble
 * down like the rest of it meanwhile. When the last has had its leaf he lays what is left on the grass (`laid`:
 * from when to when), and they eat that too while he goes his way (`rest`: the leaves, and then the stems).
 */
const TAKEN = [0, 2, 3, 1, 4, 7, 6, 5];
export const GREENS_GO = { stub: [0.36, 0.52], nibbled: 0.2, laid: [32.6, 34.2], rest: [36.4, 44.6] } as const;
/** How much there is of one of the greens' leaves (its length) at `t`; and of the stems that held them. */
export function leafAt(leaf: number, t: number) {
  const G = GREENS_GO,
    n = TAKEN.indexOf(leaf),
    pull = PULLS[n],
    off = pull ? smooth(t, pull.t + 0.62 * PULL, pull.t + 0.78 * PULL) : smooth(t, 6, G.laid[0]),
    each = (G.rest[1] - G.rest[0] - 1.6) / TAKEN.length,
    from = G.rest[0] + each * n;
  return mix(1 - G.nibbled * Math.min(1, t / FEED), mix(G.stub[0], G.stub[1], hash(leaf * 2.3 + 1)), off) * (1 - smooth(t, from, from + 1.4 * each));
}
export const stemsAt = (t: number) => 1 - smooth(t, GREENS_GO.rest[1] - 1.6, GREENS_GO.rest[1]);
