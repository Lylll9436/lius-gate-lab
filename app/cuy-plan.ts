import { seaIsland, type SeaCoast } from './town-plan';

/* ------------------------------------------------------------------ */
/* The cuy island: CUY Lab's open zoo, off the east shore              */
/* ------------------------------------------------------------------ */
/*
 * This is the island's plan: its coast, water, walks, terraces and the places of all that stands on it. It is
 * the scene's (cuy-land lays its ground from it, cuy-zoo and cuy-house build on it) and never town-plan's, which
 * loads with the page: town-plan only knows the island's site, typed out, and check-town holds that to this.
 * Nothing here is worked out as it loads but lines through a few points; the coast's tables come when asked for.
 *
 * Everything is in the island's own frame (origin its middle, +x east, +z south). One round plaza is the
 * hub. From it the three regions of Peru open as three sectors: COSTA (west: desert sand and a sea pool),
 * SIERRA (north: three stepped terraces round the plaza like a theatre, the cuys' town on the lower two and
 * the alpacas' meadow on the third) and SELVA (east: a dense pocket of forest, and a pergola the macaws come to). Sea water
 * runs in at two bays and meets in a basin under the plaza's north rim, so the Sierra stands across a moat;
 * the arrival's axis parts the desert from the forest on the south. The loop walk leaves the plaza west and
 * comes back to it from the east, and changes its ground in every region.
 *
 * Polar places are given round the plaza's middle: `phi` from the axis (straight on from the arrival, about
 * north-north-west), positive toward the east; `r` out from the plaza's middle.
 */

/** The island's datum: its middle on the sea, the ellipse its coast is drawn on, and its beaches (town-plan's SeaDatum). */
export const CUY = { x: 56, z: 12.5, a: 12.7, b: 10.4, beach: 2.89, rocky: 0.85 };
/**
 * Its coast (town-plan's SeaCoast): three soft lobes, one a region, and three bays between them, the two
 * channels' mouths and the arrival's. `sierra shoulder` carries the turf out past the crest walk where it
 * comes down to the east bridge, so the walk keeps a verge there.
 */
export const CUY_COAST: SeaCoast = {
  waves: [[0.14, 2, 0.7], [0.12, 5, 1.9], [0.07, 7, 0.4]],
  features: [
    { name: 'costa', bearing: -1.12, swell: 1.05, width: 0.4, sand: 0.5 },
    { name: 'pool point', bearing: -0.5, swell: 0.55, width: 0.2, sand: 0.2 },
    { name: 'arrival bay', bearing: 0.36, swell: -1.0, width: 0.34, sand: 0.25 },
    { name: 'selva', bearing: 1.62, swell: 0.75, width: 0.55, sand: 0.1 },
    { name: 'selva south', bearing: 0.98, swell: 0.55, width: 0.2, sand: 0.3 },
    { name: 'east mouth', bearing: 2.5, swell: -1.2, width: 0.24, sand: 0.05 },
    { name: 'sierra shoulder', bearing: 2.7, swell: 0.5, width: 0.16, sand: 0 },
    { name: 'sierra', bearing: -2.92, swell: 1.25, width: 0.44, sand: 0 },
    { name: 'west mouth', bearing: -1.98, swell: -1.35, width: 0.26, sand: 0.05 },
  ],
  loose: 0.3,
  turf: [0.14, 4, 1.3],
  sandy: 1.55,
};
/** Its rocky stretches, where the beach is narrow: the Sierra's headland, the bar between the penguins' pool and the sea, and the back of the forest, whose tall trees stand down to the shore. */
export const CUY_ROCKY = [{ bearing: -2.86, half: 0.62, ease: 0.3 }, { bearing: -0.72, half: 0.3, ease: 0.3 }, { bearing: 2.06, half: 0.3, ease: 0.35 }];
/** The island as a sea island (town-plan's seaIsland): its shore's own functions, in world coordinates. */
export const cuy = seaIsland(CUY, CUY_COAST, CUY_ROCKY, 112);

export type XZ = [number, number];
const { sin, cos, hypot, PI, max, min, abs, atan2 } = Math;
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const ease = (t: number) => ((t = clamp01(t)), t * t * (3 - 2 * t));
/** A ramp with soft ends, nowhere steeper than 1.1 times an even one. */
const ramp = (t: number) => ((t = clamp01(t)), 0.8 * t + 0.2 * ease(t));

/* ---- the hub ---- */
export const PLAZA = { x: 0.6, z: 0.6, r: 2.3, y: 0.3 };
/** The arrival's bearing from the plaza (0 south, pi/2 east): the jetty, the gate and the plaza on one line, the cuys' square straight on. */
export const AXIS = 0.5;
export const polar = (phi: number, r: number): XZ => {
  const b = AXIS + PI - phi;
  return [PLAZA.x + r * sin(b), PLAZA.z + r * cos(b)];
};
export function toPolar(x: number, z: number) {
  const dx = x - PLAZA.x,
    dz = z - PLAZA.z,
    r = hypot(dx, dz);
  let phi = AXIS + PI - atan2(dx, dz);
  while (phi > PI) phi -= 2 * PI;
  while (phi <= -PI) phi += 2 * PI;
  return { phi, r };
}
/** The bearing (rotation.y of a thing whose front is +z) that looks from a place at `phi` back at the plaza's middle. */
export const inward = (phi: number) => AXIS - phi;
/** A point `s` to the east of the axis and `t` up it (toward the Sierra) from the plaza's middle: the frame of the plaza's inlay and of the cuys' bridge. */
export const axial = (s: number, t: number): XZ => onAxis(-t, s);
/** The point t along the arrival's axis, out from the plaza's middle, and `s` to its east. */
export const onAxis = (t: number, s = 0): XZ => [PLAZA.x + t * sin(AXIS) + s * cos(AXIS), PLAZA.z + t * cos(AXIS) - s * sin(AXIS)];
/** The other way about: how far out along that axis a place lies, and how far to its east. */
export const offAxis = (x: number, z: number): [number, number] => [(x - PLAZA.x) * sin(AXIS) + (z - PLAZA.z) * cos(AXIS), (x - PLAZA.x) * cos(AXIS) - (z - PLAZA.z) * sin(AXIS)];

/* ---- signed distances ---- */
export type Field = (x: number, z: number) => number;
export const disc = (cx: number, cz: number, r: number): Field => (x, z) => hypot(x - cx, z - cz) - r;
export function segment(x: number, z: number, a: XZ, b: XZ) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    t = clamp01(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return { d: hypot(x - a[0] - dx * t, z - a[1] - dz * t), t };
}
/** Distance to a line with a half-width at each of its points (evenly between them). */
export const stroke = (line: XZ[], half: number | number[]): Field => {
  const h = (i: number) => (typeof half === 'number' ? half : half[min(half.length - 1, i)]);
  const run = 8,
    runs = Array.from({ length: Math.ceil((line.length - 1) / run) }, (_, k) => {
      const from = k * run,
        to = min(line.length - 1, from + run);
      let [cx, cz, r, w] = [0, 0, 0, 0];
      for (let i = from; i <= to; i++) [cx, cz] = [cx + line[i][0] / (to - from + 1), cz + line[i][1] / (to - from + 1)];
      for (let i = from; i <= to; i++) [r, w] = [max(r, hypot(line[i][0] - cx, line[i][1] - cz)), max(w, h(i))];
      return { from, to, cx, cz, reach: r + w, low: 0 };
    });
  return (x, z) => {
    let best = Infinity,
      first = 0,
      least = Infinity;
    for (let k = 0; k < runs.length; k++) {
      const c = runs[k],
        d = (c.low = hypot(x - c.cx, z - c.cz) - c.reach);
      if (d < least) [least, first] = [d, k];
    }
    const over = (c: (typeof runs)[number]) => {
      for (let i = c.from; i < c.to; i++) {
        const s = segment(x, z, line[i], line[i + 1]);
        best = min(best, s.d - (h(i) + (h(i + 1) - h(i)) * s.t));
      }
    };
    over(runs[first]);
    for (let k = 0; k < runs.length; k++) if (k !== first && runs[k].low < best) over(runs[k]);
    return best;
  };
};
/** A box w by d about (cx, cz), turned `ry`, its corners rounded r. */
export const box = (cx: number, cz: number, w: number, d: number, ry = 0, r = 0): Field => {
  const c = cos(ry),
    s = sin(ry);
  return (x, z) => {
    const px = x - cx,
      pz = z - cz,
      lx = abs(px * c - pz * s) - w / 2 + r,
      lz = abs(px * s + pz * c) - d / 2 + r;
    return hypot(max(lx, 0), max(lz, 0)) + min(max(lx, lz), 0) - r;
  };
};
/** A smooth union with a fillet of about k. */
export const blend = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};
export const union = (k: number, ...f: Field[]): Field => (x, z) => f.reduce((d, g) => blend(d, g(x, z), k), 1e3);
/** A smooth line through points (Catmull-Rom, centripetal enough at these spacings), about `step` apart. */
export function spline(points: XZ[], step = 0.12): XZ[] {
  const out: XZ[] = [];
  const P = (i: number): XZ => points[max(0, min(points.length - 1, i))];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)],
      n = max(2, Math.ceil(hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n,
        f = (q0: number, q1: number, q2: number, q3: number) => 0.5 * (2 * q1 + (q2 - q0) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t * t + (3 * q1 - q0 - 3 * q2 + q3) * t * t * t);
      out.push([f(a[0], b[0], c[0], d[0]), f(a[1], b[1], c[1], d[1])]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
export const lengthOf = (line: XZ[]) => line.slice(1).reduce((s, p, i) => s + hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

/* ---- the coast ---- */
/** Where a point lies on its ray from the island's middle (seaIsland's `at`), and `inland`, how far in from the turf's edge along it (positive on land). */
export function coast(x: number, z: number) {
  const at = cuy.at(x + CUY.x, z + CUY.z) as ReturnType<typeof cuy.at> & { inland: number };
  at.inland = at.reach - at.beach - at.out;
  return at;
}

/* ---- water: the basin, its two channels, and the penguins' pool ---- */
export const BASIN = { r0: 2.62, r1: 4.75, west: -0.62, east: 1.04 };
const CHANNEL = {
  west: [polar(-0.6, 3.75), polar(-0.7, 5.4), polar(-0.7, 8.3), polar(-0.66, 11), polar(-0.6, 14)],
  east: [polar(1.02, 3.75), polar(1.1, 5.4), polar(1.09, 8.3), polar(1.04, 10.6), polar(0.98, 14)],
  half: [0.62, 0.62, 0.66, 0.95, 1.9],
};
const basin: Field = (x, z) => {
  const { phi, r } = toPolar(x, z),
    mid = (BASIN.west + BASIN.east) / 2,
    half = (BASIN.east - BASIN.west) / 2,
    rm = (BASIN.r0 + BASIN.r1) / 2,
    dr = abs(r - rm) - (BASIN.r1 - BASIN.r0) / 2 + 0.35,
    da = (abs(phi - mid) - half) * max(r, 1.5) + 0.35;
  return hypot(max(dr, 0), max(da, 0)) + min(max(dr, da), 0) - 0.35;
};
export const channels = union(0.9, basin, stroke(spline(CHANNEL.west, 0.4), CHANNEL_HALF(CHANNEL.west)), stroke(spline(CHANNEL.east, 0.4), CHANNEL_HALF(CHANNEL.east)));
/** The channels' half-widths along their splined lines (CHANNEL.half at their points). */
function CHANNEL_HALF(line: XZ[]) {
  const s = spline(line, 0.4),
    n = s.length - 1,
    H = CHANNEL.half;
  return s.map((_, i) => {
    const u = (i / n) * (H.length - 1),
      k = min(H.length - 2, Math.floor(u));
    return H[k] + (H[k + 1] - H[k]) * (u - k);
  });
}
/** The penguins' sea pool: a kidney along the shore, its outer side a bar of rocks. */
export const POOL = { x: -7.75, z: 6.35, turn: 0.83 };
const poolAt = (along: number, out: number): XZ => [POOL.x + along * cos(POOL.turn) - out * sin(POOL.turn), POOL.z + along * sin(POOL.turn) + out * cos(POOL.turn)];
export const poolPoint = poolAt;
export const pool = union(0.8, disc(...poolAt(-1.95, 0.1), 1.12), disc(...poolAt(-0.45, 0.2), 1.42), disc(...poolAt(1.35, 0.05), 1.15), disc(...poolAt(0.35, -0.85), 0.72), stroke([poolAt(1.7, 0.6), poolAt(2.55, 2.0), poolAt(3.0, 3.6)], [0.5, 0.54, 1.0]));
/** All the island's inland water: the distance to its edge, negative in it. The cutter, the shore, the shallows, the foam, the floor and the checks read this one. */
export const water: Field = (x, z) => min(channels(x, z), pool(x, z));
/**
 * The width on the town's shore profile (town-ground's SHORE_PROFILE: 2.89 at the waterline, 1.9 dry sand,
 * past it the shelf) that the inland water's edge makes at a distance d from it: over about a unit the sand
 * falls to the water, wet by it, and from the edge a trough goes down to the beds, all of it within `side`.
 */
const bankWidth = (d: number, side = 0.5) => (d >= 0 ? 2.89 - 1.15 * d - 2 * max(0, d - 0.7) ** 2 : 2.89 + 3.3 * (1 - (1 - min(1, -d / side)) ** 2));
/**
 * The shore profile's width at a point of the beach or the shelf off it: the coast's own along its ray,
 * opened into a trough where the channels and the pool run out to sea, with a soft corner either side, so the
 * beach turns into each mouth as one shore; the trough's sides flatten, and its brows round off, as it runs
 * out over the shelf (or each lip would run on under the sea as a ridge the light picks out).
 */
export function shoreWidth(x: number, z: number) {
  const w = coast(x, z).shore,
    d = water(x, z),
    out = ease((w - 2.9) / 1.6);
  return d > 2.4 ? w : -blend(-w, -bankWidth(d, 0.5 + 0.6 * out), 0.7 + 1.9 * out);
}

/* ---- the walks ---- */
export const WALK = { half: 0.5, main: 0.65 };
/** The loop: from the plaza's west rim past the house and the pool, over the west channel, along the Sierra behind the cuys' town, over the east channel, through the forest and back to the plaza's east rim. */
export const LOOP: Record<'costa' | 'sierra' | 'selva', XZ[]> = {
  // (Its last bend is an easy one and done before the west bridge, whose foot it meets square, in its middle.)
  costa: spline([[-0.9, 2.0], [-2.1, 3.4], [-4.1, 3.92], [-6.2, 3.85], [-7.75, 2.75], [-8.21, 1.2], [-7.62, -0.75], polar(-0.8, 8.3)]),
  sierra: spline([polar(-0.8, 8.3), polar(-0.6, 8.3), polar(-0.35, 8.3), polar(-0.1, 8.3), polar(0.15, 8.3), polar(0.4, 8.3), polar(0.65, 8.3), polar(0.95, 8.3), polar(1.2, 8.3)]),
  selva: spline([polar(1.2, 8.3), [7.2, -4.35], [8.0, -2.4], [8.1, -0.45], [7.45, 1.2], [6.1, 2.05], [4.4, 2.05], [2.6, 1.35]]),
};
/** The arrival: the jetty, the gate, the plaza. */
export const ARRIVAL = { gate: 6.0, deck0: 7.0, deck1: 11.0, half: 0.62 };
/** The reed boat moored at the jetty: its middle, and its heading. */
export const MOORED = { at: onAxis(10.1, -1.14), turn: AXIS + 0.12 };
/**
 * What the pointer finds of the two past the waterline: a box each, up to `top` over the water, `w` across and `d`
 * along its own way. (The jetty's to its posts and just over its boards, not to the posts' tops: a box is seen at a
 * slant, and what stands over the boards would take in as much open sea behind. The boat's a little ahead, for its prow.)
 */
export const AFLOAT = [
  { at: onAxis((ARRIVAL.deck0 + ARRIVAL.deck1) / 2), turn: AXIS, w: 1.5, d: 4.06, top: 0.42 },
  { at: [MOORED.at[0] + 0.1 * sin(MOORED.turn), MOORED.at[1] + 0.1 * cos(MOORED.turn)] as XZ, turn: MOORED.turn, w: 0.62, d: 2.1, top: 0.34 },
];
export const arrival = stroke([onAxis(1.8), onAxis(ARRIVAL.deck0 + 0.2)], WALK.main);
export const LOOKOUTS = {
  /** Over the penguins' pool. */ pool: { at: [-7.0, 3.95] as XZ, r: 1.0 },
  /** Before the macaws' pergola, where the boards widen, and the bench there: on the outer half of the widening, along the walk, its face to the pergola, so the walk goes by behind it as wide as anywhere. */ pergola: { at: [7.62, 0.92] as XZ, bench: [8.0, 1.1] as XZ },
};
const half = WALK.half;
/** The pool lookout's round: the walk's shell widens to it, the wall and the rail stand on it, the forecourt ends on it. */
export const poolRound = disc(...LOOKOUTS.pool.at, LOOKOUTS.pool.r);
export const costaWalk = union(0.5, stroke(LOOP.costa, half), poolRound);
export const sierraWalk = stroke(LOOP.sierra, half);
/** The boardwalk swells before the macaws' pergola: its half-width at a point of its line. */
export const boardHalf = (x: number, z: number) => half + 0.42 * Math.exp(-((hypot(x - LOOKOUTS.pergola.at[0], z - LOOKOUTS.pergola.at[1]) / 0.95) ** 2));
export const selvaWalk = stroke(LOOP.selva, LOOP.selva.map((p) => boardHalf(...p)));
export const plaza = disc(PLAZA.x, PLAZA.z, PLAZA.r);

/* ---- the zoo's house ---- */
export const HOUSE = { x: -4.5, z: 1.7, w: 4.2, d: 3.1 };
export const house = box(HOUSE.x, HOUSE.z, HOUSE.w, HOUSE.d);
/**
 * Its outside stair comes down onto stone: broad slabs from its first riser (x -6.02: cuy-house's `stair`) to the Costa's
 * walk, square to the flight and as wide as it is with its flank. By their ends, from the stair out: one that fills the
 * corner as far as the house's own west face, one in the lawn, and one cut to the walk's kerb.
 */
export const STAIR_SLABS = { z: [HOUSE.z - 2.1, HOUSE.z - 1.6], x: [[-6.0, -6.63], [-6.705, -6.985], [-7.06]] };
/** Its front: paving before it that turns in one easy bend to the plaza. */
const front = stroke([[-7, 3.84], [-4.4, 3.84], [-3.2, 3.73], [-2, 3.3], [-0.6, 2.5]], 0.6);
/** Its forecourt: that, up to the pool lookout's round, whose line its kerb carries on between flags and shell; and the floor under its porch. */
export const forecourt = union(0.3, (x, z) => max(front(x, z), -0.1 - poolRound(x, z)), box(-1.85, 1.7, 1.3, 3.0, 0, 0.1));
/** The hub's stone floor: the plaza, the forecourt and the arrival, one outline with soft corners. */
export const paving = union(0.8, plaza, forecourt, arrival);

/* ---- relief ---- */
/**
 * The Sierra: a hill across the moat, cut into terraces that turn round the plaza. Its crest (the loop walk's)
 * is `crest` up for `level` radians either side of `mid`, where the bench stands, and comes down to the channels'
 * banks (`bank`, the lower terrace's own level) over `fall` radians on the east and `west` on the west: nowhere
 * steeper than 1 in 6 along the walk (check-town), and level for the last step to each bridge. The cuys' two
 * terraces are cut into it (`lower` inside r1, `upper` between r1 and r2), and the alpacas' meadow stands
 * `meadow` over it past r3. A terrace's wall dies out where the hill comes down to its level, as cut terraces do.
 */
export const SIERRA = { mid: 0.26, level: 0.13, fall: 0.565, west: 0.685, bank: 0.48, crest: 1.14, lower: 0.48, upper: 0.84, meadow: 0.42, r1: 6.3, r2: 7.72, r3: 8.98 };
/** Whether a point is on the Sierra's side of the moat, softly irrelevant elsewhere: its sector between the channels. */
export const inSierra = (x: number, z: number) => {
  const { phi, r } = toPolar(x, z);
  return r > 3.6 && phi > -0.7 && phi < 1.1;
};
/** The crest's height on a bearing from the plaza (the loop walk's, on every radius). */
const crestAt = (phi: number) => SIERRA.bank + (SIERRA.crest - SIERRA.bank) * (1 - ramp((abs(phi - SIERRA.mid) - SIERRA.level) / (phi < SIERRA.mid ? SIERRA.west : SIERRA.fall)));
export const hill = (x: number, z: number) => crestAt(toPolar(x, z).phi);
/** How far the meadow's bank takes to come down to the turf's lip: most of a unit and a half, less where the crest walk runs near the coast. */
const bankOver = (phi: number) => max(0.3, min(1.35, coast(...polar(phi, SIERRA.r3)).inland));
/** The Sierra's ground on each of its levels (0 the lower terrace, 1 the upper, 2 the crest, 3 the meadow, which alone comes down to the shore). */
export function terrace(level: number, x: number, z: number) {
  const S = SIERRA,
    { phi, r } = toPolar(x, z),
    h = crestAt(phi);
  if (level < 3) return level === 0 ? min(h, S.lower) : level === 1 ? min(h, S.upper) : h;
  const up = 1 - ease((abs(phi - 0.2) - 0.36) / 0.3),
    inland = coast(x, z).inland;
  return (h + S.meadow * up + 0.12 * up * ease((r - 9.4) / 1.4)) * (inland > 1.35 ? 1 : ease(inland / bankOver(phi)));
}
const levelAt = (r: number) => (r < SIERRA.r1 ? 0 : r < SIERRA.r2 ? 1 : r < SIERRA.r3 ? 2 : 3);
const bump = (x: number, z: number, cx: number, cz: number, r: number, h: number) => {
  const d = hypot(x - cx, z - cz) / r;
  return d < 1 ? h * (1 - ease(d)) : 0;
};
/**
 * The hub's, the Costa's and the Selva's ground but for the penguins' pool: a gentle dome that comes down to
 * the turf's lip over 2.2, a dune or two on the desert, a rise under the forest. The walks keep their level
 * where they run near the shore: the arrival eases down to the jetty's deck, the boardwalk is level to the
 * east bridge.
 */
export function dome(x: number, z: number) {
  const inland = coast(x, z).inland;
  let h = PLAZA.y;
  if (x < 0) h += bump(x, z, -10.4, 1.6, 2.2, 0.28) + bump(x, z, -3.4, 7.0, 2.0, 0.22);
  else h += bump(x, z, 10.3, -3.3, 2.5, 0.3);
  if (inland < 2.2) h *= ease(inland / 2.2);
  // (Near the shore the two walks hold theirs, and the ground beside them comes to it over about a unit; past the arrival's paving it falls away under the jetty.)
  if (x > 1 && z > 4) {
    const out = hypot(x - PLAZA.x, z - PLAZA.z),
      near = (1 - ease((arrival(x, z) - 0.05) / 0.9)) * (1 - ease((out - ARRIVAL.deck0 - 0.08) / 0.3));
    if (near > 0) h += (ease(inland / 0.3) * (PLAZA.y - 0.09 * ease((out - 5) / 2)) - h) * near;
  } else if (x > 2.5 && z < -1.5 && inland < 2.2 && inland > 0) h = max(h, ease(inland / 0.3) * PLAZA.y * (1 - ease((selvaWalk(x, z) - 0.15) / 1.1)));
  return h;
}
/** How wide the pool's own beach is, from the water to the desert; and a circle that holds the pool with it. */
const POOL_BANK = 1.0;
const POOL_ROUND = { x: -7.6, z: 6.7, r: 5.6 };
/** The pool's own beach: its height a distance d from the water (negative under it) where the desert would stand at h; it goes down as sand does, on under the water to the pool's bed. */
export const poolShore = (d: number, h: number) => (d > 0 ? -0.024 + (h + 0.024) * ease((d - 0.05) / (POOL_BANK - 0.05)) : -0.024 - 0.316 * (1 - (1 - min(1, -d / 0.5)) ** 2));
/** The hub's, the Costa's and the Selva's ground: the dome, and the pool's beach let into it; only the lookout stays level to its rim, on a wall (cuy-land). */
export function low(x: number, z: number) {
  const h = dome(x, z);
  if (hypot(x - POOL_ROUND.x, z - POOL_ROUND.z) > POOL_ROUND.r) return h;
  const d = pool(x, z);
  if (d >= POOL_BANK) return h;
  const shore = poolShore(d, h),
    level = 1 - ease((costaWalk(x, z) - 0.02) / 0.22);
  return level > 0 ? shore + (h - shore) * level : shore;
}
/** The ground at a point of the island (the terraces' tops, the rest's low dome; the beach's own profile is the shore's). */
export function top(x: number, z: number) {
  return inSierra(x, z) ? terrace(levelAt(toPolar(x, z).r), x, z) : low(x, z);
}

/* ---- regions ---- */
export type Region = 'costa' | 'sierra' | 'selva' | 'hub';
/** Which region a point belongs to: the Sierra across the moat, the desert west of the arrival and the house, the forest east. */
export function region(x: number, z: number): Region {
  if (inSierra(x, z)) return 'sierra';
  const { phi } = toPolar(x, z);
  if (hub(x, z) < 0) return 'hub';
  return phi < 0 ? 'costa' : 'selva';
}
/** The cuys' day meadow, inside its low wall (whose middle runs 0.02 out from r). */
export const MEADOW = { x: 4.05, z: -0.35, r: 1.75 };
/** How far a point lies off the Costa's walk's middle, negative on its inner side (the house's). */
const offCosta: Field = (x, z) => {
  const L = LOOP.costa;
  let best = Infinity,
    side = 1;
  for (let i = 0; i + 1 < L.length; i += 4) {
    const a = L[i],
      b = L[min(L.length - 1, i + 4)],
      s = segment(x, z, a, b);
    if (s.d < best) [best, side] = [s.d, (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])];
  }
  return side > 0 ? -best : best;
};
const hubEast = union(0.9, disc(PLAZA.x - 0.2, PLAZA.z - 0.55, 2.5), disc(MEADOW.x, MEADOW.z, MEADOW.r + 0.02));
/** The hub's own ground, inside the loop: the house's lawn, out to the middle of the Costa's walk (which hides its edge), and the cuys' day meadow (whose wall hides its). */
export const hub: Field = (x, z) => min(hubEast(x, z), x < 0.4 ? max(offCosta(x, z), x - 0.4, -4.4 - z) : Infinity);

/* ---- the cuys' town ---- */
export type CuyHouse = { phi: number; r: number; w: number; d: number; wall: number; roof: 'tile' | 'thatch'; tone: number; door: number; kind?: 'bell' | 'tall' };
/** A street of theirs: a band round the plaza, `half` wide either side of r, from one bearing to another. */
export type CuyStreet = { r: number; half: number; from: number; to: number };
/**
 * Two rows of houses backed on the terrace walls, their streets before them, the square on the axis where the bridge
 * lands; and the ramp from the one street up to the other, `w` wide, coming `run` out from the upper terrace's wall.
 */
export const TOWN: { houses: CuyHouse[]; square: { phi: number; r: number }; ramp: { phi: number; w: number; run: number }; streets: CuyStreet[] } = {
  houses: [
    { phi: -0.315, r: 5.86, w: 0.84, d: 0.66, wall: 0.4, roof: 'thatch', tone: 1, door: 0 },
    { phi: -0.125, r: 5.84, w: 0.92, d: 0.7, wall: 0.58, roof: 'tile', tone: 0, door: 0, kind: 'tall' },
    { phi: 0.47, r: 5.84, w: 0.92, d: 0.7, wall: 0.44, roof: 'tile', tone: 2, door: 2 },
    { phi: 0.67, r: 5.86, w: 0.84, d: 0.66, wall: 0.4, roof: 'thatch', tone: 0, door: 0 },
    { phi: -0.17, r: 7.24, w: 0.88, d: 0.7, wall: 0.42, roof: 'tile', tone: 2, door: 2 },
    { phi: -0.02, r: 7.24, w: 0.86, d: 0.7, wall: 0.46, roof: 'thatch', tone: 0, door: 1 },
    { phi: 0.155, r: 7.22, w: 0.8, d: 0.72, wall: 0.42, roof: 'tile', tone: 3, door: 1, kind: 'bell' },
    { phi: 0.42, r: 7.24, w: 0.92, d: 0.7, wall: 0.56, roof: 'tile', tone: 1, door: 0, kind: 'tall' },
    { phi: 0.565, r: 7.26, w: 0.78, d: 0.66, wall: 0.4, roof: 'thatch', tone: 2, door: 2 },
  ],
  square: { phi: 0.165, r: 5.5 },
  ramp: { phi: 0.27, w: 0.42, run: 0.84 },
  streets: [
    { r: 5.19, half: 0.27, from: -0.46, to: 0.82 },
    { r: 6.64, half: 0.21, from: -0.3, to: 0.68 },
  ],
};
export const cuySquare = box(...polar(TOWN.square.phi, TOWN.square.r), 1.5, 1.2, inward(TOWN.square.phi), 0.12);

/* ---- the floors and the bridges ---- */
/**
 * How high what is laid on the island's ground stands over it: the one table of these heights. cuy-land lays the
 * walks, the streets and the square by it, cuy-built the boards and the bridges and cuy-town its ramp; the cuys
 * (cuy-herd) and their keeper (cuy-figure) stand on it, and check-herd and check-matias hold it to what is drawn.
 */
export const FLOOR = {
  /** The hub's stone: its flags; the plaza's ring of darker stone on them, and the crown of the kerb round them all; its inlay; and how much lower the turf is laid along that kerb. */
  flags: 0.022,
  ring: 0.034,
  inlay: 0.04,
  dip: 0.05,
  /** The Costa's walk: its crushed shell, and the flags laid in it; the crest walk's two rows of flags, the inner a hair the lower (each lies a little over the other's edge). */
  shell: 0.017,
  flagged: 0.027,
  setts: [0.017, 0.021],
  /** The slabs in the lawn before the house's outside stair, a little proud of the walk's kerb. */
  slabs: 0.028,
  /** The forest's boards. */
  boards: 0.085,
  /** The cuys' earth streets, their square's slab, and the head of the ramp up from the one street to the other (its foot comes in level with the ground). */
  street: 0.016,
  square: 0.03,
  ramp: 0.01,
  /** The copings of the moat's banks (give or take a hair, stone by stone). */
  coping: 0.035,
};
/**
 * The cuys' bridge: from their day meadow along the basin before the plaza's low wall, a step in plan, up to the
 * square. Its deck is `half` wide either side of its line, `y` high over the water and `end` at the square, where
 * it has come up over the shares `up` of the way; at both ends its boards lie over the bank's coping, a hair proud
 * of it, and end just behind it.
 */
export const CUY_BRIDGE = { half: 0.24, y: PLAZA.y + 0.06, end: SIERRA.lower + 0.06, up: [0.6, 0.87], line: [axial(2.8, 1.07), axial(2.8, 3.42), axial(0.82, 3.42), axial(0.82, 4.95)] as XZ[] };
export const cuyBridge = CUY_BRIDGE.line;
/** Its line as it is built and walked, its two corners just rounded. */
export const cuyLine: XZ[] = cuyBridge.flatMap((b, i): XZ[] => {
  if (!i || i + 1 === cuyBridge.length) return [b];
  const toward = (q: XZ): XZ => {
      const f = 0.26 / hypot(q[0] - b[0], q[1] - b[1]);
      return [b[0] + (q[0] - b[0]) * f, b[1] + (q[1] - b[1]) * f];
    },
    [p, q] = [toward(cuyBridge[i - 1]), toward(cuyBridge[i + 1])];
  return Array.from({ length: 7 }, (_, k): XZ => {
    const t = k / 6;
    return [(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * b[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * b[1] + t * t * q[1]];
  });
});
/** The height of its deck a share t of the way along that line (0 their day meadow, 1 their square). */
export const cuyDeck = (t: number) => CUY_BRIDGE.y + (CUY_BRIDGE.end - CUY_BRIDGE.y) * ease((t - CUY_BRIDGE.up[0]) / (CUY_BRIDGE.up[1] - CUY_BRIDGE.up[0]));
/**
 * The loop's two bridges, over the west channel and the east: on the walk's own round behind the cuys' town (`r`),
 * `half` wide either side of it, each from one bearing to another. Their decks run from `up` over the ground at the
 * one end to as much at the other (over the moat's coping on the Sierra's side, onto the forest's boards level with
 * them), bowed by `arch`: no steeper than about 1 in 6, as the walks are.
 */
export const BRIDGES = {
  r: 8.3,
  half: 0.56,
  arch: 0.06,
  spans: [
    { from: -0.845, to: -0.565, up: [0.04, 0.068] },
    { from: 0.965, to: 1.225, up: [0.068, FLOOR.boards] },
  ],
};
/** The height of such a bridge's deck a share t of the way over it. */
export function bridgeDeck({ from, to, up }: (typeof BRIDGES.spans)[number], t: number) {
  const [y0, y1] = [top(...polar(from, BRIDGES.r)) + up[0], top(...polar(to, BRIDGES.r)) + up[1]];
  return y0 + (y1 - y0) * t + BRIDGES.arch * sin(PI * t);
}
/**
 * Where the forest's boards lie (negative on them): the walk, from the east bridge's end, whose deck they go on from,
 * to the plaza's kerb, a hair over its outer edge (`boardEnd`): they are cut to its curve, and the kerb goes on unbroken.
 */
export const boardEnd: Field = (x, z) => -0.04 - paving(x, z);
export const boardwalk: Field = (x, z) => max(selvaWalk(x, z), boardEnd(x, z), (BRIDGES.spans[1].to - toPolar(x, z).phi) * BRIDGES.r);
/** Where the low wall round the cuys' day meadow stands, as a point on its ring sees it (positive there): it is open to the water, to the plaza, to the boardwalk and at the foot of their bridge. */
export const meadowWall: Field = (x, z) => min(channels(x, z) - 0.34, plaza(x, z) - 0.12, selvaWalk(x, z) - 0.1, hypot(x - cuyBridge[0][0], z - cuyBridge[0][1]) - 0.85);

/* ---- the macaws' pergola: open posts and a ring beam they come to by themselves, nothing over it or round it; every post's foot off the forest's boards ---- */
export const PERGOLA = { at: [9.93, 2.0] as XZ, r: 1.3 };

/* ---- the keeper's places ---- */
/** Where he kneels to feed the cuys, on their day meadow, and the bench on the crest, over their roofs, where he plays to them. (Where he films them from he works out for himself, by the gap between their roofs: cuy-figure.) */
export const KEEPER = {
  feed: { at: [3.55, -1.05] as XZ, ry: 0.12 },
  /** His barrow of greens, left along the meadow's wall (its wheel at the wall's end, its handles into the meadow): a corner of it within his reach from where he stands before he kneels. On the side of its tub that is turned to him hangs a lantern, for the nights. */
  barrow: { at: [4.132, -1.688] as XZ, ry: 3.0, lantern: [4.212, -1.4] as XZ },
  /** Where he plays, and the lantern that stands on the free end of his bench. */
  bass: { at: polar(0.29, 8.42) as XZ, ry: inward(0.29), lantern: [-1.627, -7.57] as XZ },
};
/** How long he and the animals take to settle when the town is held (Pause), and under reduced motion (seconds). One for all of them: each clock falls behind by its own at every Pause, and with two the cuys would drift from their keeper. */
export const ZOO_HOLD = { settle: 0.8, reduced: 0.15 };
/** How fast his tune goes (beats a minute): he taps his foot to it, and the cuy that has come up to listen nods. */
export const ZOO_TEMPO = 100;

/* ---- the lamps ---- */
/** Low, six: a pair on the sea's side of the gate, either side of the jetty's head (the first and the last here), one where the gate's path, the forecourt and the plaza meet, one at the Costa's turn, one by the bench on the crest, and one on the grass between the forest's boards and the cuys' day meadow. */
export const LAMPS: XZ[] = [onAxis(6.9, -1.12), [0.5, 3.35], [-8.8, 2.4], polar(0.45, 8.62), [5.85, 1.25], onAxis(6.9, 1.12)];
/** Whether a lamp is one of the pair at the gate; and how each is turned: those two square to the gate, the others no two alike. */
export const byTheGate = (k: number) => k === 0 || k === 5;
export const lampTurn = (k: number) => AXIS + (byTheGate(k) ? 0 : k * 0.9);
