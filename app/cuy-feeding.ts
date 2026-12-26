import { mix, smooth } from './figure-rig';

/*
 * What goes on round the keeper's hand while he feeds the cuys, laid down once, one thing after another, and
 * read by both sides of it: by the eight, who do it (cuy-herd.ts), and by him (cuy-figure.ts), who leans the
 * greens to whoever pulls at them and looks at whoever stirs. So a leaf goes where he holds one out, and what
 * he holds grows less by what they pull off it.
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
/** Something one of them does: it goes `to` another place (edging in, giving way; past `by` and at a `run`), pulls a leaf off, sits back on its haunches for so long and looks up at him, or hops on the spot. */
export type Stir = { readonly k: number; readonly t: number } & ({ readonly to: Round; readonly by?: readonly Round[]; readonly run?: true } | { readonly pull: true } | { readonly sit: number } | { readonly hop: true });
export const STIRS: readonly Stir[] = [
  { t: 1.3, k: 6, pull: true },
  { t: 3.0, k: 7, hop: true },
  { t: 4.8, k: 5, sit: 2.0 },
  { t: 8.3, k: 4, pull: true },
  // The pup runs round behind the last to come, who takes its place.
  { t: 10.4, k: 7, to: [-11, 1.27], by: [[-54, 0.98], [-30, 1.47], [-16, 1.5]], run: true },
  { t: 11.0, k: 0, to: [-34, 0.76] },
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
/** How long a pull at a leaf takes. */
export const PULL = 1.4;

const RAD = Math.PI / 180;
/** Where one of them is, or is going, at `t`. */
const roundOf = (k: number, t: number): Round => {
  let at = FIRST[k];
  for (const s of STIRS) if (s.k === k && 'to' in s && s.t <= t) at = s.to;
  return at;
};
/** The pulls, one after another: when, and how far round he leans the greens for it (he turns no farther than half a radian either way: a cuy at his side stretches for them). */
const PULLS = STIRS.filter((s) => 'pull' in s).map(({ k, t }) => ({ t, lean: Math.max(-0.5, Math.min(0.5, roundOf(k, t)[0] * RAD)) }));
/** How far round he holds the greens at `t` (radians, to his left): to each that pulls at them, in time for it; straight ahead as he kneels down and as he gets up. */
export function leanAt(t: number) {
  let lean = 0;
  for (const p of PULLS) lean = mix(lean, p.lean, smooth(t, p.t - 1.5, p.t - 0.1));
  return lean * (1 - smooth(t, FEED - 0.9, FEED));
}
/** How many leaves have been pulled off at `t`, each going in the course of its pull. */
export const pulledAt = (t: number) => PULLS.reduce((n, p) => n + smooth(t, p.t + 0.35 * PULL, p.t + 0.75 * PULL), 0);
/** How many there are to pull. */
export const PULLED = PULLS.length;
