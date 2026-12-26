import * as T from 'three';
import { groundAt } from './cuy-land';
import * as C from './cuy-plan';
import {
  BASS,
  CAMERA,
  createMatiasSteps,
  MATIAS_HOLDS,
  MATIAS_PLAYS,
  MATIAS_PLUCK,
  MATIAS_SCALE,
  movePieces,
  palmOf,
  PIECES,
  STRAP_ROWS,
  type Hold,
  type MatiasFigure,
  type Steps,
} from './cuy-figure-look';
import { armState, atEase, easeArm, figureClock, HIP, mix, mixV, reach, SHOE, SHOULDER, smooth, THIGH_R, type FigureJoints, type Material, type V3 } from './figure-rig';
import { angleDiff, blendDay, planDay, polylineLength, smoothstep, walkProgress, type DayGait, type XZ } from './town-plan';
import type { TownContext } from './town-shared';

/*
 * Matias Quintana's day on the zoo island: his motion (his look is cuy-figure-look.ts's). He is the shared
 * rig (figure-rig.ts: Alison's and Filip's joints, pivots and hierarchy) in a root scaled MATIAS_SCALE, and
 * his day is built as theirs are: acts laid down one after another (town-plan's planDay), a pure function of
 * town time, kept by the rig's clock, which settles him into a still pose while the town is held (Pause;
 * reduced motion).
 *
 * The keeper's round, his three activities and the walks between them:
 * - FEED: down on one knee on the cuys' day meadow, holding greens out to them;
 * - round the loop by the west (the plaza, the house and the penguins' lookout, the west bridge) to the crest
 *   walk behind the cuys' town, where he FILMS it: walking slowly along the crest with his 360 camera up on
 *   its stick, and standing where a gap between the roofs opens on their square;
 * - on to his bench, where his bass lies; he takes it, sits down and PLAYS to them;
 * - and home by the east (the east bridge, the forest's boards, the aviary) to the meadow.
 *
 * Everything is in the island's own frame (its origin the island's middle, +x east, +z south, y up), read
 * from the plan (cuy-plan.ts: KEEPER, LOOP, PLAZA, SIERRA, TOWN) and never pinned by hand. His props have a
 * place of their own whenever he does not hold them: the bass lies on the bench, the camera goes in his
 * waistcoat (its stick slid in), the greens come from its back pocket.
 */
const S = MATIAS_SCALE;
const { PI, sin, cos, hypot, abs, max, min, atan2, floor: whole } = Math;

/* ------------------------------------------------------------------ */
/* What he walks on                                                     */
/* ------------------------------------------------------------------ */
/**
 * What is laid on the land where he goes, over groundAt (cuy-land's walks, cuy-zoo's boards and bridges):
 * the plaza's, the forecourt's and the arrival's paving, the Costa's shell, the Sierra's setts, the
 * Selva's boards, the day meadow's turf; and the loop's two bridges (each from one bearing to another, on
 * the walk's own radius `r`: its deck runs from `foot` over the ground at one end to the other, arched by
 * `arch`). He steps up onto a layer and down off it over one of his steps: its edge eases away over `ease`
 * beside it. If any of these moves where it is built, it moves here: check-matias.mjs holds this floor to
 * the one drawn.
 */
export const MATIAS_FLOOR = { paving: 0.028, shell: 0.014, setts: 0.018, boards: 0.085, turf: 0.002, ease: 0.26, bridges: [[-0.845, -0.565], [0.965, 1.225]] as [number, number][], r: 8.3, half: 0.56, foot: 0.04, arch: 0.2 };
/** The floor drawn at a point of the island where he goes: what his soles stand on. */
export function matiasFloor(x: number, z: number) {
  const F = MATIAS_FLOOR,
    ground = groundAt(x, z),
    { phi, r } = C.toPolar(x, z),
    // A layer's lift at `d` outside its edge.
    laid = (lift: number, d: number) => (d <= 0 ? lift : d >= F.ease ? 0 : lift * (1 - smoothstep(d / F.ease))),
    paved = min(C.plaza(x, z), C.forecourt(x, z), C.arrival(x, z));
  let y = ground + max(laid(F.paving, paved), C.inSierra(x, z) ? laid(F.setts, C.sierraWalk(x, z)) : 0);
  if (!C.inSierra(x, z))
    y = max(y, ground + max(laid(F.shell, C.costaWalk(x, z)), laid(F.turf, hypot(x - C.MEADOW.x, z - C.MEADOW.z) - C.MEADOW.r), laid(F.boards, max(C.selvaWalk(x, z), -0.02 - C.plaza(x, z), 0.12 - C.channels(x, z)))));
  if (abs(r - F.r) < F.half)
    for (const [a, b] of F.bridges) {
      const off = max(a - phi, phi - b) * r;
      if (off >= F.ease) continue;
      const end = (p: number) => groundAt(...C.polar(p, F.r)) + F.foot,
        t = min(1, max(0, (phi - a) / (b - a))),
        deck = mix(end(a), end(b), t) + F.arch * sin(PI * t);
      y += max(0, deck - y) * (off > 0 ? 1 - smoothstep(off / F.ease) : 1);
    }
  return y;
}

/* ------------------------------------------------------------------ */
/* Where his day happens                                                */
/* ------------------------------------------------------------------ */
/**
 * His seat, the crest walk's bench (cuy-zoo's, at KEEPER.bass): its top `height` over the ground it stands
 * on, from `back` behind his seated root to `front` ahead of it. It must be at least `long` long about him
 * (his bass lies along it), with nothing on it or before it.
 */
export const MATIAS_SEAT = { height: 0.46, back: -0.205, front: 0.135, long: 1.1 };
/**
 * What stands on or by the loop's own line, over what the plan holds of it: the house's veranda (how far its
 * posts' feet come out from its east wall) and its doorstep (out from its south wall); the bench before the
 * aviary (its middle, its length along z and its depth); how far a lamp's hood comes out from its post at the
 * corners (cuy-plan's LAMPS: it is at his head's height); and the posts at the bridges' ends, `rail` either side of the walk's
 * middle, so that he goes on to a bridge and off it between them. He goes round them all, `clear` off, and
 * nearer the doorstep, which is low (`step`: the walk is narrow there).
 */
export const MATIAS_ROUND = { veranda: 0.76, doorstep: 0.47, bench: { at: [6.95, 1.95] as XZ, long: 1.2, deep: 0.36 }, lamp: 0.265, rail: 0.52, post: 0.1, clear: 0.36, step: 0.28 };
/**
 * How he goes round, each measure off the plan's own lines:
 * - `film`: his lane along the crest as he films, off the crest's inner wall (SIERRA.r2), and `bench` past the
 *   bench, between it and that wall; `join` the bearings over which he moves from the walk's middle to the one
 *   and from it to the other;
 * - `from`: the bearing where he starts to film (his side of the west bridge, up on the crest walk);
 * - `smooth`: how far either side of a point his way is eased (so he turns as a walk does).
 */
export const MATIAS_WAY = { film: 0.4, bench: 0.3, join: 0.12, from: -0.44, smooth: 0.36 };
/** A way he walks: its points evenly spaced, and the heading at each (running on, never wrapped). */
export type Way = { points: XZ[]; heading: number[]; length: number };
export type MatiasSite = {
  /** What his soles stand on. */
  floor: (x: number, z: number) => number;
  /** Where he kneels, and the way he faces. */
  feed: { x: number; z: number; heading: number };
  /** Where he stands before he kneels. */
  up: XZ;
  /** His root seated, the way he faces, and the height of the bench's top. */
  seat: { x: number; z: number; heading: number; top: number };
  /** Where he stands before the bench. */
  before: XZ;
  /** His ways: from the meadow round to where he films, along the crest to where he stops over the square, on to the bench, and home. */
  ways: { out: XZ[]; film: XZ[]; on: XZ[]; home: XZ[] };
  /** The way he faces as he stands and films. */
  over: number;
};
const at = (x: number, z: number, heading: number, ahead: number, left = 0): XZ => [x + sin(heading) * ahead + cos(heading) * left, z + cos(heading) * ahead - sin(heading) * left];
/** A line's points taken again evenly, about `step` apart, its ends kept. */
function evenly(line: XZ[], step: number): XZ[] {
  const L = polylineLength(line),
    n = max(2, Math.ceil(L / step)),
    out: XZ[] = [line[0]];
  for (let i = 1, k = 0, from = 0; i < n; i++) {
    const d = (i / n) * L;
    let long = hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
    while (from + long < d && k + 2 < line.length) {
      from += long;
      k++;
      long = hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
    }
    const t = min(1, (d - from) / (long || 1));
    out.push([mix(line[k][0], line[k + 1][0], t), mix(line[k][1], line[k + 1][1], t)]);
  }
  out.push(line[line.length - 1]);
  return out;
}
/**
 * A way through `points`, eased: walked at an even pace each point is the middle of the way from `w` behind
 * it to `w` ahead (less near its ends, which stay where they are), so every corner becomes a curve.
 */
function eased(points: XZ[], w: number): XZ[] {
  const raw = evenly(points, 0.05),
    wide = Math.round((w * (raw.length - 1)) / polylineLength(points)),
    pass = (from: XZ[]) => {
      // (Running sums, so the easing costs the same however wide it is.)
      const sum: XZ[] = [[0, 0]];
      for (const [i, p] of from.entries()) sum.push([sum[i][0] + p[0], sum[i][1] + p[1]]);
      return from.map((_, i): XZ => {
        const k = min(wide, i, from.length - 1 - i),
          [a, b] = [sum[i + k + 1], sum[i - k]];
        return [(a[0] - b[0]) / (2 * k + 1), (a[1] - b[1]) / (2 * k + 1)];
      });
    };
  return pass(pass(raw));
}
/** A line as he walks it (Way): evenly spaced, with the heading at each point. */
export function wayOf(line: XZ[]): Way {
  const points = evenly(line, 0.05),
    n = points.length - 1,
    heading: number[] = [];
  for (let i = 0; i <= n; i++) {
    const [a, b] = [points[max(0, i - 1)], points[min(n, i + 1)]],
      h = atan2(b[0] - a[0], b[1] - a[1]);
    heading.push(i ? heading[i - 1] + angleDiff(h, heading[i - 1]) : h);
  }
  return { points, heading, length: polylineLength(line) };
}
/** Where a way is `d` along it, and which way it goes. */
function along(w: Way, d: number) {
  const n = w.points.length - 1,
    f = min(1, max(0, d / w.length)) * n,
    i = min(n - 1, whole(f)),
    t = f - i,
    [a, b] = [w.points[i], w.points[i + 1]];
  return { x: mix(a[0], b[0], t), z: mix(a[1], b[1], t), heading: mix(w.heading[i], w.heading[i + 1], t) };
}
/** His day's places on the island, worked out from the plan, in steps. */
function* siteSteps(): Steps<MatiasSite> {
  const K = C.KEEPER,
    W = MATIAS_WAY,
    P = C.PLAZA,
    R = MATIAS_ROUND,
    H = C.HOUSE,
    feed = { x: K.feed.at[0], z: K.feed.at[1], heading: K.feed.ry },
    [bx, bz] = K.bass.at,
    bench = C.toPolar(bx, bz),
    inner = C.SIERRA.r2,
    seat = { x: bx, z: bz, heading: K.bass.ry, top: groundAt(...at(bx, bz, K.bass.ry, (MATIAS_SEAT.back + MATIAS_SEAT.front) / 2)) + MATIAS_SEAT.height },
    // Before the bench, square to it, in his lane there; he comes to it and leaves it going east.
    before = at(bx, bz, K.bass.ry, bench.r - (inner + W.bench)),
    east = K.bass.ry + PI / 2,
    // The gap between two of the upper row's houses that opens on the square, on his way to the bench.
    upper = C.TOWN.houses.filter((h) => h.r > C.SIERRA.r1).map((h) => h.phi).sort((a, b) => a - b),
    gap = upper.slice(1).map((phi, i) => ({ phi: (phi + upper[i]) / 2, wide: phi - upper[i] })).filter((g) => g.phi < bench.phi - 0.15).reduce((a, b) => (b.wide > a.wide ? b : a)).phi,
    middle = C.toPolar(...C.LOOP.sierra[0]).r,
    /** His lane along the Sierra: how far out from the plaza he is at a bearing. */
    lane = (phi: number) => {
      const near = 1 - smooth(phi, bench.phi + 0.12, bench.phi + 0.12 + W.join),
        film = smooth(phi, W.from - W.join, W.from) * (1 - smooth(phi, bench.phi + 0.12, bench.phi + 0.3));
      return mix(mix(middle, inner + W.film, film), inner + W.bench, smooth(phi, gap, gap + W.join) * near);
    },
    crest = (from: number, to: number): XZ[] => {
      const n = max(1, Math.ceil((to - from) / 0.012));
      return Array.from({ length: n + 1 }, (_, i) => C.polar(mix(from, to, i / n), lane(mix(from, to, i / n))));
    },
    // The way the crest goes where he starts to film, and where he stops: a short straight either side, so he sets off again as he came.
    going = (phi: number) => {
      const [a, b] = [C.polar(phi - 0.004, lane(phi - 0.004)), C.polar(phi + 0.004, lane(phi + 0.004))];
      return atan2(b[0] - a[0], b[1] - a[1]);
    },
    first = C.polar(W.from, lane(W.from)),
    last = C.polar(gap, lane(gap)),
    // The house with its veranda and with its doorstep, the bench before the aviary with what lies past it (so
    // that he goes round its near end), the lamps and the bridges' end posts: each a field and how far off it he
    // keeps, and points kept that far off them all.
    solids: [C.Field, number][] = [
      [C.box(H.x + R.veranda / 2, H.z, H.w + R.veranda, H.d), R.clear],
      [C.box(H.x, H.z + R.doorstep / 2, H.w, H.d + R.doorstep), R.step],
      [C.box(R.bench.at[0] + 0.6, R.bench.at[1] + 0.6, R.bench.deep + 1.2, R.bench.long + 1.2), R.clear],
      ...C.LAMPS.map(([x, z]): [C.Field, number] => [C.disc(x, z, R.lamp), R.clear]),
      ...MATIAS_FLOOR.bridges.flat().flatMap((phi) => [-1, 1].map((side): [C.Field, number] => [C.disc(...C.polar(phi, MATIAS_FLOOR.r + side * R.rail), R.post), R.clear])),
    ],
    clear = ([x, z]: XZ): XZ => {
      for (const [f, off] of solids) {
        const d = off - f(x, z),
          e = 1e-3;
        if (d <= 0) continue;
        const gx = f(x + e, z) - f(x - e, z),
          gz = f(x, z + e) - f(x, z - e),
          l = hypot(gx, gz) || 1;
        [x, z] = [x + (gx / l) * d, z + (gz / l) * d];
      }
      return [x, z];
    },
    round = (line: XZ[]) => {
      let points = line;
      for (let i = 0; i < 4; i++) points = evenly(points, 0.1).map((p, k, all) => (k && k < all.length - 1 ? clear(p) : p));
      return eased(points, W.smooth);
    },
    // On the line from the plaza's middle to where he stands before he kneels: the meadow's open side.
    up = at(feed.x, feed.z, feed.heading, -KNEEL.ahead * S),
    d = hypot(up[0] - P.x, up[1] - P.z),
    rim = (r: number): XZ => [P.x + ((up[0] - P.x) * r) / d, P.z + ((up[1] - P.z) * r) / d],
    costa = C.LOOP.costa.filter((p) => C.plaza(...p) > 0.1),
    west = C.LOOP.sierra.filter((p) => C.toPolar(...p).phi < W.from - W.join - 0.02).slice(1),
    far = C.LOOP.sierra.filter((p) => C.toPolar(...p).phi > bench.phi + 0.45);
  yield;
  const out = [...round([up, rim(P.r), [P.x, P.z], ...costa, ...west, ...crest(W.from - W.join, W.from - 0.012), at(...first, going(W.from), -0.06)]), first];
  yield;
  const home = [before, ...round([at(...before, east, 0.06), ...crest(bench.phi + 0.05, bench.phi + 0.44), ...far, ...C.LOOP.selva.slice(1), rim(P.r - 0.35), rim(P.r + 0.35), up])];
  yield;
  return {
    floor: matiasFloor,
    feed,
    up,
    seat,
    before,
    over: C.inward(gap) + 0.42,
    ways: {
      out,
      film: [first, ...eased([at(...first, going(W.from), 0.06), ...crest(W.from + 0.012, gap - 0.012), at(...last, going(gap), -0.06)], W.smooth / 2), last],
      on: [last, ...eased([at(...last, going(gap), 0.06), ...crest(gap + 0.012, bench.phi - 0.05), at(...before, east, -0.06)], W.smooth / 2), before],
      home,
    },
  };
}
/** A generator's work, all at once. */
function done<R>(steps: Steps<R>): R {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/* ------------------------------------------------------------------ */
/* Poses: his body, his legs                                            */
/* ------------------------------------------------------------------ */
const Y = new T.Vector3(0, 1, 0),
  euler = new T.Euler(),
  a0 = new T.Vector3(),
  a1 = new T.Vector3();
const v3 = (p: readonly number[]) => new T.Vector3(p[0], p[1], p[2]);
/** His trunk about the hip line: leaning forward by `pitch`, turned by `yaw` (his left) and tipped by `roll` (to his right), his shoulders carried with it and drawn in, up and forward by `out`. */
function trunk(j: FigureJoints, pitch: number, yaw = 0, roll = 0, out: V3 = [0, 0, 0]) {
  j.body.quaternion.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
  j.body.position.set(0, HIP, 0).sub(a0.set(0, HIP, 0).applyQuaternion(j.body.quaternion));
  j.arms.forEach((arm, k) => arm.position.set((k ? 1 : -1) * (SHOULDER.x - out[0]), SHOULDER.y - HIP + out[1], out[2]).applyQuaternion(j.body.quaternion).add(a0.set(0, HIP, 0)));
}
/** A leg turned `a` at the hip (back, +) and its foot's heading `yaw` off his, its knee bent `k`. */
function leg(j: FigureJoints, i: number, a: number, k: number, yaw = 0, out = 0) {
  j.legs[i].quaternion.setFromEuler(euler.set(a, yaw, out, 'YXZ'));
  j.knees[i].rotation.set(k, 0, 0);
}
/* The leg's bones: the thigh, and from the knee to the shoe's middle (down, and ahead of the shin). */
const THIGH = 0.14,
  SHIN = 0.135,
  TOE = 0.025,
  HIPS = 0.065,
  CANT = atan2(TOE, SHIN);
/** How far under a shoe's middle the floor is that it rests on: the shoe pitched `c` (toe down, +), the floor rising by `g` ahead of it and by `left` to its left. */
const under = (c: number, g = 0, left = 0) => hypot(SHOE[0] * left, SHOE[1] * (cos(c) - g * sin(c)), SHOE[2] * (sin(c) + g * cos(c)));
/** How far the shoe's middle is ahead of the hip, for a hip and a knee. */
const shoeZ = (a: number, k: number) => -THIGH * sin(a) - SHIN * sin(a + k) + TOE * cos(a + k);
/** How high a leg holds its hip over such a floor (the floor right under the hip). */
const legLong = (a: number, k: number, g = 0, left = 0) => THIGH * cos(a) + SHIN * cos(a + k) + TOE * sin(a + k) + g * shoeZ(a, k) + under(a + k, g, left);
/** The hip that puts the shoe's middle `z` ahead with the knee bent `k`. */
const hipFor = (z: number, k: number) => {
  const p = THIGH + SHIN * cos(k) + TOE * sin(k),
    q = SHIN * sin(k) - TOE * cos(k);
  return Math.asin(T.MathUtils.clamp(-z / hypot(p, q), -1, 1)) - atan2(q, p);
};
/** The hip and the knee that keep the shoe's middle `z` ahead of the hip and hold the hip `tall` over the floor, the knee bent forward: found by halving, as past CANT a leg only gets shorter as it bends. */
function legTo(z: number, tall: number, g = 0, left = 0) {
  let lo = CANT,
    hi = 2.4;
  for (let i = 0; i < 14; i++) {
    const k = (lo + hi) / 2;
    if (legLong(hipFor(z, k), k, g, left) > tall) lo = k;
    else hi = k;
  }
  const k = (lo + hi) / 2;
  return { a: hipFor(z, k), k };
}
/**
 * His walk. The residents' (figure-rig's walking) shuffles: the foot on the ground slides under it by one and
 * a half times the way he goes. His plants its feet: the leg on the ground swings back straight as he goes over
 * it, its boot rolling on its sole from heel to toe where it was put down, while the other's boot is carried
 * ahead, its knee folding (`knee`) and unfolding. `step` his step's length (the rig's units) at his full
 * stride; `hips` how high over the ground his hips turn on that leg (so the boot does not slide); `arms` how far
 * his arms swing against his legs, `lean` how far he leans into it. Read by how many steps he has walked, never
 * by the time, so his feet keep to the ground as he sets off and as he stops.
 */
export const MATIAS_WALK = { step: 0.29, knee: 1.38, arms: 0.42, lean: 0.045, hips: 0.307 };
/**
 * The steps of a walk, or of a turn on the spot: how many (`n`) and how long each is (`step`, the rig's units;
 * none, turning). He stands on print 0 (his left boot's: the even ones; his right's are the odd) and stops on
 * print n. `leans`: how far his leg leans over a print more than on the level (his way goes up or down there);
 * `over`: when his weight goes from print k to the next (in steps from the start).
 */
type Treads = { n: number; step: number; leans: (k: number) => number; over: (k: number) => number };
/** The print he stands on `x` steps in. */
function printUnder(x: number, { n, over }: Treads) {
  let k = T.MathUtils.clamp(whole(x), 0, n);
  if (k > 0 && x < over(k - 1)) k--;
  while (k < n && x >= over(k)) k++;
  return k;
}
/** The hip of the leg on print k, `x` steps in: straight, over its boot. */
const planted = (k: number, x: number, t: Treads) => ((x - k) * t.step) / MATIAS_WALK.hips + t.leans(k);
/**
 * Leg i `x` steps in: its hip and its knee, and the prints it is on or between, `u` of the way from one to the
 * other. (Before the first print and past the last, his feet stand side by side: prints -1 and n + 1.)
 */
function legAt(i: number, x: number, t: Treads): { a: number; k: number; from: number; to: number; u: number } {
  const { n, step } = t,
    W = MATIAS_WALK,
    on = printUnder(x, t);
  if (on % 2 === (i ? 0 : 1)) return { a: planted(on, x, t), k: 0, from: on, to: on, u: 0 };
  const from = on - 1,
    to = on + 1,
    x0 = on > 0 ? t.over(on - 1) : 0,
    x1 = on < n ? t.over(on) : n,
    u = T.MathUtils.clamp((x - x0) / (x1 - x0), 0, 1),
    // Its boot leaves the ground, and comes to it, as that passes under him.
    z0 = from < 0 ? TOE : shoeZ(planted(from, x0, t), 0),
    z1 = to > n ? TOE : shoeZ(planted(to, x1, t), 0),
    by = -step * (x1 - x0),
    z = (2 * u ** 3 - 3 * u * u + 1) * z0 + (u ** 3 - 2 * u * u + u) * by + (3 * u * u - 2 * u ** 3) * z1 + (u ** 3 - u * u) * by,
    k = W.knee * min(1, 0.52 + (0.48 * step) / W.step) * (from < 0 || to > n ? 0.8 : 1) * smoothstep(u / 0.33) * smoothstep((1 - u) / 0.6);
  return { a: hipFor(z, k), k, from, to, u };
}
/** The floor under a boot, about his root: its height under his root's middle and how it rises to his left and ahead of him (the island's units a unit). */
type Ground = V3;
/** A leg: its hip, its knee and its foot's heading off his. */
type Leg = V3;
/** How high leg i holds his root in the island, its boot on the floor. */
function holds(i: number, [a, k, yaw]: Leg, [h, left, ahead]: Ground) {
  const g = left * sin(yaw) + ahead * cos(yaw),
    side = left * cos(yaw) - ahead * sin(yaw);
  return h + (left * (i ? HIPS : -HIPS) + legLong(a, k, g, side) - HIP) * S;
}
/**
 * Down on his right knee and up again, `p` of the way: his right boot stays where it is and rolls up onto its
 * toe as his knee comes down, which carries him `ahead` (the rig's units) and lowers him by `-lift`; his left
 * boot steps out in front (`left` ahead of him kneeling) and stands flat. `toe` the boot's pitch and `thigh`
 * his thigh's turn once he is down.
 */
export const KNEEL = (() => {
  const toe = 2.005,
    thigh = 0.06,
    // The boot rolls over its toe without slipping: its middle goes ahead by its height over the ground at each turn.
    rolled = (c: number) => {
      let z = 0;
      for (let i = 0; i < 24; i++) z += (under((c * (i + 0.5)) / 24) * c) / 24;
      return z;
    },
    /** His right leg, the boot pitched `c` and the thigh turned `a`: how far his root has come and how high it is, and the knee's bend. */
    hip = (c: number, a: number) => ({ ahead: TOE + rolled(c) + SHIN * sin(c) - TOE * cos(c) + THIGH * sin(a), lift: under(c) + SHIN * cos(c) + TOE * sin(c) + THIGH * cos(a) - HIP, knee: c - a }),
    down = hip(toe, thigh),
    /** The same, `p` of the way down. */
    going = (p: number) => {
      const e = smooth(p, 0, 1),
        a = thigh * e + 0.2 * sin(PI * e);
      return { a, ...hip(toe * smooth(p, 0.04, 1), a) };
    };
  return { toe, thigh, going, ahead: down.ahead, lift: down.lift, left: 0.1625 };
})();
/** Kneeling, `p` of the way down: his legs. Returns how high his root is (the rig's units). */
function kneeling(j: FigureJoints, p: number) {
  const right = KNEEL.going(p),
    e = smooth(p, 0, 1),
    tall = HIP + right.lift,
    // His left boot: up, out in front and down flat (four fifths of the way in), and there it stays.
    z = mix(TOE, KNEEL.ahead + KNEEL.left, smooth(p, 0.04, 0.82)) - right.ahead,
    up = 0.045 * smooth(p, 0, 0.3) * (1 - smooth(p, 0.45, 0.82));
  leg(j, 0, right.a, right.knee, 0, -0.06 * e);
  // (From hanging straight as he stands, its knee bends into the step as the boot leaves the ground.)
  const left = legTo(z, tall - up),
    into = smooth(p, 0, 0.16);
  leg(j, 1, left.a * into, left.k * into, 0, 0.05 * e);
  return right.lift;
}
/**
 * Up onto the bench and down again (`p` from standing before it to seated): his thighs come up and his shins
 * hang; he dips, hops up over the bench's edge and back onto it, and settles. Returns his root's height over
 * where he stood, `up` its height seated.
 */
const HOP = { dip: 0.62, over: 0.022, knees: [PI / 2 - 0.02, PI / 2 - 0.34] as [number, number], back: (p: number) => smooth(p, 0.2, 0.86) };
function hopping(j: FigureJoints, p: number, up: number) {
  const fold = smooth(p, 0.2, 0.72),
    rise = smooth(p, 0.16, 0.6),
    // (The crouch bends hip and knee together, his soles flat on the ground.)
    bend = HOP.dip * sin(PI * smooth(p, 0, 0.3)) * (1 - smooth(p, 0.16, 0.34));
  for (const i of [0, 1] as const) leg(j, i, mix(-bend * 0.52, -PI / 2, fold), mix(bend, HOP.knees[i], fold), 0, (i ? 1 : -1) * 0.07 * fold);
  return mix(legLong(-bend * 0.52, bend) - HIP, up + HOP.over, rise) - HOP.over * smooth(p, 0.62, 0.95);
}

/* ------------------------------------------------------------------ */
/* Poses: his props and his hands                                       */
/* ------------------------------------------------------------------ */
/** A turn that points a prop's long axis (`axis`) along `to`, its `face` as near `look` as it can. */
function aim(axis: V3, to: V3, face: V3, look: V3) {
  const x = v3(to).normalize(),
    z = v3(look),
    u = v3(axis).normalize(),
    w = v3(face).normalize();
  z.addScaledVector(x, -z.dot(x)).normalize();
  const M = new T.Matrix4().makeBasis(x, new T.Vector3().crossVectors(z, x), z),
    N = new T.Matrix4().makeBasis(u, new T.Vector3().crossVectors(w, u), w).transpose();
  return new T.Quaternion().setFromRotationMatrix(M.multiply(N));
}
type Place = { p: T.Vector3; q: T.Quaternion };
const place = (p: readonly number[], q: T.Quaternion): Place => ({ p: v3(p), q });
/** Where a prop turned `q` is, held (`hold`) with the hand at `hand`. */
const inHand = (hand: V3, q: T.Quaternion, hold: Hold): Place => ({ p: v3(hand).sub(v3(palmOf(hold)).applyQuaternion(q)), q });
/** As far as an arm goes (the rig's units): its bones are 0.215 in all. */
const LONGEST = 0.2138;
/** The greens held out to the cuys, kneeling, and carried before him as he walks up with them; and at his back pocket, his hand behind his right hip. */
const GREENS = {
  offer: { ...place([-0.046, 0.432, 0.206], aim([0, 0, 1], [0.13, -0.5, 1], [0, 1, 0], [0, 1, 0.3])), bend: [-0.9, -0.2, -0.3] as V3 },
  carry: { ...inHand([-0.108, 0.45, 0.122], aim([0, 0, 1], [0.12, 0.62, 0.8], [0, 1, 0], [0, 0.8, -0.6]), MATIAS_HOLDS.greens), bend: [-0.9, -0.55, -0.25] as V3 },
  pocket: { ...inHand([-0.158, 0.424, -0.092], aim([0, 0, 1], [0.1, 0.9, -0.5], [0, 1, 0], [0.2, 0.5, 0.85]), MATIAS_HOLDS.greens), bend: [-0.75, 0.1, -0.7] as V3 },
};
/** How far (a radian's part) he turns to a cuy at his side, all the way (MatiasMoment's `turn`). */
const TURN = 0.27;
/** His camera held up before his right shoulder, and in his waistcoat, its stick slid in: wholly inside his chest, behind the pocket on his right. */
const FILM = {
  held: { ...place([-0.176, 0.66, 0.19], aim([0, 1, 0], [-0.07, 1, 0.09], [0, 0, 1], [0.1, 0, 1])), bend: [-0.9, -0.9, -0.1] as V3 },
  out: { ...place([-0.15, 0.46, 0.205], new T.Quaternion().setFromAxisAngle(Y, 1.7)), bend: [-0.95, -0.4, -0.1] as V3 },
  chest: { ...place([-0.032, 0.357, 0.012], new T.Quaternion().setFromAxisAngle(Y, 2.16)), bend: [-0.95, -0.3, -0.2] as V3 },
};
/** His left hand on his left knee as he kneels. */
const ON_KNEE = { hand: [0.094, 0.397, 0.149] as V3, bend: [0.9, -0.1, -0.3] as V3 };
/** The bass as he plays it (in his body's frame), and where his hands go on it: his left between `from` and `to` up the neck. */
const PLAYS: Place = place(MATIAS_PLAYS.at, new T.Quaternion(...MATIAS_PLAYS.turn).normalize()),
  STRINGS = { bend: [-0.8, 0.5, -0.3] as V3 },
  NECK = { from: 0.2, to: 0.312, rest: 0.29 };
/**
 * Where his bass lies on the bench, about his seat (the rig's units, x to his left seated, z ahead): on its back
 * by the bench's front edge, its neck to the west, so that coming to the bench from the west he has the neck by
 * his left hand; `grip` how far up the neck he takes it.
 */
const LYING = { x: 0.325, z: 0.012, grip: 0.29 };
/**
 * How he takes it, `b` of the way: his hand to the neck, leaning over to it (`over`: ahead and to his right);
 * then up off the bench and round before him as he turns to sit (`lift`), on an arc (`arc`: up and out), his
 * hand going round the neck from over it to under and behind it (`round`: the angles about it, from the way its
 * strings' edge looks); his right hand to the strings (`pluck`); and his fingers closed (`close`).
 */
const TAKE = {
  over: [0.06, -0.16] as [number, number],
  arc: [0.05, 0.03] as [number, number],
  round: [0.4, -2.43] as [number, number],
  bends: [[0.5, 0.2, -0.8], [0.5, -0.9, 0]] as [V3, V3],
  hand: (b: number) => smooth(b, 0, 0.24),
  lift: (b: number) => smooth(b, 0.26, 0.92),
  pluck: (b: number) => smooth(b, 0.55, 0.95),
  close: (b: number) => smooth(b, 0.86, 1),
};
/** A place in his body's frame (upright) as his trunk is turned now: into his root's. */
function onTrunk(j: FigureJoints, p: Place): Place {
  j.body.updateMatrix();
  return { p: p.p.clone().applyMatrix4(j.body.matrix), q: j.body.quaternion.clone().multiply(p.q) };
}
/** Turned `yaw` about his own upright. */
const turned = (p: Place, yaw: number): Place => {
  const q = new T.Quaternion().setFromAxisAngle(Y, yaw);
  return { p: p.p.clone().applyQuaternion(q), q: q.multiply(p.q) };
};
/** Part of the way `w` from one place to another. */
const between = (a: Place, b: Place, w: number): Place => ({ p: a.p.clone().lerp(b.p, w), q: a.q.clone().slerp(b.q, w) });
/** A point of a prop's frame, the prop at a place: into his root's. */
const pointOf = (at: Place, p: readonly number[]) => v3(p).applyQuaternion(at.q).add(at.p);
/** Hand k from where the pose has it, `w` of the way to a target (its elbow out along `bend`). */
function toward(j: FigureJoints, k: 0 | 1, target: T.Vector3, bend: V3, w = 1) {
  if (w <= 0) return;
  const from = w < 1 ? armState(j, k) : null,
    shoulder = j.arms[k].position;
  // (An arm that cannot reach yet goes that way, its elbow never quite straight.)
  a0.subVectors(target, shoulder).clampLength(0, LONGEST).add(shoulder);
  reach(j, k, [a0.x, a0.y, a0.z], bend);
  if (from) easeArm(j, k, from, armState(j, k), w);
}
/** Set a prop at a place, showing. */
function put(g: T.Object3D, at: Place) {
  g.visible = true;
  g.position.copy(at.p);
  g.quaternion.copy(at.q);
}
/** The fingers of a hold, `closed` of the way round it: they close out of his palm. */
const PALMS = { greens: v3(palmOf(MATIAS_HOLDS.greens)), camera: v3(palmOf(MATIAS_HOLDS.camera)), neck: v3(palmOf(MATIAS_HOLDS.neck)), pluck: v3(MATIAS_PLUCK) };
const closing = (p: T.Vector3, palm: T.Vector3, closed: number) => (closed < 1 ? p.sub(palm).multiplyScalar(mix(0.45, 1, closed)).add(palm) : p);

/**
 * One moment of his day: where he is, and everything that moves of him, each a number that goes from one act
 * to the next without a jump (so a moment and the still pose he settles into mix number by number):
 * - `x`, `z` and `heading`: his root's place in the island and the way he faces;
 * - `legs` and the `ground` under each boot; `swing` and `tip` how far his arms swing with his steps and how he
 *   tips from foot to foot, `pace` how much of a full stride he goes at, `slope` how steeply his way goes up;
 * - `kneel`, `sit`: how far down on his knee, and up on the bench;
 * - `greens` (from his pocket, 0, to carried before him, 1), `offer` (to held out, kneeling), `leaves` how much
 *   of the bundle there is, `turn` which way he leans it, `nudge` how he shakes it;
 * - `film` (from in his waistcoat, 0, to held up, 1), `pan` how he turns with it;
 * - `bass` (from lying on the bench, 0, to in his hands, 1), `strap` how far it is over his shoulder and round
 *   him, `beat` where he is in his tune and `play` how much he plays.
 */
export type MatiasMoment = {
  station: MatiasStation;
  x: number;
  z: number;
  heading: number;
  legs: [Leg, Leg];
  ground: [Ground, Ground];
  swing: number;
  tip: number;
  pace: number;
  slope: number;
  kneel: number;
  sit: number;
  greens: number;
  offer: number;
  leaves: number;
  turn: number;
  nudge: number;
  film: number;
  pan: number;
  bass: number;
  strap: number;
  beat: number;
  play: number;
};
/** Where he is in his day: at one of his three activities, or walking between. */
export type MatiasStation = 'feed' | 'film' | 'play' | 'walk';
const MOVING = ['x', 'z', 'swing', 'tip', 'pace', 'slope', 'kneel', 'sit', 'greens', 'offer', 'leaves', 'turn', 'nudge', 'film', 'pan', 'bass', 'strap', 'beat', 'play'] as const;

/** His tune: its `tempo` (beats a minute), the places his left hand goes up the neck (one a bar of four beats: how far from NECK.from to NECK.to), how far the strings go under his fingers, his foot's tap (his left; the right half as far, off the beat), and his shoulders' nod and sway. */
export const MATIAS_TUNE = { tempo: 100, bars: [0.75, 0.75, 0.2, 0.45, 0.75, 1, 0.2, 0.5], pluck: 0.013, foot: 0.3, nod: 0.04, sway: 0.05 };
/** A tap at each beat: down on it, and up between. */
const tapping = (beat: number) => {
  const u = beat - whole(beat);
  return u < 0.3 ? smoothstep(u / 0.3) : 1 - smoothstep((u - 0.3) / 0.6);
};
/** Up the neck at `beat` of his tune: at the bar's place, sliding to the next over the last beat of it. */
function fretting(beat: number) {
  const B = MATIAS_TUNE.bars,
    bar = whole(beat / 4),
    on = (i: number) => B[((i % B.length) + B.length) % B.length];
  return mix(on(bar), on(bar + 1), smoothstep((beat / 4 - bar - 0.75) / 0.25));
}
/**
 * What a pose needs of the island: the floor's heights where he stands before he kneels and where he kneels
 * (`knees`) and where he stands before the bench (`stood`); his seated root's height over that (`seated`, the
 * rig's units); and the bass on the bench, in the island (`bassAt`) and as he sees it, standing before the
 * bench and facing east (`lying`, the rig's units).
 */
export type MatiasPlaces = { knees: [number, number]; stood: number; seated: number; bassAt: Place; lying: Place };
/**
 * Pose him for a moment `m`, from nothing else: every joint and prop any pose moves is set on each call.
 * Returns his root's height in the island: his soles say how high it is.
 */
export function poseMatias({ joints: j, props }: MatiasFigure, m: MatiasMoment, places: MatiasPlaces): number {
  atEase(j);
  props.greens.visible = props.camera.visible = props.strap.visible = false;
  let y: number,
    pitch = 0,
    yaw = 0,
    roll = 0,
    out: V3 = [0, 0, 0];
  // His legs: down on his knee, up on the bench, or walking and turning.
  const W = MATIAS_WALK,
    U = MATIAS_TUNE;
  if (m.kneel > 0) y = mix(places.knees[0], places.knees[1], smooth(m.kneel, 0, 1)) + kneeling(j, m.kneel) * S;
  else if (m.sit > 0) {
    y = places.stood + hopping(j, m.sit, places.seated) * S;
    j.knees[1].rotation.x -= U.foot * m.play * tapping(m.beat);
    j.knees[0].rotation.x -= 0.5 * U.foot * m.play * tapping(m.beat + 0.5);
  } else {
    // (Neither boot under the floor, the one that holds him on it.)
    y = max(holds(0, m.legs[0], m.ground[0]), holds(1, m.legs[1], m.ground[1]));
    for (const i of [0, 1] as const) leg(j, i, ...m.legs[i]);
  }
  if (m.pace > 0) {
    // His arms swing against his legs, his shoulders with them.
    for (const i of [0, 1] as const) {
      const swing = (i ? -1 : 1) * W.arms * m.swing;
      j.arms[i].rotation.set(swing, 0, (i ? 1 : -1) * 0.12);
      j.elbows[i].rotation.set(-0.12 - 0.08 * m.pace - 0.6 * max(0, -swing), 0, 0);
    }
    pitch = W.lean * m.pace + 0.5 * m.slope;
    yaw = -0.06 * m.swing;
    roll = 0.018 * m.tip;
  }
  // His trunk: down to the cuys, up with the camera, over the bench for his bass and back into his tune.
  const onKnee = smooth(m.kneel, 0.3, 1),
    lifted = TAKE.lift(m.bass);
  if (m.kneel > 0) {
    pitch = mix(0, mix(0.14, 0.2, m.offer) + 0.012 * m.nudge, onKnee) + 0.22 * sin(PI * smooth(m.kneel, 0, 1)) * (1 - onKnee);
    yaw = m.turn * TURN * m.offer;
    out = mixV(out, [0.012, -0.004, 0.044], onKnee);
  }
  if (m.film > 0) {
    pitch += 0.012 * m.film;
    yaw += m.pan;
    out = mixV(out, [0, 0.006, 0.02], m.film);
  }
  if (m.bass > 0) {
    const over = smooth(m.bass, 0, 0.24) * (1 - smooth(m.bass, 0.26, 0.7)),
      hop = sin(PI * smooth(m.sit, 0.02, 0.8));
    pitch += TAKE.over[0] * over + 0.06 * lifted + 0.2 * hop + U.nod * m.play * (tapping(m.beat) - 0.4);
    roll += TAKE.over[1] * over + U.sway * m.play * sin((PI * m.beat) / 2);
    yaw += 0.05 * m.play * sin((PI * m.beat) / 4);
    out = mixV(mixV(out, [0, 0, 0.03], over), [0.02, 0.002, 0.052], lifted);
  }
  trunk(j, pitch, yaw, roll, out);
  if (m.kneel > 0) toward(j, 1, a1.set(...ON_KNEE.hand), ON_KNEE.bend, smooth(m.kneel, 0.45, 0.95));
  // The greens: out of his back pocket (they open in his hand as it comes round), carried, held out.
  if (m.greens > 0) {
    const G = GREENS,
      round = smooth(m.greens, 0.36, 1),
      carried = between(onTrunk(j, G.pocket), onTrunk(j, G.carry), round),
      offered = turned(G.offer, m.turn * TURN);
    // (Round his hip, wide of it, not through him.)
    carried.p.x -= 0.05 * sin(PI * round);
    offered.p.y += 0.01 * m.nudge;
    const at = between(carried, offered, m.offer);
    toward(j, 0, pointOf(at, palmOf(MATIAS_HOLDS.greens)), mixV(mixV(G.pocket.bend, G.carry.bend, round), G.offer.bend, m.offer), smooth(m.greens, 0, 0.32));
    if (m.greens > 0.33) {
      put(props.greens, at);
      const open = max(1e-3, smooth(m.greens, 0.36, 0.95) * m.leaves),
        closed = smooth(m.greens, 0.33, 0.45);
      movePieces(props.greens, [open, closed], (p, piece) => (piece === PIECES.greens.fist ? closing(p, PALMS.greens, closed) : p.multiplyScalar(open)));
    }
  }
  // The camera: out of his waistcoat, up, and its stick drawn out.
  if (m.film > 0) {
    const F = FILM,
      ahead = onTrunk(j, F.out),
      up = smooth(m.film, 0.5, 0.94),
      clear = smooth(m.film, 0.28, 0.58),
      held = between(between(onTrunk(j, F.chest), ahead, clear), turned(F.held, yaw), up);
    // (His hand goes to his waistcoat's front, takes it there as it comes out, and goes with it.)
    toward(j, 0, pointOf(between(ahead, held, smooth(m.film, 0.4, 0.58)), palmOf(MATIAS_HOLDS.camera)), mixV(F.out.bend, F.held.bend, up), smooth(m.film, 0, 0.3));
    if (m.film > 0.25) {
      put(props.camera, held);
      const drawn = CAMERA.draw * (1 - smooth(m.film, 0.6, 1)),
        closed = smooth(m.film, 0.4, 0.6);
      movePieces(props.camera, [drawn, closed], (p, piece) => {
        if (piece === PIECES.camera.fist) closing(p, PALMS.camera, closed);
        else if (piece === PIECES.camera.head || (piece === PIECES.camera.stick && p.y > 0.1)) p.y -= drawn;
      });
    }
  }
  if (m.bass > 0) takeBass({ joints: j, props } as MatiasFigure, m, places.lying);
  return y;
}
/** The bass from the bench into his hands (its neck in his left: it goes where that hand takes it, round before him), its strap over his shoulder and round him, and his hands on it as he plays. */
function takeBass({ joints: j, props }: MatiasFigure, m: MatiasMoment, lying: Place) {
  const w = TAKE.lift(m.bass),
    plays = onTrunk(j, PLAYS),
    grip = [LYING.grip, 0, 0],
    held: Place = { p: pointOf(lying, grip).lerp(pointOf(plays, grip), w), q: lying.q.clone().slerp(plays.q, w) };
  held.p.y += TAKE.arc[0] * sin(PI * w);
  held.p.z += TAKE.arc[1] * sin(PI * w);
  held.p.sub(v3(grip).applyQuaternion(held.q));
  put(props.bass, held);
  // His left hand: onto the neck from over it, and round behind it as it comes up before him; up and down it as he plays.
  const N = MATIAS_HOLDS.neck,
    closed = TAKE.close(m.bass),
    slide = mix(LYING.grip, mix(NECK.rest, mix(NECK.from, NECK.to, fretting(m.beat)), m.play), closed) - N.at[0],
    round = mix(TAKE.round[0], TAKE.round[1], smooth(w, 0.05, 0.95)),
    [py, pz] = [cos(round) * hypot(N.palm[1], N.palm[2]), sin(round) * hypot(N.palm[1], N.palm[2])],
    off = palmOf(N)[1] / N.palm[1];
  toward(j, 1, pointOf(held, [N.at[0] + slide, N.at[1] + py * off, N.at[2] + pz * off]), mixV(TAKE.bends[0], TAKE.bends[1], smooth(w, 0.1, 0.8)), TAKE.hand(m.bass));
  // His right on the strings, plucking twice a beat.
  const stroke = MATIAS_TUNE.pluck * m.play * (tapping(m.beat * 2) - 0.5);
  toward(j, 0, pointOf(held, [MATIAS_PLUCK[0], MATIAS_PLUCK[1] + stroke, MATIAS_PLUCK[2]]), STRINGS.bend, TAKE.pluck(m.bass));
  if (closed <= 0) return;
  // The strap goes from the bass's horn over his shoulder and round his back: each row opens out as it is laid.
  props.strap.visible = true;
  const open = 3,
    worn = m.strap * (STRAP_ROWS + open),
    P = PIECES.strap,
    middles = props.strap.userData.middles as T.Vector3[],
    i = min(STRAP_ROWS - 1, whole(worn)),
    tip = middles[i].clone().lerp(middles[i + 1], min(1, worn - i));
  movePieces(props.strap, [closed, slide, stroke, worn], (p, piece, row) => {
    if (piece === P.neck) closing(p, PALMS.neck, closed).x += slide;
    else if (piece === P.pluck) closing(p, PALMS.pluck, closed).y += stroke;
    else if (row >= worn) p.copy(tip);
    else if (worn - row < open) p.lerp(middles[row], 1 - smoothstep((worn - row) / open));
  });
}

/* ------------------------------------------------------------------ */
/* How he goes about his day                                            */
/* ------------------------------------------------------------------ */
/**
 * How he walks: his `speed` (the town's residents go 0.72 to 1.0 on their pavements, Filip 0.52 on his short
 * ways: his round is fifty units, so he goes at a person's own pace for his height), easing in and out over
 * `ease` seconds, turning a quarter on the spot in `turn` seconds, stepping round (`minTurn` at the least);
 * filming he goes slowly (MATIAS_PACE).
 */
export const MATIAS_GAIT: DayGait = { speed: 0.8, stride: 2 * MATIAS_WALK.step * S, ease: 1.0, turn: 1.15, minTurn: 0.55 };
export const MATIAS_PACE: DayGait = { ...MATIAS_GAIT, speed: 0.22, stride: 2 * 0.155 * S, ease: 0.9 };
/**
 * His acts' seconds. `feed` kneeling with the greens, `kneel` down or up; `out` the greens or the camera from his
 * pocket (as he walks) and `away` back into it; `stop` standing over the square, filming; `take` his bass from
 * the bench (turning to sit) or back onto it; `sit` up onto the bench or down; `play` his tune, `ease` how
 * long he takes into it and out.
 */
export const MATIAS_TIMES = { feed: 34, kneel: 1.7, out: 2.6, away: 1.9, stop: 7, take: 2.4, sit: 1.4, play: 41, ease: 1.2 };
/** Where he puts a boot down: its middle, the way it points (its heading, and its sine and cosine), and the floor there: its height and its slope along the boot. */
type Print = { x: number; z: number; to: number; s: number; c: number; h: number; g: number };
/** One stretch of his day, from `t0` to `t1` seconds into it, at a station. */
type MatiasAct = { t0: number; t1: number; station: MatiasStation } & (
  | { kind: 'feed' }
  | { kind: 'kneel'; up: boolean }
  | { kind: 'turn'; x: number; z: number; from: number; to: number }
  | { kind: 'walk'; line: XZ[]; length: number; walked: number; gait?: DayGait; way: Way; prints: Print[]; treads: Treads }
  | { kind: 'stop'; x: number; z: number; heading: number }
  | { kind: 'take'; up: boolean }
  | { kind: 'sit'; up: boolean }
  | { kind: 'play' }
);
type Walk = Extract<MatiasAct, { kind: 'walk' }>;
/** 1 from `a` to `b` seconds, easing in and out over `ease` at each end, and 0 outside. */
const span = (t: number, a: number, b: number, ease: number) => smoothstep((t - a) / ease) * (1 - smoothstep((t - (b - ease)) / ease));
/**
 * His day on a site: its acts, `period` seconds round; its `times` (when he feeds the cuys, films their town and
 * plays to them: the herd's day is set by them); where his bass lies; and his moment at a time (`day`), the still
 * pose he settles into if held then (`still`) and the blend between them (`blend`).
 */
export function matiasDayOf(site: MatiasSite) {
  const G = MATIAS_GAIT,
    M = MATIAS_TIMES,
    { feed, seat, before, ways, up, floor } = site,
    east = seat.heading + PI / 2,
    days = planDay<MatiasAct>(feed.heading, G),
    add = (seconds: number, act: { kind: MatiasAct['kind']; station: MatiasStation } & Record<string, unknown>) => days.add(seconds, act),
    now = days.day;
  add(M.feed, { kind: 'feed', station: 'feed' });
  add(M.kneel, { kind: 'kneel', station: 'feed', up: true });
  days.walk(ways.out);
  const filming = now.t;
  days.walk(ways.film, MATIAS_PACE);
  const stop = ways.film[ways.film.length - 1],
    on = now.heading;
  days.turnTo(...stop, site.over, 'film');
  add(M.stop, { kind: 'stop', station: 'film', x: stop[0], z: stop[1], heading: site.over });
  const filmed = now.t;
  days.turnTo(...stop, on, 'walk');
  days.walk(ways.on);
  add(M.take, { kind: 'take', station: 'play', up: true });
  now.heading = seat.heading;
  add(M.sit, { kind: 'sit', station: 'play', up: true });
  const playing = now.t;
  add(M.play, { kind: 'play', station: 'play' });
  const played = now.t;
  add(M.sit, { kind: 'sit', station: 'play', up: false });
  add(M.take, { kind: 'take', station: 'play', up: false });
  now.heading = east;
  days.walk(ways.home);
  const home = now.t;
  days.turnTo(...up, feed.heading, 'feed');
  add(M.kneel, { kind: 'kneel', station: 'feed', up: false });
  const period = now.t,
    acts = days.acts;
  for (const a of acts)
    if (a.kind === 'walk') {
      // (While he walks along the film's stretch he is filming.)
      if (a.gait) a.station = 'film';
      Object.assign(a, { way: wayOf(a.line), prints: [], treads: treadsOf(a, max(2, Math.round((2 * a.length) / (a.gait ?? G).stride))) });
    }
  const times = { feed: [0, M.feed] as [number, number], film: [filming, filmed] as [number, number], play: [playing, played] as [number, number] },
    // His props' own times: the greens out as he comes up the meadow, away once he is up; the camera out before he films, away after.
    greens = { from: home - M.out - 0.4, to: home - 0.4, away: M.feed + M.kneel * 0.25 },
    film = { from: filming - M.out - 0.4, to: filming - 0.4, away: filmed + 0.25 };

  /* The bass on the bench: its back on the wood, its neck to the west, face up. */
  const lies = at(seat.x, seat.z, seat.heading, LYING.z * S, LYING.x * S),
    stood = floor(...before),
    bassAt: Place = {
      p: new T.Vector3(lies[0], seat.top + (BASS.thick / 2) * S, lies[1]),
      q: new T.Quaternion().setFromAxisAngle(Y, seat.heading).multiply(new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(-1, 0, 0), new T.Vector3(0, 0, 1), Y))),
    },
    places: MatiasPlaces = { knees: [floor(...up), floor(feed.x, feed.z)], stood, seated: (seat.top - stood) / S + THIGH_R - HIP, bassAt, lying: seenFrom(bassAt, before[0], stood, before[1], east) };

  /* The ground under his boots: where each is put down, worked out once, when he comes to it. */
  const far = 0.8 * SHOE[2] * S,
    printAt = (x: number, z: number, heading: number, side: number): Print => {
      const [s, c] = [sin(heading), cos(heading)],
        [px, pz] = at(x, z, heading, TOE * S, side * HIPS * S),
        [toe, heel] = [floor(px + s * far, pz + c * far), floor(px - s * far, pz - c * far)];
      return { x: px, z: pz, to: heading, s, c, h: max((toe + heel) / 2, floor(px, pz)), g: (toe - heel) / (2 * far) };
    },
    /** A print's floor about his root at (x, z), facing `heading`. */
    floorUnder = (p: Print, x: number, z: number, heading: number): Ground => [p.h + p.g * ((x - p.x) * p.s + (z - p.z) * p.c), p.g * sin(p.to - heading), p.g * cos(p.to - heading)],
    /** The ground as he stands still at a place. */
    standing = (x: number, z: number, heading: number): [Ground, Ground] => [floorUnder(printAt(x, z, heading, -1), x, z, heading), floorUnder(printAt(x, z, heading, 1), x, z, heading)],
    // (Standing about he is at a few places only: each worked out once.)
    stands = new Map<string, [Ground, Ground]>(),
    stand = (x: number, z: number, heading: number) => {
      const key = [x, z, heading].map((v) => v.toFixed(5)).join();
      let g = stands.get(key);
      if (!g) {
        if (stands.size > 64) stands.clear();
        stands.set(key, (g = standing(x, z, heading)));
      }
      return g;
    },
    beats = (t: number) => (t * MATIAS_TUNE.tempo) / 60;
  /** `x` steps into a walk: his root's place there, and boot i's floor and heading off his, on the print `k`. */
  const rootAt = (w: Walk, x: number) => along(w.way, (x * w.length) / w.treads.n),
    /** Print `k` of a walk: boot i's, on his way as far along as that step (less where his leg leans over it: the boot is as far behind him). */
    print = (w: Walk, k: number) => {
      const { n, step } = w.treads,
        i = k % 2 ? 0 : 1,
        x = T.MathUtils.clamp(k, 0, n) - (step ? (w.treads.leans(k) * MATIAS_WALK.hips) / step : 0),
        p = rootAt(w, x);
      return (w.prints[k + 1] ??= printAt(p.x, p.z, p.heading, i ? 1 : -1));
    },
    /** How high the leg on print `k` holds him, `x` steps in. */
    held = (w: Walk, k: number, x: number) => {
      const p = rootAt(w, x),
        at = print(w, k);
      return holds(k % 2 ? 0 : 1, [planted(k, x, w.treads), 0, angleDiff(at.to, p.heading)], floorUnder(at, p.x, p.z, p.heading));
    };
  /**
   * A walk's steps. Each leg leans over its print as steeply as his way goes up there (but the first and the
   * last, where he stands); and his weight goes from one to the next when both hold him as high, on the level a
   * little past halfway: so he never drops from foot to foot, uphill or down.
   */
  function treadsOf(w: Walk, n: number): Treads {
    const slopes: number[] = [],
      overs: number[] = [],
      each = w.length / n,
      high = (k: number) => {
        const p = along(w.way, k * each);
        return floor(...at(p.x, p.z, p.heading, TOE * S));
      };
    return {
      n,
      step: each / S,
      leans: (k) => (k <= 0 || k >= n ? 0 : (slopes[k] ??= -Math.atan((high(k + 1) - high(k - 1)) / (2 * each)))),
      over: (k) => {
        if (overs[k] === undefined) {
          let lo = k + 0.12,
            hi = min(k + 1.08, n - 0.1);
          for (let i = 0; i < 10; i++) {
            const x = (lo + hi) / 2;
            if (held(w, k, x) > held(w, k + 1, x)) lo = x;
            else hi = x;
          }
          overs[k] = (lo + hi) / 2;
        }
        return overs[k];
      },
    };
  }
  /** He is `x` steps into a walk. */
  const walking = (w: Walk, x: number, m: MatiasMoment) => {
    const { treads: t } = w,
      p = rootAt(w, x),
      ends = min(x, t.n - x),
      k = min(t.n - 1, whole(x));
    Object.assign(m, { x: p.x, z: p.z, heading: p.heading });
    // Each foot keeps the heading it was put down with, and turns to its next on the way there.
    for (const i of [0, 1] as const) {
      const l = legAt(i, x, t),
        [a, b] = [print(w, l.from), print(w, l.to)],
        e = smoothstep(l.u);
      m.legs[i] = [l.a, l.k, mix(angleDiff(a.to, p.heading), angleDiff(b.to, p.heading), e)];
      m.ground[i] = mixV(floorUnder(a, p.x, p.z, p.heading), floorUnder(b, p.x, p.z, p.heading), e);
    }
    // (How much of a full stride's swing there is: none as he sets off and stops, little when his steps are short.)
    m.pace = smoothstep(ends / 0.8) * min(1, t.step / MATIAS_WALK.step);
    m.swing = m.pace * sin(PI * (x - 0.15));
    m.tip = m.pace * cos(PI * (x - 0.15));
    m.slope = -mix(t.leans(k), t.leans(k + 1), smoothstep(x - k));
  };
  /** The greens' leaning from one cuy to another as he feeds them, and how he shakes them: still at both ends. */
  const feeding = (t: number) => {
    const by = [0, 0.55, -0.4, 0.25, -0.75, 0],
      each = M.feed / by.length,
      i = min(by.length - 1, whole(t / each)),
      u = t / each - i;
    return { turn: mix(by[i], by[(i + 1) % by.length], smoothstep((u - 0.72) / 0.28)), nudge: span(t, 0.6, M.feed - 0.4, 0.8) * sin(t * 4.4) * max(0, sin(t * 0.83)) ** 2 };
  };
  /**
   * Matias at time `time` of his day (pure: the same time always gives the same answer; time 0 has him on his
   * knee among the cuys, the greens held out, still).
   */
  const day = (time: number): MatiasMoment => {
    const tt = ((time % period) + period) % period,
      act = acts.find((a) => tt < a.t1) ?? acts[acts.length - 1],
      into = tt - act.t0,
      share = into / (act.t1 - act.t0),
      m: MatiasMoment = { station: act.station, x: up[0], z: up[1], heading: feed.heading, legs: [[0, 0, 0], [0, 0, 0]], ground: [[0, 0, 0], [0, 0, 0]], swing: 0, tip: 0, pace: 0, slope: 0, kneel: 0, sit: 0, greens: 0, offer: 0, leaves: 1, turn: 0, nudge: 0, film: 0, pan: 0, bass: 0, strap: 0, beat: 0, play: 0 },
      /** Turning on the spot from one heading to another, `p` of the way, stepping round. */
      turning = (from: number, to: number, p: number) => {
        const n = max(2, Math.ceil(abs(to - from) / 0.6)),
          treads: Treads = { n, step: 0, leans: () => 0, over: (k) => k + 0.5 },
          [a, b] = [stand(m.x, m.z, from), stand(m.x, m.z, to)];
        Object.assign(m, { heading: from + (to - from) * p, ground: [mixV(a[0], b[0], p), mixV(a[1], b[1], p)] });
        for (const i of [0, 1] as const) {
          const l = legAt(i, n * p, treads),
            print = mix(T.MathUtils.clamp(l.from, 0, n), T.MathUtils.clamp(l.to, 0, n), smoothstep(l.u));
          m.legs[i] = [l.a, l.k, (to - from) * (print / n - p)];
        }
      };
    switch (act.kind) {
      case 'feed':
        Object.assign(m, { x: feed.x, z: feed.z, kneel: 1, greens: 1, offer: 1, ...feeding(into), leaves: 1 - 0.16 * smoothstep(into / M.feed) });
        break;
      case 'kneel': {
        const p = act.up ? 1 - share : share;
        [m.x, m.z] = kneelAt(p);
        Object.assign(m, { kneel: p, offer: smoothstep((p - 0.45) / 0.55) });
        break;
      }
      case 'turn':
        [m.x, m.z] = [act.x, act.z];
        turning(act.from, act.to, smoothstep(share));
        break;
      case 'walk': {
        const { along: d } = walkProgress(act.length, into, act.gait ?? G);
        walking(act, (d / act.length) * act.treads.n, m);
        break;
      }
      case 'stop':
        Object.assign(m, { x: act.x, z: act.z, heading: act.heading });
        break;
      case 'take': {
        const p = act.up ? share : 1 - share;
        [m.x, m.z] = before;
        turning(east, seat.heading, TAKE.lift(p));
        m.bass = p;
        break;
      }
      case 'sit': {
        const p = act.up ? share : 1 - share,
          back = HOP.back(p);
        Object.assign(m, { x: mix(before[0], seat.x, back), z: mix(before[1], seat.z, back), heading: seat.heading, sit: p, bass: 1, strap: smoothstep(p) });
        break;
      }
      case 'play':
        Object.assign(m, { x: seat.x, z: seat.z, heading: seat.heading, sit: 1, bass: 1, strap: 1, beat: beats(into), play: span(into, 0.15, M.play - 0.1, M.ease) });
        break;
    }
    if (act.kind === 'stop') m.ground = stand(m.x, m.z, m.heading);
    // The greens and the camera, whatever his legs are doing.
    if (tt >= greens.from) m.greens = min(1, (tt - greens.from) / (greens.to - greens.from));
    else if (tt < M.feed) m.greens = 1;
    else if (tt < greens.away + M.away) [m.greens, m.leaves] = [1 - max(0, tt - greens.away) / M.away, 0.84];
    if (tt > film.from && tt < film.away + M.away) {
      m.film = min(1, (tt - film.from) / (film.to - film.from), 1 - (tt - film.away) / M.away);
      const t = tt - filming;
      m.pan = (-0.12 * smoothstep(t / 2) + 0.16 * sin(t * 0.5) * smoothstep((t - 1) / 3)) * smoothstep((film.away - tt) / 1.5);
    }
    m.heading = atan2(sin(m.heading), cos(m.heading));
    return m;
  };
  const kneelAt = (p: number) => at(up[0], up[1], feed.heading, KNEEL.going(p).ahead * S - kneelFrom);
  const kneelFrom = KNEEL.going(0).ahead * S;
  /**
   * The still pose he settles into if his day is held at `time`: where he is, as he is, but never mid-movement:
   * walking or turning he stands, his feet together; kneeling, sitting, taking or putting away he finishes
   * whichever he is nearer; feeding or playing he keeps still.
   */
  const stillAt = (time: number): MatiasMoment => {
    const m = day(time),
      nearer = (v: number) => (v < 0.5 ? 0 : 1);
    Object.assign(m, { legs: [[0, 0, 0], [0, 0, 0]], swing: 0, tip: 0, pace: 0, slope: 0, nudge: 0, play: 0, greens: nearer(m.greens), film: nearer(m.film) });
    if (m.kneel > 0 && m.kneel < 1) {
      m.kneel = nearer(m.kneel);
      m.offer = min(m.kneel, m.greens);
      [m.x, m.z] = m.kneel ? [feed.x, feed.z] : up;
    }
    if (m.sit > 0 && m.sit < 1) {
      m.sit = m.strap = nearer(m.sit);
      [m.x, m.z] = m.sit ? [seat.x, seat.z] : before;
    } else if (m.bass > 0 && m.bass < 1) {
      m.bass = nearer(m.bass);
      m.heading = m.bass ? seat.heading : east;
    }
    if (!m.kneel && !m.sit) m.ground = stand(m.x, m.z, m.heading);
    return m;
  };
  // (Held, the clock asks for the same moment every frame.)
  let kept: { time: number; m: MatiasMoment } | null = null;
  const still = (time: number) => (kept?.time === time ? kept : (kept = { time, m: stillAt(time) })).m;
  /** Part of the way `e` from one moment to another of the same act (his live day and the still pose it settles into). */
  const blend = (a: MatiasMoment, b: MatiasMoment, e: number): MatiasMoment => {
    const m = blendDay(a, b, e, MOVING);
    for (const of of ['legs', 'ground'] as const) m[of] = [mixV(a[of][0], b[of][0], e), mixV(a[of][1], b[of][1], e)];
    return m;
  };
  return { period, acts, times, site, places, day, still, blend };
}
/** A place in the island as he sees it from (x, y, z), facing `heading`: in his root's frame. */
function seenFrom(p: Place, x: number, y: number, z: number, heading: number): Place {
  const q = new T.Quaternion().setFromAxisAngle(Y, -heading);
  return { p: new T.Vector3(p.p.x - x, p.p.y - y, p.p.z - z).applyQuaternion(q).multiplyScalar(1 / S), q: q.multiply(p.q) };
}
export type MatiasPlan = ReturnType<typeof matiasDayOf>;
let plan: MatiasPlan | null = null;
/** His day on the island, worked out once, in steps: whoever comes first (his own build, or the cuys', who live by it) steps through it. */
export function* matiasPlanSteps(): Steps<MatiasPlan> {
  if (plan) return plan;
  const site = yield* siteSteps();
  yield;
  return (plan ??= matiasDayOf(site));
}
/** The same at once, where no one has stepped through it yet (10 to 20 ms). */
export const matiasPlan = () => plan ?? done(matiasPlanSteps());
/**
 * His day's times, in seconds from its start, for whoever lives by them (the cuys: with him on their meadow while
 * he feeds them, home over their bridge while he plays): `feed`, `film` and `play` from when to when, and its
 * `period`. Read from his day: in a build made in steps, place him before them, or step matiasPlanSteps first.
 */
export const MATIAS_DAY: { readonly feed: [number, number]; readonly film: [number, number]; readonly play: [number, number]; readonly period: number } = {
  get feed() {
    return matiasPlan().times.feed;
  },
  get film() {
    return matiasPlan().times.film;
  },
  get play() {
    return matiasPlan().times.play;
  },
  get period() {
    return matiasPlan().period;
  },
};

/* ------------------------------------------------------------------ */
/* On the island                                                        */
/* ------------------------------------------------------------------ */
/** Held (Pause; reduced motion) he settles into his day's still pose over `settle` seconds of the frame's own time (`reduced` under reduced motion, nearly a cut), and comes back as smoothly. */
export const MATIAS_HOLD = { settle: 0.8, reduced: 0.15 };
/** His update for the town's animated list (figure-rig's clock): his day posed, his root on the floor, his bass on its bench or in his hands. */
export function matiasClock(him: MatiasFigure, plan: MatiasPlan) {
  const H = MATIAS_HOLD,
    { places } = plan,
    { root, props } = him;
  return figureClock<MatiasMoment>({
    day: plan.day,
    still: plan.still,
    blend: plan.blend,
    settle: (_live, cut) => (cut ? H.reduced : H.settle),
    pose: (m) => {
      const y = poseMatias(him, m, places);
      root.rotation.y = m.heading;
      root.position.set(m.x, y, m.z);
      // The bass on the bench, whatever he does elsewhere.
      if (m.bass <= 0) put(props.bass, seenFrom(places.bassAt, m.x, y, m.z, m.heading));
    },
  });
}
/** Matias on the island, all at once (placeMatiasSteps does it in steps). */
export const placeMatias = (ctx: { material: Material; animated: TownContext['animated'] }, parent: T.Object3D) => done(placeMatiasSteps(ctx, parent));
/**
 * Matias on the zoo island, for its build: his figure in `parent` (the island's group: its origin the island's
 * middle, unturned), a pivot of its own (`keepSeparate`, `prebatched`: the town batches it part by part, town-
 * build's batchFigure, as it does Alison and Filip, never in a static batch), going about his day, one entry in
 * the town's animated list, posed at time 0 as built. Night and rain change nothing, as for the town's walkers.
 */
export function* placeMatiasSteps(ctx: { material: Material; animated: TownContext['animated'] }, parent: T.Object3D): Steps<{ root: T.Group; plan: MatiasPlan; figure: MatiasFigure }> {
  const figure = yield* createMatiasSteps(ctx.material),
    { root } = figure;
  yield;
  const day = yield* matiasPlanSteps();
  yield;
  root.userData.keepSeparate = true;
  root.userData.prebatched = true;
  parent.add(root);
  const update = matiasClock(figure, day);
  update(0);
  ctx.animated.push({ object: root, update });
  return { root, plan: day, figure };
}
