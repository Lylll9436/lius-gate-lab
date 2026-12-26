import * as T from 'three';
import { FEED, GREENS_GO, leafAt, leanAt, lookAt, stemsAt, tugAt } from './cuy-feeding';
import { groundAt } from './cuy-land';
import * as C from './cuy-plan';
import {
  BASS,
  bitten,
  CAMERA,
  createMatiasSteps,
  LEAVES,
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
} from './cuy-figure-look';
import { armState, atEase, easeArm, figureClock, HIP, mix, mixV, reach, SHOE, SHOULDER, smooth, THIGH_R, type FigureJoints, type Material, type V3 } from './figure-rig';
import { angleDiff, blendDay, planDay, polylineLength, smoothstep, walkProgress, type DayGait, type XZ } from './town-plan';
import { finish, type Steps, type TownContext } from './town-shared';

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
 * - and home by the east (the east bridge, the forest's boards, the macaws' pergola) to the meadow.
 *
 * Everything is in the island's own frame (its origin the island's middle, +x east, +z south, y up), read
 * from the plan (cuy-plan.ts: KEEPER, LOOP, PLAZA, SIERRA, TOWN) and never pinned by hand. His props have a
 * place of their own whenever he does not hold them: the bass lies on the bench, the camera goes in his
 * waistcoat (its stick slid in), the greens come out of his barrow, and what is left of them lies on the
 * grass until the cuys have eaten it.
 */
const S = MATIAS_SCALE;
const { PI, sin, cos, hypot, abs, max, min, atan2, floor: whole } = Math;

/* ------------------------------------------------------------------ */
/* What he walks on                                                     */
/* ------------------------------------------------------------------ */
/**
 * How far beside a layer's edge he has stepped down off it, or not yet up onto it: one of his steps.
 */
const STEP = 0.26;
/**
 * The floor drawn at a point of the island where he goes: what his soles stand on. It is what is laid over the
 * ground there, by the plan's own table (cuy-plan's FLOOR and BRIDGES): the plaza's, the forecourt's and the
 * arrival's paving, the Costa's flags, the Sierra's setts, the Selva's boards, and the loop's two bridges, which he
 * goes on to and off as he steps on to a layer and off it. check-matias.mjs holds it to the floor that is drawn.
 */
function matiasFloor(x: number, z: number) {
  const F = C.FLOOR,
    B = C.BRIDGES,
    ground = groundAt(x, z),
    { phi, r } = C.toPolar(x, z),
    // A layer's lift at `d` outside its edge.
    laid = (lift: number, d: number) => (d <= 0 ? lift : d >= STEP ? 0 : lift * (1 - smoothstep(d / STEP))),
    paved = C.paving(x, z),
    // (Where flags lie at two heights his boots are on both: their mean.)
    mean = (a: number, b: number) => (a + b) / 2;
  let y = ground + laid(mean(F.flags, F.ring), paved);
  if (C.inSierra(x, z)) y = max(y, ground + laid(mean(F.setts[0], F.setts[1]), C.sierraWalk(x, z)));
  else y = max(y, ground + laid(F.flagged, C.costaWalk(x, z)), ground + laid(F.boards, C.boardwalk(x, z)));
  if (abs(r - B.r) < B.half)
    for (const span of B.spans) {
      const { from, to } = span,
        off = max(from - phi, phi - to) * r;
      if (off < STEP) y += max(0, C.bridgeDeck(span, min(1, max(0, (phi - from) / (to - from)))) - y) * (off > 0 ? 1 - smoothstep(off / STEP) : 1);
    }
  return y;
}

/* ------------------------------------------------------------------ */
/* Where his day happens                                                */
/* ------------------------------------------------------------------ */
/**
 * His seat, the crest walk's bench (cuy-zoo's, at KEEPER.bass): its top `height` over the ground it stands
 * on, from `back` behind its middle line to `front` ahead of it. It must be at least `long` long about him
 * (his bass lies along it), with nothing on it or before it. He sits `ahead` of the middle line, so that his
 * shins hang clear of its front edge.
 */
const MATIAS_SEAT = { height: 0.46, back: -0.21, front: 0.14, long: 1.1, ahead: 0.05 };
/**
 * What stands on or by the loop's own line, over what the plan holds of it: the house's veranda (how far its
 * posts' feet come out from its east wall) and its doorstep (out from its south wall); the bench before the
 * pergola (its length along z and its depth; cuy-plan's LOOKOUTS has its place); how far a lamp's hood comes out
 * from its post at the corners (cuy-plan's LAMPS: it is at his head's height); and the posts at the bridges' ends,
 * `rail` either side of the walk's middle, so that he goes on to a bridge and off it between them. He goes round
 * them all, `clear` off, and nearer the doorstep, which is low (`step`: the walk is narrow there).
 */
const MATIAS_ROUND = { veranda: 0.76, doorstep: 0.47, bench: { long: 1.2, deep: 0.36 }, lamp: 0.265, rail: 0.52, post: 0.1, clear: 0.36, step: 0.28 };
/**
 * How he goes round, each measure off the plan's own lines:
 * - `film`: his lane along the crest as he films, off the crest's inner wall (SIERRA.r2), and `bench` past the
 *   bench, between it and that wall; `join` the bearings over which he moves from the walk's middle to the one
 *   and from it to the other;
 * - `from`: the bearing where he starts to film (his side of the west bridge, up on the crest walk);
 * - `smooth`: how far either side of a point his way is eased (so he turns as a walk does).
 */
const MATIAS_WAY = { film: 0.4, bench: 0.3, join: 0.12, from: -0.44, smooth: 0.36 };
/** A way he walks: its points evenly spaced, and the heading at each (running on, never wrapped). */
type Way = { points: XZ[]; heading: number[]; length: number };
type MatiasSite = {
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
    [ax, az] = C.LOOKOUTS.pergola.bench,
    feed = { x: K.feed.at[0], z: K.feed.at[1], heading: K.feed.ry },
    [bx, bz] = K.bass.at,
    bench = C.toPolar(bx, bz),
    inner = C.SIERRA.r2,
    [sx, sz] = at(bx, bz, K.bass.ry, MATIAS_SEAT.ahead),
    seat = { x: sx, z: sz, heading: K.bass.ry, top: groundAt(...at(bx, bz, K.bass.ry, (MATIAS_SEAT.back + MATIAS_SEAT.front) / 2)) + MATIAS_SEAT.height },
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
    // The house with its veranda and with its doorstep, the bench before the pergola with what lies past it (so
    // that he goes round its near end), the lamps and the bridges' end posts: each a field and how far off it he
    // keeps, and points kept that far off them all.
    solids: [C.Field, number][] = [
      [C.box(H.x + R.veranda / 2, H.z, H.w + R.veranda, H.d), R.clear],
      [C.box(H.x, H.z + R.doorstep / 2, H.w, H.d + R.doorstep), R.step],
      [C.box(ax + 0.6, az + 0.6, R.bench.deep + 1.2, R.bench.long + 1.2), R.clear],
      ...C.LAMPS.map(([x, z]): [C.Field, number] => [C.disc(x, z, R.lamp), R.clear]),
      ...C.BRIDGES.spans.flatMap(({ from, to }) => [from, to]).flatMap((phi) => [-1, 1].map((side): [C.Field, number] => [C.disc(...C.polar(phi, C.BRIDGES.r + side * R.rail), R.post), R.clear])),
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
const MATIAS_WALK = { step: 0.29, knee: 1.38, arms: 0.42, lean: 0.045, hips: 0.307 };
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
const KNEEL = (() => {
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
/** A value that goes through `knots` (each a time, its value then and how fast it goes), as smoothly as it can between them. */
function through(knots: readonly V3[], t: number) {
  let i = 0;
  while (i < knots.length - 2 && t > knots[i + 1][0]) i++;
  const [t0, a, va] = knots[i],
    [t1, b, vb] = knots[i + 1],
    h = t1 - t0,
    u = T.MathUtils.clamp((t - t0) / h, 0, 1);
  return a + u * (h * va + u * (3 * (b - a) - h * (2 * va + vb) + u * (2 * (a - b) + h * (va + vb))));
}
/** Up from 0 to 1 at `b` and down again, from `a` to `c`. */
const bump = (t: number, a: number, b: number, c: number) => smooth(t, a, b) * (1 - smooth(t, b, c));
/**
 * Up onto the bench and down off it, each a way of its own, in seconds from its start (`long` in all).
 * Up: he sinks back with his soles flat (`knee`, how far his thighs go back over his shins), pushes off his toes
 * (from `push` to `off`) and hops up and back over the bench's edge, his thighs coming up; he lands on it
 * (`lands`), and his trunk and his shins take up what is left of it. Down: he slides out to the bench's edge,
 * lets his legs down, drops off it and lands feet first (`lands`, his knees at `give`), sinks over them, lowest
 * at `low`, and stands up.
 */
const HOP = {
  long: 1.4,
  knees: [PI / 2 - 0.1, PI / 2 - 0.36] as [number, number],
  knee: 0.92,
  up: { down: 0.24, push: 0.27, off: 0.37, lands: 0.79 },
  down: { edge: 0.4, off: 0.46, give: 0.42, lands: 0.76, low: 0.88 },
};
/** Sunk back over his flat soles, his thighs `k` back over his shins: how far back his root goes, and how far down. */
const squat = (k: number) => ({ k, back: THIGH * sin(k), lift: THIGH * (cos(k) - 1) });
/**
 * Where his root is, `p` of the way up onto the bench (or, `down` of 1, of the way he has still to go down): how
 * far back of where he stands and how high over it (`far` and `up` his seat's), and how far he is sunk over his soles.
 */
function hopAt(p: number, down: number, up: number, far: number): { t: number; k: number; back: number; lift: number } {
  const t = (down ? 1 - p : p) * HOP.long;
  if (down) {
    const { edge, off, give, lands, low } = HOP.down,
      rim = far - (MATIAS_SEAT.front - MATIAS_SEAT.ahead) / S,
      meets = squat(give),
      // (A fall takes as long as it takes: how fast he is when his feet are there.)
      fast = (2 * (meets.lift - up)) / (lands - off);
    if (t < lands)
      return {
        t,
        k: give,
        back: through([[0, far, 0], [edge, rim, -0.35], [off, rim - 0.035, -0.6], [lands, meets.back, -0.1]], t),
        lift: through([[0, up, 0], [off, up, 0], [lands, meets.lift, fast]], t),
      };
    // (His knees take it: he slows as they give, and stands up from there.)
    const sinks = through([[lands, meets.lift, fast], [low, squat(HOP.knee).lift, 0]], t);
    return { t, ...squat(t < low ? Math.acos(1 + sinks / THIGH) : HOP.knee * (1 - smooth(t, low + 0.03, 1.32))) };
  }
  const { down: sunk, push, off, lands } = HOP.up,
    crouch = squat(HOP.knee * smooth(t, 0, sunk)),
    { k, back, lift } = crouch;
  if (t < push) return { t, ...crouch };
  const long = lands - off,
    rise = up + 0.004,
    // (He goes up before he goes back, over the bench's edge and not through it, and comes down on it.)
    fall = 5.6,
    fast = rise / long + (fall * long) / 2;
  return {
    t,
    k,
    back: through([[push, back, 0], [off, back + 0.004, 0.05], [off + 0.15, back + 0.045, 0.6], [lands, far - 0.008, 0.4], [lands + 0.06, far, 0]], t),
    lift: through([[push, lift, 0], [off, -0.004, fast], [lands, up, fast - fall * long], [lands + 0.05, up - 0.008, 0], [lands + 0.17, up, 0]], t),
  };
}
/**
 * The same: his legs. Returns how high his root is over where he stood, how far his trunk leans with it, how far
 * his shoulders dip and how far his head nods after them.
 */
function hopping(j: FigureJoints, p: number, down: number, up: number, far: number) {
  const { t, k, back, lift } = hopAt(p, down, up, far),
    U = HOP.up,
    D = HOP.down,
    // On his soles; off his toes, where they stood; and his thighs along the bench, his shins hanging (and
    // swinging a little as he comes down on it).
    toes = legTo(back + TOE, HIP + lift),
    push = down ? 0 : smooth(t, U.push, U.off),
    fold = down ? 1 - smooth(t, D.edge - 0.12, D.lands - 0.04) : smooth(t, U.off - 0.02, U.lands - 0.06),
    swing = down ? 0 : 0.3 * bump(t, U.lands - 0.16, U.lands + 0.04, U.lands + 0.4);
  for (const i of [0, 1] as const) leg(j, i, mix(mix(-k, toes.a, push), -PI / 2, fold), mix(mix(k, toes.k, push), HOP.knees[i] - swing, fold), 0, (i ? 1 : -1) * 0.07 * fold);
  return down
    ? // (A little forward to slide; and over his knees as they take it.)
      { lift, lean: 0.24 * bump(t, 0.02, 0.44, 0.74) + 0.3 * bump(t, D.lands - 0.04, D.low + 0.03, 1.32), dip: 0.014 * bump(t, D.lands, D.low + 0.04, 1.2), nod: 0.14 * bump(t, D.lands + 0.02, D.low + 0.08, 1.25) }
    : // (Over his knees as he sinks, farther as he goes back over the edge; and again as he lands.)
      { lift, lean: 0.34 * bump(t, 0, U.down, U.lands - 0.1) + 0.24 * bump(t, U.off - 0.04, U.off + 0.16, U.lands + 0.06) + 0.26 * bump(t, U.lands - 0.04, U.lands + 0.11, 1.36), dip: 0.036 * bump(t, U.lands - 0.01, U.lands + 0.1, 1.24), nod: 0.12 * bump(t, U.lands + 0.02, U.lands + 0.15, 1.38) };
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
/**
 * The greens held out to the cuys, kneeling; carried before him; and at the end what is left of them, held down
 * over the grass (`low`: how far over where it comes to lie) with its leaves on it, before he lets it go.
 */
const GREENS = {
  offer: { ...place([-0.046, 0.432, 0.206], aim([0, 0, 1], [0.13, -0.5, 1], [0, 1, 0], [0, 1, 0.3])), bend: [-0.9, -0.2, -0.3] as V3 },
  carry: { ...inHand([-0.108, 0.45, 0.122], aim([0, 0, 1], [0.12, 0.62, 0.8], [0, 1, 0], [0, 0.8, -0.6]), MATIAS_HOLDS.greens), bend: [-0.9, -0.55, -0.25] as V3 },
  low: { over: 0.16, tip: 0.8, bend: [-0.9, -0.1, -0.2] as V3 },
};
/**
 * How he takes them out of the barrow, `p` of the way through it: he leans over it (`down`; `over`: ahead and
 * round), his hand after him over its rim (`reach`, some way `above` it) and down among the leaves (`heap`: how
 * far ahead of him and to his left as he stands before it, and how high over the ground); his fingers close; and
 * he draws a bunch out of the heap (`open`: how much of it is out), up and back to him on an arc (`arc`).
 */
const GATHER = {
  heap: [0.38, -0.03, 0.43] as V3,
  over: [0.7, 0.3] as [number, number],
  bend: [-0.8, 0.5, -0.4] as V3,
  arc: 0.13,
  down: (p: number) => smooth(p, 0, 0.38),
  reach: (p: number) => smooth(p, 0.13, 0.4),
  above: (p: number) => 0.06 * (1 - smooth(p, 0.24, 0.38)),
  close: (p: number) => smooth(p, 0.36, 0.48),
  draw: (p: number) => smooth(p, 0.48, 1),
  open: (p: number) => smooth(p, 0.47, 0.74),
};
/** How he lays the rest of them on the grass, `p` of the way through it: down with it, leaning over (`over`); his fingers open; it falls the last of the way; and his hand comes back. (`thick`: from the grass to the middle of its stems, lying there.) */
const LAYING = {
  over: 0.58,
  thick: 0.046,
  down: (p: number) => smooth(p, 0, 0.42),
  open: (p: number) => smooth(p, 0.42, 0.53),
  fall: (p: number) => smooth(p, 0.49, 0.68),
  back: (p: number) => smooth(p, 0.54, 1),
};
/** How far they draw the greens after them with a tug (MatiasMoment's `tug`), out and down, and how far he leans after (so his arm keeps its bend). */
const TUG = { out: 0.018, down: 0.006, lean: 0.06 };
/**
 * His camera: in the pocket on his side, under his arm (`side`: its stick slid in and folded small, `small` of
 * itself, lying along the inside of his forearm, wholly in his waistcoat); drawn out from under his arm and round
 * his side (`arc`: how far out it swings) to before him (`round`); and held up before his right shoulder (`held`).
 */
const FILM = {
  side: { ...place([-0.095, 0.43, 0.036], aim([0, 1, 0], [0.16, 0.72, -0.68], MATIAS_HOLDS.camera.palm, [-1, 0, 0])), bend: [-0.45, 0.1, -0.9] as V3 },
  round: { ...place([-0.185, 0.5, 0.2], aim([0, 1, 0], [-0.05, 1, -0.1], MATIAS_HOLDS.camera.palm, [-0.95, 0, -0.3])), bend: [-0.95, -0.4, -0.1] as V3 },
  held: { ...place([-0.176, 0.66, 0.19], aim([0, 1, 0], [-0.07, 1, 0.09], [0, 0, 1], [0.1, 0, 1])), bend: [-0.9, -0.9, -0.1] as V3 },
  small: 0.64,
  arc: 0.07,
};
/** His left hand on his left knee as he kneels; and `back` up the thigh as he turns to his left, that shoulder drawing away. */
const ON_KNEE = { hand: [0.094, 0.397, 0.149] as V3, back: [0.103, 0.4, 0.082] as V3, bend: [0.9, -0.1, -0.3] as V3 };
/**
 * His head: it looks where he looks (MatiasMoment's `look` and `nod`), whatever his trunk does, as far as a neck
 * goes: `turn` to either side, `up` and `down`. `level` his eyes' way as he walks (on the ground some way
 * ahead); `lead` how many seconds his head is ahead of his feet as he turns, and `most` how far; `eyes` how high
 * they are over the cuys' heads, kneeling, and `bends` how much of the way down to them is his neck's.
 */
const GAZE = { turn: 0.65, up: 0.3, down: 0.42, level: 0.05, lead: 0.2, most: 0.5, eyes: 0.53, bends: 0.42 };
/** How far he bends his head to what is `off` away on the grass. */
const downTo = (off: number) => GAZE.bends * atan2(GAZE.eyes, off);
/** Filming, when he looks past the camera down at the cuys' square (seconds from when he starts); and playing, when he looks up from his strings (from when he starts), and to where: a bearing and a distance from the plaza (the square, the head of the ramp, the houses to either side); `up` and `strings` how far down he looks then and between. */
const GLANCES = {
  film: [[1.6, 5.4], [8.2, 12], [15, 18.6], [21.6, 24.8]],
  play: [[6.2, 10.4, 0.165, 5.5], [14.6, 18.4, 0.212, 6.55], [22.6, 26.8, 0.5, 6.6], [31.4, 35.4, -0.06, 6.6]],
  up: 0.05,
  strings: 0.27,
};
/** The bass as he plays it (in his body's frame), and where his hands go on it: his left between `from` and `to` up the neck. */
const PLAYS: Place = place(MATIAS_PLAYS.at, new T.Quaternion(...MATIAS_PLAYS.turn).normalize()),
  STRINGS = { bend: [-0.8, 0.5, -0.3] as V3 },
  NECK = { from: 0.2, to: 0.312, rest: 0.29 };
/**
 * Where his bass lies on the bench, about his seat (the rig's units, x to his left seated, z ahead): on its back
 * by the bench's front edge, its neck to the west, so that coming to the bench from the west he has the neck by
 * his left hand; `grip` how far up the neck he takes it.
 */
const LYING = { x: 0.325, z: -0.035, grip: 0.29 };
/**
 * How he takes it, `b` of the way: his hand up before him (`clear`: it hangs lower than the bench's top, and by its
 * edge) and over to the neck (`hand`), leaning over to it (`over`: ahead and to his right); then up off the bench and
 * round before him as he turns to sit (`lift`), on an arc (`arc`: up, most of it at once, so that its body
 * clears the boards as it tips, and out), his hand going round the neck from over it to under and behind it
 * (`round`: the angles about it, from the way its strings' edge looks); his right hand to the strings
 * (`pluck`); and his fingers closed (`close`).
 */
const TAKE = {
  over: [0.06, -0.16] as [number, number],
  clear: [0.13, 0.55, 0.14] as V3,
  arc: [0.08, 0.03] as [number, number],
  round: [0.4, -2.43] as [number, number],
  bends: [[0.15, -0.5, -0.8], [0.5, 0.2, -0.8], [0.5, -0.9, 0]] as [V3, V3, V3],
  raise: (b: number) => smooth(b, 0, 0.13),
  hand: (b: number) => smooth(b, 0.06, 0.24),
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
/** The fingers of a hold, `closed` of the way round it: they close out of his palm, where they are `least` of themselves (or nothing, if the thing goes on without them). */
const PALMS = { greens: v3(palmOf(MATIAS_HOLDS.greens)), camera: v3(palmOf(MATIAS_HOLDS.camera)), neck: v3(palmOf(MATIAS_HOLDS.neck)), pluck: v3(MATIAS_PLUCK) };
const closing = (p: T.Vector3, palm: T.Vector3, closed: number, least = 0.45) => (closed < 1 ? p.sub(palm).multiplyScalar(mix(least, 1, closed)).add(palm) : p);

/**
 * One moment of his day: where he is, and everything that moves of him, each a number that goes from one act
 * to the next without a jump (so a moment and the still pose he settles into mix number by number):
 * - `x`, `z` and `heading`: his root's place in the island and the way he faces;
 * - `legs` and the `ground` under each boot; `swing` and `tip` how far his arms swing with his steps and how he
 *   tips from foot to foot, `pace` how much of a full stride he goes at, `slope` how steeply his way goes up;
 * - `kneel`, `sit`: how far down on his knee, and up on the bench (`down`, 1, on his way off it again);
 * - `look` and `nod`: which way he looks, off the way he faces (to his left) and down from level;
 * - `greens` (from in his barrow, 0, to carried before him, 1), `offer` (to held out, kneeling), `turn` how far
 *   round he leans them, `nudge` how he shakes them and `tug` how they are pulled at; `eaten` how long the cuys
 *   have been at them (seconds: cuy-feeding says what is left), and `laid` (to what is left lying on the grass, 1);
 * - `film` (from in his waistcoat, 0, to held up, 1), `pan` how he turns with it;
 * - `bass` (from lying on the bench, 0, to in his hands, 1), `strap` how far it is over his shoulder and round
 *   him, `beat` where he is in his tune and `play` how much he plays.
 */
type MatiasMoment = {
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
  down: number;
  look: number;
  nod: number;
  greens: number;
  offer: number;
  eaten: number;
  laid: number;
  turn: number;
  nudge: number;
  tug: number;
  film: number;
  pan: number;
  bass: number;
  strap: number;
  beat: number;
  play: number;
};
/** Where he is in his day: at one of his three activities, or walking between. */
type MatiasStation = 'feed' | 'film' | 'play' | 'walk';
const MOVING = ['x', 'z', 'swing', 'tip', 'pace', 'slope', 'kneel', 'sit', 'down', 'look', 'nod', 'greens', 'offer', 'eaten', 'laid', 'turn', 'nudge', 'tug', 'film', 'pan', 'bass', 'strap', 'beat', 'play'] as const;

/** His tune: its `tempo` (beats a minute), the places his left hand goes up the neck (one a bar of four beats: how far from NECK.from to NECK.to), how far the strings go under his fingers, his foot's tap (his left; the right half as far, off the beat), and his shoulders' nod and sway. */
const MATIAS_TUNE = { tempo: C.ZOO_TEMPO, bars: [0.75, 0.75, 0.2, 0.45, 0.75, 1, 0.2, 0.5], pluck: 0.013, foot: 0.3, nod: 0.04, sway: 0.05 };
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
 * What a pose needs of the island: where his hand takes the greens out of the barrow (`heap`) and where he lays
 * the rest of them (`rest`); the floor's heights where he stands before he kneels and where he kneels
 * (`knees`) and where he stands before the bench (`stood`); how high over that and how far back of it his root
 * is when he sits (`seated` and `far`, the rig's units); and the bass on the bench, in the island (`bassAt`) and
 * as he sees it, standing before the bench and facing east (`lying`, the rig's units).
 */
type MatiasPlaces = { heap: Place; rest: Place; knees: [number, number]; stood: number; seated: number; far: number; bassAt: Place; lying: Place };
/**
 * Pose him for a moment `m`, from nothing else: every joint and prop any pose moves is set on each call.
 * Returns his root's height in the island: his soles say how high it is.
 */
function poseMatias({ joints: j, props }: MatiasFigure, m: MatiasMoment, places: MatiasPlaces): number {
  atEase(j);
  props.greens.visible = props.camera.visible = false;
  props.strap.visible = true;
  let y: number,
    pitch = 0,
    yaw = 0,
    roll = 0,
    beat = 0,
    after = 0,
    out: V3 = [0, 0, 0];
  // His legs: down on his knee, up on the bench, or walking and turning.
  const W = MATIAS_WALK,
    U = MATIAS_TUNE;
  if (m.kneel > 0) y = mix(places.knees[0], places.knees[1], smooth(m.kneel, 0, 1)) + kneeling(j, m.kneel) * S;
  else if (m.sit > 0) {
    const hop = hopping(j, m.sit, m.down, places.seated, places.far);
    y = places.stood + hop.lift * S;
    pitch = hop.lean;
    after = hop.nod;
    out = [0, -hop.dip, 0];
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
  // His trunk: over the barrow for the greens, down to the cuys, up with the camera, over the bench for his bass and back into his tune.
  if (m.greens > 0 && m.greens < 1) {
    const over = GATHER.down(m.greens) * (1 - smooth(m.greens, 0.5, 0.94));
    pitch += GATHER.over[0] * over;
    yaw += GATHER.over[1] * over;
    out = [0, 0, 0.02 * over];
    // (His left arm hangs as he leans.)
    j.arms[1].rotation.x -= 0.85 * GATHER.over[0] * over;
  }
  const onKnee = smooth(m.kneel, 0.3, 1),
    lifted = TAKE.lift(m.bass);
  if (m.kneel > 0) {
    pitch = mix(0, mix(0.14, 0.2, m.offer) + 0.012 * m.nudge + TUG.lean * m.tug + LAYING.over * LAYING.down(m.laid) * (1 - LAYING.back(m.laid)), onKnee) + 0.22 * sin(PI * smooth(m.kneel, 0, 1)) * (1 - onKnee);
    yaw = m.turn * m.offer;
    out = mixV(out, [0.012, -0.004, 0.044], onKnee);
  }
  if (m.film > 0) {
    pitch += 0.012 * m.film;
    yaw += m.pan;
    out = mixV(out, [0, 0.006, 0.02], m.film);
  }
  if (m.bass > 0) {
    // (His hand up first, then over with him.)
    const over = smooth(m.bass, 0.05, 0.25) * (1 - smooth(m.bass, 0.26, 0.7));
    beat = U.nod * m.play * (tapping(m.beat) - 0.4);
    pitch += TAKE.over[0] * over + 0.06 * lifted + beat;
    roll += TAKE.over[1] * over + U.sway * m.play * sin((PI * m.beat) / 2);
    yaw += 0.05 * m.play * sin((PI * m.beat) / 4);
    out = mixV(mixV(out, [0, 0, 0.03], over), [0.02, 0.002 + out[1], 0.052], lifted);
  }
  trunk(j, pitch, yaw, roll, out);
  // His head: to where he looks (the beat goes on into it).
  const N = GAZE;
  j.head.quaternion.setFromEuler(euler.set(T.MathUtils.clamp(m.nod - pitch + beat, -N.up, N.down) + 1.3 * beat + after, T.MathUtils.clamp(m.look - yaw, -N.turn, N.turn), -0.5 * roll, 'YXZ'));
  if (m.kneel > 0) toward(j, 1, a1.set(...mixV(ON_KNEE.hand, ON_KNEE.back, smooth(yaw, 0.05, 0.5))), ON_KNEE.bend, smooth(m.kneel, 0.45, 0.95));
  // The greens: out of the barrow (they grow out of the heap as he draws them from it), carried, held out; and the rest on the grass.
  if (m.greens > 0) {
    const G = GREENS,
      here = (p: Place) => seenFrom(p, m.x, y, m.z, m.heading),
      drawn = GATHER.draw(m.greens),
      carried = drawn < 1 ? between(here(places.heap), onTrunk(j, G.carry), drawn) : onTrunk(j, G.carry),
      offered = turned(G.offer, m.turn);
    carried.p.y += GATHER.arc * sin(PI * drawn);
    offered.p.add(a1.set(0, 0, TUG.out * m.tug).applyQuaternion(offered.q)).y += 0.01 * m.nudge - TUG.down * m.tug;
    const stems = stemsAt(m.eaten);
    let at = between(carried, offered, m.offer),
      bend = mixV(mixV(GATHER.bend, G.carry.bend, drawn), G.offer.bend, m.offer),
      holding = GATHER.reach(m.greens);
    if (m.laid > 0) {
      const lies = here(places.rest);
      lies.p.y += LAYING.thick * stems;
      const low: Place = { p: lies.p.clone(), q: lies.q.clone().multiply(new T.Quaternion().setFromAxisAngle(a1.set(1, 0, 0), G.low.tip)) };
      low.p.y += G.low.over;
      at = between(at, low, LAYING.down(m.laid));
      bend = mixV(bend, G.low.bend, LAYING.down(m.laid));
      holding = 1 - LAYING.back(m.laid);
      if (holding > 0) toward(j, 0, pointOf(at, palmOf(MATIAS_HOLDS.greens)), bend, holding);
      at = between(at, lies, LAYING.fall(m.laid));
    } else {
      const palm = pointOf(at, palmOf(MATIAS_HOLDS.greens));
      palm.y += GATHER.above(m.greens);
      toward(j, 0, palm, bend, holding);
    }
    const closed = GATHER.close(m.greens) * (1 - LAYING.open(m.laid)),
      open = max(1e-3, GATHER.open(m.greens));
    if (GATHER.close(m.greens) > 0) {
      put(props.greens, at);
      const left = Array.from({ length: LEAVES }, (_, k) => leafAt(k, m.eaten));
      movePieces(props.greens, [open, closed, stems, ...left], (p, piece, row) => {
        if (piece === PIECES.greens.fist) return closing(p, PALMS.greens, closed, m.laid ? 0 : undefined);
        return bitten(p, row, (k) => left[k]).multiplyScalar(open * stems);
      });
    }
  }
  // The camera: from under his arm round his side, up, and its stick drawn out.
  if (m.film > 0) {
    const F = FILM,
      out = smooth(m.film, 0.26, 0.62),
      up = smooth(m.film, 0.5, 0.94),
      by = between(F.side, F.round, out);
    by.p.x -= F.arc * sin(PI * out);
    const held = between(onTrunk(j, by), turned(F.held, yaw), up);
    toward(j, 0, pointOf(held, palmOf(MATIAS_HOLDS.camera)), mixV(mixV(F.side.bend, F.round.bend, out), F.held.bend, up), smooth(m.film, 0, 0.26));
    if (m.film > 0.25) {
      put(props.camera, held);
      const drawn = CAMERA.draw * (1 - smooth(m.film, 0.62, 1)),
        closed = smooth(m.film, 0.25, 0.4),
        size = mix(F.small, 1, smooth(m.film, 0.28, 0.62));
      movePieces(props.camera, [drawn, closed, size], (p, piece) => {
        if (piece === PIECES.camera.fist) return closing(p, PALMS.camera, closed);
        if (piece === PIECES.camera.head || (piece === PIECES.camera.stick && p.y > 0.1)) p.y -= drawn;
        return p.multiplyScalar(size);
      });
    }
  }
  if (m.bass > 0) takeBass({ joints: j, props } as MatiasFigure, m, places.lying);
  return y;
}
/** The strap's rows at a moment, in the bass's frame: where the middle of each is, and how it is turned. */
type StrapRows = { p: T.Vector3[]; q: T.Quaternion[] };
/**
 * The bass's strap: a woven band, as long from first to last, fast to the bass at its horn and its tail. As the
 * bass lies on the bench it hangs over the front edge between them (`clear` of the wood); in his hands it hangs
 * under it in a loop, one side of it `apart` before the other, leaning `back` to his shins from the stones that
 * stand before the bench; until he wears it, as it was made. It goes round him row after row from the horn on,
 * each going for `goes` of the time, behind the bass and out over his shoulder. `on`: when, in seconds from when
 * he starts to sit down; and `off`, from when he stands again.
 */
const STRAP = { clear: 0.02, apart: 0.035, back: 0.5, goes: 0.5, on: [-0.55, 0.32] as [number, number], off: [-0.4, 0.5] as [number, number] };
/** A line with the strap's rows on it, as far apart from one end to the other, its pattern looking to `face`. */
function rowsOn(line: T.Vector3[], face: T.Vector3): StrapRows {
  const far = line.map(() => 0),
    p: T.Vector3[] = [];
  for (let i = 1; i < line.length; i++) far[i] = far[i - 1] + line[i].distanceTo(line[i - 1]);
  for (let r = 0, i = 1; r <= STRAP_ROWS; r++) {
    const d = (far[far.length - 1] * r) / STRAP_ROWS;
    while (i < line.length - 1 && far[i] < d) i++;
    p.push(line[i - 1].clone().lerp(line[i], min(1, (d - far[i - 1]) / (far[i] - far[i - 1]))));
  }
  const q = p.map((_, r) => {
    const back = p[max(0, r - 1)].clone().sub(p[min(STRAP_ROWS, r + 1)]).normalize(),
      up = face.clone().addScaledVector(back, -back.dot(face)).normalize();
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(up, back), up, back));
  });
  return { p, q };
}
/** A band `long` from one point to another, hanging `down`, rounder at its foot than a rope, one side of it `apart` before the other (`ahead`): a line of it. */
function hanging(from: T.Vector3, to: T.Vector3, down: T.Vector3, long: number, ahead?: T.Vector3, apart = 0) {
  const n = 24,
    chord = to.clone().sub(from),
    [falls, goes] = [chord.dot(down), ahead ? chord.dot(ahead) : 0],
    aside = max(0, chord.lengthSq() - falls * falls - goes * goes) / (n * n),
    sag = (s: number) => 1 - abs(2 * s - 1) ** 2.5,
    bow = (s: number) => apart * sin(2 * PI * s),
    /** How long it is, `deep` as it hangs. */
    of = (deep: number) => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += Math.sqrt(aside + (falls / n + deep * (sag((i + 1) / n) - sag(i / n))) ** 2 + (goes / n + bow((i + 1) / n) - bow(i / n)) ** 2);
      return sum;
    };
  let [least, most] = [0, long];
  for (let k = 0; k < 14; k++) {
    const deep = (least + most) / 2;
    if (of(deep) < long) least = deep;
    else most = deep;
  }
  return Array.from({ length: n + 1 }, (_, i) => {
    const p = from.clone().addScaledVector(chord, i / n).addScaledVector(down, least * sag(i / n));
    return ahead ? p.addScaledVector(ahead, bow(i / n)) : p;
  });
}
/** The strap's rows with the bass at a place (`down` and `ahead` there, in its frame), `lifted` off the bench and the strap `worn` so far. */
function strapRows(strap: T.Object3D, down: T.Vector3, ahead: T.Vector3, lifted: number, worn: number): StrapRows {
  const { middles, turns, long } = strap.userData as { middles: T.Vector3[]; turns: T.Quaternion[]; long: number },
    [horn, tail] = [middles[0], middles[STRAP_ROWS]];
  // On the bench (its boards' top at `top`, their front edge at `edge`): from the horn over the edge, from the tail along the boards to it, and down before it.
  const lies = (strap.userData.lies ??= (() => {
    const top = -BASS.thick / 2,
      edge = (MATIAS_SEAT.front - MATIAS_SEAT.ahead) / S - LYING.z,
      at = (x: number, y: number, z: number) => new T.Vector3(x, y, top + z),
      fromHorn = [horn, at(horn.x + 0.003, edge, 0.05), at(horn.x + 0.005, edge + STRAP.clear, 0)],
      toTail = [at(tail.x - 0.005, edge + STRAP.clear, 0), at(tail.x - 0.004, edge - 0.02, 0.012), at(tail.x, tail.y + 0.05, 0.012), tail],
      over = [fromHorn, toTail].reduce((sum, way) => way.reduce((s, p, i) => s + (i ? p.distanceTo(way[i - 1]) : 0), sum), 0),
      line = [...fromHorn.slice(0, -1), ...hanging(fromHorn[2], toTail[0], new T.Vector3(0, 0, -1), long - over), ...toTail.slice(1)];
    return rowsOn(new T.CatmullRomCurve3(line, false, 'centripetal').getPoints(120), new T.Vector3(0, 1, 1));
  })()) as StrapRows;
  if (lifted <= 0) return lies;
  // (Its pattern looks ahead and up, whichever way the bass is turned.)
  const hangs = down.clone().addScaledVector(ahead, -STRAP.back * smooth(lifted, 0.25, 0.5)).normalize(),
    before = ahead.clone().addScaledVector(hangs, -ahead.dot(hangs)).normalize(),
    loop = rowsOn(hanging(horn, tail, hangs, long, before, STRAP.apart), ahead.clone().sub(down)),
    free = smooth(lifted, 0.02, 0.4);
  for (let r = 0; r <= STRAP_ROWS; r++) {
    const on = smooth(worn, ((1 - STRAP.goes) * r) / STRAP_ROWS, ((1 - STRAP.goes) * r) / STRAP_ROWS + STRAP.goes);
    loop.p[r].lerpVectors(lies.p[r], loop.p[r], free).lerp(middles[r], on);
    loop.q[r].slerpQuaternions(lies.q[r], loop.q[r], free).slerp(turns[r], on);
  }
  return loop;
}
/** Set the strap: its rows, and on it the fingers of his two hands (`closed` on the neck and the strings, `slide` up the neck and `stroke` over the strings). (`lifted` as he turns from facing along the bench to sit on it: so the bench's front is ahead of him.) */
function setStrap(strap: T.Object3D, held: Place, lifted: number, worn: number, closed = 0, slide = 0, stroke = 0) {
  const { middles, turns } = strap.userData as { middles: T.Vector3[]; turns: T.Quaternion[] },
    P = PIECES.strap,
    // (On him, or on the bench, it does not hang.)
    loose = lifted > 0 && worn < 1,
    into = held.q.clone().invert(),
    aside = ((1 - lifted) * PI) / 2,
    down = new T.Vector3(0, -1, 0).applyQuaternion(into),
    ahead = new T.Vector3(-sin(aside), 0, cos(aside)).applyQuaternion(into);
  // (Worked out only if something of it has moved.)
  let rows: StrapRows | null = null;
  movePieces(strap, [closed, slide, stroke, lifted, worn, ...(loose ? down.toArray() : [0, 0, 0])], (p, piece, row, n) => {
    if (piece === P.neck) closing(p, PALMS.neck, closed, 0).x += slide;
    else if (piece === P.pluck) closing(p, PALMS.pluck, closed, 0).y += stroke;
    else if (worn < 1) {
      if (!rows) {
        rows = strapRows(strap, down, ahead, lifted, worn);
        rows = { p: rows.p, q: rows.q.map((q, r) => q.clone().multiply(turns[r].clone().invert())) };
      }
      p.sub(middles[row]).applyQuaternion(rows.q[row]).add(rows.p[row]);
      n.applyQuaternion(rows.q[row]);
    }
  });
}
/** The bass from the bench into his hands (its neck in his left: it goes where that hand takes it, round before him), its strap round him, and his hands on it as he plays. */
function takeBass({ joints: j, props }: MatiasFigure, m: MatiasMoment, lying: Place) {
  const w = TAKE.lift(m.bass),
    plays = onTrunk(j, PLAYS),
    grip = [LYING.grip, 0, 0],
    held: Place = { p: pointOf(lying, grip).lerp(pointOf(plays, grip), w), q: lying.q.clone().slerp(plays.q, w) };
  held.p.y += TAKE.arc[0] * sin(PI * Math.sqrt(w));
  held.p.z += TAKE.arc[1] * sin(PI * w);
  held.p.sub(v3(grip).applyQuaternion(held.q));
  put(props.bass, held);
  // His left hand: onto the neck from over it, and round behind it as it comes up before him; up and down it as he plays.
  const N = MATIAS_HOLDS.neck,
    closed = TAKE.close(m.bass),
    slide = mix(LYING.grip, mix(NECK.rest, mix(NECK.from, NECK.to, fretting(m.beat)), m.play), closed) - N.at[0],
    round = mix(TAKE.round[0], TAKE.round[1], smooth(w, 0.05, 0.95)),
    [py, pz] = [cos(round) * hypot(N.palm[1], N.palm[2]), sin(round) * hypot(N.palm[1], N.palm[2])],
    off = palmOf(N)[1] / N.palm[1],
    palm = pointOf(held, [N.at[0] + slide, N.at[1] + py * off, N.at[2] + pz * off]);
  palm.lerp(a1.set(...TAKE.clear), 1 - TAKE.hand(m.bass));
  toward(j, 1, palm, mixV(mixV(TAKE.bends[0], TAKE.bends[1], TAKE.hand(m.bass)), TAKE.bends[2], smooth(w, 0.1, 0.8)), TAKE.raise(m.bass));
  // His right on the strings, plucking twice a beat.
  const stroke = MATIAS_TUNE.pluck * m.play * (tapping(m.beat * 2) - 0.5);
  toward(j, 0, pointOf(held, [MATIAS_PLUCK[0], MATIAS_PLUCK[1] + stroke, MATIAS_PLUCK[2]]), STRINGS.bend, TAKE.pluck(m.bass));
  setStrap(props.strap, held, w, m.strap, closed, slide, stroke);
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
const MATIAS_GAIT: DayGait = { speed: 0.8, stride: 2 * MATIAS_WALK.step * S, ease: 1.0, turn: 1.15, minTurn: 0.55 };
const MATIAS_PACE: DayGait = { ...MATIAS_GAIT, speed: 0.22, stride: 2 * 0.155 * S, ease: 0.9 };
/**
 * His acts' seconds. `gather` at the barrow, taking the greens out of it (from `soon` before he stands there);
 * `feed` kneeling with them, `kneel` down or up; `out` the camera from his pocket (as he walks) and `away` back into it; `stop` standing over the square, filming; `take` his bass from
 * the bench (turning to sit) or back onto it; `sit` up onto the bench or down; `play` his tune, `ease` how
 * long he takes into it and out.
 */
const MATIAS_TIMES = { gather: 2, soon: 0.3, feed: FEED, kneel: 1.7, out: 2.6, away: 1.9, stop: 7, take: 2.4, sit: HOP.long, play: 39, ease: 1.2 };
/** Where he puts a boot down: its middle, the way it points (its heading, and its sine and cosine), and the floor there: its height and its slope along the boot. */
type Print = { x: number; z: number; to: number; s: number; c: number; h: number; g: number };
/** One stretch of his day, from `t0` to `t1` seconds into it, at a station. */
type MatiasAct = { t0: number; t1: number; station: MatiasStation } & (
  | { kind: 'feed' }
  | { kind: 'gather'; x: number; z: number; heading: number }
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
function matiasDayOf(site: MatiasSite) {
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
  const home = now.t,
    facing = now.heading;
  add(M.gather, { kind: 'gather', station: 'feed', x: up[0], z: up[1], heading: facing });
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
    // His props' own times: the greens out of the barrow as he comes to it, and there until they are eaten; the camera out before he films, away after.
    greens = { from: home - M.soon, to: home + M.gather, gone: GREENS_GO.rest[1] },
    film = { from: filming - M.out - 0.4, to: filming - 0.4, away: filmed + 0.25 };

  /* The greens: in the barrow, their leaves pointing on into the heap; and the rest of them on the grass to the left of his knee, before the cuys, lying on its twine. */
  const [ahead, left, high] = GATHER.heap,
    into = at(...up, facing, ahead * S, left * S),
    heapHold = inHand([0, 0, 0], new T.Quaternion().setFromAxisAngle(Y, facing).multiply(aim([0, 0, 1], [0.05, -0.05, 1], [0, 1, 0], [0, 1, 0])), MATIAS_HOLDS.greens),
    laidAt = at(feed.x, feed.z, feed.heading, 0.34 * S, 0.075 * S),
    heap: Place = { p: new T.Vector3(into[0], floor(...up) + high * S, into[1]).addScaledVector(heapHold.p, S), q: heapHold.q },
    rest: Place = { p: new T.Vector3(laidAt[0], floor(...laidAt), laidAt[1]), q: new T.Quaternion().setFromAxisAngle(Y, feed.heading + 0.62) };

  /* The bass on the bench: its back on the wood, its neck to the west, face up. */
  const lies = at(seat.x, seat.z, seat.heading, LYING.z * S, LYING.x * S),
    stood = floor(...before),
    bassAt: Place = {
      p: new T.Vector3(lies[0], seat.top + (BASS.thick / 2) * S, lies[1]),
      q: new T.Quaternion().setFromAxisAngle(Y, seat.heading).multiply(new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(-1, 0, 0), new T.Vector3(0, 0, 1), Y))),
    },
    places: MatiasPlaces = { heap, rest, knees: [floor(...up), floor(feed.x, feed.z)], stood, seated: (seat.top - stood) / S + THIGH_R - HIP, far: hypot(before[0] - seat.x, before[1] - seat.z) / S, bassAt, lying: seenFrom(bassAt, before[0], stood, before[1], east) };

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
  /** As he feeds them: he leans the greens to each that pulls at them, feels it tug, shakes them a little between, and looks from one to the next (cuy-feeding's table): still at both ends. */
  const feeding = (t: number) => {
    const { way, off } = lookAt(t);
    return { turn: leanAt(t), tug: tugAt(t), nudge: span(t, 0.6, M.feed - 0.4, 0.8) * sin(t * 4.4) * max(0, sin(t * 0.83)) ** 2, look: way, nod: downTo(off) };
  };
  /** Which way he faces at a time of his day. */
  const faces = (time: number) => {
    const tt = ((time % period) + period) % period,
      act = acts.find((a) => tt < a.t1) ?? acts[acts.length - 1],
      into = tt - act.t0,
      share = into / (act.t1 - act.t0);
    if (act.kind === 'turn') return mix(act.from, act.to, smoothstep(share));
    if (act.kind === 'walk') return along(act.way, walkProgress(act.length, into, act.gait ?? G).along).heading;
    if (act.kind === 'take') return mix(east, seat.heading, TAKE.lift(act.up ? share : 1 - share));
    return act.kind === 'stop' || act.kind === 'gather' ? act.heading : act.kind === 'sit' || act.kind === 'play' ? seat.heading : feed.heading;
  };
  /** Which way it is from him to a place, off the way he faces. */
  const wayTo = (x: number, z: number, heading: number, [px, pz]: XZ) => angleDiff(atan2(px - x, pz - z), heading);
  const square = C.polar(C.TOWN.square.phi, C.TOWN.square.r),
    ups = GLANCES.play.map(([a, b, phi, r]) => ({ a, b, to: wayTo(seat.x, seat.z, seat.heading, C.polar(phi, r)) }));
  /** Where he looks as he plays, `t` seconds into it: at his left hand on the neck, and up over the town now and then. */
  const overStrings = (t: number, play = 0) => {
    let look = 0.21 + 0.2 * play * (fretting(beats(t)) - 0.75),
      nod = GLANCES.strings;
    for (const { a, b, to } of ups) {
      const e = span(t, a, b, 0.6);
      look = mix(look, to, e);
      nod = mix(nod, GLANCES.up, e);
    }
    return { look, nod };
  };
  /** How far his strap is round him, `into` his taking the bass or his sitting down with it, or his getting up or laying it back. */
  const wearing = (act: { kind: 'take' | 'sit'; up: boolean }, into: number) => {
    const t = into - (act.kind === 'take' && act.up ? M.take : act.kind === 'sit' && !act.up ? M.sit : 0),
      [a, b] = act.up ? STRAP.on : STRAP.off,
      p = T.MathUtils.clamp((t - a) / (b - a), 0, 1);
    return act.up ? p : 1 - p;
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
      m: MatiasMoment = { station: act.station, x: up[0], z: up[1], heading: feed.heading, legs: [[0, 0, 0], [0, 0, 0]], ground: [[0, 0, 0], [0, 0, 0]], swing: 0, tip: 0, pace: 0, slope: 0, kneel: 0, sit: 0, down: 0, look: 0, nod: GAZE.level, greens: 0, offer: 0, eaten: 0, laid: 0, turn: 0, nudge: 0, tug: 0, film: 0, pan: 0, bass: 0, strap: 0, beat: 0, play: 0 },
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
        Object.assign(m, { x: feed.x, z: feed.z, kneel: 1, offer: 1, ...feeding(into) });
        break;
      case 'kneel': {
        const p = act.up ? 1 - share : share;
        [m.x, m.z] = kneelAt(p);
        Object.assign(m, { kneel: p, offer: smoothstep((p - 0.45) / 0.55), turn: act.up ? leanAt(M.feed) : 0, nod: mix(GAZE.level, downTo(lookAt(0).off), smoothstep((p - 0.2) / 0.8)) });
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
      case 'gather':
        Object.assign(m, { x: act.x, z: act.z, heading: act.heading });
        break;
      case 'take': {
        const p = act.up ? share : 1 - share;
        [m.x, m.z] = before;
        turning(east, seat.heading, TAKE.lift(p));
        // (His eyes on it from when he bends to it: at his left, then round before him.)
        const { look, nod } = overStrings(0);
        Object.assign(m, { bass: p, look: mix(0.6 * smooth(p, 0, 0.18), look, smooth(p, 0.28, 0.85)), nod: mix(GAZE.level, nod, smooth(p, 0, 0.18)), strap: wearing(act, into) });
        break;
      }
      case 'sit': {
        const p = act.up ? share : 1 - share,
          down = act.up ? 0 : 1,
          back = hopAt(p, down, places.seated, places.far).back / places.far;
        Object.assign(m, { x: mix(before[0], seat.x, back), z: mix(before[1], seat.z, back), heading: seat.heading, sit: p, down, bass: 1, strap: wearing(act, into), ...overStrings(0) });
        break;
      }
      case 'play': {
        const play = span(into, 0.15, M.play - 0.1, M.ease);
        Object.assign(m, { x: seat.x, z: seat.z, heading: seat.heading, sit: 1, bass: 1, strap: 1, beat: beats(into), play, ...overStrings(into, play) });
        break;
      }
    }
    // (Standing still; and in the one moment in which he begins to kneel down or to hop up, on his feet yet.)
    if (act.kind === 'stop' || act.kind === 'gather' || ((act.kind === 'kneel' || act.kind === 'sit') && !m.kneel && !m.sit)) m.ground = stand(m.x, m.z, m.heading);
    // The greens and the camera, whatever his legs are doing.
    if (tt >= greens.from) {
      m.greens = min(1, (tt - greens.from) / (greens.to - greens.from));
      m.nod = mix(m.nod, 0.62, GATHER.down(m.greens) * (1 - smooth(m.greens, 0.62, 1)));
    } else if (tt < greens.gone) Object.assign(m, { greens: 1, eaten: tt, laid: T.MathUtils.clamp((tt - GREENS_GO.laid[0]) / (GREENS_GO.laid[1] - GREENS_GO.laid[0]), 0, 1) });
    if (tt > film.from && tt < film.away + M.away) {
      m.film = min(1, (tt - film.from) / (film.to - film.from), 1 - (tt - film.away) / M.away);
      const t = tt - filming;
      m.pan = (-0.12 * smoothstep(t / 2) + 0.16 * sin(t * 0.5) * smoothstep((t - 1) / 3)) * smoothstep((film.away - tt) / 1.5);
      // (He looks where it does; and now and then past it, down at their square.)
      const e = GLANCES.film.reduce((s, [a, b]) => s + span(t, a, b, 0.6), 0);
      m.look = mix(m.pan, wayTo(m.x, m.z, m.heading, square), e);
      m.nod = mix(m.nod, 0.24, e);
    }
    // At every turn his head goes first.
    m.look += T.MathUtils.clamp(angleDiff(faces(tt + GAZE.lead), faces(tt)), -GAZE.most, GAZE.most);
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
    Object.assign(m, { legs: [[0, 0, 0], [0, 0, 0]], swing: 0, tip: 0, pace: 0, slope: 0, nudge: 0, play: 0, greens: nearer(m.greens), laid: nearer(m.laid), film: nearer(m.film) });
    if (m.kneel > 0 && m.kneel < 1) {
      m.kneel = nearer(m.kneel);
      m.offer = min(m.kneel, m.greens);
      [m.x, m.z] = m.kneel ? [feed.x, feed.z] : up;
    }
    // (Standing with his bass he has its strap round him or not, whichever is nearer; sitting he has.)
    if (m.sit > 0 && m.sit < 1) {
      m.sit = nearer(m.sit);
      m.strap = m.sit || nearer(m.strap);
      [m.x, m.z] = m.sit ? [seat.x, seat.z] : before;
    } else if (m.bass > 0 && m.bass < 1) {
      m.bass = nearer(m.bass);
      m.strap = min(m.bass, nearer(m.strap));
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
type MatiasPlan = ReturnType<typeof matiasDayOf>;
let plan: MatiasPlan | null = null;
/** His day on the island, worked out once, in steps: whoever comes first (his own build, or the cuys', who live by it) steps through it. */
function* matiasPlanSteps(): Steps<MatiasPlan> {
  if (plan) return plan;
  const site = yield* siteSteps();
  yield;
  return (plan ??= matiasDayOf(site));
}
/** The same at once, where no one has stepped through it yet (10 to 20 ms). */
const matiasPlan = () => plan ?? finish(matiasPlanSteps());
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
/** His update for the town's animated list (figure-rig's clock): his day posed, his root on the floor, his bass on its bench or in his hands. Held, he settles into his day's still pose in the zoo's own time (cuy-plan's ZOO_HOLD: the frame's seconds), and comes back as smoothly. */
function matiasClock(him: MatiasFigure, plan: MatiasPlan) {
  const H = C.ZOO_HOLD,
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
      if (m.bass <= 0) {
        const lies = seenFrom(places.bassAt, m.x, y, m.z, m.heading);
        put(props.bass, lies);
        setStrap(props.strap, lies, 0, 0);
      }
    },
  });
}
/** Matias on the island, all at once (placeMatiasSteps does it in steps). */
export const placeMatias = (ctx: { material: Material; animated: TownContext['animated'] }, parent: T.Object3D) => finish(placeMatiasSteps(ctx, parent));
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
