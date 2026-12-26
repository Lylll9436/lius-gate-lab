import * as T from 'three';
import { ALPACA_HEAD, createCuyAnimals, type AlpacaTone, type CuyCoat, type CuyLeg, type CuyPoncho, type CuyPose, type MacawKind, type PenguinPose, type Slope } from './cuy-animals';
import { groundAt } from './cuy-land';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';
import { figureClock, mix, smooth } from './figure-rig';
import { angleDiff, walkProgress, walkTiming, type DayGait } from './town-plan';
import { finish, hash, type Steps, type TownContext } from './town-shared';

/*
 * The cuys' day on the zoo island. Eight of them live by their keeper's: noses in the greens while he
 * feeds them on their day meadow; about it on their own when he has gone; home over their bridge in a
 * line when he sits down to play, and each to its own house, where they listen; and back over the bridge
 * to be fed again. The rest of the town (STAYING) stays where it is.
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
 * bob, its rock, a nod) the feet on the ground stay there: the legs' corners in the mesh follow them.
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
    const on = near < half + 0.05 ? smooth(at, -0.1, 0.06) * (1 - smooth(at, long - 0.06, long + 0.1)) : 0,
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
  /** Where the keeper feeds it, and the way it comes there from the bridge (ahead of him and to his left, and how round). */
  feed: Near;
  by: readonly Via[];
  /** Where it is at home, and the way there from the square (bearing and how far out, and how round). */
  home: Town;
  to: readonly Via[];
};
/** Off the bridge into the square, its corner close, or a little farther on round the end of the rail; and on up the ramp to the upper street, straight between the lanterns at its foot and its cheeks. */
const LANDING: Via = [0.159, 5.17, 0.13],
  ASIDE: Via = [0.158, 5.24, 0.13],
  RAMP: Via[] = [LANDING, [0.27, 5.23, 0.13], [0.27, 5.5, 0.13], [0.27, 6.72, 0.13]];
/** In the order they go home: the first has farthest to go in the town, the last (a pup) stays on the square. They come back the other way round. */
export const HERD: readonly Cuy[] = [
  { coat: 'caramel', seed: 3, scale: 1, stride: 0.3, bob: 0.017, rock: 0.05, feed: [0.95, -0.62], by: [[0.2, -0.9], [0.62, -0.8]], home: [0.598, 6.66, 0.95], to: [...RAMP.slice(0, 3), [0.28, 6.8, 0.2], [0.43, 6.58], [0.54, 6.58]] },
  { coat: 'cream', poncho: 'crimson', seed: 8, scale: 1.03, stride: 0.31, bob: 0.013, rock: 0.04, feed: [0.45, -0.43], by: [[0.0, -0.8]], home: [0.06, 6.6, -0.9], to: [...RAMP, [0.17, 6.68]] },
  { coat: 'chocolate', seed: 5, scale: 1, stride: 0.29, bob: 0.018, rock: 0.055, feed: [1.18, 0.08], by: [[0.55, -0.76], [1.3, -0.45]], home: [0.68, 5.19, 0.7], to: [ASIDE, [0.45, 5.15]] },
  { coat: 'tricolour', seed: 12, scale: 0.98, stride: 0.3, bob: 0.016, rock: 0.045, feed: [0.68, -0.12], by: [[0.5, -0.85], [1.1, -0.45]], home: [-0.31, 5.19, -0.6], to: [LANDING, [-0.12, 5.12], [-0.22, 5.13]] },
  { coat: 'silver', seed: 6, scale: 1, stride: 0.3, bob: 0.014, rock: 0.05, feed: [0.84, 0.75], by: [[0.8, -0.75], [1.45, 0.1], [1.3, 0.7]], home: [0.38, 6.6, -0.85], to: RAMP },
  { coat: 'caramel', poncho: 'teal', seed: 21, scale: 1.02, stride: 0.31, bob: 0.013, rock: 0.04, feed: [0.64, 0.24], by: [[0.6, -0.8], [1.3, -0.3], [1.15, 0.3]], home: [0.465, 5.13, 0.8], to: [ASIDE, [0.3, 5.15]] },
  { coat: 'cream', seed: 17, scale: 0.97, stride: 0.29, bob: 0.018, rock: 0.05, feed: [0.17, 0.98], by: [[0.8, -0.72], [1.4, 0.1], [1.15, 0.95], [0.55, 1.35]], home: [-0.115, 5.13, -0.7], to: [LANDING, [0.05, 5.12]] },
  { coat: 'tricolour', seed: 31, scale: 0.66, stride: 0.31, bob: 0.024, rock: 0.07, feed: [0.33, 0.42], by: [[0.8, -0.76], [1.15, 0.1], [0.75, 0.68]], home: [0.185, 5.25, -0.2], to: [] },
];
/** Where the greens are held out to them, ahead of him. */
const GREENS: Near = [0.2, 0];

/** How they go: about the meadow, and over the bridge in a line, one `apart` seconds behind another. */
const HERD_GAIT: { amble: DayGait; trot: DayGait; apart: number } = {
  amble: { speed: 0.36, stride: 0.23, ease: 0.45, turn: 0.5, minTurn: 0.4 },
  trot: { speed: 0.66, stride: 0.3, ease: 0.5, turn: 0.5, minTurn: 0.4 },
  apart: 0.97,
};
/** A hop of joy: how long it takes and how high it goes, how far it twists in the air. */
export const HOP = { long: 0.74, high: 0.12, twist: 0.26 };
/**
 * What they do on their own: a cuy ambles to a place (past others), looks round (turning by so much, and
 * back), or hops for joy and comes down turned by so much. On the meadow, from his getting up to his
 * sitting down to play: at first (`soon`) seconds after he gets up, later (`share`) so far through what is
 * left of the time.
 */
type Doing = { k: number; soon?: number; share?: number } & ({ go: Near; by?: readonly Via[] } | { look: number } | { hop: number });
const MEADOW_DAY: readonly Doing[] = [
  { k: 4, soon: 1.1, go: [1.45, 0.95, 0.5] },
  { k: 7, soon: 2.0, hop: 0.5 },
  { k: 2, soon: 2.6, go: [1.75, 0.1, -0.4] },
  { k: 6, soon: 3.6, go: [0.62, 1.42, 0.7] },
  { k: 3, soon: 5.6, go: [0.17, 0.14, 2.2] },
  { k: 7, soon: 7.0, go: [0.85, 0.85, 1.1], by: [[0.62, 0.72]] },
  { k: 5, soon: 9.2, go: [0.95, 0.25, 0.9] },
  { k: 0, soon: 11, go: [1.25, -0.6, 0.2] },
  { k: 1, share: 0.0, go: [0.23, -0.32, -2.2] },
  { k: 5, share: 0.1, hop: -0.7 },
  { k: 0, share: 0.18, go: [-0.14, -0.84, -2.7], by: [[0.66, -0.68]] },
  { k: 2, share: 0.32, go: [0.55, -0.75, -2.1], by: [[1.45, -0.55]] },
  { k: 7, share: 0.42, hop: 0.9 },
  { k: 4, share: 0.5, go: [1.08, -0.62, -2.0], by: [[1.45, 0.1]] },
  { k: 7, share: 0.62, go: [1.35, 0.12, -1.8] },
  { k: 3, share: 0.7, hop: 0.6 },
  { k: 5, share: 0.78, go: [0.72, -0.2, -2.2] },
  { k: 6, share: 0.9, go: [0.85, 0.55, -1.5] },
];

/** At home, so far through their time there: nothing that would leave one turned another way. */
const TOWN_DAY: readonly Doing[] = [
  { k: 7, share: 0.04, hop: 0 },
  { k: 5, share: 0.12, look: 0.9 },
  { k: 0, share: 0.26, hop: 0 },
  { k: 6, share: 0.36, look: -0.8 },
  { k: 3, share: 0.5, hop: 0 },
  { k: 2, share: 0.58, look: -0.7 },
  { k: 7, share: 0.8, hop: 0 },
];

/* ------------------------------------------------------------------ */
/* Their day                                                            */
/* ------------------------------------------------------------------ */
/** The keeper's day as the herd needs it: when he feeds them and when he plays to them, and his day's length (seconds). */
type HerdTimes = { readonly feed: readonly [number, number]; readonly play: readonly [number, number]; readonly period: number };
/**
 * How the herd fits his day: `up`, how long after he sits down to play they set off for home. They come back in two
 * parties: the `first` so many of them are in their places `ahead` seconds before he kneels to feed them, waiting for
 * him as he comes on to the meadow; the others are on the bridge as he does, the middle one at the middle of it.
 * None keeps quite in step: a cuy is up to `loose` seconds before its turn or behind it, and as they come over the
 * boards each strays up to `stray` from side to side.
 */
const HERD_FIT = { up: 1.0, first: 3, ahead: 4.4, loose: 0.09, stray: 0.03 };
type Mood = 'feed' | 'graze' | 'home' | 'wait';
type Act = { t0: number; t1: number } & ({ kind: 'stay'; at: Stand; mood: Mood } | { kind: 'go'; track: Track; gait: DayGait; strides: number } | { kind: 'hop'; at: Stand; to: number });
/** A cuy at a moment: its middle (`y` its height, a hop's lift in it), the way it faces, how its body is pitched, rolled and squashed, and its four paws' places on the island. */
type CuyMoment = { x: number; y: number; z: number; heading: number; pitch: number; roll: number; squash: number; feet: number[] };
type HerdDay = {
  period: number;
  /** Each cuy's acts, one after another round the day, from when it comes to its place by him until it does again; their times from the start of his feeding (the first may have begun before it). */
  acts: Act[][];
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
/** A body nodding by `nod` (its nose down) about its haunches, standing at `s`. */
const nodded = (s: Stand, nod: number, size: number, feet = four(s, size)): CuyMoment => ({ x: s.x, y: s.y - BODY.axle * size * sin(nod), z: s.z, heading: s.h, pitch: nod - Math.atan(s.climb), roll: 0, squash: 1, feet });

/** The eight's day for the keeper's times, all at once. */
export const herdDay = (times: HerdTimes): HerdDay => finish(herdDaySteps(times));
/** The eight's day, worked out one way at a time. */
function* herdDaySteps(times: HerdTimes): Steps<HerdDay> {
  const { feed, play, period } = times,
    [fed, plays] = [feed[1] - feed[0], play[0] - feed[0]],
    floorAt = herdFloor(),
    K = C.KEEPER.feed,
    near = ([ahead, left]: Near | Via): XZ => [K.at[0] + ahead * sin(K.ry) + left * cos(K.ry), K.at[1] + ahead * cos(K.ry) - left * sin(K.ry)],
    byHim = (v: Via): Via => [...near(v), v[2]] as const,
    fromSquare = ([phi, r, wide]: Via): Via => [...C.polar(phi, r), wide] as const,
    greens = near(GREENS),
    stand = (x: number, z: number, h: number, size: number): Stand => {
      const a = BODY.axle * size,
        [before, behind] = [floorAt(x + a * sin(h), z + a * cos(h)), floorAt(x - a * sin(h), z - a * cos(h))];
      return { x, y: (before + behind) / 2, z, h, climb: (before - behind) / (2 * a) };
    },
    onMeadow = (p: Near, size: number) => {
      const [x, z] = near(p);
      return stand(x, z, p[2] === undefined ? atan2(greens[0] - x, greens[1] - z) : K.ry + p[2], size);
    },
    inTown = ([phi, r, turn]: Town, size: number) => stand(...C.polar(phi, r), C.inward(phi) + turn, size),
    bridge = C.CUY_BRIDGE.line,
    on = (a: XZ, b: XZ, l: number): XZ => {
      const d = hypot(b[0] - a[0], b[1] - a[1]);
      return [b[0] + ((b[0] - a[0]) * l) / d, b[1] + ((b[1] - a[1]) * l) / d];
    },
    // Straight on to the bridge from the meadow, and straight off it into the square.
    over: XZ[] = [on(bridge[1], bridge[0], 0.32), ...bridge, on(bridge[2], bridge[3], 0.06)];

  const fedAt = HERD.map((c) => onMeadow(c.feed, c.scale)),
    homeAt = HERD.map((c) => inTown(c.home, c.scale)),
    { trot, apart } = HERD_GAIT,
    seconds = (q: number) => q / trot.speed + trot.ease / 2;
  yield;

  // Over the bridge to be fed (their ways first: a cuy's day runs from when it comes to its place by him to when it does again).
  const back: { track: Track; first: number; whole: number }[] = [];
  for (const [k, c] of HERD.entries()) {
    const track = wayOf(homeAt[k], fedAt[k], [...c.to.map(fromSquare).reverse(), ...[...over].reverse(), ...c.by.map(byHim)], c.scale, HERD_FIT.stray, c.seed, floorAt);
    back.push({ track, first: seconds(passes(track, bridge[3])), whole: walkTiming(track.q, trot).seconds });
    yield;
  }
  const last = HERD.length - 1,
    // When each comes on to the bridge, from the start of his feeding: the last to go home the first to come, a party at a time.
    comes = back.map((_, k) => {
      const early = last - k < HERD_FIT.first,
        order = early ? last - k : last - HERD_FIT.first - k,
        loose = 2 * HERD_FIT.loose * (hash(HERD[k].seed * 1.7 + 4) - 0.5);
      if (!early) return (order - (last - HERD_FIT.first) / 2) * apart + loose - C.lengthOf(C.cuyLine) / 2 / trot.speed;
      const party = back.slice(-HERD_FIT.first);
      return order * apart + loose - HERD_FIT.ahead - max(...party.map((w, i) => w.whole - w.first + (HERD_FIT.first - 1 - i) * apart));
    }),
    there = back.map((w, k) => comes[k] + w.whole - w.first),
    leaves = back.map((w, k) => period + comes[k] - w.first);

  const acts: Act[][] = HERD.map(() => []),
    at = [...fedAt],
    until = [...there];
  let mood: Mood = 'wait';
  const add = (k: number, seconds: number, act: { kind: Act['kind'] } & Record<string, unknown>) => {
      acts[k].push({ ...act, t0: until[k], t1: until[k] + seconds } as unknown as Act);
      until[k] += seconds;
    },
    rest = (k: number, t: number) => {
      if (t > until[k] + 1e-6) add(k, t - until[k], { kind: 'stay', at: at[k], mood });
    },
    /** Off at `t` along a track, at a gait. */
    go = (k: number, t: number, track: Track, gait: DayGait, to: Stand) => {
      rest(k, t);
      const c = HERD[k];
      add(k, walkTiming(track.q, gait).seconds, { kind: 'go', track, gait, strides: max(1, round(track.q / (gait.stride * (c.stride / 0.3) * c.scale))) });
      at[k] = { ...onTrack(track, track.q), h: angleDiff(to.h, 0) };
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
          go(d.k, by === d.look ? t : until[d.k] + 1.9, track, HERD_GAIT.amble, onTrack(track, track.q));
        }
        at[d.k] = was;
      } else {
        const to = onMeadow(d.go, c.scale);
        go(d.k, t, way(d.k, to, (d.by ?? []).map(byHim)), HERD_GAIT.amble, to);
      }
    };

  // Waiting for him; fed, and then about the meadow by themselves.
  for (const k of HERD.keys()) rest(k, 0.6);
  mood = 'feed';
  for (const k of HERD.keys()) rest(k, fed);
  mood = 'graze';
  const settled = fed + 14,
    left = max(4, plays - settled - 7);
  for (const d of MEADOW_DAY) {
    does(d, d.soon !== undefined ? fed + d.soon : settled + left * (d.share ?? 0));
    yield;
  }

  // Home in a line: each sets off so that it comes to the bridge in its turn.
  const foot = over[0];
  const homeward: { track: Track; to: Stand; first: number }[] = [];
  for (const [k, c] of HERD.entries()) {
    const track = way(k, homeAt[k], [...over, ...c.to.map(fromSquare)], 0.016);
    homeward.push({ track, to: homeAt[k], first: seconds(passes(track, foot)) });
    yield;
  }
  const off = plays + HERD_FIT.up + max(...homeward.map((w, k) => w.first - k * apart));
  homeward.forEach((w, k) => go(k, max(until[k], off + k * apart - w.first), w.track, trot, w.to));
  mood = 'home';

  // (At home, what there is time for: they end it as they began, so each leaves as it came.)
  const [home, away] = [max(...until), min(...leaves)];
  for (const d of TOWN_DAY) if (mix(home, away, d.share ?? 0) + 5 < leaves[d.k]) does(d, mix(home, away, d.share ?? 0));
  back.forEach((w, k) => go(k, leaves[k], w.track, trot, fedAt[k]));
  yield;

  const act = (k: number, time: number) => {
    const from = there[k],
      t = from + ((((time - feed[0] - from) % period) + period) % period);
    return { act: acts[k].find((a) => t < a.t1) ?? acts[k][acts[k].length - 1], t };
  };
  /** A cuy at `time` of the town's (pure: the same time always gives the same answer). */
  const day = (k: number, time: number): CuyMoment => {
    const { act: a, t } = act(k, time),
      size = HERD[k].scale,
      since = t - a.t0;
    if (a.kind === 'go') return going(a, since, HERD[k]);
    if (a.kind === 'hop') return hopping(a.at, a.to, since / (a.t1 - a.t0), size);
    return nodded(a.at, resting(a.mood, k, since) * smooth(since, 0, 0.5) * smooth(a.t1 - t, 0, 0.5), size);
  };
  /** The still pose it settles into if its day is held at `time`: where it is on its four feet, its head as it was; on its way, stopped in its stride, looking a little to one side. */
  const still = (k: number, time: number): CuyMoment => {
    const { act: a, t } = act(k, time);
    if (a.kind === 'stay') return day(k, time);
    if (a.kind === 'hop') return nodded(t - a.t0 > HOP.long / 2 ? { ...a.at, h: a.to } : a.at, 0, HERD[k].scale);
    const m = going(a, t - a.t0, HERD[k], true),
      look = (n: number) => hash(HERD[k].seed * 3.7 + n) - 0.5;
    return { ...m, heading: m.heading + 0.42 * look(1.3), pitch: m.pitch + 0.16 * look(5.1) };
  };
  return { period, acts, act, floor: floorAt, day, still };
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
  m.roll = rock * go * sin(TAU * x);
  m.squash = 1 - 0.028 * go * beat;
  return m;
}
/** How its body nods as it stays somewhere: nibbling in bursts with its head down, looking up between them; at home, up and listening. */
function resting(mood: Mood, k: number, t: number) {
  const every = 3.4 + 0.7 * hash(k * 5 + 2),
    u = (t / every + hash(k * 3 + 1)) % 1,
    busy = smooth(u, 0, 0.1) * (1 - smooth(u, 0.62, 0.74)),
    nibble = 0.5 - 0.5 * cos(TAU * 2.4 * t);
  if (mood === 'feed') return busy * (0.03 + 0.035 * nibble) - (1 - busy) * 0.035;
  if (mood === 'graze') return busy * (0.095 + 0.03 * nibble) - (1 - busy) * 0.02;
  // (Waiting for him, one with its nose higher than another.)
  return (mood === 'wait' ? -0.02 - 0.07 * hash(k * 7 + 3) : -0.05) * busy;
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
  return { x: of('x'), y: of('y'), z: of('z'), heading: a.heading + angleDiff(b.heading, a.heading) * e, pitch: of('pitch'), roll: of('roll'), squash: of('squash'), feet: a.feet.map((v, i) => mix(v, b.feet[i], e) + (i % 3 === 1 ? lift[(i - 1) / 3] : 0)) };
}

/* ------------------------------------------------------------------ */
/* On the island                                                        */
/* ------------------------------------------------------------------ */
/** Held (Pause; reduced motion) they settle as the figures do, in the same time as their keeper, so that they are never out of step with him. */
const HERD_HOLD = { settle: 0.8, reduced: 0.15 };
/** Turns by a step of a look-about: new every `every` seconds, taken over the last `over` of them, from -1 to 1; and how far through the turn it is. */
function looks(t: number, every: number, over: number, seed: number) {
  const i = floor(t / every),
    at = (n: number) => 2 * hash(seed + n * 7.7) - 1,
    u = smooth(t - i * every, every - over, every);
  return { to: mix(at(i), at(i + 1), u), going: sin(PI * u), by: at(i + 1) - at(i) };
}
type Zoo = ReturnType<typeof createCuyAnimals>;
/** The update that puts a cuy where its day has it: its group, and its legs' corners in its mesh. */
function cuyClock(day: HerdDay, k: number, root: T.Group, legs: CuyLeg[], size: number) {
  const back = new T.Matrix4(),
    v = new T.Vector3(),
    last = new Float32Array(12);
  let mesh: T.BufferAttribute | null = null,
    moves = false;
  /** Whether the mesh drawn now (the town's batching makes a new one) still has this cuy's legs where they were built: if not, it goes on stiff legs. */
  const own = (p: T.BufferAttribute) => p.array instanceof Float32Array && legs.every(({ from, rest }) => p.count * 3 >= from * 3 + rest.length && [0, 1, 2].every((i) => abs(p.array[from * 3 + i] - rest[i]) < 1e-3));
  return figureClock<CuyMoment>({
    day: (t) => day.day(k, t),
    still: (t) => day.still(k, t),
    blend: blendCuy,
    settle: (_live, cut) => (cut ? HERD_HOLD.reduced : HERD_HOLD.settle),
    pose: (m) => {
      root.position.set(m.x, m.y, m.z);
      root.rotation.set(m.pitch, m.heading, m.roll, 'YXZ');
      const wide = size * (1.5 - 0.5 * m.squash);
      root.scale.set(wide, size * m.squash, wide);
      const p = (root.children[0] as T.Mesh).geometry.getAttribute('position') as T.BufferAttribute;
      if (p !== mesh) {
        mesh = p;
        last.fill(0);
        if ((moves = own(p))) p.setUsage(T.DynamicDrawUsage);
      }
      if (!moves) return;
      root.updateMatrix();
      back.copy(root.matrix).invert();
      let moved = false;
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
      const { from } = legs[0],
        end = legs[legs.length - 1];
      // (Out of sight nothing is sent to the card, and its list of what to send would grow.)
      if (!p.updateRanges.length) p.addUpdateRange(from * 3, end.from * 3 + end.rest.length - from * 3);
      p.needsUpdate = true;
    },
  });
}
/** The eight on the island, in `parent` (its group: its origin its middle, unturned), going about their day: each a mesh on a pivot of its own and one entry in the town's animated list, posed at time 0 as built. */
function* placeHerdSteps(ctx: { animated: TownContext['animated'] }, zoo: Zoo, parent: T.Object3D, times: HerdTimes): Steps<HerdDay> {
  const day = yield* herdDaySteps(times);
  for (const [k, c] of HERD.entries()) {
    const { root, legs } = zoo.walker({ coat: c.coat, poncho: c.poncho, seed: c.seed, scale: c.scale }),
      update = cuyClock(day, k, root, legs, c.scale);
    root.name = `cuy-herd-${k}`;
    root.userData.keepSeparate = true;
    update(0);
    parent.add(root);
    ctx.animated.push({ object: root, update });
    yield;
  }
  return day;
}
/** Something small an animal that stays does by itself: `pose` at a time of its own, which stops while the town is held. */
function idles(ctx: { animated: TownContext['animated'] }, object: T.Object3D, pose: (t: number) => void) {
  object.userData.keepSeparate = true;
  const update = figureClock<number>({ day: (t) => t, still: (t) => t, blend: (a) => a, settle: () => HERD_HOLD.reduced, pose });
  update(0);
  ctx.animated.push({ object, update });
}
/** An alpaca looking about: its head turned on its neck. */
const lookingAbout = (head: T.Object3D, pitch: number, seed: number) => (t: number) => {
  const a = looks(t, 5.2, 1.5, seed),
    b = looks(t + 1.7, 7.3, 1.8, seed + 3);
  head.rotation.set(pitch + 0.09 * b.to, 0.5 * a.to, 0.05 * a.to, 'YXZ');
};
/** A penguin shuffling round on the spot, rocking from foot to foot as it goes. */
const shuffling = (bird: T.Object3D, heading: number, seed: number) => {
  const y = bird.position.y;
  return (t: number) => {
    const { to, going, by } = looks(t, 6.1, 1.6, seed),
      rock = going * min(1, abs(by)) * sin(TAU * 2.1 * t);
    bird.rotation.set(0.03 * going, heading + 0.55 * to, 0.075 * rock, 'YXZ');
    bird.position.y = y + 0.006 * abs(rock);
  };
};
/** A macaw on its perch, bobbing with its whole body and leaning to look down now and then. */
const bobbing = (bird: T.Object3D, heading: number, seed: number) => (t: number) => {
  const { to, going } = looks(t, 5.6, 1.3, seed),
    u = (t / 9.4) % 1,
    bob = smooth(u, 0.1, 0.16) * (1 - smooth(u, 0.4, 0.46));
  bird.rotation.set(0.14 * bob * (0.5 - 0.5 * cos(TAU * 1.5 * t)) + 0.1 * max(0, to), heading + 0.3 * to, 0.05 * going, 'YXZ');
};

/* ------------------------------------------------------------------ */
/* All the zoo's animals                                                */
/* ------------------------------------------------------------------ */
/** The cuys that stay where they are: in the town (`town`), clear of the ways the eight take, and on the day meadow (`near` the keeper's place). */
export const STAYING: readonly ({ coat: CuyCoat; pose: CuyPose; poncho?: CuyPoncho; seed: number; scale?: number } & ({ town: Town } | { near: Near }))[] = [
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
/** Three alpacas on the crest's meadow, of three coats (bearing, how far out, the way it faces); the first looks about. */
const ALPACAS: readonly { at: readonly [phi: number, r: number, turn: number]; tone: AlpacaTone; grazing?: boolean }[] = [
  { at: [0.03, 9.9, 0.9], tone: 'cream' },
  { at: [0.335, 9.77, -0.6], tone: 'fawn', grazing: true },
  { at: [-0.132, 9.6, 1.5], tone: 'brown' },
];
/** Their size: an alpaca is 0.8 to 0.95 m at the withers under its fleece, and the keeper is 1.0 here for 1.75 m. */
const ALPACA_SIZE = 0.76;
/** Six penguins by their pool (along it and out, the plan's poolPoint; the way it faces), two and two, side by side as the island's file shows them: on its beach, clear of the water and the stones, and on the flat rock in it (`y`: its top there, cuy-land's); some shuffle round. */
const PENGUINS: readonly { at: readonly [along: number, out: number, turn: number]; pose: PenguinPose; y?: number; moves?: boolean }[] = [
  { at: [-2.84, -1.42, -0.25], pose: 'stand' },
  { at: [-2.86, -1.03, 0.35], pose: 'flap' },
  { at: [-0.81, 0.77, 0.5], pose: 'stand', y: 0.345, moves: true },
  { at: [-0.47, 0.47, 1.1], pose: 'turn', y: 0.41 },
  { at: [2.1, -1.43, -0.35], pose: 'stand', moves: true },
  { at: [2.2, -1.04, 0.7], pose: 'turn' },
];
/** Four macaws on their pergola's beam (which perch, the way it faces); one bobs. */
const MACAWS: readonly { perch: number; turn: number; kind: MacawKind; moves?: boolean }[] = [
  { perch: 1, turn: 0.1, kind: 'scarlet', moves: true },
  { perch: 2, turn: 0.9, kind: 'blue' },
  { perch: 3, turn: 1.3, kind: 'blue' },
  { perch: 4, turn: 3.05, kind: 'scarlet' },
];
/**
 * The zoo's animals into its group, one at a time: the ten cuys, three alpacas, six penguins and four
 * macaws that stay (batched with the island, but for a head and three birds that move a little by
 * themselves), then the eight. `perch` gives the pergola's perches; `times` is the keeper's day.
 */
export function* animalsSteps(ctx: TownContext, g: T.Object3D, perch: readonly ((t: number) => { x: number; y: number; z: number })[], times: HerdTimes): Steps<HerdDay> {
  const zoo = createCuyAnimals(ctx),
    floorAt = herdFloor(),
    K = C.KEEPER.feed,
    put = (o: T.Object3D, x: number, y: number, z: number, turn: number) => {
      o.position.set(x, y, z);
      o.rotation.y = turn;
      g.add(o);
      return o;
    };
  // The small ones first: the first of anything takes longest.
  for (const [i, m] of MACAWS.entries()) {
    const at = perch[m.perch](0),
      bird = put(zoo.macaw({ kind: m.kind, seed: 91 + i, scale: 1.25 }), at.x, at.y, at.z, m.turn);
    if (m.moves) idles(ctx, bird, bobbing(bird, m.turn, 7 * i));
    yield;
  }
  for (const [i, p] of PENGUINS.entries()) {
    const [x, z] = C.poolPoint(p.at[0], p.at[1]),
      // (On a slope: as high as the ground under the middle of its feet, which are ahead of it.)
      y = p.y ?? groundAt(x + 0.045 * sin(p.at[2]), z + 0.045 * cos(p.at[2])) + 0.008,
      bird = put(zoo.penguin({ pose: p.pose, seed: 81 + i, scale: 1.12 }), x, y, z, p.at[2]);
    if (p.moves) idles(ctx, bird, shuffling(bird, p.at[2], 5 * i));
    yield;
  }
  for (const [i, a] of ALPACAS.entries()) {
    const [x, z] = C.polar(a.at[0], a.at[1]),
      turn = a.at[2],
      looks = i === 0,
      seed = 71 + i,
      /** The ground `ahead` of its middle and `across` it, in its own size. */
      under = (ahead: number, across: number) => groundAt(x + (ahead * sin(turn) + across * cos(turn)) * ALPACA_SIZE, z + (ahead * cos(turn) - across * sin(turn)) * ALPACA_SIZE),
      // On the ground under its four feet, its back along it.
      [fl, fr, hl, hr] = [under(0.14, 0.096), under(0.14, -0.096), under(-0.25, 0.102), under(-0.25, -0.102)],
      slope: Slope = [(fl + fr - hl - hr) / (0.78 * ALPACA_SIZE), (fl + hl - fr - hr) / (0.396 * ALPACA_SIZE)],
      y = (fl + fr + hl + hr) / 4 + 0.055 * slope[0] * ALPACA_SIZE + 0.003,
      body = put(zoo.alpaca({ tone: a.tone, grazing: a.grazing, headless: looks, seed, scale: ALPACA_SIZE, slope }), x, y, z, turn);
    if (looks) {
      const { at, pitch } = ALPACA_HEAD.standing,
        neck = new T.Group();
      yield;
      neck.position.set(at[0], at[1] + slope[0] * at[2], at[2]).multiplyScalar(ALPACA_SIZE).applyEuler(body.rotation).add(body.position);
      neck.rotation.y = turn;
      const head = zoo.alpacaHead({ tone: a.tone, seed, scale: ALPACA_SIZE });
      neck.add(head);
      neck.userData.keepSeparate = true;
      g.add(neck);
      idles(ctx, head, lookingAbout(head, pitch, seed));
    }
    yield;
  }
  for (const c of STAYING) {
    const [x, z] = 'town' in c ? C.polar(c.town[0], c.town[1]) : [K.at[0] + c.near[0] * sin(K.ry) + c.near[1] * cos(K.ry), K.at[1] + c.near[0] * cos(K.ry) - c.near[1] * sin(K.ry)];
    put(zoo.cuy({ coat: c.coat, pose: c.pose, poncho: c.poncho, seed: c.seed, scale: c.scale }), x, floorAt(x, z), z, 'town' in c ? C.inward(c.town[0]) + c.town[2] : K.ry + (c.near[2] ?? 0));
    yield;
  }
  return yield* placeHerdSteps(ctx, zoo, g, times);
}
