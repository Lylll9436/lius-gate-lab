import * as T from 'three';
import { bend, createCuyAnimals, type CuyCoat, type CuyHead, type CuyLeg, type CuyPoncho } from './cuy-animals';
import { companySteps } from './cuy-company';
import { FEED, FIRST, HAND, leanAt, PULL, REACH, STIRS, tugging, type Round } from './cuy-feeding';
import { groundAt } from './cuy-land';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';
import { figureClock, mix, smooth } from './figure-rig';
import { angleDiff, walkProgress, walkTiming, type DayGait } from './town-plan';
import { finish, hash, type Steps, type TownContext } from './town-shared';

/*
 * The cuys' day on the zoo island. Eight of them live by their keeper's: about his hand while he feeds
 * them on their day meadow, each in its turn at the leaves (what goes on there is cuy-feeding.ts's, which
 * he goes by too); about it on their own when he has gone; home over their bridge when he sits down to
 * play, strung out as they please, and each to its own house, where they listen; and back over the
 * bridge to be fed again. The rest of the zoo's animals stay where they are (cuy-company.ts).
 *
 * It is a day as the figures' are (figure-rig.ts): acts laid down one after another, a pure function of
 * town time, held by the rig's own clock (Pause; reduced motion). At its start, time 0, he has just knelt
 * down with the greens: the first of them are at his feet and the others come over the bridge to him in one
 * close file. That moment is the zoo's still too (reduced motion; the island's first picture): then they
 * stand there as they were walking, every paw down.
 *
 * None skates. A way is laid down once as a track (where the body is and how it is turned, all along it),
 * and the feet are put on it: two and two crosswise, as a trotting animal's, each standing where it was
 * put while the body goes over it and carried on to where it will stand next. Whatever the body does (its
 * bob, its rock, a nod) the feet on the ground stay there: the legs' corners in the mesh follow them, as
 * its head's do when it looks at something.
 *
 * Everything is in the island's own frame and read from the plan (cuy-plan.ts).
 */
const { PI, abs, atan2, ceil, cos, floor, hypot, max, min, round, sin } = Math;
const TAU = PI * 2;

/* ------------------------------------------------------------------ */
/* What they walk on                                                    */
/* ------------------------------------------------------------------ */
/** The floor drawn at any place of theirs, by the plan's table (cuy-plan's FLOOR): the meadow, the bridge, the square, the streets and the ramp between them. */
function herdFloor(): (x: number, z: number) => number {
  const F = C.FLOOR,
    S = C.SIERRA,
    { streets, ramp } = C.TOWN,
    line = C.cuyLine,
    long = C.lengthOf(line),
    { half } = C.CUY_BRIDGE,
    [rx, rz] = C.polar(ramp.phi, S.r1),
    ry = C.inward(ramp.phi),
    [rs, rc] = [sin(ry), cos(ry)];
  return (x, z) => {
    // On the bridge, or a step before either end of it (first: the ground under its deck is not asked for).
    let near = Infinity,
      at = 0,
      past = 0;
    for (let k = 0; k + 1 < line.length; k++) {
      const [a, b] = [line[k], line[k + 1]],
        l = hypot(b[0] - a[0], b[1] - a[1]),
        u = ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / l,
        v = max(k ? 0 : -1, min(k + 2 < line.length ? l : l + 1, u)),
        d = hypot(x - a[0] - ((b[0] - a[0]) * v) / l, z - a[1] - ((b[1] - a[1]) * v) / l);
      if (d < near) [near, at] = [d, past + v];
      past += l;
    }
    // (Up on to its deck, and down off it: a paw rather a little in the edge than over the ground before it.)
    const on = near < half + 0.05 ? smooth(at, -0.06, 0.1) * (1 - smooth(at, long - 0.1, long + 0.06)) : 0,
      deck = on ? C.cuyDeck(min(1, max(0, at / long))) : 0;
    if (on === 1) return deck;
    let y = groundAt(x, z);
    if (C.inSierra(x, z)) {
      const { phi, r } = C.toPolar(x, z);
      if (C.cuySquare(x, z) < 0) y += F.square;
      else if (streets.some((s) => abs(r - s.r) < s.half && phi > s.from && phi < s.to)) y += F.street;
      // On the ramp: `down` it from the terrace's wall, toward the plaza.
      const down = (x - rx) * rs + (z - rz) * rc;
      if (down > -0.14 && down < ramp.run && abs((x - rx) * rc - (z - rz) * rs) < ramp.w / 2) y = max(y * +(down > 0), mix(S.upper + F.ramp, S.lower, max(0, down) / ramp.run));
    } else {
      const off = C.plaza(x, z);
      y = off < 0 ? C.PLAZA.y + F.ring : y - F.dip * (1 - smooth(off, -0.05, 0.25));
    }
    return on ? mix(y, deck, on) : y;
  };
}

/* ------------------------------------------------------------------ */
/* Tracks                                                               */
/* ------------------------------------------------------------------ */
/** Where a cuy stands: its middle on the floor, the way it faces, and how the floor climbs that way. */
type Stand = { x: number; y: number; z: number; h: number; climb: number };
/** A way as it is walked: `n` even steps of `q` (how far its feet have to go, turning as well as walking), each its x, y, z, h, climb. */
type Track = { q: number; n: number; at: Float32Array };
/** Its axles' distance from its middle (at scale 1), and how far a turn counts as going (so that it slows as it turns: a quarter round costs it a quarter of its length). */
const BODY = { axle: 0.11, reach: 0.16 };
/** The step a way is worked out in, and the step its track is kept in. */
const FINE = 0.02,
  KEPT = 0.04;
/** How it moves off and comes in: by a bend ahead of it if where it is going is within `fold` of the way it faces, a `lead` straight on first; else round about its haunches as it goes; and how far either side of a corner its way is `round`. */
const TURN = { fold: 1.25, lead: 0.13, round: 0.26 };
/** A point of a way, and how far either side of it the way is rounded, if not TURN.round. */
type Via = readonly [x: number, z: number, round?: number];

/** A way through `points`, its corners rounded: every place on it the middle of the stretch `round` either side (less near its ends, which stay where they are), taken twice. */
function rounded(points: Via[], size: number): XZ[] {
  const span = (k: number) => hypot(points[k + 1][0] - points[k][0], points[k + 1][1] - points[k][1]),
    long = points.slice(1).reduce((s, _, k) => s + span(k), 0),
    n = max(4, ceil(long / FINE)),
    wide = new Uint16Array(n + 1);
  let line: XZ[] = [],
    leg = 0,
    past = 0;
  for (let i = 0; i <= n; i++) {
    const s = (long * i) / n;
    while (s > past + span(leg) && leg + 2 < points.length) past += span(leg++);
    const [p, q] = [points[leg], points[leg + 1]],
      u = min(1, (s - past) / (span(leg) || 1));
    line.push([mix(p[0], q[0], u), mix(p[1], q[1], u)]);
    wide[i] = round((mix(p[2] ?? TURN.round, q[2] ?? TURN.round, u) * size ** 0.5 * n) / long);
  }
  for (let pass = 0; pass < 2; pass++) {
    const sum = new Float64Array((n + 2) * 2);
    line.forEach((p, i) => ((sum[i * 2 + 2] = sum[i * 2] + p[0]), (sum[i * 2 + 3] = sum[i * 2 + 1] + p[1])));
    line = line.map((_, i): XZ => {
      const w = min(wide[i], i, n - i),
        [a, b] = [(i - w) * 2, (i + w + 1) * 2];
      return [(sum[b] - sum[a]) / (2 * w + 1), (sum[b + 1] - sum[a + 1]) / (2 * w + 1)];
    });
  }
  return line;
}
/** The track of a body whose middle and heading are given at each of a way's fine steps. */
function trackOf(xs: number[], zs: number[], hs: number[], size: number, floorAt: (x: number, z: number) => number): Track {
  const far = [0],
    a = BODY.axle * size;
  for (let i = 1; i < xs.length; i++) far.push(far[i - 1] + hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1], BODY.reach * (hs[i] - hs[i - 1])));
  const q = far[far.length - 1],
    n = max(2, ceil(q / KEPT)),
    at = new Float32Array((n + 1) * 5);
  for (let i = 0, k = 0; i <= n; i++) {
    const s = (q * i) / n;
    while (k + 2 < far.length && far[k + 1] < s) k++;
    const u = min(1, max(0, (s - far[k]) / (far[k + 1] - far[k] || 1))),
      [x, z, h] = [mix(xs[k], xs[k + 1], u), mix(zs[k], zs[k + 1], u), mix(hs[k], hs[k + 1], u)],
      before = floorAt(x + a * sin(h), z + a * cos(h)),
      behind = floorAt(x - a * sin(h), z - a * cos(h));
    at.set([x, (before + behind) / 2, z, h, (before - behind) / (2 * a)], i * 5);
  }
  return { q, n, at };
}
/** The way from one place to another past `via`, for a cuy of a size: its haunches keep to it and its shoulders go before them on it, so it bends as a body does. */
function wayOf(from: Stand, to: Stand, via: Via[], size: number, sway: number, seed: number, floorAt: (x: number, z: number) => number): Track {
  const a = BODY.axle * size,
    start: XZ = [from.x - a * sin(from.h), from.z - a * cos(from.h)],
    end: XZ = [to.x - a * sin(to.h), to.z - a * cos(to.h)],
    [first, last] = [via[0] ?? end, via[via.length - 1] ?? start] as [Via, Via],
    ahead = abs(angleDiff(atan2(first[0] - start[0], first[1] - start[1]), from.h)) < TURN.fold,
    straight = abs(angleDiff(to.h, atan2(end[0] - last[0], end[1] - last[1]))) < TURN.fold,
    lead = TURN.lead * size,
    line = rounded([start, ...(ahead ? [[start[0] + lead * sin(from.h), start[1] + lead * cos(from.h)] as XZ] : []), ...via, ...(straight ? [[end[0] - lead * sin(to.h), end[1] - lead * cos(to.h)] as XZ] : []), end], size),
    n = line.length - 1,
    step = C.lengthOf(line) / n,
    long = n * step;
  // Its own small wander from side to side, where the way is long.
  const own = line.map(([x, z], i): XZ => {
    const [p, q] = [line[max(0, i - 1)], line[min(n, i + 1)]],
      l = hypot(q[0] - p[0], q[1] - p[1]) || 1,
      off = sway * sin((TAU * i * step) / 1.7 + 9 * hash(seed)) * smooth(i * step, 0.3, 1) * (1 - smooth(i * step, long - 1, long - 0.3));
    return [x + ((q[1] - p[1]) * off) / l, z - ((q[0] - p[0]) * off) / l];
  });
  // Its heading: from its haunches to its shoulders, both on the way.
  const over = round((2 * a) / step),
    [dx, dz] = straight ? [sin(to.h), cos(to.h)] : [own[n][0] - own[n - 2][0], own[n][1] - own[n - 2][1]].map((v) => v / (hypot(own[n][0] - own[n - 2][0], own[n][1] - own[n - 2][1]) || 1)),
    hs: number[] = [];
  own.forEach(([x, z], i) => {
    const k = i + over,
      [px, pz] = k <= n ? own[k] : [own[n][0] + (k - n) * step * dx, own[n][1] + (k - n) * step * dz],
      h = atan2(px - x, pz - z);
    hs.push(i ? hs[i - 1] + angleDiff(h, hs[i - 1]) : h);
  });
  // What is left at either end it turns about its haunches.
  const [r0, r1] = [angleDiff(from.h, hs[0]), angleDiff(to.h, hs[n])],
    [l0, l1] = [r0, r1].map((r) => min(long / 2, (0.08 + 0.17 * abs(r)) * size));
  hs.forEach((h, i) => (hs[i] = h + r0 * (1 - smooth(i * step, 0, l0)) + r1 * smooth(i * step, long - l1, long)));
  return trackOf(own.map(([x], i) => x + a * sin(hs[i])), own.map(([, z], i) => z + a * cos(hs[i])), hs, size, floorAt);
}
/** Round on the spot by `by`, about its haunches. */
function roundOf(from: Stand, by: number, size: number, floorAt: (x: number, z: number) => number): Track {
  const a = BODY.axle * size,
    n = max(4, ceil(abs(by) / 0.12)),
    hs = Array.from({ length: n + 1 }, (_, i) => from.h + (by * i) / n);
  return trackOf(hs.map((h) => from.x + a * (sin(h) - sin(from.h))), hs.map((h) => from.z + a * (cos(h) - cos(from.h))), hs, size, floorAt);
}
/** To a place close by without turning its back on what it faces: edging in, giving way, backing off. */
function asideOf(from: Stand, to: Stand, via: Via[], size: number, floorAt: (x: number, z: number) => number): Track {
  const line = rounded([[from.x, from.z], ...via, [to.x, to.z]], size),
    by = angleDiff(to.h, from.h);
  return trackOf(line.map(([x]) => x), line.map(([, z]) => z), line.map((_, i) => from.h + by * smooth(i / (line.length - 1), 0.1, 0.9)), size, floorAt);
}
/** A track in two, at `s` along it. */
function cutAt({ q, n, at }: Track, s: number): [Track, Track] {
  const k = min(n - 2, max(2, round((s / q) * n)));
  return [{ q: (q * k) / n, n: k, at: at.subarray(0, (k + 1) * 5) }, { q: (q * (n - k)) / n, n: n - k, at: at.subarray(k * 5) }];
}
/** Where a track has it after `s`. */
function onTrack({ q, n, at }: Track, s: number): Stand {
  const f = (min(q, max(0, s)) / q) * n,
    i = min(n - 1, floor(f)) * 5,
    u = f - i / 5,
    v = (k: number) => at[i + k] + (at[i + 5 + k] - at[i + k]) * u;
  return { x: v(0), y: v(1), z: v(2), h: v(3), climb: v(4) };
}
/** How far along a track it passes nearest a place. */
function passes({ q, n, at }: Track, [x, z]: XZ) {
  let best = Infinity,
    k = 0;
  for (let i = 0; i <= n; i++) {
    const d = hypot(at[i * 5] - x, at[i * 5 + 2] - z);
    if (d < best) [best, k] = [d, i];
  }
  return (q * k) / n;
}

/* ------------------------------------------------------------------ */
/* The eight                                                            */
/* ------------------------------------------------------------------ */
/** A place on the meadow: how far ahead of the keeper's kneeling place and to his left, and the way a cuy there faces (from the way he does; none: it faces his greens). */
type Near = readonly [ahead: number, left: number, turn?: number];
/** A place in the town: its bearing and how far out (the plan's), and the way a cuy there faces, from the way the houses do. */
type Town = readonly [phi: number, r: number, turn: number];
type Cuy = {
  coat: CuyCoat;
  poncho?: CuyPoncho;
  seed: number;
  scale: number;
  /** Its own gait: how far a stride takes it at a trot (scale 1), how much it bobs and rocks. */
  stride: number;
  bob: number;
  rock: number;
  /** The way it comes from the bridge to its place by the keeper (cuy-feeding's FIRST), and the way it goes to the bridge from where its day on the meadow ends, past his barrow: ahead of him and to his left, and how round. */
  by: readonly Via[];
  off?: readonly Via[];
  /** Where it is at home, and the way there from the square (bearing and how far out, and how round). */
  home: Town;
  to: readonly Via[];
};
/** Off the bridge into the square, its corner close, or a little farther on round the end of the rail; and on up the ramp to the upper street, straight between the lanterns at its foot and its cheeks. */
const LANDING: Via = [0.16, 5.3, 0.12],
  ASIDE: Via = [0.16, 5.35, 0.12],
  RAMP: Via[] = [[0.163, 5.25, 0.12], [0.272, 5.24, 0.12], [0.27, 5.5, 0.13], [0.27, 6.72, 0.13]];
/** In the order they go home: the first has farthest to go in the town, the last (a pup) stays on the square. */
export const HERD: readonly Cuy[] = [
  { coat: 'caramel', seed: 3, scale: 1, stride: 0.3, bob: 0.017, rock: 0.05, by: [[0.2, -0.9], [0.68, -0.79]], home: [0.598, 6.66, -0.66], to: [...RAMP.slice(0, 3), [0.28, 6.8, 0.2], [0.43, 6.58], [0.54, 6.58]] },
  { coat: 'cream', poncho: 'crimson', seed: 8, scale: 1.03, stride: 0.31, bob: 0.013, rock: 0.04, by: [[0.2, -0.9], [0.8, -0.76], [1.5, -0.42], [1.66, -0.05]], home: [0.06, 6.6, 0.87], to: [...RAMP, [0.17, 6.68]] },
  { coat: 'chocolate', seed: 5, scale: 1, stride: 0.29, bob: 0.018, rock: 0.055, by: [[0.2, -0.9], [0.8, -0.74], [1.55, -0.3], [1.65, 0.45]], home: [0.68, 5.19, 0.7], to: [ASIDE, [0.45, 5.15]] },
  { coat: 'tricolour', seed: 12, scale: 0.98, stride: 0.3, bob: 0.016, rock: 0.045, by: [[0.2, -0.9], [0.8, -0.72], [1.4, -0.25], [1.4, 0.55], [1.05, 1.05]], off: [[0.42, 0.4]], home: [-0.31, 5.19, -0.6], to: [LANDING, [-0.12, 5.12], [-0.22, 5.13]] },
  { coat: 'silver', seed: 6, scale: 1, stride: 0.3, bob: 0.014, rock: 0.05, by: [[0.2, -0.9], [0.8, -0.72], [1.3, -0.25], [1.25, 0.45], [0.95, 0.85]], home: [0.38, 6.6, -1.08], to: RAMP },
  { coat: 'caramel', poncho: 'teal', seed: 21, scale: 1.02, stride: 0.31, bob: 0.013, rock: 0.04, by: [[0.2, -0.9], [0.8, -0.7], [1.2, -0.3]], home: [0.465, 5.13, 0.8], to: [ASIDE, [0.3, 5.15]] },
  { coat: 'cream', seed: 17, scale: 0.97, stride: 0.29, bob: 0.018, rock: 0.05, by: [[0.2, -0.9], [0.8, -0.72], [1.3, -0.2], [1.2, 0.3]], off: [[0.45, 0.75], [0.4, 0.3]], home: [-0.115, 5.1, -0.7], to: [LANDING, [0.05, 5.05]] },
  { coat: 'tricolour', seed: 31, scale: 0.66, stride: 0.31, bob: 0.024, rock: 0.07, by: [[0.2, -0.9], [0.62, -0.76]], home: [0.09, 5.39, 1.2], to: [LANDING] },
];

/** How they go: about the meadow; over the bridge and home; and at a run, as the pup does when it is late. */
const HERD_GAIT: Record<'amble' | 'trot' | 'run', DayGait> = {
  amble: { speed: 0.36, stride: 0.23, ease: 0.45, turn: 0.5, minTurn: 0.4 },
  trot: { speed: 0.66, stride: 0.3, ease: 0.5, turn: 0.5, minTurn: 0.4 },
  run: { speed: 0.95, stride: 0.37, ease: 0.45, turn: 0.5, minTurn: 0.4 },
};
/**
 * How they string out over their bridge. `home`: when each comes to it (seconds after the first): two close
 * behind another and then a gap, and the pup late and at a run. `back`: when each comes on to it on the way to be
 * fed, from the start of his feeding; and the first three, when each is in its place by him (`there`), waiting for
 * him as he comes on to the meadow: the pup last again, and again at a run. As he kneels down the other five are on
 * the boards. Both ways one stops at a corner and looks at the water (`halt`: who, at which corner, how long), and
 * those behind it close up.
 */
const LINE = {
  up: 1.0,
  home: [0, 1.15, 2.1, 2.95, 5.05, 6.25, 7.5, 11.3],
  back: [-2.05, -3.2, -5.6, -6.6, -7.75],
  there: [-7.0, -7.6, -2.9],
  halt: { home: [3, 1, 0.7], back: [2, 1, 0.7] },
  // (None keeps to the middle of the boards: how far out or in one takes the corners, and how far it sways from side to side.)
  wide: 0.06,
  sway: 0.035,
} as const;
/** A hop of joy: how long it takes and how high it goes, how far it twists in the air. */
export const HOP = { long: 0.74, high: 0.12, twist: 0.26 };
/**
 * What they do on their own: a cuy ambles to a place (past others), looks round (turning by so much, and
 * back), hops for joy and comes down turned by so much, or calls on a neighbour: goes to a place in the town
 * (the pup at a trot), stands there a while, and comes back to its own door. On the meadow, from his getting up
 * to his sitting down to play: at first (`soon`) seconds after he gets up, later (`share`) so far through what
 * is left of the time. At home, so far through what there is of it, or (`soon`) seconds after he has played.
 */
type Doing = { k: number; soon?: number; share?: number } & ({ go: Near; by?: readonly Via[] } | { look: number } | { hop: number } | { call: Town; stands: number; by?: readonly Via[] });
const MEADOW_DAY: readonly Doing[] = [
  { k: 4, soon: 1.1, go: [1.5, 0.8, 0.5] },
  { k: 7, soon: 2.0, go: [0.17, 0.14, 2.2], by: [[0.36, -0.2]] },
  { k: 5, soon: 2.8, go: [1.7, -0.25, -0.5] },
  { k: 6, soon: 3.9, go: [0.05, 1.5, 0.9], by: [[1.12, 0.72], [0.75, 1.3]] },
  { k: 7, soon: 6.6, hop: 0.5 },
  { k: 3, soon: 8.6, go: [0.5, 1.05, 1.2] },
  { k: 2, soon: 10.4, go: [1.0, 0.7, 0.9] },
  { k: 0, soon: 12.2, go: [1.25, -0.6, 0.2] },
  { k: 1, share: 0.0, go: [0.23, -0.32, -2.2] },
  { k: 2, share: 0.1, hop: -0.7 },
  { k: 0, share: 0.18, go: [-0.14, -0.84, -2.7], by: [[0.66, -0.68]] },
  { k: 2, share: 0.32, go: [0.55, -0.75, -2.1], by: [[0.95, -0.25]] },
  { k: 7, share: 0.42, hop: 0.9 },
  { k: 4, share: 0.5, go: [1.08, -0.62, -2.0], by: [[1.3, 0.1]] },
  { k: 5, share: 0.58, go: [1.5, 0.6, 1.0] },
  { k: 7, share: 0.66, go: [1.3, -0.12, -1.8], by: [[0.5, 0.08], [0.9, -0.1]] },
  { k: 3, share: 0.74, hop: 0.6 },
  { k: 5, share: 0.82, hop: -0.8 },
  { k: 6, share: 0.9, look: -0.9 },
];
/** Who comes up the ramp on its way home, to where it can hear him best, and goes down to its own door when he has done. */
const LISTENS = { k: 5, at: [0.212, 6.55, 1.9] as Town, to: [...RAMP.slice(0, 3), [0.27, 6.6, 0.13]] as Via[], down: [[0.27, 6.6, 0.13], [0.27, 5.5, 0.13], [0.3, 5.15]] as Via[] };
/**
 * At home nothing that would leave one elsewhere or turned another way; but one or another of them is about, or
 * their town is a model of one: the one in the crimson poncho goes to the door next to its own and comes back,
 * then the brown one at the end of the lower street; and when the one that came up to listen has gone down, the
 * silver one goes to the place before the town hall, and the pup trots to the cream one and back.
 */
const TOWN_DAY: readonly Doing[] = [
  { k: 7, share: 0.04, hop: 0 },
  { k: 1, share: 0.09, call: [-0.075, 6.63, -1.3], stands: 1.6, by: [[0.005, 6.56]] },
  { k: 0, share: 0.26, hop: 0 },
  { k: 2, share: 0.31, call: [0.55, 5.13, -1.9], stands: 1.4, by: [[0.61, 5.08]] },
  { k: 6, share: 0.36, look: -0.8 },
  { k: 4, share: 0.43, hop: 0 },
  { k: 3, share: 0.52, hop: 0 },
  { k: 1, soon: 5.2, hop: 0 },
  { k: 4, soon: 6.4, call: [0.22, 6.67, -0.6], stands: 1.9 },
  { k: 7, soon: 9.2, call: [-0.03, 5.14, -1.4], stands: 1.1, by: [[0.085, 5.2]] },
];

/* ------------------------------------------------------------------ */
/* Their day                                                            */
/* ------------------------------------------------------------------ */
/** The keeper's day as the herd needs it: when he feeds them and when he plays to them, and his day's length (seconds). */
type HerdTimes = { readonly feed: readonly [number, number]; readonly play: readonly [number, number]; readonly period: number };
/** How one is while it stays somewhere: at his hand, its nose in the leaves or after them; behind the others, waiting for its turn; at the grass; at home, turned to his music; nodding to it; and waiting for him to come. */
type Mood = 'feed' | 'watch' | 'graze' | 'home' | 'listen' | 'wait';
/** Something it does: it stays, goes along a track, hops, pulls at a leaf, sits back on its haunches (all it does in one mood, one thing after another, being one `spell` of it), or turns its head and looks (`by`: how far round). */
type Act = { t0: number; t1: number } & (
  | { kind: 'stay' | 'pull' | 'sit'; at: Stand; mood: Mood; spell: [number, number] }
  | { kind: 'go'; track: Track; gait: DayGait; strides: number }
  | { kind: 'hop'; at: Stand; to: number }
  | { kind: 'look'; at: Stand; by: number }
);
/** How a cuy holds itself where it stands: its body tipped (nose down) about its haunches, its head nodded and turned. */
type Hold = { tip: number; nod: number; look: number };
/** A cuy at a moment: its middle (`y` its height, a hop's lift in it), the way it faces, how its body is pitched, rolled and squashed, how far its head is nodded and turned on its neck, and its four paws' places on the island. */
type CuyMoment = { x: number; y: number; z: number; heading: number; pitch: number; roll: number; squash: number; nod: number; look: number; feet: number[] };
type HerdDay = {
  period: number;
  /** Each cuy's acts, one after another round the day, from when it comes to its place by him until it does again; their times from the start of his feeding (the first may have begun before it). */
  acts: Act[][];
  /** Each cuy's two ways over the bridge, home and back to be fed: when it sets off and when it is there, by the same count. */
  over: { home: [number, number]; back: [number, number] }[];
  /** What a cuy is doing at a time of the town's, and that time as its acts count it. */
  act: (k: number, time: number) => { act: Act; t: number };
  floor: (x: number, z: number) => number;
  day: (k: number, time: number) => CuyMoment;
  still: (k: number, time: number) => CuyMoment;
};
/** Where a cuy's paws stand under it, at scale 1 (cuy-animals' feet, in its order: its right fore and hind, its left fore and hind). */
export const PAWS: readonly (readonly [number, number])[] = [[-0.062, 0.088], [-0.09, -0.108], [0.062, 0.088], [0.09, -0.108]];
/** A paw's place on the ground, its body standing at `s`. */
const pawAt = (s: Stand, f: number, size: number, into: number[], w = 1) => {
  const [x, z] = [PAWS[f][0] * size, PAWS[f][1] * size];
  into[f * 3] = mix(into[f * 3], s.x + x * cos(s.h) + z * sin(s.h), w);
  into[f * 3 + 1] = mix(into[f * 3 + 1], s.y + s.climb * z, w);
  into[f * 3 + 2] = mix(into[f * 3 + 2], s.z - x * sin(s.h) + z * cos(s.h), w);
};
const four = (s: Stand, size: number) => {
  const feet = Array.from({ length: 12 }, () => 0);
  for (let f = 0; f < 4; f++) pawAt(s, f, size, feet);
  return feet;
};
/** A body nodding by `tip` (its nose down) about its haunches, standing at `s`. */
const nodded = (s: Stand, tip: number, size: number, feet = four(s, size)): CuyMoment => ({ x: s.x, y: s.y - BODY.axle * size * sin(tip), z: s.z, heading: s.h, pitch: tip - Math.atan(s.climb), roll: 0, squash: 1, nod: 0, look: 0, feet });
const holding = (s: Stand, { tip, nod, look }: Hold, size: number): CuyMoment => ({ ...nodded(s, tip, size), nod, look });

/** The eight's day for the keeper's times, all at once. */
export const herdDay = (times: HerdTimes): HerdDay => finish(herdDaySteps(times));
/** The eight's day, worked out one way at a time. */
function* herdDaySteps(times: HerdTimes): Steps<HerdDay> {
  const { feed, play, period } = times,
    [fed, plays, played] = [feed[1] - feed[0], play[0] - feed[0], play[1] - feed[0]],
    // (A shorter feeding than cuy-feeding's goes the same way, sooner.)
    haste = fed / FEED,
    floorAt = herdFloor(),
    K = C.KEEPER.feed,
    near = ([ahead, left]: Near | Via): XZ => [K.at[0] + ahead * sin(K.ry) + left * cos(K.ry), K.at[1] + ahead * cos(K.ry) - left * sin(K.ry)],
    byHim = (v: Via): Via => [...near(v), v[2]] as const,
    fromSquare = ([phi, r, wide]: Via): Via => [...C.polar(phi, r), wide] as const,
    /** A place round his hand, from straight ahead of him. */
    round_ = ([way, off]: Round): XZ => near([off * cos((way * PI) / 180), off * sin((way * PI) / 180)]),
    hand = near([HAND, 0]),
    stand = (x: number, z: number, h: number, size: number): Stand => {
      const a = BODY.axle * size,
        [before, behind] = [floorAt(x + a * sin(h), z + a * cos(h)), floorAt(x - a * sin(h), z - a * cos(h))];
      return { x, y: (before + behind) / 2, z, h, climb: (before - behind) / (2 * a) };
    },
    onMeadow = (p: Near, size: number) => stand(...near(p), K.ry + (p[2] ?? 0), size),
    atHand = (p: Round, size: number) => {
      const [x, z] = round_(p);
      return stand(x, z, atan2(hand[0] - x, hand[1] - z), size);
    },
    inTown = ([phi, r, turn]: Town, size: number) => stand(...C.polar(phi, r), C.inward(phi) + turn, size),
    /** The way from where one stands to a place, off the way it faces: as far round as its head goes. */
    toward = (s: Stand, size: number, [x, z]: XZ, most: number) => max(-most, min(most, angleDiff(atan2(x - s.x - 0.07 * size * sin(s.h), z - s.z - 0.07 * size * cos(s.h)), s.h))),
    bridge = C.CUY_BRIDGE.line,
    on = (a: XZ, b: XZ, l: number): XZ => {
      const d = hypot(b[0] - a[0], b[1] - a[1]);
      return [b[0] + ((b[0] - a[0]) * l) / d, b[1] + ((b[1] - a[1]) * l) / d];
    },
    /** Which way is out over the water at one of the bridge's two corners. */
    outward = (c: number) => {
      const [a, corner, b] = [bridge[c - 1], bridge[c], bridge[c + 1]],
        [da, db] = [hypot(a[0] - corner[0], a[1] - corner[1]), hypot(b[0] - corner[0], b[1] - corner[1])];
      return atan2((corner[0] - a[0]) / da + (corner[0] - b[0]) / db, (corner[1] - a[1]) / da + (corner[1] - b[1]) / db);
    },
    /** Straight on to the bridge from the meadow, round its two corners (one a little farther out than another), and straight off it into the square. */
    over = HERD.map(({ seed }): XZ[] => [
      on(bridge[1], bridge[0], 0.32),
      bridge[0],
      ...[1, 2].map((c): XZ => {
        const [h, off] = [outward(c), LINE.wide * 2 * (hash(seed * 4.1 + c) - 0.5)];
        return [bridge[c][0] + off * sin(h), bridge[c][1] + off * cos(h)];
      }),
      bridge[3],
      on(bridge[2], bridge[3], 0.13),
    ]);

  const fedAt = HERD.map((c, k) => atHand(FIRST[k], c.scale)),
    homeAt = HERD.map((c) => inTown(c.home, c.scale)),
    { amble, trot } = HERD_GAIT,
    pup = HERD.length - 1,
    gaitOf = (k: number) => (k === pup ? HERD_GAIT.run : trot),
    /** How long the first `q` of a way take, setting off. */
    seconds = (q: number, gait: DayGait) => q / gait.speed + gait.ease / 2,
    /** How long the whole of one takes, with a halt on it. */
    whole = (track: Track, gait: DayGait, halt: number) => walkTiming(track.q, gait).seconds + (halt ? halt + gait.ease : 0),
    halts = (way: 'home' | 'back', k: number) => (LINE.halt[way][0] === k ? LINE.halt[way][2] : 0);
  yield;

  // Over the bridge to be fed (their ways first: a cuy's day runs from when it comes to its place by him to when it does again).
  const back: { track: Track; comes: number; there: number; leaves: number }[] = [];
  for (const [k, c] of HERD.entries()) {
    const track = wayOf(homeAt[k], fedAt[k], [...c.to.map(fromSquare).reverse(), ...[...over[k]].reverse(), ...c.by.map(byHim)], c.scale, LINE.sway, c.seed, floorAt),
      gait = gaitOf(k),
      first = seconds(passes(track, bridge[3]), gait),
      long = whole(track, gait, halts('back', k)),
      comes = k < LINE.back.length ? LINE.back[k] : LINE.there[k - LINE.back.length] - long + first;
    back.push({ track, comes, there: comes + long - first, leaves: period + comes - first });
    yield;
  }

  const acts: Act[][] = HERD.map(() => []),
    at = [...fedAt],
    until = back.map((w) => w.there),
    mood: Mood[] = HERD.map(() => 'wait');
  const add = (k: number, seconds: number, act: { kind: Act['kind'] } & Record<string, unknown>) => {
      acts[k].push({ ...act, t0: until[k], t1: until[k] + seconds } as unknown as Act);
      until[k] += seconds;
    },
    rest = (k: number, t: number) => {
      if (t > until[k] + 1e-6) add(k, t - until[k], { kind: 'stay', at: at[k], mood: mood[k] });
    },
    /** Off at `t` along a track, at a gait. */
    go = (k: number, t: number, track: Track, gait: DayGait, to: Stand) => {
      rest(k, t);
      const c = HERD[k];
      add(k, walkTiming(track.q, gait).seconds, { kind: 'go', track, gait, strides: max(1, round(track.q / (gait.stride * (c.stride / 0.3) * c.scale))) });
      at[k] = { ...onTrack(track, track.q), h: angleDiff(to.h, 0) };
    },
    /** Over the bridge, off at `t`; one stops at a corner and looks out over the water. */
    cross = (k: number, t: number, track: Track, to: Stand, way: 'home' | 'back') => {
      const long = halts(way, k),
        gait = gaitOf(k);
      if (!long) return go(k, t, track, gait, to);
      const c = LINE.halt[way][1],
        [first, second] = cutAt(track, passes(track, bridge[c]) - 0.12);
      go(k, t, first, gait, onTrack(first, first.q));
      add(k, long, { kind: 'look', at: at[k], by: max(-0.8, min(0.8, angleDiff(outward(c), at[k].h))) });
      go(k, until[k], second, gait, to);
    },
    way = (k: number, to: Stand, via: Via[], sway = 0) => wayOf(at[k], to, via, HERD[k].scale, sway, HERD[k].seed, floorAt),
    /** What a cuy does by itself, at `t`. */
    does = (d: Doing, t: number) => {
      const c = HERD[d.k];
      t = max(t, until[d.k] + 0.4);
      if ('hop' in d) {
        rest(d.k, t);
        const to = at[d.k].h + d.hop;
        add(d.k, HOP.long, { kind: 'hop', at: at[d.k], to });
        at[d.k] = stand(at[d.k].x, at[d.k].z, angleDiff(to, 0), c.scale);
      } else if ('look' in d) {
        const was = at[d.k];
        for (const by of [d.look, -d.look]) {
          const track = roundOf(at[d.k], by, c.scale, floorAt);
          go(d.k, by === d.look ? t : until[d.k] + 1.9, track, amble, onTrack(track, track.q));
        }
        at[d.k] = was;
      } else if ('call' in d) {
        const door = at[d.k],
          to = inTown(d.call, c.scale),
          by = (d.by ?? []).map(fromSquare),
          gait = d.k === pup ? trot : amble;
        go(d.k, t, way(d.k, to, by), gait, to);
        go(d.k, until[d.k] + d.stands, way(d.k, door, [...by].reverse()), gait, door);
        at[d.k] = door;
      } else {
        const to = onMeadow(d.go, c.scale);
        go(d.k, t, way(d.k, to, (d.by ?? []).map(byHim)), amble, to);
      }
    };

  // Waiting for him; and round his hand while he feeds them.
  for (const k of HERD.keys()) rest(k, 0.6);
  const at_ = (k: number, p: Round) => (mood[k] = p[1] < REACH ? 'feed' : 'watch');
  for (const k of HERD.keys()) at_(k, FIRST[k]);
  for (const s of STIRS) {
    const { k } = s,
      size = HERD[k].scale,
      t = max(s.t * haste, until[k]);
    if ('to' in s) {
      const to = atHand(s.to, size);
      go(k, t, s.run && s.by ? way(k, to, s.by.map(round_)) : asideOf(at[k], to, (s.by ?? []).map(round_), size, floorAt), s.run ? trot : amble, to);
      at_(k, s.to);
    } else {
      rest(k, t);
      if ('pull' in s) add(k, PULL, { kind: 'pull', at: at[k], mood: mood[k] });
      else if ('sit' in s) add(k, s.sit, { kind: 'sit', at: at[k], mood: mood[k] });
      else if ('nose' in s) add(k, 1.5, { kind: 'look', at: at[k], by: toward(at[k], size, [at[s.nose].x, at[s.nose].z], 0.8) });
      else add(k, HOP.long, { kind: 'hop', at: at[k], to: at[k].h });
    }
  }
  yield;
  // Then about the meadow by themselves.
  for (const k of HERD.keys()) {
    rest(k, fed);
    mood[k] = 'graze';
  }
  const settled = fed + 14,
    left = max(4, plays - settled - 7);
  for (const d of MEADOW_DAY) {
    does(d, d.soon !== undefined ? fed + d.soon : settled + left * (d.share ?? 0));
    yield;
  }

  // Home over the bridge: each sets off so that it comes to it in its turn.
  const foot = over[0][0],
    homeward: { track: Track; to: Stand; first: number }[] = [];
  for (const [k, c] of HERD.entries()) {
    const listens = k === LISTENS.k,
      to = listens ? inTown(LISTENS.at, c.scale) : homeAt[k],
      track = way(k, to, [...(c.off ?? []).map(byHim), ...over[k], ...(listens ? LISTENS.to : c.to).map(fromSquare)], LINE.sway);
    homeward.push({ track, to, first: seconds(passes(track, foot), gaitOf(k)) });
    yield;
  }
  const off = plays + LINE.up + max(...homeward.map((w, k) => w.first - LINE.home[k])),
    homes = homeward.map((w, k): [number, number] => {
      const t = max(until[k], off + LINE.home[k] - w.first);
      cross(k, t, w.track, w.to, 'home');
      mood[k] = k === LISTENS.k ? 'listen' : 'home';
      return [t, until[k]];
    });

  // (At home, what there is time for: they end it as they began, so each leaves as it came; the one that has listened goes to its own door when the tune is done.)
  const [home, away] = [max(...until), min(...back.map((w) => w.leaves))];
  go(LISTENS.k, played + 0.9, way(LISTENS.k, homeAt[LISTENS.k], LISTENS.down.map(fromSquare)), trot, homeAt[LISTENS.k]);
  mood[LISTENS.k] = 'home';
  for (const d of TOWN_DAY) {
    const t = d.soon !== undefined ? played + d.soon : mix(home, away, d.share ?? 0);
    if (t + ('call' in d ? 10 : 5) < back[d.k].leaves) does(d, t);
  }
  back.forEach((w, k) => cross(k, w.leaves, w.track, fedAt[k], 'back'));
  const ways = homes.map((h, k): HerdDay['over'][number] => ({ home: h, back: [back[k].leaves, until[k]] }));
  const moodOf = (a?: Act) => (a && 'mood' in a ? a.mood : null);
  for (const all of acts)
    for (let i = 0, j = 0; i < all.length; i = j) {
      for (j = i + 1; moodOf(all[i]) && moodOf(all[j]) === moodOf(all[i]); ) j++;
      for (const a of all.slice(i, j)) if ('mood' in a) a.spell = [all[i].t0, all[j - 1].t1];
    }
  yield;

  const act = (k: number, time: number) => {
    const from = back[k].there,
      t = from + ((((time - feed[0] - from) % period) + period) % period);
    return { act: acts[k].find((a) => t < a.t1) ?? acts[k][acts[k].length - 1], t };
  };
  /** How it holds itself where it stays, `t` seconds into his feeding: at the leaves or after them; behind the others, watching them; grazing; or turned to the music. */
  const staying = (s: Stand, mood: Mood, k: number, t: number): Hold => {
    const { scale: size, seed } = HERD[k],
      // (Each has a beat of its own, and nibbles and looks up in its own time.)
      beat = 1.7 + 0.21 * ((k * 3) % 8),
      deep = 0.7 + 0.6 * hash(seed * 1.9 + 7),
      u = (t / (2.9 + 1.9 * hash(k * 5 + 2)) + hash(k * 3 + 1)) % 1,
      busy = smooth(u, 0, 0.1) * (1 - smooth(u, 0.62, 0.74)),
      chews = busy * (0.5 - 0.5 * cos(TAU * beat * t));
    if (mood === 'graze') return { tip: busy * (0.085 + 0.02 * chews) - (1 - busy) * 0.02, nod: busy * 0.1 + deep * 0.13 * chews - (1 - busy) * 0.12, look: 0.22 * sin(t * (0.5 + 0.3 * hash(seed)) + k) };
    if (mood === 'feed' || mood === 'watch') {
      // Where the tips of the leaves are now, as wide as the bunch is, and how near its nose: they come and go as he turns; those they are out of reach of look after them, nose up.
      const [lean, r, wide] = [K.ry + leanAt(t / haste), 0.5, 0.13],
        // (Side by side there is no room to turn a head far.)
        look = 0.85 * toward(s, size, [K.at[0] + r * sin(lean), K.at[1] + r * cos(lean)], mood === 'feed' ? 0.4 : 0.7),
        [x, z] = [s.x + 0.25 * size * sin(s.h + look) - K.at[0], s.z + 0.25 * size * cos(s.h + look) - K.at[1]],
        off = hypot(x * sin(lean) + z * cos(lean) - r, max(0, abs(x * cos(lean) - z * sin(lean)) - wide)),
        by = mood === 'feed' ? 1 - smooth(off, 0.1, 0.28) : 0;
      return {
        tip: by * (0.02 + 0.03 * busy) - (1 - by) * 0.05,
        nod: by * (0.04 + deep * 0.15 * chews) - (1 - by) * (0.17 + 0.07 * hash(seed * 3.1) + 0.05 * busy * sin(TAU * 0.45 * beat * t + k)),
        look,
      };
    }
    // (Waiting for him, one with its nose higher than another.)
    if (mood === 'wait') return { tip: (-0.02 - 0.05 * hash(k * 7 + 3)) * busy, nod: -0.1 - 0.14 * hash(k * 7 + 5), look: 0.5 * toward(s, size, hand, 0.5) + 0.3 * (hash(seed * 5.3) - 0.5) };
    // At home, turned to him with its head as far as that goes; and the one that has come up to listen nods to his tune.
    const from = play[0] - feed[0],
      n = ((t - from) * C.ZOO_TEMPO) / 60,
      nods = mood === 'listen' ? smooth(t, from, from + 1) * (1 - smooth(t, played - 0.6, played + 0.4)) * smooth(n % 14, 0, 1) * (1 - smooth(n % 14, 8, 9)) : 0;
    return {
      tip: -0.04,
      nod: -0.14 + 0.3 * nods * (0.5 + 0.5 * cos(TAU * n)),
      look: toward(s, size, C.KEEPER.bass.at, 0.62) * (0.55 + 0.45 * smooth(sin(t * 0.37 + k * 1.7), -0.6, 0.3)) + 0.12 * sin(t * 0.53 + k),
    };
  };
  /** A cuy at `time` of the town's (pure: the same time always gives the same answer). */
  const day = (k: number, time: number): CuyMoment => {
    const { act: a, t } = act(k, time),
      size = HERD[k].scale,
      since = t - a.t0;
    if (a.kind === 'go') return going(a, since, HERD[k]);
    if (a.kind === 'hop') return hopping(a.at, a.to, since / (a.t1 - a.t0), size);
    if (a.kind === 'look') {
      const e = smooth(since, 0.05, 0.4) * smooth(a.t1 - t, 0.02, 0.35);
      return holding(a.at, { tip: 0, nod: -0.14 * e, look: a.by * e }, size);
    }
    // (It comes to each mood, and goes from it, with its head held straight.)
    const w = smooth(t - a.spell[0], 0, 0.5) * smooth(a.spell[1] - t, 0, 0.5),
      { tip, nod, look } = staying(a.at, a.mood, k, t),
      hold = { tip: tip * w, nod: nod * w, look: look * w };
    if (a.kind === 'pull') return pulling(a.at, hold, since, size);
    if (a.kind === 'sit') return sitting(a.at, hold, smooth(since, 0, 0.55) * smooth(a.t1 - t, 0, 0.5), toward(a.at, size, hand, 0.5), size);
    return holding(a.at, hold, size);
  };
  /** The still pose it settles into if its day is held at `time`: where it is on its four feet, its head as it was; on its way, stopped in its stride, looking a little to one side. */
  const still = (k: number, time: number): CuyMoment => {
    const { act: a, t } = act(k, time);
    if (a.kind === 'hop') return nodded(t - a.t0 > HOP.long / 2 ? { ...a.at, h: a.to } : a.at, 0, HERD[k].scale);
    if (a.kind !== 'go') return day(k, time);
    const m = going(a, t - a.t0, HERD[k], true),
      look = (n: number) => hash(HERD[k].seed * 3.7 + n) - 0.5;
    return { ...m, heading: m.heading + 0.2 * look(1.3), look: 0.9 * look(1.3), nod: 0.3 * look(5.1) - 0.05 };
  };
  return { period, acts, over: ways, act, floor: floorAt, day, still };
}
/** A cuy on its way, `since` seconds into it; `stopped`, as it stands if it is held there: at the nearest place, or almost, where its stride has all four paws down, one pair before it and one behind. */
function going({ track, gait, strides: n }: Act & { kind: 'go' }, since: number, { scale: size, bob, rock }: Cuy, stopped = false): CuyMoment {
  // `x` strides into it, and how much of a trot it is at.
  const { along, pace } = walkProgress(track.q, since, gait),
    been = (along / track.q) * n,
    stood = round(2 * been - 0.5) / 2 + 0.25,
    x = stopped ? min(n, max(0, stood + min(0.1, max(-0.1, been - stood)))) : been,
    go = stopped ? 0 : min(1, pace / 0.6),
    put = (m: number) => onTrack(track, (min(n, max(0, m)) / n) * track.q),
    feet = Array.from({ length: 12 }, () => 0);
  for (let f = 0; f < 4; f++) {
    // Right fore with left hind, and left fore with right hind half a stride later: up for half of each stride, on to where the body will stand over it.
    const late = f === 1 || f === 2 ? 0.5 : 0,
      swing = min(n - late, max(late, round(x - late) + late)),
      [a, b] = [max(0, swing - 0.25), min(n, swing + 0.25)],
      u = min(1, max(0, (x - a) / (b - a)));
    pawAt(put(swing - 0.5), f, size, feet);
    if (u > 0) pawAt(put(swing + 0.5), f, size, feet, smooth(u, 0, 1));
    feet[f * 3 + 1] += 0.026 * size * go ** 0.5 * sin(PI * u);
  }
  const beat = cos(2 * TAU * x),
    m = nodded(put(x), 0.022 * go * sin(2 * TAU * x + 0.7), size, feet);
  m.y += bob * size * go * (0.5 - 0.5 * beat);
  // (Its head goes round a bend before the rest of it.)
  m.look = stopped ? 0 : min(0.4, max(-0.4, 0.6 * (put(x + 0.6).h - m.heading))) * min(1, go * 1.6);
  m.roll = rock * go * sin(TAU * x);
  m.squash = 1 - 0.028 * go * beat;
  return m;
}
/** Pulling a leaf off, `since` seconds into it: it stretches for it, its paws where they were, tugs three times and comes away with it, its nose in the air as it goes down. */
function pulling(s: Stand, was: Hold, since: number, size: number): CuyMoment {
  const u = since / PULL,
    out = smooth(u, 0, 0.22) * (1 - smooth(u, 0.66, 0.78)),
    has = smooth(u, 0.66, 0.78) * (1 - smooth(u, 0.8, 1)),
    tugs = tugging(since),
    m = holding(s, { tip: was.tip + 0.05 * out - 0.2 * has, nod: was.nod * (1 - out - has) + 0.05 * out - 0.3 * has - 0.08 * tugs, look: was.look + 0.16 * tugs }, size),
    ahead = (0.045 * out - 0.035 * tugs - 0.03 * has) * size;
  m.x += ahead * sin(s.h);
  m.z += ahead * cos(s.h);
  m.roll = 0.05 * tugs;
  return m;
}
/** Sat back on its haunches, `e` of the way up, its face to him and its fore paws hanging before it. */
function sitting(s: Stand, was: Hold, e: number, look: number, size: number): CuyMoment {
  const m = holding(s, { tip: mix(was.tip, -0.62, e), nod: mix(was.nod, 0.12, e), look: mix(was.look, look, e) }, size),
    [up, down] = [sin(m.pitch), cos(m.pitch)];
  for (const f of [0, 2]) {
    const [x, z] = [PAWS[f][0] * size, PAWS[f][1] * size],
      w = smooth(e, 0, 0.2);
    m.feet[f * 3] = mix(m.feet[f * 3], m.x + x * cos(s.h) + z * down * sin(s.h), w);
    m.feet[f * 3 + 1] = mix(m.feet[f * 3 + 1], m.y - z * up, w);
    m.feet[f * 3 + 2] = mix(m.feet[f * 3 + 2], m.z - x * sin(s.h) + z * down * cos(s.h), w);
  }
  return m;
}
/** A hop of joy, `u` of the way through: down, up and round with a twist, its haunches kicking after its shoulders, and down again facing `to`. */
function hopping(s: Stand, to: number, u: number, size: number): CuyMoment {
  const w = min(1, max(0, (u - 0.2) / 0.56)),
    air = smooth(w, 0, 0.16) * (1 - smooth(w, 0.84, 1)),
    way = Math.sign(to - s.h) || 1,
    h = mix(s.h, to, smooth(w, 0, 1)) + way * HOP.twist * sin(TAU * w) * -0.5 * (1 - w) - way * 0.12 * sin(PI * w) ** 2,
    here = { ...s, h },
    m = nodded(here, -0.22 * sin(TAU * w) * (1 - 0.35 * w), size, four(w < 0.5 ? s : { ...s, h: to }, size)),
    lift = 4 * HOP.high * size * w * (1 - w);
  if (air)
    for (let f = 0; f < 4; f++) {
      // In the air its paws go with it, the fore ones tucked and the hind ones kicked out behind.
      const hind = f % 2,
        kick = sin(PI * w) * size;
      pawAt({ ...here, x: s.x - hind * 0.045 * kick * sin(h), y: s.y + lift + (hind ? 0.02 : 0.028) * kick, z: s.z - hind * 0.045 * kick * cos(h) }, f, size, m.feet, air);
    }
  m.y += lift;
  m.roll = way * 0.16 * sin(PI * w) * sin(PI * u);
  m.squash = 1 - 0.13 * (smooth(u, 0, 0.14) - smooth(u, 0.17, 0.27)) + 0.05 * sin(PI * w) - 0.12 * (smooth(u, 0.72, 0.8) - smooth(u, 0.82, 1));
  return m;
}
/** Part of the way `e` from one moment to another: a paw off its place steps to it. */
function blendCuy(a: CuyMoment, b: CuyMoment, e: number): CuyMoment {
  const of = (k: Exclude<keyof CuyMoment, 'feet'>) => mix(a[k], b[k], e),
    lift = [0, 1, 2, 3].map((f) => 0.02 * sin(PI * e) * smooth(hypot(a.feet[f * 3] - b.feet[f * 3], a.feet[f * 3 + 2] - b.feet[f * 3 + 2]), 0, 0.03));
  return { x: of('x'), y: of('y'), z: of('z'), heading: a.heading + angleDiff(b.heading, a.heading) * e, pitch: of('pitch'), roll: of('roll'), squash: of('squash'), nod: of('nod'), look: of('look'), feet: a.feet.map((v, i) => mix(v, b.feet[i], e) + (i % 3 === 1 ? lift[(i - 1) / 3] : 0)) };
}

/* ------------------------------------------------------------------ */
/* On the island                                                        */
/* ------------------------------------------------------------------ */
type Zoo = ReturnType<typeof createCuyAnimals>;
/** The update that puts a cuy where its day has it: its group, and the corners of its legs and its head in its mesh. */
function cuyClock(day: HerdDay, k: number, root: T.Group, legs: CuyLeg[], head: CuyHead, size: number) {
  const back = new T.Matrix4(),
    v = new T.Vector3(),
    last = new Float32Array(12).fill(NaN),
    held = [NaN, NaN],
    [turned, facing] = [head.rest.slice(), head.lit.slice()];
  let mesh: T.BufferAttribute | null = null,
    moves = false;
  /** Whether the mesh drawn now (the town's batching makes a new one, as this one then stood) has this cuy's legs and its head where they were built: if not, it goes on stiff legs. */
  const own = (p: T.BufferAttribute) => p.array instanceof Float32Array && [{ from: head.from, rest: turned }, ...legs].every(({ from, rest }) => p.count * 3 >= from * 3 + rest.length && [0, 1, 2].every((i) => abs(p.array[from * 3 + i] - rest[i]) < 1e-3));
  return figureClock<CuyMoment>({
    day: (t) => day.day(k, t),
    still: (t) => day.still(k, t),
    blend: blendCuy,
    settle: (_live, cut) => (cut ? C.ZOO_HOLD.reduced : C.ZOO_HOLD.settle),
    pose: (m) => {
      root.position.set(m.x, m.y, m.z);
      root.rotation.set(m.pitch, m.heading, m.roll, 'YXZ');
      const wide = size * (1.5 - 0.5 * m.squash);
      root.scale.set(wide, size * m.squash, wide);
      const { position: p, normal: n } = (root.children[0] as T.Mesh).geometry.attributes as Record<string, T.BufferAttribute>;
      if (p !== mesh) {
        mesh = p;
        last.fill(NaN);
        held.fill(NaN);
        if ((moves = own(p))) for (const a of [p, n]) a.setUsage(T.DynamicDrawUsage);
      }
      if (!moves) return;
      root.updateMatrix();
      back.copy(root.matrix).invert();
      let moved = false;
      if (!(abs(m.nod - held[0]) + abs(m.look - held[1]) < 1e-3)) {
        // Its head about its neck, and what each corner of it faces.
        [held[0], held[1]] = [m.nod, m.look];
        moved = true;
        turned.set(head.rest);
        facing.set(head.lit);
        bend(turned, facing, head, [m.nod, m.look, 0, 0]);
        p.array.set(turned, head.from * 3);
        const unit = n.normalized ? 32767 : 1;
        for (let i = 0; i < head.goes.length; i++) for (let c = 0; c < 3; c++) n.array[(head.from + i) * n.itemSize + c] = facing[i * 3 + c] * unit;
        if (!n.updateRanges.length) n.addUpdateRange(head.from * n.itemSize, head.goes.length * n.itemSize);
        n.needsUpdate = true;
      }
      legs.forEach((leg, f) => {
        v.set(m.feet[f * 3], m.feet[f * 3 + 1], m.feet[f * 3 + 2]).applyMatrix4(back);
        const [x, y, z] = [v.x - leg.at[0], v.y - leg.at[1], v.z - leg.at[2]];
        if (abs(x - last[f * 3]) + abs(y - last[f * 3 + 1]) + abs(z - last[f * 3 + 2]) < 2e-4) return;
        last.set([x, y, z], f * 3);
        moved = true;
        const { from, rest, goes } = leg,
          to = p.array;
        for (let i = 0; i < goes.length; i++)
          if (goes[i]) {
            const j = i * 3,
              q = (from + i) * 3;
            to[q] = rest[j] + x;
            to[q + 1] = rest[j + 1] + y;
            to[q + 2] = rest[j + 2] + z;
          }
      });
      if (!moved) return;
      // (Its head and its legs, which lie together. Out of sight nothing is sent to the card, and its list of what to send would grow.)
      const end = legs[legs.length - 1];
      if (!p.updateRanges.length) p.addUpdateRange(head.from * 3, end.from * 3 + end.rest.length - head.from * 3);
      p.needsUpdate = true;
    },
  });
}
/** The eight on the island, in `parent` (its group: its origin its middle, unturned), going about their day: each a mesh on a pivot of its own and one entry in the town's animated list, posed at time 0 as built. */
function* placeHerdSteps(ctx: { animated: TownContext['animated'] }, zoo: Zoo, parent: T.Object3D, times: HerdTimes): Steps<HerdDay> {
  const day = yield* herdDaySteps(times);
  for (const [k, c] of HERD.entries()) {
    const { root, legs, head } = zoo.walker({ coat: c.coat, poncho: c.poncho, seed: c.seed, scale: c.scale }),
      update = cuyClock(day, k, root, legs, head, c.scale);
    root.name = `cuy-herd-${k}`;
    root.userData.keepSeparate = true;
    update(0);
    parent.add(root);
    ctx.animated.push({ object: root, update });
    yield;
  }
  return day;
}

/* ------------------------------------------------------------------ */
/* All the zoo's animals                                                */
/* ------------------------------------------------------------------ */
/** The zoo's animals into its group, one at a time: those that stay (cuy-company.ts), then the eight. `perch` gives the pergola's perches; `times` is the keeper's day. */
export function* animalsSteps(ctx: TownContext, g: T.Object3D, perch: readonly ((t: number) => { x: number; y: number; z: number })[], times: HerdTimes): Steps<HerdDay> {
  yield* companySteps(ctx, g, perch, herdFloor(), times.period);
  return yield* placeHerdSteps(ctx, createCuyAnimals(ctx), g, times);
}
