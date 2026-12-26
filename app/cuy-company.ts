import * as T from 'three';
import { createCuyAnimals, type AlpacaTone, type CuyCoat, type CuyPoncho, type CuyPose, type MacawKind, type PenguinPose, type Slope, type Stayer } from './cuy-animals';
import { groundAt } from './cuy-land';
import * as C from './cuy-plan';
import { figureClock, smooth } from './figure-rig';
import { hash, mix, type Steps, type TownContext } from './town-shared';

/*
 * The zoo's animals that stay where they are: ten cuys, in their town and on the day meadow, and the
 * alpacas, the penguins and the macaws. They are all one mesh, so that every one of them can move and none
 * costs a draw call of its own: a head, an ear, a flipper turns by its corners being moved in that mesh
 * (as the legs of the eight that go about are, cuy-herd.ts), and only of the few whose turn it is.
 *
 * Their turns are laid down once for the keeper's day, and what each does is a function of town time alone.
 * In each company (the town's cuys, the meadow's, the alpacas, the penguins, the macaws) one at a time does
 * some small thing, for a second or two; then for a while, never twice the same, none. It does not go
 * through a movement and back as clockwork does: it looks another way, or lifts its head from the grass,
 * and stays like that until its next turn. All have come back to how they were built when the day begins
 * again: that is how the still picture shows them.
 */
const { PI, abs, cos, sin } = Math;
const TAU = PI * 2;

/* ------------------------------------------------------------------ */
/* Who they are                                                         */
/* ------------------------------------------------------------------ */
/** The cuys that stay where they are: in the town (`town`: bearing and how far out, the plan's, and the way it faces from the way the houses do), clear of the ways the eight take; and on the day meadow (`near`: how far ahead of the keeper's kneeling place and to his left, and the way it faces from the way he does). */
export const STAYING: readonly ({ coat: CuyCoat; pose: CuyPose; poncho?: CuyPoncho; seed: number; scale?: number } & ({ town: readonly [phi: number, r: number, turn: number] } | { near: readonly [ahead: number, left: number, turn: number] }))[] = [
  // Up on its haunches between the fountain and the ramp, watching the bridge; and before the stall of greens.
  { coat: 'cream', pose: 'upright', seed: 44, town: [0.19, 6.03, 0.1] },
  { coat: 'chocolate', pose: 'stand', poncho: 'mustard', seed: 41, town: [0.02, 5.59, 1.25] },
  // By the doors at either end of the lower street.
  { coat: 'cream', pose: 'nibble', seed: 47, town: [-0.45, 5.3, 0.9] },
  { coat: 'caramel', pose: 'nibble', seed: 52, town: [0.81, 5.28, -0.7] },
  // On the upper street, one of them asleep over the head of the ramp.
  { coat: 'silver', pose: 'sleep', seed: 49, town: [0.292, 7.36, 1.1] },
  { coat: 'tricolour', pose: 'stand', seed: 58, town: [-0.245, 6.6, 0.9] },
  { coat: 'chocolate', pose: 'upright', seed: 55, town: [0.675, 6.66, -0.1] },
  // On the meadow: asleep by its wall with her pup against her, and one at the grass.
  { coat: 'caramel', pose: 'sleep', seed: 61, near: [1.27, 1.6, -0.9] },
  { coat: 'cream', pose: 'sleep', seed: 63, scale: 0.62, near: [1.09, 1.42, -1.2] },
  { coat: 'silver', pose: 'nibble', seed: 66, near: [1.84, 1.14, 1.9] },
];
/** Three alpacas on the crest's meadow, of three coats (bearing, how far out, the way it faces). */
const ALPACAS: readonly { at: readonly [phi: number, r: number, turn: number]; tone: AlpacaTone; grazing?: boolean }[] = [
  { at: [0.03, 9.9, 0.9], tone: 'cream' },
  { at: [0.335, 9.77, -0.6], tone: 'fawn', grazing: true },
  { at: [-0.132, 9.6, 1.5], tone: 'brown' },
];
/** Their size: an alpaca is 0.8 to 0.95 m at the withers under its fleece, and the keeper is 1.0 here for 1.75 m. */
const ALPACA_SIZE = 0.76;
/** Six penguins by their pool (along it and out, the plan's poolPoint; the way it faces), two and two, side by side as the island's file shows them: on its beach, clear of the water and the stones, and on the flat rock in it (`y`: its top there, cuy-land's). */
const PENGUINS: readonly { at: readonly [along: number, out: number, turn: number]; pose: PenguinPose; y?: number }[] = [
  { at: [-2.84, -1.42, -0.25], pose: 'stand' },
  { at: [-2.86, -1.03, 0.35], pose: 'flap' },
  { at: [-0.81, 0.77, 0.5], pose: 'stand', y: 0.345 },
  { at: [-0.47, 0.47, 1.1], pose: 'turn', y: 0.41 },
  { at: [2.1, -1.43, -0.35], pose: 'stand' },
  { at: [2.2, -1.04, 0.7], pose: 'turn' },
];
/** Four macaws on their pergola's beam (which perch, the way it faces). */
const MACAWS: readonly { perch: number; turn: number; kind: MacawKind }[] = [
  { perch: 1, turn: 0.1, kind: 'scarlet' },
  { perch: 2, turn: 0.9, kind: 'blue' },
  { perch: 3, turn: 1.3, kind: 'blue' },
  { perch: 4, turn: 3.05, kind: 'scarlet' },
];

/* ------------------------------------------------------------------ */
/* What they do                                                         */
/* ------------------------------------------------------------------ */
/** How one holds itself: how far each of its joints (cuy-animals) is off its rest: nodded down, turned to its left, tilted (radians), and lifted. */
type Hold = { readonly [joint: string]: readonly [nod: number, turn?: number, tilt?: number, lift?: number] };
/** A number between two, another each time. */
type Draw = (from: number, to: number) => number;
/** A small thing to do, in `long` seconds: over to holding itself as `to` says (it held itself as `was`), and what it does besides (`by`: `s` seconds into it, as much as `much` says, from nothing up to 1 and back to nothing). */
type Doing = { long: readonly [number, number]; to: (draw: Draw, was: Hold) => Hold; by?: (s: number, much: number) => Hold };
/** To the other side: from `least` to `most` off the middle, on the side it is not turned to. */
const other = (draw: Draw, was: number | undefined, least: number, most: number) => (abs(was ?? 0) > 0.05 ? -Math.sign(was!) : draw(-1, 1) < 0 ? -1 : 1) * draw(least, most);
const wave = (s: number, beats: number) => 0.5 - 0.5 * cos(TAU * beats * s);
/** Shaking its coat into place. */
const shakes = (s: number, much: number): Hold => ({ body: [0, 0, 0.11 * much * sin(TAU * 5.4 * s)], head: [0, 0, -0.2 * much * sin(TAU * 5.4 * s - 0.9)] });
/** An ear flicked, and its tail. */
const flicks = (side: 'left' | 'right') => (s: number, much: number): Hold => ({ [side]: [-0.7 * much * wave(s, 2.6), 0, (side === 'left' ? -0.5 : 0.5) * much * wave(s, 2.6)], tail: [0, 0, 0.5 * much * sin(TAU * 1.9 * s)] });
/** What each kind does, one or another of them at its turn. */
const DOINGS = {
  // On its four feet: it looks about, puts its nose up into the wind, shakes itself.
  stand: [
    { long: [1.1, 1.6], to: (d, was) => ({ head: [d(-0.2, 0.1), other(d, was.head?.[1], 0.35, 0.65)] }) },
    { long: [1.4, 1.9], to: (d, was) => ({ head: [d(-0.5, -0.36), other(d, was.head?.[1], 0.12, 0.35)] }), by: (s, much) => ({ head: [0.09 * much * wave(s, 2.8)] }) },
    { long: [1.2, 1.5], to: (d, was) => ({ head: [d(-0.05, 0.1), other(d, was.head?.[1], 0.3, 0.6)] }), by: shakes },
  ],
  // At its greens: on to another leaf, or up from them to see what goes on.
  nibble: [
    { long: [1.6, 2.0], to: (d, was) => ({ head: [d(-0.04, 0.05), other(d, was.head?.[1], 0.25, 0.5)] }), by: (s, much) => ({ head: [-0.1 * much * wave(s, 2.5)] }) },
    { long: [1.2, 1.7], to: (d, was) => ({ head: [d(-0.72, -0.52), other(d, was.head?.[1], 0.2, 0.55)] }) },
  ],
  // Up on its haunches: it looks out, body and all; washes its face; leans out to see better.
  upright: [
    { long: [1.1, 1.6], to: (d, was) => { const to = other(d, was.head?.[1], 0.28, 0.5); return { body: [0, 0.6 * to], head: [d(-0.2, 0.08), to] }; } },
    { long: [1.8, 2.0], to: (d, was) => ({ head: [d(0, 0.1), other(d, was.head?.[1], 0.1, 0.3)] }), by: (s, much) => ({ paws: [-much * (0.75 + 0.35 * sin(TAU * 2.6 * s))], head: [0.24 * much + 0.05 * much * sin(TAU * 2.6 * s)] }) },
    { long: [1.2, 1.6], to: (d, was) => { const to = other(d, was.head?.[1], 0.1, 0.3); return { body: [d(0.09, 0.15), 0.8 * to], head: [d(-0.36, -0.22), to] }; } },
  ],
  // Asleep: it lifts its head and lays it down another way.
  sleep: [{ long: [1.7, 2.0], to: (d, was) => ({ head: [d(-0.06, 0.04), other(d, was.head?.[1], 0.2, 0.36)] }), by: (_s, much) => ({ head: [-0.46 * much] }) }],
  // An alpaca looks about with its whole neck, bends down to look at the town, and flicks an ear.
  alpaca: [
    { long: [1.6, 2.0], to: (d, was) => { const to = other(d, was.head?.[1], 0.3, 0.55); return { neck: [0, 0.35 * to], nape: [d(-0.05, 0.06), 0.35 * to], head: [d(-0.1, 0.14), to] }; } },
    { long: [1.8, 2.0], to: (d, was) => { const to = other(d, was.head?.[1], 0.1, 0.4); return { neck: [d(0.26, 0.38), 0.3 * to], nape: [d(0.18, 0.3), 0.3 * to], head: [d(0.0, 0.16), to] }; } },
    { long: [1.1, 1.5], to: (d, was) => ({ neck: [was.neck?.[0] ?? 0, was.neck?.[1]], nape: [was.nape?.[0] ?? 0, was.nape?.[1]], head: [d(-0.16, 0.06), other(d, was.head?.[1], 0.2, 0.4)] }), by: flicks('left') },
  ],
  // At the grass: on to the next tuft, or up with its head, chewing, to look round.
  grazing: [
    { long: [1.6, 2.0], to: (d, was) => { const to = other(d, was.neck?.[1], 0.08, 0.17); return { neck: [d(-0.015, 0), to], nape: [0, to], head: [d(-0.04, 0.02), to] }; }, by: (s, much) => ({ nape: [-0.07 * much * wave(s, 1.8)], head: [-0.08 * much * wave(s, 1.8)] }) },
    { long: [1.9, 2.0], to: (d, was) => { const to = other(d, was.neck?.[1], 0.1, 0.25); return { neck: [d(-0.72, -0.6), to], nape: [d(-0.55, -0.45), to], head: [d(0.02, 0.12), 1.4 * to] }; }, by: flicks('right') },
  ],
  // A penguin looks about, shuffles round from foot to foot, beats its flippers, preens its breast.
  penguin: [
    { long: [1.0, 1.4], to: (d, was) => ({ whole: [0, was.whole?.[1]], head: [d(-0.16, 0.1), other(d, was.head?.[1], 0.4, 0.8)] }) },
    { long: [1.5, 1.9], to: (d, was) => { const to = other(d, was.whole?.[1], 0.2, 0.5); return { whole: [0, to], head: [0, 0.4 * to] }; }, by: (s, much) => ({ whole: [0.03 * much, 0, 0.08 * much * sin(TAU * 2.1 * s), 0.007 * much * abs(sin(TAU * 2.1 * s))] }) },
    { long: [1.4, 1.8], to: (d, was) => ({ whole: [0, was.whole?.[1]], head: [d(-0.3, -0.12), other(d, was.head?.[1], 0.1, 0.4)] }), by: (s, much) => ({ left: [0, 0, 1.05 * much * (0.45 + 0.55 * wave(s, 2.4))], right: [0, 0, -1.05 * much * (0.45 + 0.55 * wave(s, 2.4))], whole: [-0.04 * much, 0, 0, 0.01 * much] }) },
    { long: [1.8, 2.0], to: (d, was) => ({ whole: [0, was.whole?.[1]], head: [d(-0.05, 0.08), other(d, was.head?.[1], 0.2, 0.5)] }), by: (s, much) => ({ head: [much * (0.62 + 0.14 * sin(TAU * 3.2 * s)), 0.5 * much] }) },
  ],
  // The one that stands with its flippers spread to dry folds them, and spreads them again.
  drying: [
    { long: [1.4, 1.8], to: (d, was) => ({ left: [0, 0, was.left?.[2] ? 0 : -0.95], right: [0, 0, was.right?.[2] ? 0 : 0.95], whole: [0, was.whole?.[1]], head: [d(-0.25, 0), other(d, was.head?.[1], 0.1, 0.4)] }), by: (s, much) => ({ left: [0, 0, -0.3 * much * sin(TAU * 2.4 * s)], right: [0, 0, 0.3 * much * sin(TAU * 2.4 * s)] }) },
    { long: [1.0, 1.4], to: (d, was) => ({ ...was, head: [d(-0.16, 0.1), other(d, was.head?.[1], 0.4, 0.8)] }) },
  ],
  // A macaw puts its head on one side, bobs, and leans to look down.
  macaw: [
    { long: [1.0, 1.4], to: (d, was) => ({ whole: [0, was.whole?.[1]], head: [d(-0.1, 0.16), other(d, was.head?.[1], 0.35, 0.8), d(-0.35, 0.35)] }) },
    { long: [1.7, 2.0], to: (d, was) => ({ whole: [0, other(d, was.whole?.[1], 0.1, 0.28)], head: [0, d(-0.3, 0.3)] }), by: (s, much) => ({ whole: [0.17 * much * wave(s, 1.6)], tail: [0.16 * much * wave(s, 1.6)] }) },
    { long: [1.3, 1.7], to: (d, was) => ({ whole: [d(0.14, 0.24), was.whole?.[1]], tail: [d(0.05, 0.2)], head: [d(0.15, 0.35), other(d, was.head?.[1], 0.1, 0.4)] }) },
  ],
} satisfies Record<string, readonly Doing[]>;
type Kind = keyof typeof DOINGS;
/** The companies: how long, in each, none does anything between one's turn and the next's (seconds); and the numbers its order is drawn by, picked so that its turns are uneven and yet nobody in it is still for long (each penguin and alpaca moves within any half minute). */
const COMPANIES = {
  macaws: { pause: [1.8, 5], seed: 814 },
  penguins: { pause: [0.8, 2.3], seed: 2761 },
  alpacas: { pause: [1.3, 3.1], seed: 2764 },
  town: { pause: [1.0, 3.6], seed: 2705 },
  meadow: { pause: [2.4, 6], seed: 1091 },
} as const;
type Company = keyof typeof COMPANIES;

/** One's turn: when it begins (from the start of the day) and how long it takes, what it does, and how it held itself before and holds itself after. */
type Turn = { t0: number; long: number; doing: Doing; from: Hold; to: Hold };
/** The turns of a company the day round, each one's own: the one that has waited longest is next, or almost; the last each has takes it back to its rest. */
function turnsOf(kinds: readonly Kind[], pause: readonly [number, number], period: number, seed: number): Turn[][] {
  const all: Turn[][] = kinds.map(() => []),
    since = kinds.map((_, k) => -24 * hash(seed + k * 3.1)),
    before = kinds.map(() => -1);
  let n = seed * 41,
    last = -1;
  const draw: Draw = (from, to) => mix(from, to, hash((n += 1.37)));
  let t = 0.5 + draw(...pause) / 2;
  for (;;) {
    const k = kinds.map((_, i) => [i === last ? -1 : (t - since[i]) * draw(0.45, 1.55), i]).reduce((a, b) => (b[0] > a[0] ? b : a))[1],
      doings: readonly Doing[] = DOINGS[kinds[k]],
      which = (before[k] + 1 + Math.floor(draw(0, Math.max(1, doings.length - 1)))) % doings.length,
      long = draw(...doings[which].long);
    if (t + long > period - 0.8) break;
    all[k].push({ t0: t, long, doing: doings[which], from: {}, to: {} });
    [since[k], before[k], last] = [t, which, k];
    t += long + draw(...pause);
  }
  // (Their pauses drawn out a little, so that the last is not much longer than the others.)
  const end = Math.max(...all.flat().map((q) => q.t0 + q.long)),
    out = (period - 0.8) / end;
  for (const q of all.flat()) q.t0 = Math.min(q.t0 * out, period - 0.8 - q.long);
  all.forEach((turns, k) =>
    turns.forEach((turn, i) => {
      turn.from = turns[i - 1]?.to ?? {};
      turn.to = i < turns.length - 1 ? turn.doing.to(draw, turn.from) : {};
      // (It may be all but at rest already: so its last is a thing with something to see besides the way back.)
      if (i === turns.length - 1) turn.doing = (DOINGS[kinds[k]] as readonly Doing[]).find((d) => d.by)!;
    }),
  );
  return all;
}

/* ------------------------------------------------------------------ */
/* In their one mesh                                                    */
/* ------------------------------------------------------------------ */
/** One of them in the mesh of them all: what it is and where it stands (its own frame's place, turn and size on the island), its vertices (from the `from`th on) and its triangles' corners in the index, where each vertex is at rest and what it faces, its joints there, and its turns. */
export type Member = Pick<Stayer, 'name' | 'scale'> & {
  kind: Kind;
  at: T.Vector3;
  turn: number;
  from: number;
  corners: readonly [from: number, to: number];
  rest: Float32Array;
  lit: Float32Array;
  joints: { key: string; at: T.Vector3; goes: Float32Array }[];
  turns: Turn[];
};
const spin = new T.Matrix4(),
  own = new T.Matrix4(),
  euler = new T.Euler();
/** Moves one's corners from their rest into `p` and what they face into `n`: about each joint in turn, the outermost first, each corner as far as it goes with it. */
function bend({ rest, lit, joints, turn }: Member, hold: readonly (readonly number[])[], p: Float32Array, n: Float32Array) {
  p.set(rest);
  n.set(lit);
  joints.forEach(({ at, goes }, j) => {
    const [nod, way, tilt, lift] = hold[j];
    if (!nod && !way && !tilt && !lift) return;
    // (Its own ahead and across, turned on the island as it is.)
    const e = spin.makeRotationFromEuler(euler.set(nod, turn + way, tilt, 'YXZ')).multiply(own.makeRotationY(-turn)).elements;
    for (let v = 0, k = 0; v < goes.length; v++, k += 3) {
      const w = goes[v];
      if (!w) continue;
      const [x, y, z] = [p[k] - at.x, p[k + 1] - at.y, p[k + 2] - at.z],
        [a, b, c] = [n[k], n[k + 1], n[k + 2]];
      p[k] += w * (e[0] * x + e[4] * y + e[8] * z - x);
      p[k + 1] += w * (e[1] * x + e[5] * y + e[9] * z - y + lift);
      p[k + 2] += w * (e[2] * x + e[6] * y + e[10] * z - z);
      n[k] += w * (e[0] * a + e[4] * b + e[8] * c - a);
      n[k + 1] += w * (e[1] * a + e[5] * b + e[9] * c - b);
      n[k + 2] += w * (e[2] * a + e[6] * b + e[10] * c - c);
    }
  });
}
/** How one holds itself at `t` seconds of the day, joint by joint; and, once its turn is over, that turn (it stays so until the next). */
export function holdAt({ joints, turns }: Pick<Member, 'joints' | 'turns'>, t: number) {
  const turn = turns.findLast((q) => q.t0 <= t);
  if (!turn) return { hold: joints.map(() => [0, 0, 0, 0]), done: null };
  const s = t - turn.t0,
    u = Math.min(1, s / turn.long),
    e = smooth(u, 0, 0.8),
    by = u < 1 ? turn.doing.by?.(s, smooth(u, 0, 0.22) * (1 - smooth(u, 0.7, 1))) : undefined;
  return { hold: joints.map(({ key }) => [0, 1, 2, 3].map((i) => mix(turn.from[key]?.[i] ?? 0, turn.to[key]?.[i] ?? 0, e) + (by?.[key]?.[i] ?? 0))), done: u < 1 ? undefined : turn };
}

/** All that stay on the island, in `parent` (its group: its origin its middle, unturned): one mesh, and one entry in the town's animated list. `perch` gives the pergola's perches, `floorAt` the floor the cuys go on, `period` the length of the keeper's day. */
export function* companySteps(ctx: TownContext, parent: T.Object3D, perch: readonly ((t: number) => { x: number; y: number; z: number })[], floorAt: (x: number, z: number) => number, period: number): Steps<Member[]> {
  const zoo = createCuyAnimals(ctx),
    K = C.KEEPER.feed,
    members: (Member & { geometry: T.BufferGeometry })[] = [],
    kinds: Record<Company, Kind[]> = { macaws: [], penguins: [], alpacas: [], town: [], meadow: [] };
  let [vertices, corners] = [0, 0];
  /** One of them, where it stands, its corners and its joints as they are on the island. */
  const add = (company: Company, kind: Kind, { name, scale, geometry, joints }: Stayer, x: number, y: number, z: number, turn: number) => {
    const at = new T.Vector3(x, y, z),
      on = new T.Matrix4().makeRotationY(turn).scale(new T.Vector3(scale, scale, scale)).setPosition(at),
      count = geometry.index!.count;
    geometry.applyMatrix4(on);
    const [rest, lit] = ['position', 'normal'].map((key) => geometry.getAttribute(key).array as Float32Array);
    kinds[company].push(kind);
    members.push({ name, scale, kind, at, turn, geometry, from: vertices, corners: [corners, corners + count], rest, lit, joints: Object.entries(joints).map(([key, j]) => ({ key, at: new T.Vector3(...j.at).applyMatrix4(on), goes: j.goes })), turns: [] });
    vertices += rest.length / 3;
    corners += count;
  };
  /** The ground by one at (x, z) that faces `turn`: `ahead` of it and to its left. */
  const ground = (x: number, z: number, turn: number) => (ahead: number, left: number) => groundAt(x + ahead * sin(turn) + left * cos(turn), z + ahead * cos(turn) - left * sin(turn));
  // The small ones first: the first of anything takes longest.
  for (const [i, m] of MACAWS.entries()) {
    const at = perch[m.perch](0);
    add('macaws', 'macaw', zoo.macaw({ kind: m.kind, seed: 91 + i, scale: 1.25 }), at.x, at.y, at.z, m.turn);
    yield;
  }
  for (const [i, p] of PENGUINS.entries()) {
    const [x, z] = C.poolPoint(p.at[0], p.at[1]),
      turn = p.at[2],
      under = ground(x, z, turn),
      // (Its feet are a little ahead of it.)
      slope: Slope = p.y ? [0, 0] : [(under(0.1, 0) - under(-0.02, 0)) / 0.12, (under(0.04, 0.06) - under(0.04, -0.06)) / 0.12];
    add('penguins', p.pose === 'flap' ? 'drying' : 'penguin', zoo.penguin({ pose: p.pose, seed: 81 + i, scale: 1.12, slope }), x, p.y ?? under(0.04, 0), z, turn);
    yield;
  }
  for (const [i, a] of ALPACAS.entries()) {
    const [x, z] = C.polar(a.at[0], a.at[1]),
      turn = a.at[2],
      S = ALPACA_SIZE,
      under = ground(x, z, turn),
      // On the ground under its four feet, its back along it.
      [fl, fr, hl, hr] = [under(0.14 * S, 0.096 * S), under(0.14 * S, -0.096 * S), under(-0.25 * S, 0.102 * S), under(-0.25 * S, -0.102 * S)],
      slope: Slope = [(fl + fr - hl - hr) / (0.78 * S), (fl + hl - fr - hr) / (0.396 * S)];
    yield;
    add('alpacas', a.grazing ? 'grazing' : 'alpaca', zoo.alpaca({ tone: a.tone, grazing: a.grazing, seed: 71 + i, scale: S, slope }), x, (fl + fr + hl + hr) / 4 + 0.055 * slope[0] * S + 0.003, z, turn);
    yield;
  }
  for (const c of STAYING) {
    const [x, z] = 'town' in c ? C.polar(c.town[0], c.town[1]) : [K.at[0] + c.near[0] * sin(K.ry) + c.near[1] * cos(K.ry), K.at[1] + c.near[0] * cos(K.ry) - c.near[1] * sin(K.ry)];
    add('town' in c ? 'town' : 'meadow', c.pose, zoo.cuy({ coat: c.coat, pose: c.pose, poncho: c.poncho, seed: c.seed, scale: c.scale }), x, floorAt(x, z), z, 'town' in c ? C.inward(c.town[0]) + c.town[2] : K.ry + c.near[2]);
    yield;
  }
  // Their turns, company by company (they are in the list in the companies' order).
  const turns = (Object.keys(COMPANIES) as Company[]).flatMap((c) => turnsOf(kinds[c], COMPANIES[c].pause, period, COMPANIES[c].seed));
  members.forEach((m, i) => (m.turns = turns[i]));
  yield;

  // All in one: every vertex once, one animal after another.
  const geometry = new T.BufferGeometry(),
    index = new Uint32Array(corners);
  for (const key of ['position', 'normal', 'color']) {
    const all = new Float32Array(vertices * 3);
    for (const m of members) all.set(m.geometry.getAttribute(key).array, m.from * 3);
    geometry.setAttribute(key, new T.BufferAttribute(all, 3));
  }
  for (const m of members) m.geometry.index!.array.forEach((v, i) => (index[m.corners[0] + i] = m.from + v));
  geometry.setIndex(new T.BufferAttribute(index, 1));
  const root = new T.Group();
  root.name = 'cuy-company';
  root.userData.keepSeparate = true;
  root.userData.members = members;
  root.add(zoo.mesh(geometry));
  parent.add(root);
  yield;
  const update = companyClock(root, members, period);
  update(0);
  ctx.animated.push({ object: root, update });
  return members;
}
/** The update that has them do what they do: of those whose turn it is, and of those alone, the corners are moved. */
function companyClock(root: T.Group, members: readonly Member[], period: number) {
  const longest = Math.max(...members.map((m) => m.rest.length)),
    [at, facing] = [new Float32Array(longest), new Float32Array(longest)],
    /** The turn each one is known to have come to the end of (null: it has had none yet), and those whose corners are still to be sent to the card. */
    ended: (Turn | null | undefined)[] = members.map(() => undefined),
    sent = new Set<Member>();
  let mesh: T.BufferAttribute | null = null,
    moves = false;
  return figureClock<number>({
    day: (t) => t,
    still: (t) => t,
    blend: (t) => t,
    settle: (_live, cut) => (cut ? C.ZOO_HOLD.reduced : C.ZOO_HOLD.settle),
    pose: (time) => {
      const { position: p, normal: n } = (root.children[0] as T.Mesh).geometry.attributes as Record<string, T.BufferAttribute>;
      if (p !== mesh) {
        // (The mesh drawn now: the town's batching makes a new one. If they are not in it as they were built, they stay as they are.)
        mesh = p;
        moves = p.array instanceof Float32Array && members.every(({ from, rest }) => p.count * 3 >= from * 3 + rest.length && [0, 1, 2].every((i) => abs(p.array[from * 3 + i] - rest[i]) < 1e-3));
        ended.fill(undefined);
        sent.clear();
        if (moves) for (const a of [p, n]) a.setUsage(T.DynamicDrawUsage);
      }
      if (!moves) return;
      const t = ((time % period) + period) % period,
        unit = n.normalized ? 32767 : 1;
      let moved = false;
      if (!p.updateRanges.length) sent.clear();
      members.forEach((m, k) => {
        const { hold, done } = holdAt(m, t);
        if (done !== undefined && ended[k] === done) return;
        ended[k] = done;
        bend(m, hold, at, facing);
        const count = m.rest.length / 3;
        for (let v = 0; v < count; v++) {
          p.setXYZ(m.from + v, at[v * 3], at[v * 3 + 1], at[v * 3 + 2]);
          for (let i = 0; i < 3; i++) n.array[(m.from + v) * n.itemSize + i] = facing[v * 3 + i] * unit;
        }
        moved = true;
        // (Out of sight nothing is sent to the card, and its list of what to send would grow.)
        if (sent.has(m)) return;
        sent.add(m);
        for (const a of [p, n]) a.addUpdateRange(m.from * a.itemSize, count * a.itemSize);
      });
      if (moved) p.needsUpdate = n.needsUpdate = true;
    },
  });
}
