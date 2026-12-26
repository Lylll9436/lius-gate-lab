import type { BuildingId } from './city-data';
import { GATE_FILE } from './chapter-bearings';
export { chapterBearings } from './chapter-bearings';

/**
 * The plan of the town: one island, one plaza around the gate, a ring road,
 * four avenues, a row of terrace houses, a harbour and a few hills.
 * Pure data and maths; nothing here touches WebGL.
 */
export type XZ = [number, number];
const TAU = Math.PI * 2;
export const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 78.23) * 43758.5453;
  return v - Math.floor(v);
};
const gauss = (t: number) => Math.exp(-t * t);
export const angleDiff = (a: number, b: number) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

/* ------------------------------------------------------------------ */
/* Island                                                              */
/* ------------------------------------------------------------------ */

/** Island radius by bearing: a soft superellipse, a harbour bay in the south-east, a headland in the north-west. */
export function islandRadius(a: number) {
  const c = Math.cos(a),
    s = Math.sin(a);
  let r = 27.5 / Math.pow(c ** 4 + s ** 4, 0.25);
  r +=
    0.9 * Math.sin(a * 5 + 0.6) +
    0.5 * Math.sin(a * 9 + 1.9) +
    0.25 * Math.sin(a * 17 + 0.4);
  r -= 6.2 * gauss(angleDiff(a, 0.95) / 0.3);
  r += 2.4 * gauss(angleDiff(a, 3.85) / 0.32);
  return r;
}
export const OUTLINE_SAMPLES = 220;
export const islandOutline: XZ[] = Array.from(
  { length: OUTLINE_SAMPLES },
  (_, i) => {
    const a = (i / OUTLINE_SAMPLES) * TAU,
      r = islandRadius(a);
    return [Math.cos(a) * r, Math.sin(a) * r];
  },
);
export const islandBanks = [islandOutline];
export function onIsland(x: number, z: number, margin = 0) {
  return Math.hypot(x, z) < islandRadius(Math.atan2(z, x)) - margin;
}

/** Gentle hills on the outskirts; streets and building sites stay on the flat plateau. */
export const mounds = [
  { x: -20, z: -19, r: 4.5, h: 1.1 },
  { x: 22, z: -18, r: 4.5, h: 0.8 },
  // South of the terrace, clear of the cottage set back beside it.
  { x: -21.5, z: 15.5, r: 4.5, h: 0.6 },
  { x: 23, z: 4, r: 4, h: 0.5 },
];
export function terrainHeight(x: number, z: number) {
  let y = 0;
  for (const m of mounds) {
    // (Nothing outside the mound's square, where most of the town is: batch() asks this of every vertex.)
    if (Math.abs(x - m.x) >= m.r || Math.abs(z - m.z) >= m.r) continue;
    const d = Math.hypot(x - m.x, z - m.z) / m.r;
    if (d < 1) y += m.h * (1 - d * d) ** 2;
  }
  if (y === 0) return y;
  // Cut a flat pad under each cottage so its plinth sits level (cottages is only read at call time).
  for (const c of cottages) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < 3.4) {
      const t = Math.max(0, (d - 2.2) / 1.2);
      y *= t * t * (3 - 2 * t);
    }
  }
  return y;
}

/* ------------------------------------------------------------------ */
/* Streets                                                             */
/* ------------------------------------------------------------------ */

export const PLAZA_RADIUS = 5.2;
export const ROAD_WIDTH = 1.7,
  PAVEMENT_WIDTH = 1.1;
export const ring = { hw: 16, hd: 14, cz: 1, radius: 5 };
/** Surface tops: the road lies on the grass; pavements, the plaza and kerbs are raised slabs. */
export const levels = { road: 0.02, pavement: 0.1, plaza: 0.1, kerb: 0.14 };

/** A closed rounded rectangle, sampled clockwise when seen from above. */
export function roundedRect(
  hw: number,
  hd: number,
  radius: number,
  cz = 0,
  cornerSamples = 10,
): XZ[] {
  const points: XZ[] = [];
  const corners: [number, number, number][] = [
    [hw - radius, cz - hd + radius, -Math.PI / 2],
    [hw - radius, cz + hd - radius, 0],
    [-hw + radius, cz + hd - radius, Math.PI / 2],
    [-hw + radius, cz - hd + radius, Math.PI],
  ];
  for (const [cx, cz2, start] of corners)
    for (let i = 0; i <= cornerSamples; i++) {
      const a = start + (i / cornerSamples) * (Math.PI / 2);
      points.push([cx + Math.cos(a) * radius, cz2 + Math.sin(a) * radius]);
    }
  return points;
}
export const ringLine = roundedRect(ring.hw, ring.hd, ring.radius, ring.cz);
/** Three avenues reach the ring; the short north avenue ends at the Town Hall steps. */
export const avenues: { id: string; from: XZ; to: XZ; crossing: boolean }[] = [
  { id: 'north', from: [0, -PLAZA_RADIUS], to: [0, -6.0], crossing: false },
  { id: 'south', from: [0, PLAZA_RADIUS], to: [0, ring.cz + ring.hd], crossing: true },
  { id: 'west', from: [-PLAZA_RADIUS, 0], to: [-ring.hw, 0], crossing: true },
  { id: 'east', from: [PLAZA_RADIUS, 0], to: [ring.hw, 0], crossing: true },
];
/** Where avenues meet the ring: crossings, and a gap in trees and lamps. */
export const junctions: XZ[] = avenues.filter((a) => a.crossing).map((a) => a.to);

export function polylineLength(points: XZ[], closed = false) {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  if (closed)
    total += Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1]);
  return total;
}
/**
 * Position and heading at a distance along a polyline. The heading is the segment's, so it steps
 * at each vertex; with `smooth` it turns evenly through each vertex instead, over half the
 * shorter of its two segments either side, so a mover rounds a sampled arc as it would a true one.
 */
export function samplePolyline(points: XZ[], distance: number, closed = false, smooth = false) {
  const total = polylineLength(points, closed);
  let d = ((distance % total) + total) % total;
  const n = points.length,
    count = closed ? n : n - 1;
  // A neighbouring segment's length and heading, and a heading part-way from one to another.
  const segment = (i: number) => {
    const a = points[(i + n) % n],
      b = points[(i + 1) % n];
    return { length: Math.hypot(b[0] - a[0], b[1] - a[1]), heading: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  };
  const turn = (from: number, to: number, w: number) => {
    const h = from + angleDiff(to, from) * w;
    return Math.atan2(Math.sin(h), Math.cos(h));
  };
  for (let i = 0; i < count; i++) {
    const a = points[i],
      b = points[(i + 1) % n];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= length || i === count - 1) {
      const t = length ? Math.min(1, d / length) : 0,
        along = t * length,
        heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
      let h = heading;
      if (smooth && (closed || i > 0)) {
        const prev = segment(i - 1),
          half = Math.min(prev.length, length) / 2;
        if (along < half) h = turn(prev.heading, heading, 0.5 + (0.5 * along) / half);
      }
      if (smooth && (closed || i < count - 1)) {
        const next = segment(i + 1),
          half = Math.min(next.length, length) / 2;
        if (length - along < half) h = turn(heading, next.heading, 0.5 - (0.5 * (length - along)) / half);
      }
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, heading: h };
    }
    d -= length;
  }
  return { x: points[0][0], z: points[0][1], heading: 0 };
}
/** Subdivide every segment of a closed polyline into ceil(length / step) equal pieces. */
export function densify(points: XZ[], step: number): XZ[] {
  const out: XZ[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      pieces = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < pieces; k++)
      out.push([a[0] + ((b[0] - a[0]) * k) / pieces, a[1] + ((b[1] - a[1]) * k) / pieces]);
  }
  return out;
}
/** Offset a closed polyline sideways (positive = to the right of travel). */
export function offsetPolyline(points: XZ[], offset: number, closed = true): XZ[] {
  const n = points.length;
  return points.map((p, i) => {
    const a = points[(i - 1 + n) % n],
      b = points[(i + 1) % n];
    if (!closed && (i === 0 || i === n - 1)) {
      const q = i === 0 ? b : a,
        dx = (i === 0 ? q[0] - p[0] : p[0] - q[0]),
        dz = (i === 0 ? q[1] - p[1] : p[1] - q[1]),
        l = Math.hypot(dx, dz) || 1;
      return [p[0] - (dz / l) * offset, p[1] + (dx / l) * offset];
    }
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1;
    return [p[0] - (dz / l) * offset, p[1] + (dx / l) * offset];
  });
}
export function distanceToSegment(p: XZ, a: XZ, b: XZ) {
  const x = b[0] - a[0],
    z = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z || 1)));
  return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - z * t);
}
export function distanceToPolyline(p: XZ, points: XZ[], closed = false) {
  let best = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++)
    best = Math.min(best, distanceToSegment(p, points[i], points[(i + 1) % points.length]));
  return best;
}
/** Distance from any paved street surface (plaza, avenues or ring). */
export function distanceToStreets(x: number, z: number) {
  const p: XZ = [x, z];
  let d = Math.max(0, Math.hypot(x, z) - PLAZA_RADIUS);
  d = Math.min(d, distanceToPolyline(p, ringLine, true) - ROAD_WIDTH / 2);
  for (const a of avenues)
    d = Math.min(d, distanceToSegment(p, a.from, a.to) - ROAD_WIDTH / 2);
  return d;
}
/** 1 inside the ring, its pavements, the terrace gardens and the residence's (the mown town lawn), fading to 0 over 2.5 units. */
export function lawnCore(x:number,z:number){const rr=(cx:number,cz:number,hx:number,hz:number,r:number)=>{const qx=Math.abs(x-cx)-hx+r,qz=Math.abs(z-cz)-hz+r;return Math.hypot(Math.max(qx,0),Math.max(qz,0))+Math.min(Math.max(qx,qz),0)-r;};const d=Math.min(rr(0,ring.cz,ring.hw+ROAD_WIDTH/2+PAVEMENT_WIDTH+1.2,ring.hd+ROAD_WIDTH/2+PAVEMENT_WIDTH+1.2,ring.radius+2),rr(-22,1,5,7,2.5),rr(-21.6,-10,4.4,3.6,2));const t=Math.min(1,Math.max(0,d/2.5));return 1-t*t*(3-2*t);}

/* ------------------------------------------------------------------ */
/* Sites                                                               */
/* ------------------------------------------------------------------ */

export type Site = {
  id: BuildingId;
  x: number;
  z: number;
  /** rotation.y: the building's local +z (its front) turns to this bearing. */
  rotation: number;
  w: number;
  d: number;
  height: number;
  /** The level its foot stands on: 0, the town's ground, unless given (the sky island's deck). */
  y?: number;
};
/**
 * The sky island's datum (sky-placement.md section 1; its outline, lawn, stations and slots are in
 * its own section below): a floating island for a neighbour of the town, off the north-west
 * headland, its middle at x, z. `top` is its deck's level, the lawn's highest point, where the
 * villa stands: the sea's level (town-shared's WATER) and `H`. The deck is an ellipse of half-axes
 * `a` and `b` turned by `heading` (rotation.y, the long axis on its local x): the long axis runs
 * north-south. The lawn falls by `dome` from the middle to the rim, where the coping's widest ring
 * lies `ring` under `top` (the placement's ring, 10.21); the rock under it tapers to its tip
 * `depth` below `top`, 1.5 over the sea (as deep as it may go: lower, it reads as a stilt; the
 * placement's 2.4 over it left a plate with a knob under it), the tip leaning `lean` toward the
 * island's own file's camera (skyTip).
 */
export const SKY = { x: -52, z: -24, H: 10.5, top: 10.472, heading: Math.PI / 2, a: 7.5, b: 6, dome: 0.3, ring: 0.26, depth: 9, lean: 1 };
/** The bearing the sky island's own file sees it from (chapterBearings['sky-island']): the gate's. */
const SKY_FILE = GATE_FILE;
/**
 * The rock's tip: SKY.depth under the deck's level, `lean` out from under the island's middle
 * toward the camera of its own file (SKY_FILE), so that from there the point hangs clear below
 * the body's near side.
 */
export function skyTip() {
  return { x: SKY.x + Math.sin(SKY_FILE) * SKY.lean, y: SKY.top - SKY.depth, z: SKY.z + Math.cos(SKY_FILE) * SKY.lean };
}
/**
 * The villa's site on the deck, in the villa's own frame (front +z, y 0 the deck's level, the
 * footprint's middle at the origin: the frame town-sky-villa's buildSkyVilla works in, and these
 * mirror its VILLA measures, which check-town holds them to). The footprint, `w` across and `d`
 * deep, holds the house, the raised terrace before it and the steps down to the lawn; nothing
 * reaches over `height` (the placement's cap is the deck plus 8.2, so the villa's y 0 may stand no
 * higher than 10.50). The house block (`house`: its half width, its back and front walls, the top
 * of its cornice and the flat of its hipped roof; how far its eave stands out of the walls and its
 * gutter out to; how far out the downpipes on its side walls reach, and how far back its back
 * door's hood and step reach) stands with its middle `back` north of the island's, front due
 * south; then the terrace's top, its front edge and its half width; the steps' half width and
 * their foot; and the chimney stacks either side (`x`, `z`, the shaft's half sizes and its top),
 * their copes (half sizes, top) and the tallest can's top.
 */
export const SKY_VILLA = {
  back: 0.8,
  w: 6.9,
  d: 6.8,
  height: 8.18,
  house: { hw: 3.2, back: -3.145, front: 1.255, cornice: 5.42, flat: 6.98, eave: 0.1, gutter: 0.245, pipes: 3.45, rear: -3.4 },
  terrace: { top: 0.5, front: 2.855, hw: 3.3 },
  steps: { hw: 0.67, front: 3.355, risers: 3 },
  chimneys: { x: 2.8, z: -0.945, hw: 0.5, hd: 0.31, top: 7.6, cope: { hw: 0.64, hd: 0.45, top: 7.76 }, cans: 8.171 },
};
/**
 * The tropic island's datum (its coast, lawn, paths and shore are in its own section below): a
 * neighbour's island on the sea off the south shore, for Filip Biljecki and UAL (Singapore lies to
 * the south), 54.6 out from the plaza and about 21 degrees east of due south. Its middle is at x, z.
 * Its coast (TROPIC_COAST) is drawn on the ellipse of half-axes `a` (east-west) and `b`
 * (north-south) that decision 2 placed (its shores at z 40.5 and 61.5, x 6.5 and 32.5): not that
 * ellipse itself (the owner: one plain ellipse looks strange), but a natural small island on it, its
 * waterline within 1.5 of the ellipse's box all round (TROPIC_SPAN; check-town measures its
 * clearances from the boat, the lighthouse beam, the gulls, the balloon and the plane to that line
 * and to the rocks that stand on it). Its beach runs `beach` out from the turf's edge to the waterline
 * on plain sand (the town's own shore profile, town-ground's SHORE_PROFILE, meets the sea that far
 * out), wider in its bay and on its tail, and `rocky` where its rocks stand (TROPIC_ROCKY). Its lawn
 * is a gentle dome, level with the turf's lip at its edge and `dome` over it in the middle; the
 * building and the round plaza before its door stand on a level terrace `pad` up (tropicTop).
 */
export const TROPIC = { x: 19.5, z: 51, a: 13, b: 10.5, beach: 2.89, rocky: 1.15, dome: 0.32, pad: 0.26 };
/**
 * The tropic island's coast, on TROPIC's ellipse, in the main island's shape language (islandRadius:
 * a base shape, a few low harmonics, a broad bay and a headland): on the ray of bearing b from its
 * middle its waterline lies tropicReach(b) out, the ellipse's radius there and
 * - `waves`, a gentle low-order wobble, [amount, harmonic, phase] each: amount sin(harmonic b + phase);
 * - `features`, the broad swells and hollows of its shore, each `swell` out to sea at its middle (a
 *   hollow's is negative) and easing off as a bell either side (exp(-(d / width)^2), d the bearing's
 *   angle from the feature's): the low rocky `point` behind the building, on the north-north-east,
 *   with its long `flank` to the north and a lesser swell on the `north-west` where its rocks end; the
 *   low rocky `knoll` on the south-west, the mound on its lawn (TROPIC_MOUND); the shallow sandy `bay`
 *   due south, in front of the building, its crescent beach running from the knoll's rocks to the
 *   fuller `south-east` (round the phone path) and on to the short sandy `tail` on the
 *   east-south-east, on its broad `tail base`; and the shallow `hollow` on the north-east between the
 *   tail and the point. (TROPIC_ROCKY's stones stand on the point and on the knoll.)
 * Its beach (tropicBeach) is TROPIC.beach on plain sand and wider where a feature brings sand (`sand`:
 * the share of its swell or hollow that is beach, so the lawn does not follow the tail out and the
 * bay's beach is a wide crescent) and by `loose` of the wobble, and wavers on its own (`turf`, as the
 * wobble's terms): so the turf's edge follows the coast loosely, never as a parallel line. Over the
 * rocky stretches the beach narrows to TROPIC.rocky instead, the lawn coming down to the stones.
 */
export const TROPIC_COAST = {
  waves: [[0.16, 2, 2.2], [0.1, 3, 0.4]] as [number, number, number][],
  features: [
    { name: 'point', bearing: Math.PI - 0.32, swell: 1.2, width: 0.3, sand: 0 },
    { name: 'flank', bearing: Math.PI + 0.12, swell: 0.25, width: 0.4, sand: 0 },
    { name: 'north-west', bearing: -2.15, swell: 0.3, width: 0.25, sand: 0 },
    { name: 'knoll', bearing: -0.98, swell: 1.2, width: 0.22, sand: 0 },
    { name: 'bay', bearing: 0, swell: -0.9, width: 0.3, sand: 0.15 },
    { name: 'south-east', bearing: 0.66, swell: 0.5, width: 0.36, sand: 0.3 },
    { name: 'tail', bearing: 1.3, swell: 1.5, width: 0.21, sand: 0.75 },
    { name: 'tail base', bearing: 1.0, swell: 0.3, width: 0.3, sand: 0.4 },
    { name: 'hollow', bearing: 2.05, swell: -0.6, width: 0.27, sand: 0.3 },
  ],
  loose: 0.45,
  turf: [0.12, 4, 1.3] as [number, number, number],
};
/** A value worked out when it is first asked for, and once (a sea island's tables: importing its plan costs nothing until something reads it). */
export function once<V>(work: () => V) {
  let known: { value: V } | undefined;
  return () => (known ??= { value: work() }).value;
}
/**
 * A smooth function of the bearing, tabulated at `steps` even bearings round from 0 with its slope
 * there, read back by cubic Hermite interpolation (C1: its value and slope run on smoothly; within a
 * few billionths of a unit of the function itself at these steps where it is smooth, a
 * ten-thousandth where a rocky stretch's ease begins or ends). The coast's functions are sums of nine
 * bells and a few waves, and the ground asks them tens of thousands of times as it is built.
 */
function rays(f: (bearing: number) => number, steps = 2048) {
  const step = TAU / steps,
    e = 1e-5,
    table = once(() => {
      const values = new Float64Array(steps),
        slopes = new Float64Array(steps);
      for (let k = 0; k < steps; k++) {
        values[k] = f(k * step);
        slopes[k] = (f(k * step + e) - f(k * step - e)) / (2 * e);
      }
      return { values, slopes };
    });
  return (bearing: number) => {
    const { values, slopes } = table(),
      u = (((bearing / step) % steps) + steps) % steps,
      k = Math.floor(u) % steps,
      k1 = (k + 1) % steps,
      t = u - Math.floor(u),
      t2 = t * t,
      t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * values[k] + (t3 - 2 * t2 + t) * step * slopes[k] + (3 * t2 - 2 * t3) * values[k1] + (t3 - t2) * step * slopes[k1];
  };
}
/**
 * A closed line's points (the last joins the first) in runs of `run`, with the circle round each (its
 * middle and radius), so that a search for the line's nearest point looks only at the runs near
 * enough to hold it.
 */
function lineRuns(line: XZ[], run = 16) {
  const points = line.length,
    runs = Array.from({ length: points / run }, (_, k) => {
      const from = k * run,
        at = (i: number) => line[(from + i) % points];
      let x = 0,
        z = 0;
      for (let i = 0; i <= run; i++) [x, z] = [x + at(i)[0] / (run + 1), z + at(i)[1] / (run + 1)];
      let radius = 0;
      for (let i = 0; i <= run; i++) radius = Math.max(radius, Math.hypot(at(i)[0] - x, at(i)[1] - z));
      return { from, x, z, radius };
    });
  return { line, run, runs };
}
/** A sea island's datum: its middle, the ellipse its coast is drawn on (half-axes a east-west, b north-south), its beach on plain sand and by its rocks. */
export type SeaDatum = { x: number; z: number; a: number; b: number; beach: number; rocky: number };
/** A sea island's coast on its datum's ellipse (as TROPIC_COAST has it); `sandy`: its plain sand's own width, where that is not the datum's `beach`. */
export type SeaCoast = {
  waves: [number, number, number][];
  features: { name: string; bearing: number; swell: number; width: number; sand: number }[];
  loose: number;
  turf: [number, number, number];
  sandy?: number;
};
/** A rocky stretch of a sea island's shore: its middle's bearing, `half` either side of it, easing back to the sand over `ease`. */
export type SeaRocks = { bearing: number; half: number; ease: number };
/**
 * A small island on the sea, worked out from its datum, its coast and its rocky stretches: every
 * function of its shore the scene and the checks ask for (the tropic island's, under their own names,
 * are this one's: tropicIsle). Points are the world's x, z unless said; bearings are from its middle
 * (a bearing b points along (sin b, cos b)). Its waterline is one smooth closed line, one point on
 * every ray from its middle (`reach`); the rest is laid out along those rays.
 */
export function seaIsland(P: SeaDatum, C: SeaCoast, rocks: SeaRocks[], samples = 112) {
  /** The coast's wobble on a bearing (`waves`). */
  function wobble(bearing: number) {
    let sum = 0;
    for (const [amount, harmonic, phase] of C.waves) sum += amount * Math.sin(harmonic * bearing + phase);
    return sum;
  }
  /** How far feature `f` of the coast swells its shore out on a bearing (a hollow's negative). */
  function swell(f: SeaCoast['features'][number], bearing: number) {
    return f.swell * Math.exp(-((angleDiff(bearing, f.bearing) / f.width) ** 2));
  }
  /** How far out from the middle the waterline lies on a bearing: the ellipse's radius there, the wobble and the features' swells (tabulated by `rays`). */
  const reach = rays((bearing) => {
    let r = 1 / Math.hypot(Math.sin(bearing) / P.a, Math.cos(bearing) / P.b) + wobble(bearing);
    for (const f of C.features) r += swell(f, bearing);
    return r;
  });
  /**
   * How far the waterline reaches from the middle along the direction (dx, dz) (a unit vector, world
   * x, z), in the island's own frame. Found on 720 rays, then on the waterline itself between the best
   * one's neighbours (golden sections: exact to far under a millimetre); each direction once.
   */
  const supports = new Map<string, number>();
  function support(dx: number, dz: number) {
    const key = dx + ',' + dz;
    let far = supports.get(key);
    if (far === undefined) supports.set(key, (far = farthest(dx, dz)));
    return far;
  }
  function farthest(dx: number, dz: number) {
    const along = (b: number) => reach(b) * (Math.sin(b) * dx + Math.cos(b) * dz),
      n = 720,
      step = TAU / n;
    let best = 0,
      most = along(0);
    for (let k = 1; k < n; k++) {
      const far = along(k * step);
      if (far > most) {
        best = k;
        most = far;
      }
    }
    let lo = (best - 1) * step,
      hi = (best + 1) * step;
    const g = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 60; i++) {
      const a = hi - g * (hi - lo),
        b = lo + g * (hi - lo);
      if (along(a) > along(b)) hi = b;
      else lo = a;
    }
    return Math.max(most, along((lo + hi) / 2));
  }
  /** The waterline's box in the world. */
  const span = once(() => ({ x0: P.x - support(-1, 0), x1: P.x + support(1, 0), z0: P.z - support(0, -1), z1: P.z + support(0, 1) }));
  /** A world point in the island's own frame (x east, z south, from its middle). */
  const local = (x: number, z: number): XZ => [x - P.x, z - P.z];
  /** How rocky the shore is on a bearing: 1 on the rocky stretches, 0 on the sand. */
  function rockiness(bearing: number) {
    let rocky = 0;
    for (const s of rocks) rocky = Math.max(rocky, 1 - smoothstep((Math.abs(angleDiff(bearing, s.bearing)) - s.half) / s.ease));
    return rocky;
  }
  /** The beach on a bearing were it all sand: the plain sand's width, the features' shares of sand, `loose` of the wobble and the turf's own waver. */
  function sand(bearing: number) {
    const [amount, harmonic, phase] = C.turf;
    let w = (C.sandy ?? P.beach) + C.loose * wobble(bearing) + amount * Math.sin(harmonic * bearing + phase);
    for (const f of C.features) w += f.sand * Math.abs(swell(f, bearing));
    return w;
  }
  /** The beach on a bearing: how wide it is along the ray, from the turf's edge to the waterline (tabulated by `rays`). */
  const beach = rays((bearing) => {
    const w = sand(bearing);
    return w + (P.rocky - w) * rockiness(bearing);
  });
  /** Where a world point lies: its bearing and how far `out` along that ray; the waterline's and the beach's reach on it; `lawn`, the share of the way to the turf's edge; `shore`, its width on the shore profile (0 the turf's edge, P.beach the waterline, one for one beyond it). */
  function at(x: number, z: number) {
    const [lx, lz] = local(x, z),
      bearing = Math.atan2(lx, lz),
      out = Math.hypot(lx, lz),
      r = reach(bearing),
      w = beach(bearing),
      turf = r - w;
    return { bearing, out, reach: r, beach: w, lawn: out / turf, shore: out <= r ? ((out - turf) / w) * P.beach : P.beach + out - r };
  }
  /** The world point on the ray of `bearing` that is `width` of the shore profile out from the turf's edge (`at`'s `shore`, read back). */
  function shorePoint(bearing: number, width: number): XZ {
    const r = reach(bearing),
      w = beach(bearing),
      out = width <= P.beach ? r - w + (width / P.beach) * w : r + width - P.beach;
    return [P.x + Math.sin(bearing) * out, P.z + Math.cos(bearing) * out];
  }
  /** The way round the waterline: 8192 rays at even bearings, clockwise seen from above from the east end, each with how far along it is (`round` the whole way). */
  const arcs = once(() => {
    const steps = 8192,
      bearings: number[] = [],
      along: number[] = [0];
    let [px, pz] = [0, 0];
    for (let k = 0; k <= steps; k++) {
      const b = Math.PI / 2 - (k / steps) * TAU,
        r = reach(b),
        x = Math.sin(b) * r,
        z = Math.cos(b) * r;
      bearings.push(b);
      if (k) along.push(along[k - 1] + Math.hypot(x - px, z - pz));
      [px, pz] = [x, z];
    }
    return { steps, bearings, along, round: along[steps] };
  });
  /** The bearing of the point a share `f` of the way round the waterline from the east end (clockwise), in (-pi, pi]. */
  function bearingAround(f: number) {
    const arc = arcs(),
      d = (((f % 1) + 1) % 1) * arc.round;
    let lo = 0,
      hi = arc.steps;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arc.along[mid] <= d) lo = mid;
      else hi = mid;
    }
    const b = arc.bearings[lo] + ((arc.bearings[hi] - arc.bearings[lo]) * (d - arc.along[lo])) / (arc.along[hi] - arc.along[lo] || 1);
    return Math.atan2(Math.sin(b), Math.cos(b));
  }
  /** The waterline's outward normal on a bearing (world x, z, unit), square to the line itself. */
  function normal(bearing: number): XZ {
    const e = 1e-5,
      r = reach(bearing),
      slope = (reach(bearing + e) - reach(bearing - e)) / (2 * e),
      s = Math.sin(bearing),
      c = Math.cos(bearing),
      nx = r * s - slope * c,
      nz = r * c + slope * s,
      l = Math.hypot(nx, nz);
    return [nx / l, nz / l];
  }
  /** The shore's stations: `samples` bearings evenly along the waterline, clockwise from the east end. */
  const bearings = once(() => Array.from({ length: samples }, (_, j) => bearingAround(j / samples)));
  /** `count` points evenly along the waterline, each moved `offset` along its own outward normal, clockwise from the east end, with that normal. */
  function outline(offset = 0, count = 96) {
    return Array.from({ length: count }, (_, i) => {
      const b = bearingAround(i / count),
        r = reach(b),
        [nx, nz] = normal(b);
      return { x: P.x + Math.sin(b) * r + nx * offset, z: P.z + Math.cos(b) * r + nz * offset, nx, nz };
    });
  }
  /** The waterline as a fine closed line of 1440 points (a round 0.05 apart on these islands, so the line strays from the waterline by under a millimetre where it turns tightest). */
  const fine = once(() =>
    lineRuns(
      Array.from({ length: 1440 }, (_, i): XZ => {
        const b = bearingAround(i / 1440),
          r = reach(b);
        return [P.x + Math.sin(b) * r, P.z + Math.cos(b) * r];
      }),
    ),
  );
  /** Signed distance from the waterline (negative on the island): the true distance to its fine line, the sign from the ray. */
  function distance(x: number, z: number) {
    const { line, run, runs } = fine(),
      n = line.length,
      { out, reach: r } = at(x, z);
    let best = Math.abs(out - r);
    for (const c of runs) {
      if (Math.hypot(x - c.x, z - c.z) - c.radius >= best) continue;
      for (let i = c.from; i < c.from + run; i++) best = Math.min(best, distanceToSegment([x, z], line[i % n], line[(i + 1) % n]));
    }
    return out <= r ? -best : best;
  }
  /** The turf's edge all round (where the lawn meets the beach), a fine closed line in the island's own frame, for `inland`. */
  const turfLine = once(() =>
    lineRuns(
      Array.from({ length: 1440 }, (_, k): XZ => {
        const [x, z] = shorePoint(bearingAround(k / 1440), 0);
        return [x - P.x, z - P.z];
      }),
    ),
  );
  /** How far a point of the island's own frame is in from its turf's edge (negative off the lawn): the true distance to the edge's fine line. */
  function inland(x: number, z: number) {
    const { line, run, runs } = turfLine(),
      n = line.length;
    let best = Infinity;
    // (The nearest middle's run first, so that its distance rules most of the others out.)
    let first = runs[0];
    for (const r of runs) if ((x - r.x) ** 2 + (z - r.z) ** 2 < (x - first.x) ** 2 + (z - first.z) ** 2) first = r;
    const search = (from: number) => {
      for (let i = from; i < from + run; i++) {
        const [ax, az] = line[i],
          [bx, bz] = line[(i + 1) % n],
          dx = bx - ax,
          dz = bz - az,
          f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * f, z - az - dz * f));
      }
    };
    search(first.from);
    for (const r of runs) if (r !== first && Math.hypot(x - r.x, z - r.z) - r.radius < best + 1e-9) search(r.from);
    return at(x + P.x, z + P.z).lawn < 1 ? best : -best;
  }
  /** On the island, inside the `margin` level of `distance`. */
  const on = (x: number, z: number, margin = 0) => distance(x, z) <= margin;
  return {
    datum: P, coast: C, rocks, samples, wobble, swell, reach, support, local, rockiness, sand, beach, at, shorePoint, bearingAround, normal, outline, distance, inland, on,
    // (Worked out when they are first asked for.)
    get span() {
      return span();
    },
    get round() {
      return arcs().round;
    },
    get bearings() {
      return bearings();
    },
  };
}
export type SeaIsland = ReturnType<typeof seaIsland>;
/**
 * The tropic island's rocky stretches (bearings from its middle), `half` either side of their middles:
 * the low rocky point behind the building and its flank, round the building's back from its
 * north-east corner to its north-west one, and the knoll on the south-west, the bay's west end. Over
 * them the beach narrows to TROPIC.rocky (the lawn comes down to the stones) and granite boulders
 * stand on it (town-tropic's rocks); each eases back to the sand over `ease` beyond, slowly enough
 * that the turf's edge turns no tighter than the coast does.
 */
export const TROPIC_ROCKY = [
  { bearing: Math.PI - 0.15, half: 0.86, ease: 0.55 },
  { bearing: -0.97, half: 0.14, ease: 0.45 },
];
/** How many stations the tropic island's shore has, evenly along its waterline (0.69 apart). */
export const TROPIC_SAMPLES = 112;
/**
 * The tropic island as a sea island (seaIsland): its coast, its shore and its distances, under the
 * names the town knows them by, here and in its own section below.
 */
export const tropicIsle = seaIsland(TROPIC, TROPIC_COAST, TROPIC_ROCKY, TROPIC_SAMPLES);
export const { wobble: tropicWobble, swell: tropicSwell, reach: tropicReach, support: tropicSupport, span: TROPIC_SPAN } = tropicIsle;
/**
 * The building's ground on the tropic island, in the island's own frame (tropicLocal: x east, z
 * south, from its middle): the SDE4's podium, `hw` by `hd` either side of (x, z) (its roof's 8.6 by
 * 4.8 and the podium's 0.4 round it), front due south, and `top`, the top of everything on it (the
 * solar rows' high edges, 6.50 over the podium's top at 0.38: town-sde4's buildSde4 hands back its
 * height, and check-town holds the two together). The island's model (plan.sites['tropic-island'])
 * has its root at the island's middle, so the building is built in this frame, its podium's foot on
 * the terrace (TROPIC.pad). (The rebuild at the main island's scale kept the east end and the south
 * edge where they were and took the length off the west and the depth off the north.) `ramp`: the
 * veranda's ramp off the podium's south face (SDE4's, in this frame: its sides and its run out to its
 * foot), which the walks' forecourt receives (TROPIC_PATHS); check-town holds it to SDE4's plan.
 */
export const TROPIC_BUILDING = { x: 1.2, z: -1.1, hw: 4.7, hd: 2.8, top: 6.9, ramp: { x0: 3.25, x1: 4.15, run: 0.72 } };
/**
 * The three homes stand side by side in a straight row, fronts in one line facing the ring
 * road (east), with a 2.4 gap between neighbours so each reads as its own house. Set back so
 * every front garden is as deep (about 1.9 beyond the pavement) as the deepest one used to be.
 */
export const terraceRow = { x: -22, z: 1, spacing: 5.0, w: 2.6, d: 4.2 };
function rowUnit(id: BuildingId, slot: -1 | 0 | 1): Site {
  return {
    id,
    x: terraceRow.x,
    z: terraceRow.z + slot * terraceRow.spacing,
    rotation: Math.PI / 2,
    w: terraceRow.w,
    d: terraceRow.d,
    height: 3.3,
  };
}
/** The three members' homes, north to south: the row itself (the residence stands beyond its north end). */
export const terraceHomes: BuildingId[] = ['pengyuan-liu', 'yunlong-liu', 'qin-li'];
/**
 * The Visiting PhD Residence: the next spot up the row, north of Pengyuan's home with the row's
 * own gap (2.4, wall to wall) between them, its front to the ring road like the homes'. A small
 * modern block, 4.6 along the row and 4.2 deep (the homes' depth, so its front and back walls run
 * on in the homes' lines), about the studio's height (its top-floor parapet at 5.2).
 */
export const RESIDENCE = { gap: 2.4, w: 4.6, d: 4.2, height: 5.2 };
export const residenceSite: Site = {
  id: 'visiting-phd',
  x: terraceRow.x,
  z: terraceRow.z - terraceRow.spacing - terraceRow.w / 2 - RESIDENCE.gap - RESIDENCE.w / 2,
  rotation: Math.PI / 2,
  w: RESIDENCE.w,
  d: RESIDENCE.d,
  height: RESIDENCE.height,
};
export const sites: Record<BuildingId, Site> = {
  'lius-gate': { id: 'lius-gate', x: 0, z: 0, rotation: 0, w: 4.8, d: 1.9, height: 6 },
  'town-hall': { id: 'town-hall', x: 0, z: -8.6, rotation: 0, w: 7.4, d: 4.6, height: 9.5 },
  'pengyuan-liu': rowUnit('pengyuan-liu', -1),
  'yunlong-liu': rowUnit('yunlong-liu', 0),
  'qin-li': rowUnit('qin-li', 1),
  'visiting-phd': residenceSite,
  // On the sky island (onSky, not onIsland), its foot on the deck (y): the villa's footprint, set
  // so that the house block's middle lies SKY_VILLA.back north of the island's, front due south.
  'sky-island': {
    id: 'sky-island',
    x: SKY.x,
    z: SKY.z - SKY_VILLA.back - (SKY_VILLA.house.back + SKY_VILLA.house.front) / 2,
    rotation: 0,
    w: SKY_VILLA.w,
    d: SKY_VILLA.d,
    height: SKY_VILLA.height,
    y: SKY.top,
  },
  // On the tropic island (onTropic, not onIsland): the model's root at the island's middle, so its
  // building is built in the island's own frame (TROPIC_BUILDING), front due south; w and d are the
  // island's own, the box about its middle that holds its waterline (TROPIC_SPAN), and height its
  // roof's top.
  'tropic-island': {
    id: 'tropic-island',
    x: TROPIC.x,
    z: TROPIC.z,
    rotation: 0,
    w: 2 * Math.max(TROPIC.x - TROPIC_SPAN.x0, TROPIC_SPAN.x1 - TROPIC.x),
    d: 2 * Math.max(TROPIC.z - TROPIC_SPAN.z0, TROPIC_SPAN.z1 - TROPIC.z),
    height: TROPIC_BUILDING.top,
  },
  // The cuy island, on the sea off the east shore (not onIsland): the model's root at the island's
  // middle, as the tropic island's, so the zoo is built in the island's own frame, front due south; w
  // and d are the box about its middle that holds its waterline, height the top of its house. The
  // island's plan is a module of its own (cuy-plan: CUY its middle, its coast's span), which this one
  // never imports, so that it does not weigh on the page's first download: the numbers are typed out
  // here, and check-town holds them to it.
  'cuy-island': { id: 'cuy-island', x: 56, z: 12.5, rotation: 0, w: 26.51, d: 23.04, height: 5 },
  'research-studio': { id: 'research-studio', x: 10.2, z: -5, rotation: -Math.PI / 2, w: 5.6, d: 5.2, height: 5 },
  'city-archive': { id: 'city-archive', x: 9.4, z: 9.2, rotation: -Math.PI / 2, w: 6.2, d: 4.8, height: 4.2 },
  // On the airport's island (onAirport, not onIsland): the Departures Hall (x -1.6..2.6, centred on
  // the causeway's axis), its link block (to 3.4) and the control tower (at 3.9, -47.4), front south.
  airport: { id: 'airport', x: 1.6, z: -47.6, rotation: 0, w: 6.6, d: 3.8, height: 7 },
};
export const siteList = Object.values(sites);
/**
 * The residence's own ground (a world rectangle): the block, its forecourt out to where the ring
 * road bends away north of it (x -17.3), 0.8 of lawn behind it and 1.2 to each side. No tree
 * stands in it: from the People chapter one there would hide the entrance and the cycle hoops.
 */
export const residencePlot = { x: residenceSite.x + 0.9, z: residenceSite.z, w: 7.6, d: RESIDENCE.w + 2.4 };
/** The red phone box on the east edge of the plaza (the plaza tree beside it is left out). */
export const phoneBoxSpot: XZ = [4.65, -0.9];

/** The buildings whose fronts each chapter is about (checked against chapter-bearings' chapterBearings). */
export const chapterSubjects: Record<string, BuildingId[]> = {
  'town-hall': ['town-hall'],
  people: [...terraceHomes, 'visiting-phd'],
  'research-studio': ['research-studio'],
  'city-archive': ['city-archive'],
  'lius-gate': ['lius-gate'],
  airport: ['airport'],
  'sky-island': ['sky-island'],
  'tropic-island': ['tropic-island'],
  'cuy-island': ['cuy-island'],
};
export const park = { x: -9.6, z: 9.2, w: 8.4, d: 5.4 };
export const reservedPlot = { x: 21, z: -7.5, w: 5, d: 5 };
/**
 * Cottages around the town. The one south of the terrace stands about 3 back from the row's line
 * (x -22), turned in toward it, so the row reads as the members' homes and not one more. `n` is
 * the cottage's own number: it seeds its look (door colour, slate or pantile, porch, lean-to, ivy)
 * and names its window light, so it stays the same cottage whichever others there are. Cottage 0
 * stood north of the row, where the Visiting PhD Residence is now: north-west of it the coast,
 * the hill and the sheep (cottages keep 9.5 from them) leave no other level ground, so it went.
 * `nightLight` keeps a dim warm lamp in the window all night: the two whose fronts face the
 * overview camera, so the island at 02:30 (09:30 in Beijing) still shows a few warm points.
 */
export const cottages: { n: number; x: number; z: number; rotation: number; color: string; nightLight?: boolean }[] = [
  { n: 1, x: -24.6, z: 11.6, rotation: Math.PI / 2 + 0.55, color: '#d9c39a' },
  { n: 2, x: 20.5, z: 1.5, rotation: -Math.PI / 2, color: '#e4d2ad' },
  { n: 3, x: 5, z: -17.5, rotation: 0, color: '#cdb48d', nightLight: true },
  { n: 4, x: -6.5, z: -17.8, rotation: 0.15, color: '#e1cfa8', nightLight: true },
];
/**
 * Where the planting was first laid out round: the seven sites before the residence (and the
 * airport, out at sea, the sky island, over it, and the tropic island and the cuy island, off the
 * south and east shores), and every cottage's spot with the north cottage's among them. The tree
 * and heather rules keep reading these, and the trees on ground built on since (residencePlot) are
 * dropped afterwards, by id, so new building never moves, adds or re-species another tree (as the
 * paddock's tree was dropped).
 */
const PLANTED = {
  sites: () => siteList.filter((s) => s.id !== 'visiting-phd' && s.id !== 'airport' && s.id !== 'sky-island' && s.id !== 'tropic-island' && s.id !== 'cuy-island'),
  cottages: [[-24.6, -10.6], ...cottages.map((c): XZ => [c.x, c.z])] as XZ[],
};
/**
 * A dry-stone paddock for a small Highland herd, in the south-west outskirts between the ring's
 * outer trees and the south shore: on flat ground, 3.35 from the road, about 3.9 inside the
 * coast, 16 from the nearest cottage and far from the terrace row. From the Life chapter's
 * bearing (-0.35) it lies in front of the park, below it on the page. The rectangle is the
 * dykes' centre lines; the field gate opens in the north wall, toward the park. The heather,
 * thistles and other moorland props keep 1.0 clear of it.
 */
export const paddock = { x: -11.6, z: 20.9, w: 5.2, d: 3.4, wall: 0.34, gate: { x: -10.2, width: 1.1 } };
/**
 * The herd: two cows and a calf. `heading` is rotation.y (the nose points along
 * (sin h, cos h)); `phase` sets the idle graze cycle, so at time 0 (and so with reduced motion)
 * cow-b holds its head up toward the Life camera while cow-a eats at the rack and the calf grazes.
 * The calf grazes in front of cow-a, clear of cow-b's horns as the Life camera sees them.
 * Cow-a feeds a little turned toward the Life camera: square to the rack, its near horn pointed
 * almost straight at the camera and read as a short white tusk.
 */
export type HerdMember = { id: string; x: number; z: number; heading: number; scale: number; eating: boolean; phase: number };
export const herd: HerdMember[] = [
  { id: 'cow-a', x: -12.43, z: 20.36, heading: -Math.PI / 2 + 0.55, scale: 1, eating: true, phase: 1.2 },
  { id: 'cow-b', x: -10.4, z: 21.25, heading: -0.75, scale: 1, eating: false, phase: -Math.PI / 2 },
  { id: 'calf', x: -12.9, z: 21.8, heading: 1.9, scale: 0.62, eating: false, phase: 1.9 },
];
/** The hay rack against the paddock's west wall, its long side along z and its feeding side to +x. */
export const hayRack = { x: -13.65, z: 20.7 };
/** A small square bale beside the rack's south end, its long side along z, clear of the wall and of the calf. */
export const hayBale = { x: -13.8, z: 21.62, ry: 0.12 };
/**
 * A ring of standing stones (stone centre lines) at the tip of the north-west headland: flat
 * ground about 2.2 inside the coast, clear of the canopies and far from every chapter's view.
 */
export const stoneRing = { x: -23.75, z: -23.25, r: 1.15 };
/**
 * Glasgow's Duke of Wellington, cone and all, on the civic lawn west of the Town Hall: 4.75 from
 * the streets, 6.7 from the hall's footprint and well to the side of its front, on flat ground.
 * He rides east towards the hall steps (rotation.y, so the horse faces along (sin h, cos h)),
 * about 58 degrees off the opening bearing (pi/4) and 52 off the hall chapter's (0.9): a side
 * three-quarter view from both, never the head-on blob a smaller turn gives.
 */
export const statueSpot: XZ = [-10.4, -5.6];
export const statueHeading = 1.8;

/* ------------------------------------------------------------------ */
/* Airport                                                             */
/* ------------------------------------------------------------------ */

/**
 * The airport, where people who have left Liu's Gate set off from: a small artificial island off
 * the north shore, due north behind the Town Hall (about 6 degrees west of north), 14 out from the
 * coast at its nearest. Its deck is a 24 x 12 rounded rectangle (half-sizes hw and hd, corner
 * `radius`) centred at x, z and running east-west, like the coast and the ring's north straight;
 * its grass lies at `deck`, and rock armour reaches `armour` beyond its edge, down into the sea.
 * It lies past the ground masks' edge (±44): its grass has no lawn checker and no mask shade, and
 * deep water runs right up to the armour, as round an artificial island it would.
 */
export const AIRPORT = { x: -5.5, z: -49.2, hw: 12, hd: 6, radius: 2.4, deck: 0.4, armour: 0.8 };
/** Signed distance from the deck's edge: negative on the deck, positive out over the armour and the sea. */
export function airportDistance(x: number, z: number) {
  const { x: cx, z: cz, hw, hd, radius: r } = AIRPORT,
    qx = Math.abs(x - cx) - hw + r,
    qz = Math.abs(z - cz) - hd + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
/**
 * On the airport's deck, inside the `margin` level of airportDistance. The margin is a signed
 * distance (unlike onIsland's inset): onAirport(x, z, -0.3) keeps 0.3 in from the deck's edge, and
 * a positive margin reaches out over the armour.
 */
export function onAirport(x: number, z: number, margin = 0) {
  return airportDistance(x, z) <= margin;
}
/**
 * Points round the deck's outline `offset` beyond its edge (negative inside), about `step` apart,
 * clockwise seen from above as roundedRect's are: each with the outline's outward normal.
 */
export function airportOutline(offset = 0, step = 0.5) {
  const { x: cx, z: cz, hw, hd, radius } = AIRPORT,
    r = radius + offset,
    out: { x: number; z: number; nx: number; nz: number }[] = [];
  const corners: [number, number, number][] = [
    [hw - radius, -hd + radius, -Math.PI / 2],
    [hw - radius, hd - radius, 0],
    [-hw + radius, hd - radius, Math.PI / 2],
    [-hw + radius, -hd + radius, Math.PI],
  ];
  corners.forEach(([ox, oz, start], k) => {
    const arc = Math.max(2, Math.ceil((r * Math.PI) / 2 / step));
    for (let i = 0; i < arc; i++) {
      const a = start + (i / arc) * (Math.PI / 2);
      out.push({ x: cx + ox + Math.cos(a) * r, z: cz + oz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
    }
    // The straight side on to the next corner's arc.
    const side = start + Math.PI / 2,
      [px, pz] = [ox + Math.cos(side) * r, oz + Math.sin(side) * r],
      [nx, nz, next] = corners[(k + 1) % 4],
      [qx, qz] = [nx + Math.cos(next) * r, nz + Math.sin(next) * r],
      n = Math.max(1, Math.ceil(Math.hypot(qx - px, qz - pz) / step));
    for (let i = 0; i < n; i++)
      out.push({ x: cx + px + ((qx - px) * i) / n, z: cz + pz + ((qz - pz) * i) / n, nx: Math.cos(side), nz: Math.sin(side) });
  });
  return out;
}
/**
 * The outline (as airportOutline) as an open path round the deck from where the causeway lands
 * on its south edge back to it: it starts and ends exactly `reach` either side of the road's axis.
 */
export function airportOutlineRound(offset: number, step: number, reach: number) {
  const ring = airportOutline(offset, step),
    n = ring.length,
    gap = (p: { x: number; z: number }) => p.z > AIRPORT.z && Math.abs(p.x - AIRPORT_ROAD.x) < reach,
    start = ring.findIndex((p, i) => gap(ring[(i + n - 1) % n]) && !gap(p)),
    // Where the south edge (straight, along x) crosses |x - axis| = reach, between a and b.
    cut = (a: (typeof ring)[number], b: (typeof ring)[number]) => {
      const da = Math.abs(a.x - AIRPORT_ROAD.x),
        t = (reach - da) / (Math.abs(b.x - AIRPORT_ROAD.x) - da);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: b.nx, nz: b.nz };
    };
  const out = [cut(ring[(start + n - 1) % n], ring[start])];
  for (let k = 0; k < n; k++) {
    const p = ring[(start + k) % n];
    if (gap(p)) {
      out.push(cut(p, ring[(start + k + n - 1) % n]));
      break;
    }
    out.push(p);
  }
  return out;
}
/**
 * The road to the airport, on one axis with the Gate and the Town Hall (x 0.5), its stations along
 * z: the `mouth` on the ring's north straight (unsignalled: the ring's outer kerb and pavement run
 * on across it, so the signals, the tram's and the cyclist's timetables and the walkers keep to
 * the ring as before); the hall lane from the pavement's edge (`lane`) to the coast (`beach`), 1.7 of
 * asphalt with grass verges and no pavements, between cottages 3 and 4; the beach ramp up to the
 * causeway's height; the causeway over the water (`causeway` to `island`), a rubble-mound
 * embankment `top` wide with parapets `parapet` thick, its rock flanks running `flank` out for each
 * unit they fall; then over the armour and the forecourt to the
 * hall's arch. It is no street: the avenues and distanceToStreets leave it out (its own distance is
 * distanceToAirportRoad), so the trees, lamps and signals laid out from the streets stay put.
 */
export const AIRPORT_ROAD = { x: 0.5, mouth: -13, lane: -14.95, beach: -26.86, causeway: -29.6, island: -42.4, arch: -45.8, top: 2.5, parapet: 0.16, flank: 1.05 };
export const airportRoad: XZ[] = (['mouth', 'lane', 'beach', 'causeway', 'island', 'arch'] as const).map((k): XZ => [AIRPORT_ROAD.x, AIRPORT_ROAD[k]]);
/** Distance from the airport road's carriageway (negative on it). */
export function distanceToAirportRoad(x: number, z: number) {
  return distanceToPolyline([x, z], airportRoad) - ROAD_WIDTH / 2;
}
/**
 * The road's bed at z: the lane's ground (0), rising over the beach ramp (a smoothstep, level at
 * both ends) to the deck's height on the causeway and beyond. The asphalt lies levels.road above it.
 */
export function airportRoadTop(z: number) {
  const { beach, causeway } = AIRPORT_ROAD,
    t = Math.min(1, Math.max(0, (beach - z) / (beach - causeway)));
  return AIRPORT.deck * t * t * (3 - 2 * t);
}
/**
 * The top of the airport's built ground at (x, z): the deck's grass inside its edge, the ramp's and
 * the causeway's top across their width, otherwise the terrain. What stands on the airport stands
 * on this, and batch() bakes the airport's contact shade from it.
 */
export function deckHeight(x: number, z: number) {
  if (airportDistance(x, z) <= 0) return AIRPORT.deck;
  if (z < AIRPORT_ROAD.beach && Math.abs(x - AIRPORT_ROAD.x) <= AIRPORT_ROAD.top / 2) return airportRoadTop(z);
  return terrainHeight(x, z);
}
/**
 * Airside: runway 09/27 along world x (centre line z, ends x0, x1), so departures on 27 head west
 * into Glasgow's prevailing westerly; the taxiway parallel to it, with a stub north to the runway
 * at each of its ends (`stubs`). The apron west of the hall (x0..x1, z0..z1) and its stand, where the
 * plane parks nose east toward the hall (heading as rotation.y: the nose along (sin, cos)).
 * Landside: the forecourt before the hall's arch, where the road ends.
 */
export const RUNWAY = { z: -53, x0: -15.5, x1: 4.5, width: 2.2 };
export const TAXIWAY = { z: -50.6, x0: -12, x1: 4, width: 0.9, stubs: [-12, 4] };
export const APRON = { x0: -13, x1: -2.2, z0: -49.9, z1: -44.2 };
export const STAND = { x: -5.2, z: -47.2, heading: Math.PI / 2 };
export const FORECOURT = { x0: -1.9, x1: 2.9, z0: -45.8, z1: -43.2 };
/**
 * The jet bridge, from the Departures Hall's west wall (x -1.6) toward the stand, as a real one
 * meets a plane parked nose in: on the fuselage's port side behind its cockpit. Its axis runs
 * along x at z (north of the stand's line), its floor at `floor`; its inner and outer sections'
 * widths and heights; its cab's middle at x `cab` (over the plane's forward door); the face of
 * the cab's bellows at z `bellows`, 0.19 short of a fuselage 0.66 across on the stand's line; and
 * its legs, on a footing, at x `legs`.
 */
export const JET_BRIDGE = { z: -48.2, floor: 0.8, width: [0.44, 0.5], height: [0.52, 0.58], cab: -3.71, bellows: -47.72, legs: -2.95 };
/** The airside's slabs (the runway, the taxiway, the apron) lie this far up, 0.03 over the deck's grass: the plane stands on them. */
export const AIRSIDE = AIRPORT.deck + 0.03;
/**
 * The plane (town-movers' buildPlane), a toy regional twin-jet in the tram's livery, in its own
 * units: +z forward to the nose, +x to port (its left), y 0 the slabs it stands on, x 0 and z 0
 * under the middle of its fuselage. The fuselage is `length` long and `radius` round about an axis
 * `axis` up (in its constant section, from the tail cone to the nose); the wings `span` across;
 * the fin's top at `fin`. Its forward door's middle, on the port side, is `door` ahead of the
 * middle; its nose wheels are at `nose` and its main wheels at `main`, `track` apart. Parked on the
 * stand (STAND, nose east), its fuselage lies on the stand's line and its door at JET_BRIDGE.cab,
 * where the bridge's bellows stop 0.19 off its port side; the stand's lead-in line ends just ahead
 * of its nose wheels.
 */
export const PLANE = { length: 4.4, radius: 0.33, axis: 0.63, span: 3.8, fin: 1.55, door: 1.49, nose: 1.7, main: -0.38, track: 1.0 };
/**
 * West of the apron, the hangar (its plan x0..x1, z0..z1 and its ribbed barrel roof's top `top` over
 * the deck), its doors to the apron (east) over a concrete pad that joins them to it; by the
 * runway's east end (its 27 threshold), on the grass south of it, the windsock (its mast's foot):
 * 0.5 clear of the plane's wing as it lands over that end and turns about there, however it sways.
 */
export const HANGAR = { x0: -16.8, x1: -13.8, z0: -50, z1: -45.6, top: 2.4 };
export const WINDSOCK = { x: 5.4, z: -50.0 };
/**
 * The apron's ground-service kit (town-airport's apronKit), parked where the plane never comes: its
 * footprint, swept over its whole loop, keeps 0.3 off each plan as off the hall and the hangar
 * (check-town). A baggage tug and two baggage carts end to end along the apron's south edge
 * (`train`: x0..x1 along the line z, `width` across; the tug at the east end, facing the hall),
 * where the plane's starboard wing on its stand and on pushback comes no nearer than z -45.25; and three
 * cones in a row in the apron's north-east corner, between the jet bridge and the taxiway (`cones`:
 * their middles, each standing on a square `base` across).
 */
export const APRON_KIT = {
  train: { x0: -12.4, x1: -9.2, z: -44.53, width: 0.62 },
  cones: { at: [[-3.35, -49.3], [-2.9, -49.3], [-2.45, -49.3]] as XZ[], base: 0.26 },
};

/* ------------------------------------------------------------------ */
/* A figure's day (the islands' named figures share it)               */
/* ------------------------------------------------------------------ */

/*
 * The days of the town's named figures (Alison's on the sky island, below; Filip's on the tropic
 * island, tropic-figure.ts) are built the same way: a list of acts laid down one after another
 * (planDay), each a stretch of seconds at a station or a walk along a line, and a pure function of
 * town time that looks up the act and says where the figure is and what it does there. A figure is
 * posed by its own figure module (figure-rig.ts and its own) and kept by figure-rig's clock, which
 * blends its day into a still pose (blendDay) while the town is held.
 */
/**
 * How a figure walks and turns (planDay): its walking `speed` (units a second); its `stride`, one
 * walk phase (two steps, in the town's units), so a walk's phase is the distance walked over it and
 * the feet never slide; `ease`, the seconds over which a walk's pace and gait come up from a
 * standstill and go down to one (a smoothstep in time; a walk too short for both never reaches full
 * pace); `turn`, the seconds it takes to turn a quarter on the spot, `minTurn` at the least.
 */
export type DayGait = { speed: number; stride: number; ease: number; turn: number; minTurn: number };
/** The integral of a smoothstep from 0 to u (in units of its span): how far an easing walk has come. */
export const eased = (u: number) => u * u * u - (u * u * u * u) / 2;
/** A smoothstep of u from 0 to 1, held at its ends. */
export function smoothstep(u: number) {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}
/** A walk of `length` at `gait`: its seconds, and its peak pace (under the gait's speed when it is too short to reach it). */
export function walkTiming(length: number, gait: DayGait) {
  const { speed, ease } = gait;
  return length >= speed * ease ? { seconds: length / speed + ease, peak: speed } : { seconds: 2 * ease, peak: length / ease };
}
/** How far a figure has come `t` seconds into a walk of `length` at `gait`, and its pace there. */
export function walkProgress(length: number, t: number, gait: DayGait) {
  const { ease } = gait,
    { seconds, peak } = walkTiming(length, gait);
  if (t <= ease && t <= seconds / 2) return { along: peak * ease * eased(t / ease), pace: peak * smoothstep(t / ease) };
  if (t >= seconds - ease) {
    const back = Math.max(0, seconds - t);
    return { along: length - peak * ease * eased(back / ease), pace: peak * smoothstep(back / ease) };
  }
  return { along: (peak * ease) / 2 + peak * (t - ease), pace: peak };
}
/**
 * A day's acts laid down one after another from time 0, the figure facing `heading` at the start:
 * `add(seconds, act)` adds an act (`tag`'s fields and its times, `t0` and `t1`, written into it);
 * `turnTo(x, z, to, station)` turns the figure on the spot at (x, z) to face `to` the shorter way
 * (`quarter()` seconds a quarter turn, `gait.minTurn` at the least; no act if it already does);
 * `walk(points, pace)` turns it to the line's first stretch and walks it along the line (`gait`, or
 * `pace`'s, which the act then carries as its `gait`), its `walked` the distance walked before it
 * (so a walk's phase goes on from where the last left off). `day` holds the time laid down so far,
 * the distance walked and the way the figure faces.
 */
export function planDay<Act extends { t0: number; t1: number }>(heading: number, gait: DayGait, quarter: () => number = () => gait.turn) {
  const acts: Act[] = [],
    day = { t: 0, walked: 0, heading, tag: {} as Record<string, unknown> };
  const add = (seconds: number, act: object) => {
      acts.push({ ...act, ...day.tag, t0: day.t, t1: day.t + seconds } as unknown as Act);
      day.t += seconds;
    },
    turnTo = (x: number, z: number, to: number, station: string) => {
      const turn = angleDiff(to, day.heading);
      if (Math.abs(turn) > 1e-6) add(Math.max(gait.minTurn, (quarter() * Math.abs(turn)) / (Math.PI / 2)), { kind: 'turn', station, x, z, from: day.heading, to: day.heading + turn });
      day.heading = to;
    },
    walk = (points: XZ[], pace?: DayGait) => {
      // (A point where the last one is, as where a stretch ends at the curve's start, has no heading.)
      const line = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-9),
        length = polylineLength(line),
        first = Math.atan2(line[1][0] - line[0][0], line[1][1] - line[0][1]),
        n = line.length - 1;
      turnTo(line[0][0], line[0][1], first, 'walk');
      add(walkTiming(length, pace ?? gait).seconds, pace ? { kind: 'walk', station: 'walk', line, length, walked: day.walked, gait: pace } : { kind: 'walk', station: 'walk', line, length, walked: day.walked });
      day.walked += length;
      day.heading = Math.atan2(line[n][0] - line[n - 1][0], line[n][1] - line[n - 1][1]);
    };
  return { acts, day, add, turnTo, walk };
}
/**
 * A figure part of the way `e` from one moment of its day `a` to another `b` of the same pose (its
 * live day and the still pose it settles into): every number named in `keys` mixed, each pair named
 * in `pairs` mixed, the heading the shorter way round. The rest is `a`'s.
 */
export function blendDay<D extends { heading: number }>(a: D, b: D, e: number, keys: readonly (keyof D)[], pairs: readonly (keyof D)[] = []): D {
  const mix = (p: number, q: number) => p + (q - p) * e,
    out = { ...a } as Record<keyof D, unknown>,
    of = (d: D, k: keyof D) => d[k] as unknown;
  for (const k of pairs) {
    const [p0, p1] = of(a, k) as XZ,
      [q0, q1] = of(b, k) as XZ;
    out[k] = [mix(p0, q0), mix(p1, q1)];
  }
  for (const k of keys) out[k] = mix(of(a, k) as number, of(b, k) as number);
  const blended = out as D;
  blended.heading = a.heading + angleDiff(b.heading, a.heading) * e;
  return blended;
}
/**
 * A point a share `t` of the way along a centripetal Catmull-Rom through `points` (three's open
 * CatmullRomCurve3, 'centripetal': its ends' outer neighbours mirrored), as the islands draw their paths.
 */
export function centripetal(points: XZ[], t: number): XZ {
  const l = points.length,
    f = (l - 1) * t,
    i = Math.min(l - 2, Math.floor(f)),
    w = f - i,
    at = (k: number): XZ => (k < 0 ? [2 * points[0][0] - points[1][0], 2 * points[0][1] - points[1][1]] : k >= l ? [2 * points[l - 1][0] - points[l - 2][0], 2 * points[l - 1][1] - points[l - 2][1]] : points[k]),
    [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)],
    span = (a: XZ, b: XZ) => ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.25;
  let d0 = span(p0, p1),
    d1 = span(p1, p2),
    d2 = span(p2, p3);
  if (d1 < 1e-4) d1 = 1;
  if (d0 < 1e-4) d0 = d1;
  if (d2 < 1e-4) d2 = d1;
  const cubic = (x0: number, x1: number, x2: number, x3: number) => {
    const t1 = ((x1 - x0) / d0 - (x2 - x0) / (d0 + d1) + (x2 - x1) / d1) * d1,
      t2 = ((x2 - x1) / d1 - (x3 - x1) / (d1 + d2) + (x3 - x2) / d2) * d1;
    return x1 + t1 * w + (-3 * x1 + 3 * x2 - 2 * t1 - t2) * w * w + (2 * x1 - 2 * x2 + t1 + t2) * w * w * w;
  };
  return [cubic(p0[0], p1[0], p2[0], p3[0]), cubic(p0[1], p1[1], p2[1], p3[1])];
}
/** How far (x, z) is from a polyline. */
export function polylineDistance(line: XZ[], x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i],
      dx = line[i + 1][0] - ax,
      dz = line[i + 1][1] - az,
      f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * f, z - az - dz * f));
  }
  return best;
}
/**
 * The floor a figure stands on where paths are laid `lift` over a lawn: the lawn's `top`, or the
 * path's where the figure is `inside` it (how far in from its edge; outside, negative), the step
 * between them eased over `ease` of the lawn outside the path's edge, so the figure steps up onto it
 * and down off it over one of its steps (a step of `lift` at the edge would pop).
 */
export function pathFloor(top: number, inside: number, lift: number, ease: number) {
  const u = Math.min(1, Math.max(0, 1 + inside / ease));
  return top + lift * u * u * (3 - 2 * u);
}

/* ------------------------------------------------------------------ */
/* The sky island                                                      */
/* ------------------------------------------------------------------ */

/*
 * The sky island (SKY and SKY_VILLA, above the sites): a small island of its own that floats off
 * the north-west headland, 57 from the plaza, its rim 15 from the town's waterline and 32 from the
 * airport's armour, its deck 10.5 over the sea. A red-brick villa stands on its lawn, front due
 * south, and Alison Heppenstall's figure goes about the garden. Nothing joins it to the town.
 * Bearings here are the scene's: a bearing b points along (sin b, cos b), so 0 is south, pi/2 east
 * and pi north, as a site's rotation is.
 */
/** A world point in the deck's own frame (from the island's middle, its long axis on x). */
export function skyLocal(x: number, z: number): XZ {
  const c = Math.cos(SKY.heading),
    s = Math.sin(SKY.heading),
    dx = x - SKY.x,
    dz = z - SKY.z;
  return [dx * c - dz * s, dx * s + dz * c];
}
/** A direction or an offset in the deck's frame, in the world's. */
function skyWorld(lx: number, lz: number): XZ {
  const c = Math.cos(SKY.heading),
    s = Math.sin(SKY.heading);
  return [lx * c + lz * s, -lx * s + lz * c];
}
/** A point of the deck's own frame (x along its long axis, from the island's middle) in the world's x, z. */
export function skyPoint(lx: number, lz: number): XZ {
  const [wx, wz] = skyWorld(lx, lz);
  return [SKY.x + wx, SKY.z + wz];
}
/** How far out from the island's middle a point lies, as a share of the way to the rim: 0 at the middle, 1 on the rim. */
export function skyRadius(x: number, z: number) {
  const [lx, lz] = skyLocal(x, z);
  return Math.hypot(lx / SKY.a, lz / SKY.b);
}
/**
 * Signed distance from the deck's rim (the ellipse of its widest ring): negative on the deck,
 * positive out in the air. The nearest point of the ellipse is found by iteration (four steps
 * leave an error well under a millimetre at this ellipse's proportions).
 */
export function skyDistance(x: number, z: number) {
  const [lx, lz] = skyLocal(x, z),
    { a, b } = SKY,
    px = Math.abs(lx),
    pz = Math.abs(lz);
  let tx = Math.SQRT1_2,
    tz = Math.SQRT1_2;
  for (let i = 0; i < 4; i++) {
    const ex = ((a * a - b * b) * tx ** 3) / a,
      ez = ((b * b - a * a) * tz ** 3) / b,
      rx = a * tx - ex,
      rz = b * tz - ez,
      qx = px - ex,
      qz = pz - ez,
      r = Math.hypot(rx, rz),
      q = Math.hypot(qx, qz) || 1;
    tx = Math.min(1, Math.max(0, ((qx * r) / q + ex) / a));
    tz = Math.min(1, Math.max(0, ((qz * r) / q + ez) / b));
    const t = Math.hypot(tx, tz) || 1;
    tx /= t;
    tz /= t;
  }
  const d = Math.hypot(px - a * tx, pz - b * tz);
  return (px / a) ** 2 + (pz / b) ** 2 <= 1 ? -d : d;
}
/**
 * On the sky island's deck, inside the `margin` level of skyDistance (a signed distance, as
 * onAirport's is): onSky(x, z, -1) keeps 1 in from the rim.
 */
export function onSky(x: number, z: number, margin = 0) {
  return skyDistance(x, z) <= margin;
}
/** How the lawn falls away from the island's middle: as this power of skyRadius, so its inner half is all but level. */
const SKY_DOME_POWER = 2.6;
/**
 * The deck's height at (x, z): the lawn, a soft dome that stands at SKY.top in the middle and has
 * fallen by SKY.dome at the rim (and stays at that level beyond it). What stands on the island
 * stands on this, her figure too, and batch() bakes the island's contact shade from it.
 */
export function skyTop(x: number, z: number) {
  return SKY.top - SKY.dome * Math.min(1, skyRadius(x, z)) ** SKY_DOME_POWER;
}
/**
 * The rim point on a bearing from the island's middle, moved `offset` along the rim's outward
 * normal there (negative: in over the deck), with that normal.
 */
export function skyRim(bearing: number, offset = 0) {
  const [lx, lz] = skyLocal(SKY.x + Math.sin(bearing), SKY.z + Math.cos(bearing)),
    t = 1 / Math.hypot(lx / SKY.a, lz / SKY.b),
    [wx, wz] = skyWorld(lx * t, lz * t),
    [gx, gz] = skyWorld((lx * t) / SKY.a ** 2, (lz * t) / SKY.b ** 2),
    l = Math.hypot(gx, gz),
    nx = gx / l,
    nz = gz / l;
  return { x: SKY.x + wx + nx * offset, z: SKY.z + wz + nz * offset, nx, nz };
}
/**
 * `count` points round the rim, each moved `offset` along its outward normal (negative inside),
 * clockwise seen from above as roundedRect's and airportOutline's are, with that normal.
 */
export function skyOutline(offset = 0, count = 96) {
  return Array.from({ length: count }, (_, i) => {
    const u = (i / count) * TAU,
      lx = SKY.a * Math.cos(u),
      lz = SKY.b * Math.sin(u),
      [wx, wz] = skyWorld(lx, lz),
      [gx, gz] = skyWorld(lx / SKY.a ** 2, lz / SKY.b ** 2),
      l = Math.hypot(gx, gz),
      nx = gx / l,
      nz = gz / l;
    return { x: SKY.x + wx + nx * offset, z: SKY.z + wz + nz * offset, nx, nz };
  });
}
/** A point of the villa's own frame (SKY_VILLA's: x along its front, z out of it) in the world's x, z. */
export function skyVillaPoint(x: number, z: number): XZ {
  const s = sites['sky-island'],
    c = Math.cos(s.rotation),
    n = Math.sin(s.rotation);
  return [s.x + x * c + z * n, s.z - x * n + z * c];
}
/**
 * The two short falls (sky-placement.md section 1; built by lane G's fall(), whose numbers these
 * mirror: town-sky-garden's FALL). Each leaves the rim on its bearing, east by north and west by
 * north: never the north rim, where the plane passes, nor the south and east-south-east faces,
 * where it would hang before the facade. Its frame's origin is the rim point at the deck's level
 * there (skyTop), +z out along the rim's normal; its stream wells up from under the lawn `head`
 * inland and runs out through a notch in the coping (town-sky's), with rocks round it. The water
 * falls `drop` and ends in a matte cloud puff of radius `puff.r` whose middle hangs `out` beyond the
 * rim, `puff.rise` over it and `puff.sink` under it (a flat base). `width` is the sheet's. No water
 * reaches the sea.
 */
export const SKY_FALLS = {
  bearings: [(105 * Math.PI) / 180, (265 * Math.PI) / 180],
  drop: 4.5,
  width: 0.82,
  out: 0.67,
  head: 0.55,
  puff: { r: 1.3, rise: 0.85, sink: 0.62 },
};
/**
 * Each fall's slot, as fall() is stood in it: the rim point (`x`, `z`) at the deck's level there
 * (`y`), turned to the rim's outward normal (`ry`, rotation.y: the fall's +z, out over the sea);
 * `rise`, how much higher the lawn is over the stream's head than at the rim (fall()'s option of
 * that name: the stream's head lies under the lawn there); and its puff's middle, reach, top and
 * flat base, in the world.
 */
export const skyFalls = SKY_FALLS.bearings.map((bearing) => {
  const { x, z, nx, nz } = skyRim(bearing),
    y = skyTop(x, z),
    spring = skyRim(bearing, -SKY_FALLS.head),
    puffY = y - SKY_FALLS.drop;
  return {
    bearing,
    x,
    y,
    z,
    ry: Math.atan2(nx, nz),
    rise: skyTop(spring.x, spring.z) - y,
    puff: { x: x + nx * SKY_FALLS.out, y: puffY, z: z + nz * SKY_FALLS.out, r: SKY_FALLS.puff.r, top: puffY + SKY_FALLS.puff.rise, bottom: puffY - SKY_FALLS.puff.sink },
  };
});
/**
 * The island's one tree, on the north-east lawn behind the villa's east end: from the City view
 * and the island's own file it shows beside the villa, never before its facade. `top` is how high
 * its crown may reach over SKY.top (the overview is fitted to it). It is one of the town's round
 * trees (town-nature's tree) of the `kind` that shows the season (blossom in spring, turning in
 * autumn), `size` its scale: a big old tree, the town's largest (its round trees run 0.6 to 1.4),
 * its crown clear of the villa's back wall and topping out under `top`.
 */
export const SKY_TREE = { x: -49.4, z: -29, top: 4.53, size: 1.65, kind: 'autumn' as const };
/**
 * The flower borders at the foot of the terrace's front wall, either side of the steps (world
 * rectangles, `depth` deep, `gap` clear of the steps and stopping `short` of the house's ends, so
 * the walk can turn up to the telescope past the east one): the east one is the border she waters.
 */
export const SKY_BORDERS = (() => {
  const { terrace, steps, house } = SKY_VILLA,
    depth = 0.55,
    gap = 0.28,
    short = 0.35,
    [, z0] = skyVillaPoint(0, terrace.front),
    strip = (x0: number, x1: number) => ({ x0: SKY.x + x0, x1: SKY.x + x1, z0, z1: z0 + depth });
  return { east: strip(steps.hw + gap, house.hw - short), west: strip(-house.hw + short, -steps.hw - gap) };
})();
/** A place on the lawn where her figure stops, or a seat: where her root goes, and the bearing she faces. */
export type SkyStation = { x: number; z: number; facing: number };
/**
 * Where a figure's root goes at the garden kit's furniture (lane G's town-sky-garden), from the
 * piece's own origin: `tea`, either chair of the tea table, along the table's local x (its
 * TEA.radius + TEA.gap + TEA.setback); `telescope`, behind the tripod's middle along its line of
 * sight, stooped to the eyepiece (the garden kit's telescope({ tilt }).userData.stand, at her own
 * `tilt`). Seats are 0.44 up, the park bench's. At the telescope her eye meets its eyepiece:
 * `eyepiece` over the floor she stands on, her gaze `tilt` below level (15 degrees), straight down
 * its tube (lane F's ALISON_TELESCOPE: its eyepiece 0.7058 up and its gaze; check-town holds the
 * kit's telescope to them).
 */
export const SKY_SEATS = { tea: 0.61, telescope: 0.6571, height: 0.44, eyepiece: 0.7058, tilt: 0.2601 };
/** The gravel paths' lift over the lawn (SKY_PATHS.lift), known before the paths are laid: her stand at the telescope is on the walk's gravel. */
const SKY_GRAVEL = 0.025;
/** The point `d` along a bearing from (x, z). */
const along = (x: number, z: number, bearing: number, d: number): XZ => [x + Math.sin(bearing) * d, z + Math.cos(bearing) * d];
/**
 * Her stations (F1b's pose loop walks between them), on the lawn south of the villa, each at least
 * 1 in from the rim and none where she would hide the facade from the island's file. Each is a
 * piece's place (its origin, `ry` its rotation.y as lane G's builders take it) and where she
 * stands or sits there (SkyStation):
 * - `tea`: the tea table on the south-west lawn before the terrace. Its two chairs lie on the
 *   table's local x, so `ry` is her facing less a quarter turn. `seats[0]` is hers (the garden
 *   kit's -x chair), looking across the table toward the town and the cameras that show the island
 *   (the file's and the opening bearing); `seats[1]` is the guest's, opposite.
 * - `watering`: the stretch of path she walks along the east border at the terrace's foot, `from`
 *   one end `to` the other, facing the border (north).
 * - `telescope`: the telescope on the east-south-east rim. It looks at the Town Hall (`look`, the
 *   bearing; `dip`, the true depression of that line from her eye to the hall's middle), and she
 *   stands at `stand`, stooped to its eyepiece. The lawn under her is a little higher than under
 *   the tripod's middle (the dome), and she stands on the walk's gravel there, so its eyepiece
 *   stands `eyepiece` over the tripod's foot: her own SKY_SEATS.eyepiece over the floor she stands
 *   on.
 * - `bench`: the town's bench on the south-east lawn beside the paths' round landing, facing the
 *   town (the garden's; her day does not take her to it).
 * She stands on the ground drawn at each (skyFloor: the lawn, but the walk's gravel at the
 * telescope; a seat: SKY_SEATS.height over the lawn).
 */
export const SKY_STATIONS = (() => {
  const hall = sites['town-hall'],
    rad = Math.PI / 180;
  // The tea table: she faces the town, between the opening bearing and the hall's.
  const table = { x: -54.2, z: -18.95 },
    facing = 65 * rad,
    seat = (side: number): SkyStation => {
      const [x, z] = along(table.x, table.z, facing, side * SKY_SEATS.tea);
      return { x, z, facing: side < 0 ? facing : facing + Math.PI };
    };
  // The telescope: on the rim where it faces the town (south of the terrace's front, at the walk's
  // east end), its tripod a unit in, looking at the hall.
  const rim = skyRim(50 * rad, -1.0),
    look = Math.atan2(hall.x - rim.x, hall.z - rim.z),
    [sx, sz] = along(rim.x, rim.z, look, -SKY_SEATS.telescope),
    // (She stands on the walk's gravel there: its east end.)
    eye = skyTop(sx, sz) + SKY_GRAVEL + SKY_SEATS.eyepiece,
    eyepiece = eye - skyTop(rim.x, rim.z),
    dip = Math.atan2(eye - hall.height / 2, Math.hypot(hall.x - sx, hall.z - sz));
  // The watering stretch, on the walk along the borders (its line is SKY_PATHS.walk's).
  const border = SKY_BORDERS.east,
    line = border.z1 + 0.32;
  // The bench, facing the town.
  const bench = { x: -50.45, z: -18.6 },
    towards = 60 * rad;
  return {
    tea: { x: table.x, z: table.z, ry: facing - Math.PI / 2, seats: [seat(-1), seat(1)] as [SkyStation, SkyStation] },
    watering: { from: { x: border.x0 + 0.15, z: line }, to: { x: border.x1 - 0.2, z: line }, facing: Math.PI },
    telescope: { x: rim.x, z: rim.z, ry: look, look, dip, eyepiece, stand: { x: sx, z: sz, facing: look } as SkyStation },
    bench: { x: bench.x, z: bench.z, ry: towards },
  };
})();
/**
 * The gravel paths, laid on the lawn (`lift` over it), `width` wide with round ends: the walk
 * along the borders at the terrace's foot (`walk`), from beside the tea table past the steps and
 * on, easing round to where she stands at the telescope (one smooth line through its points); and
 * the stem from the steps down the middle of the lawn to a round landing (`landing`), which the
 * bench stands beside. She stands on them where she is on them (skyFloor), stepping up onto them
 * over `ease` of the lawn outside their edge (one of her steps, half her stride: a step of `lift` at
 * the edge would pop).
 */
export const SKY_PATHS = (() => {
  const { watering, telescope, tea } = SKY_STATIONS,
    z = watering.from.z,
    landing = { x: SKY.x, z: -18.65, r: 0.8 };
  return {
    width: 0.56,
    lift: SKY_GRAVEL,
    ease: 0.18,
    walk: [[tea.x - 0.5, z], [SKY.x, z], [watering.to.x, z], [telescope.stand.x, telescope.stand.z]] as XZ[],
    stem: [[SKY.x, z], [landing.x, landing.z]] as XZ[],
    landing,
  };
})();
/** The walk's middle line as a fine polyline (its curve to the telescope a few hundredths between points; centripetal, as town-sky draws the walk). */
const SKY_WALK_LINE = Array.from({ length: 161 }, (_, k) => centripetal(SKY_PATHS.walk, k / 160));
/** How far (x, z) is inside the gravel paths (SKY_PATHS: the walk and the stem with their round ends, and the landing); outside, negative. */
export function skyGravel(x: number, z: number) {
  const P = SKY_PATHS,
    half = P.width / 2;
  return Math.max(half - polylineDistance(SKY_WALK_LINE, x, z), half - polylineDistance(P.stem, x, z), P.landing.r - Math.hypot(x - P.landing.x, z - P.landing.z));
}
/**
 * The ground drawn at (x, z), what she stands on: the lawn (skyTop), or the gravel where she is on it
 * (SKY_PATHS.lift over the lawn), the step between them eased over SKY_PATHS.ease of the lawn outside
 * the gravel's edge, so she steps up onto it and down off it over one of her steps (pathFloor).
 */
export function skyFloor(x: number, z: number) {
  const P = SKY_PATHS;
  return pathFloor(skyTop(x, z), skyGravel(x, z), P.lift, P.ease);
}
/**
 * The garden lamps (lane G's gardenLamps, one set): their feet, on the lawn either side of the
 * paths' round landing, between it and the south rim, where the stem from the steps ends; and either
 * side of the villa, a lamp beyond each end of its terrace, the two pairs each mirrored about the
 * island's middle. None stands where it hides Alison from the island's file at any of its Rotate
 * stops (the art review's third finding: by the tea table, one stood right behind her chair on the
 * file's line of sight, a ball on her head by day and a halo at night; the two by the stem stood
 * between the camera and her walk, and the one by the telescope behind her at it): from each stop,
 * a lamp's pier and globe meet her on screen within about 1.5 in front of her or behind her along the
 * line of sight, and her stations and the walk she keeps to are all in reach of the old spots; these
 * lie out of it at every moment of her day (check-town holds it). The west one stands 1.4 or more from
 * the west fall's head (its rim point and the lawn inland of it) and clear of the outcrop. The set
 * itself stands at the island's middle, south of AIRPORT_ROAD.beach, so check-town's count of the
 * airport's own lamps stays theirs.
 */
export const SKY_LAMPS: XZ[] = [
  [SKY.x - 0.65, -17.75],
  [SKY.x + 0.65, -17.75],
  [-56.35, -23.15],
  [-47.65, -23.15],
];
/**
 * The clipped planting (the villa's reference: a striped lawn and clipped box), beside the borders'
 * own (their mounds are the town's clipped box): a pair of stone urns (lane G's urn({ planted }), each
 * with a clipped box ball) flanking the back door's step, `side` either side of the house's middle
 * and `out` from its back wall, just outside the villa's footprint, where the north-west Rotate stop
 * and the City overview's other stops look at the house's back. (Before the house the lawn is full:
 * the tea table, the bench, two of the lamps and the telescope stand round the landing.)
 */
export const SKY_URN = { side: 1.1, out: 0.6 };
/**
 * The low rock outcrop on the south-west lawn (the owner's reference 2: a rock breaking through the
 * grass): the island's own rock showing through its turf, between the terrace's west end and the west
 * fall's pool, clear of the paths, the lamps, the tea table and the coping; `ry` lays its stones along
 * the rim.
 */
export const SKY_OUTCROP = { x: -56.2, z: -21.6, ry: -1.07 };
export const SKY_URNS: XZ[] = [-1, 1].map((k) => skyVillaPoint(k * SKY_URN.side, SKY_VILLA.house.back - SKY_URN.out));
/** A piece that hangs in the air by the island (lane G's cloud() or floatingRock()): its origin, its turn, its size and its seed. */
export type SkyFloat = { x: number; y: number; z: number; ry: number; size: number; seed: number };
/**
 * Where the clouds and floating rocks may hang (check-town holds the slots below, and whatever
 * the garden stands in them, to these and to the island's own rules: its sea kept from land on
 * screen at every Rotate stop, the movers' clearances, the chapters' subjects):
 * - beside the island, over the sea: tucked at most `tuck` in under the rim, and `clear` from the
 *   rock;
 * - lower than the rim's lawn (`top`): higher, on the town's side, they cover the north-west
 *   headland's beach at the north-west Rotate stop;
 * - on the town's side and the south (south of `north` and east of `west`, inside the rain's
 *   square): on the north they meet the plane's rule (20), and on the west and north-west they
 *   would widen the City overview, which is fitted to the island's own marks (and the rain stops
 *   at x -58).
 */
export const SKY_FLOAT_LIMITS = { tuck: 0.5, clear: 0.4, top: SKY.top - SKY.dome, north: SKY.z - 5, west: -58 };
/**
 * The volumes that stand in for the clouds and floating rocks wherever check-town and
 * check-navigation measure the island's shape on screen or in the air through the motion, each in
 * its slot's frame and in units of its size (fitted to lane G's pieces; check-town holds each piece
 * inside its own through its whole drift and bob): a cloud, widest near its base, inside an upright
 * wall on an ellipse `a` along its length (its own 1.95 and its drift's 0.4) by `c` across, from
 * `base` under its base (the bob) to `wall` over it, under a dome `cap` high; a rock inside an
 * ellipsoid `r` across (it rocks), `up` over its middle and `down` under it (its keel).
 */
export const SKY_FLOAT_PROXY = { cloud: { a: 2.55, c: 1.12, base: -0.07, wall: 0.4, cap: 1.1 }, rock: { r: 1.3, up: 1.2, down: 1.8 } };
/**
 * The clouds (lane G's cloud(): its origin the middle of its flat base, long along its x, about
 * 3.6 x 1.3 x 2 at size 1, drifting 0.4 x size either way along its length): one low off the
 * south-east rim, toward the town, and one smaller off the south-west, both under the deck's level.
 * Each lies long across the view from the island's file and the opening bearing (turned within about
 * 20 degrees of them): seen end on, a cloud is a lump beside the falls' puffs.
 */
export const SKY_CLOUDS: SkyFloat[] = [
  { x: -44.7, y: 8.85, z: -19.0, ry: 0.55, size: 0.8, seed: 1 },
  { x: -55.95, y: 8.05, z: -16.2, ry: 0.5, size: 0.7, seed: 2 },
];
/**
 * The floating rocks (lane G's floatingRock(): its origin its middle, about 2.1 across, 0.8 over
 * and 1.6 under it at size 1, bobbing 0.12 x size): by the east shoulder, off the north-east flank
 * (clear of the east fall's puff) and by the south-west shoulder. None hangs low off the south
 * rim: from the file's bearing it would sit down by the bottom bar.
 */
export const SKY_ROCKS: SkyFloat[] = [
  { x: -45.3, y: 6.6, z: -21.2, ry: 0, size: 0.55, seed: 1 },
  { x: -44.6, y: 7.6, z: -28.2, ry: 0.6, size: 0.45, seed: 2 },
  { x: -55.9, y: 6, z: -17.4, ry: 1.1, size: 0.45, seed: 3 },
];

/* ------------------------------------------------------------------ */
/* Alison's day on the sky island                                      */
/* ------------------------------------------------------------------ */

/**
 * How she goes about the garden (alisonDay): her walking `speed` (units a second, a little under the
 * dog walker's stroll); her `stride`, one walk phase (two steps: lane F's ALISON.stride, the
 * residents' gait, which check-town holds it to), so a walk's phase is the distance she has walked
 * over it and her feet never slide; `ease`, the seconds over which a walk's pace and gait come up
 * from a standstill and go down to one (a smoothstep in time: about a quarter of a unit at each end;
 * a walk too short for both never reaches full pace); `turn`, the seconds she takes to turn a
 * quarter on the spot (`minTurn` at the least), and `carryTurn` with her can in her hand (its rose
 * swings round wide of her); `pause`, how long she stands at her chair's side before she sits down
 * and after she gets up.
 */
export const SKY_GAIT = { speed: 0.4, stride: TAU / 17, ease: 1.2, turn: 0.7, carryTurn: 0.8, minTurn: 0.35, pause: 0.35 };
/**
 * Tea, at her chair (the tea table's -x one, SKY_STATIONS.tea.seats[0]), seated in lane F's 'sip':
 * the day starts there with the cup resting on its saucer (phase 0: Pause and reduced motion hold her
 * so). She lifts it to her lips at each of `sips` ([start, end], seconds into the day: up, at her
 * lips and down again over 'sip''s phases 0.12 to 0.88). After the last she sets her cup and saucer
 * down on the table over `down` ([start, end]: lane F's 'set'), sits a moment with her hands in her
 * lap ('sit') and gets up at `rise`: over `up` seconds she comes up out of her chair as her root
 * slides out sideways to stand `beside` it, on her left, toward the walk (lane F's 'rise': the chair's
 * seat, 0.44 wide, and its back's posts keep 0.27, the walkers' clearance, from where she stands, and
 * her hands hang 0.242 out). Coming back she sits down the same way, rests her hands in her lap for
 * `settle` seconds and takes her cup and saucer up again over `take`, a moment before the day comes
 * round. Set down, the saucer (the cup in its well) stands on the table's top, `table` over the lawn
 * the table stands on (lane G's TEA.top), at `place`: across and ahead of her root in her chair, as
 * lane F's ALISON_TABLE has it; there it waits all the time she is away.
 */
export const SKY_TEA = { sips: [[3.5, 8.5], [11.5, 16.5], [19.5, 24.5]] as [number, number][], down: [25, 25.8] as [number, number], rise: 26, up: 0.9, settle: 1.5, take: 0.8, beside: 0.5, table: 0.665, place: [0.03, 0.3] as XZ };
/**
 * Watering a border: facing it (north), turned `turn` to her right, so the island's file and the
 * opening bearing, which look from the south-south-east, see her in profile, the can held out
 * before her in her right hand on their side, the water falling from its rose (turned only 0.4, as
 * she was first, they saw her back: a mop of copper hair and a small grey can, no water), she works
 * along its stretch of the walk to the east, the can held out over the bed in lane F's 'water', in
 * sidesteps of about `step` (each `stepTime` seconds: her leading foot steps out, then her other
 * follows, the planted one never moving), watering `pause` seconds between them (`first` before the
 * first). The can sways along the bed once every `sway` seconds. Turned, her can's rose reaches less
 * far north and further east of her (0.3 north and 0.43 east, against 0.53 north facing the border
 * straight on), so she stands `in` from the walk's middle toward the border (on its gravel still)
 * and each stretch lies `shift` west of where she would water facing the border straight on, which
 * keeps the rose over the bed, inside its kerb, from end to end: the east border's is
 * SKY_STATIONS.watering's, and the west border's mirrors it about the steps, from in front of her
 * chair's side to the steps; each stops `short` of its far end (and the east one starts `late`), so
 * the rose stays over the bed's mound, never over its rounded ends, and the last of the water goes
 * down into the mound rather than onto the kerb. Each stretch begins with the can coming up from her side to the hold
 * over `lift` seconds and tipping over `tilt`; the water comes out of the rose as it tips past half
 * way, its front running down, the whole stream out `reveal` seconds later (lane F's ALISON_STREAM). It ends,
 * after the last sidestep's pause, with the can tipping back over `tilt`: the water stops at half
 * way, its top leaving the rose and falling on into the bed, all of it gone `leave` seconds later;
 * then the can comes back down to her side over `lift`.
 */
export const SKY_WATERING = { step: 0.13, stepTime: 0.75, pause: 0.66, first: 0.6, sway: 3, turn: 0.85, shift: 0.47, in: 0.15, short: 0.2, late: 0.1, lift: 0.65, tilt: 0.45, reveal: 0.35, leave: 0.66 };
/**
 * Her watering can's place, where it stands while she is not carrying it: on the west border's kerb
 * (the border she waters first; the town's flower bed's kerb, `kerb` over the lowest lawn under it)
 * at its south-west corner, by where she stands to start watering it, its spout along the kerb's
 * west side and its handle out over the gravel towards her. `at` is its foot (the middle of its
 * drum's base) from the border's own south-west corner, east and north; `turn` its rotation.y.
 * Leaving her chair she goes to it, crouches and takes it up (lane F's 'take', over `take` seconds)
 * and carries it from there; it goes with her to the telescope, in her hand at her side as she looks
 * (she looks with the other), and back along the walk to its place, where she sets it down again
 * before she goes back to her chair. She takes it up and sets it down facing the kerb, turned the
 * can's own way less `face` (lane F's ALISON_CARRY yaw, the other way): so it stands at her side, its
 * handle toward her hand, and comes up into her hand already turned as she carries it. (Facing the
 * border as she waters it, the can stood in front of her: she stooped deep to it, her front lock hung
 * through its handle, and its spout swung low over the bed as it turned to her side.)
 */
export const SKY_CAN = { at: [0.205, 0.045] as XZ, turn: Math.PI + 0.08, face: 0.06, kerb: 0.22, take: 1.45 };
/** The telescope: she looks through it for `look` seconds, easing into her stoop over `ease` at the start and out of it at the end. */
export const SKY_SCOPE = { look: 16.6, ease: 0.7 };
/** Where she is in her day (alisonDay's `station`): at one of her stations, or walking between them. */
export type SkyDayStation = 'tea' | 'water-west' | 'water-east' | 'telescope' | 'walk';
/** What she does at a moment of her day: lane F's pose names (sky-figure's AlisonPose). */
export type SkyDayPoseName = 'sip' | 'sit' | 'stand' | 'walk' | 'water' | 'telescope' | 'rise' | 'set' | 'take';
/**
 * One stretch of her day, from `t0` to `t1` seconds into it, at a station, `carry` if she has the
 * can in her hand all through it:
 * - `seated`: in her chair at tea (`settle` seconds in her lap first);
 * - `saucer`: in her chair, setting her cup and saucer down on the table (`down`) or taking them up;
 * - `rise`: getting up out of her chair to its side (`up`), or sitting down from there;
 * - `stand` and `turn`: standing at (x, z), facing `heading`, or turning on the spot `from` one
 *   heading `to` another (the shorter way);
 * - `walk`: along `line` (`length` long; she has `walked` that far in the day before it);
 * - `water`: from (x, z) along the border, `steps` sidesteps of `step` to the east, facing `heading`;
 * - `take`: at (x, z), facing `heading`, taking her can up from its place (`up`) or setting it down;
 * - `scope`: at the telescope's stand, looking through it.
 */
export type SkyDayAct = { t0: number; t1: number; station: SkyDayStation; carry: boolean } & (
  | { kind: 'seated'; settle: number }
  | { kind: 'saucer'; down: boolean }
  | { kind: 'rise'; up: boolean }
  | { kind: 'stand'; x: number; z: number; heading: number }
  | { kind: 'turn'; x: number; z: number; from: number; to: number }
  | { kind: 'walk'; line: XZ[]; length: number; walked: number }
  | { kind: 'water'; x: number; z: number; step: number; steps: number; heading: number }
  | { kind: 'take'; x: number; z: number; heading: number; up: boolean }
  | { kind: 'scope'; x: number; z: number; heading: number }
);
/** An act as SKY_DAY lays it down, before its times are known. */
type SkyDayStep<A = SkyDayAct> = A extends SkyDayAct ? Omit<A, 't0' | 't1' | 'carry'> : never;
/**
 * A watering stretch of `steps` sidesteps, its moments in seconds from its start (SKY_WATERING):
 * the can up to the hold by `held`, tipped by `tipped` (the water starting at `on`), the first
 * sidestep at `start`, the last one's pause over at `end` (the can tipping back), the water stopping
 * at `off` and gone by `gone` (the can coming down), and the stretch over at `seconds`.
 */
function wateringTimes(steps: number) {
  const W = SKY_WATERING,
    held = W.lift,
    tipped = held + W.tilt,
    start = tipped + W.first,
    end = start + steps * (W.stepTime + W.pause),
    off = end + W.tilt / 2,
    gone = off + W.leave;
  return { held, tipped, on: held + W.tilt / 2, start, end, off, gone, seconds: gone + W.lift };
}
/** The lowest lawn under a border's outline (where its flower bed stands: town-sky's skySlots samples it so). */
function borderFloor(b: (typeof SKY_BORDERS)['west']) {
  let floor = Infinity;
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 8; j++) floor = Math.min(floor, skyTop(b.x0 + ((b.x1 - b.x0) * i) / 16, b.z0 + ((b.z1 - b.z0) * j) / 8));
  return floor;
}
/**
 * Her day: SKY_DAY.acts, one after another, SKY_DAY.period seconds round, built from S3's numbers
 * (SKY_STATIONS, SKY_PATHS). Tea in her chair (the day's start); her cup and saucer set down, up out
 * of her chair to its side, and a step north to the walk, where her watering can stands on the west
 * border's kerb (SKY_CAN); she turns to the kerb, takes it up, turns to the border and waters it
 * along to the steps; east along
 * the walk past them; watering the east border; along the walk's curve to the telescope's stand,
 * and a long look at the town, the can at her side; then back west along the whole walk to the
 * can's place, where she sets it down, the step back to her chair's side, down into her chair, and
 * her cup and saucer taken up again. She walks the walk's gravel (along its straight, the line
 * SKY_PATHS.walk runs through, and its curve to the stand, a gentle curve of her own within it;
 * watering, a little in from its middle, toward the border) but for that one step (`beside`: where
 * she stands at her chair, on the lawn just off the walk's west end). `saucer` is where her saucer
 * stands on the table while she is away from it (its foot, the turn it has there, the way her chair
 * faces); `can` where her can stands while she is not carrying it (its foot and its turn).
 */
export const SKY_DAY = (() => {
  const { watering, telescope, tea } = SKY_STATIONS,
    G = SKY_GAIT,
    W = SKY_WATERING,
    chair = tea.seats[0],
    z = watering.from.z,
    // Where she stands to water: `in` from the walk's middle toward the borders (north).
    zw = z - W.in,
    beside: XZ = [chair.x + Math.cos(chair.facing) * SKY_TEA.beside, chair.z - Math.sin(chair.facing) * SKY_TEA.beside],
    saucer = {
      x: chair.x + Math.cos(chair.facing) * SKY_TEA.place[0] + Math.sin(chair.facing) * SKY_TEA.place[1],
      y: skyTop(tea.x, tea.z) + SKY_TEA.table,
      z: chair.z - Math.sin(chair.facing) * SKY_TEA.place[0] + Math.cos(chair.facing) * SKY_TEA.place[1],
      ry: chair.facing,
    },
    west = SKY_BORDERS.west,
    can = { x: west.x0 + SKY_CAN.at[0], y: borderFloor(west) + SKY_CAN.kerb, z: west.z1 - SKY_CAN.at[1], ry: SKY_CAN.turn },
    stand: XZ = [telescope.stand.x, telescope.stand.z],
    // The walk's last stretch, from the east border to the telescope's stand: leaving `from` eastward
    // and arriving as the walk's own curve does (along its last chord), a cubic through these four.
    // From the walk's line (back from the telescope she walks its middle), and from where she stops
    // watering, a little in from it.
    toward = (from: XZ) => {
      const end = [stand[0] - watering.to.x, stand[1] - z],
        chord = Math.hypot(end[0], end[1]),
        curve = [from, [from[0] + 0.3, from[1]], [stand[0] - (0.3 * end[0]) / chord, stand[1] - (0.3 * end[1]) / chord], stand] as XZ[];
      return Array.from({ length: 17 }, (_, k): XZ => {
        const u = k / 16,
          w = [(1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3];
        return [w.reduce((s, c, i) => s + c * curve[i][0], 0), w.reduce((s, c, i) => s + c * curve[i][1], 0)];
      });
    },
    toScope = toward([watering.to.x, z]),
    // The two watering stretches (where her root goes, along the line `in` from the walk's middle),
    // each `shift` west of where she would stand facing the border straight on, and `short` of its
    // far end (the east one `late` at its start); the west one starts in front of her chair's side,
    // or where that line leaves the gravel round the walk's west end.
    stretches = {
      west: { from: Math.max(beside[0] - W.shift, SKY_PATHS.walk[0][0] - Math.sqrt((SKY_PATHS.width / 2) ** 2 - W.in ** 2) + 0.06), to: 2 * SKY.x - watering.from.x - W.shift - W.short },
      east: { from: watering.from.x - W.shift + W.late, to: watering.to.x - W.shift - W.short },
    },
    // Where the can is taken up and set down: at the west stretch's start, facing the border.
    fetch: XZ = [stretches.west.from, zw],
    // Back along the walk's middle to there: a gentle curve in from its line at the walk's west end.
    home = Array.from({ length: 9 }, (_, k): XZ => {
      const u = k / 8,
        w = [(1 - u) ** 2, 2 * u * (1 - u), u * u],
        p: XZ[] = [[fetch[0] + 0.9, z], [fetch[0] + 0.25, z], fetch];
      return [w.reduce((sum, c, i) => sum + c * p[i][0], 0), w.reduce((sum, c, i) => sum + c * p[i][1], 0)];
    });
  // (Laid down with planDay: each act carries whether she has her can in her hand all through it,
  // and with it in her hand she turns at SKY_GAIT.carryTurn.)
  const tag = { carry: false },
    days = planDay<SkyDayAct>(chair.facing, G, () => (tag.carry ? G.carryTurn : G.turn)),
    { acts, walk } = days;
  days.day.tag = tag;
  const add = (seconds: number, act: SkyDayStep) => days.add(seconds, act),
    turnTo = (x: number, zz: number, to: number, station: SkyDayStation) => days.turnTo(x, zz, to, station),
    water = (station: 'water-west' | 'water-east', { from, to }: { from: number; to: number }) => {
      turnTo(from, zw, watering.facing - W.turn, station);
      const steps = Math.round((to - from) / W.step);
      add(wateringTimes(steps).seconds, { kind: 'water', station, x: from, z: zw, step: (to - from) / steps, steps, heading: days.day.heading });
    },
    take = (up: boolean) => {
      turnTo(fetch[0], fetch[1], SKY_CAN.turn + SKY_CAN.face, 'water-west');
      add(SKY_CAN.take, { kind: 'take', station: 'water-west', x: fetch[0], z: fetch[1], heading: days.day.heading, up });
      tag.carry = up;
    };
  const TEA = SKY_TEA;
  add(TEA.down[0], { kind: 'seated', station: 'tea', settle: 0 });
  add(TEA.down[1] - TEA.down[0], { kind: 'saucer', station: 'tea', down: true });
  add(TEA.rise - TEA.down[1], { kind: 'seated', station: 'tea', settle: TEA.rise - TEA.down[1] });
  add(TEA.up, { kind: 'rise', station: 'tea', up: true });
  add(G.pause, { kind: 'stand', station: 'tea', x: beside[0], z: beside[1], heading: days.day.heading });
  walk([beside, fetch]);
  take(true);
  water('water-west', stretches.west);
  walk([[stretches.west.to, zw], [stretches.east.from, zw]]);
  water('water-east', stretches.east);
  walk(toward([stretches.east.to, zw]));
  turnTo(stand[0], stand[1], telescope.look, 'telescope');
  add(SKY_SCOPE.look, { kind: 'scope', station: 'telescope', x: stand[0], z: stand[1], heading: days.day.heading });
  walk([...toScope.slice().reverse(), ...home]);
  take(false);
  walk([fetch, beside]);
  turnTo(beside[0], beside[1], chair.facing, 'tea');
  add(G.pause, { kind: 'stand', station: 'tea', x: beside[0], z: beside[1], heading: days.day.heading });
  add(TEA.up, { kind: 'rise', station: 'tea', up: false });
  add(TEA.settle, { kind: 'seated', station: 'tea', settle: TEA.settle });
  add(TEA.take, { kind: 'saucer', station: 'tea', down: false });
  // Back in her chair, her cup resting on its saucer in her hands a second or so before the day comes
  // round (and on until her first sip).
  const { t } = days.day,
    period = Math.ceil(t + 1);
  add(period - t, { kind: 'seated', station: 'tea', settle: 0 });
  return { period, acts, beside, chair, walked: days.day.walked, stretches, saucer, can };
})();
/** Her cup's phase in 'sip' at `t` seconds into her day: resting (0) but while she drinks (SKY_TEA.sips). */
function sipPhase(t: number) {
  for (const [a, b] of SKY_TEA.sips) if (t >= a && t < b) return 0.12 + (0.76 * (t - a)) / (b - a);
  return 0;
}
/** alisonDay's answer (see there). */
export type AlisonDay = {
  station: SkyDayStation;
  pose: SkyDayPoseName;
  phase: number;
  x: number;
  z: number;
  heading: number;
  amount: number;
  seat: number;
  step: number;
  side: XZ;
  rest: [number, number, number, number];
  can: [number, number, number, number];
  carry: boolean;
  lift: number;
  pour: number;
  front: number;
  tail: number;
  stoop: number;
};
/** What is set down (her saucer on the table, her can on its kerb) in her frame where she is (alisonDay's `rest` and `can`). */
function placesFor(out: AlisonDay) {
  const c = Math.cos(out.heading),
    s = Math.sin(out.heading),
    floor = skyFloor(out.x, out.z),
    frame = (p: { x: number; y: number; z: number; ry: number }): [number, number, number, number] => {
      const dx = p.x - out.x,
        dz = p.z - out.z;
      return [dx * c - dz * s, p.y - floor, dx * s + dz * c, p.ry - out.heading];
    };
  out.rest = frame(SKY_DAY.saucer);
  out.can = frame(SKY_DAY.can);
  return out;
}
/**
 * Alison on the sky island at time `time` of her day (pure: the same time always gives the same
 * answer; time 0 has her resting in her chair at tea, her cup on its saucer):
 * - `station`, where she is (SkyDayStation), and `pose` and `phase`, lane F's poseAlison arguments;
 * - (x, z), her root's place; she stands on the ground drawn there (skyFloor: the lawn, or the
 *   paths' gravel where she is on it; her root at skyFloor + poseAlison's lift);
 * - `heading`, her root's rotation.y (she faces +z in her own frame);
 * - `amount`, a walk's gait (0 standing: lane F's walk at 0 is 'stand', so only walk and stand
 *   blend; every other pose comes and goes through poses of its own while she stands still);
 * - `seat`, seated, her chair's seat over her floor (the table stands level on the dome, so a
 *   little more than SKY_SEATS.height under her); 0 standing;
 * - `step` and `side`, watering: how far she is through a sidestep (0 between them) and where it
 *   takes her, in her own frame (x her left, z ahead: east along the border, turned as she is);
 * - `carry`, whether she has her can in her hand at her side (standing, walking and at the
 *   telescope); `lift`, `pour`, `front` and `tail`, watering: the can up from her side to the hold
 *   and tipped, and how much of the water is out of the rose and how much gone into the bed; `stoop`,
 *   how far into the telescope's stoop she is (lane F's options of those names);
 * - `rest` and `can`, where her saucer stands on the table (SKY_DAY.saucer) and her can on its kerb
 *   (SKY_DAY.can), in her own frame: [x, y over her floor, z, its turn] (lane F's poseAlison shows
 *   them there whenever she is not holding them).
 * Getting up and sitting down ('rise') her root slides between her chair's seat and its side by the
 * smoothstep of the pose's phase, as her body comes up out of the seat or down into it.
 */
export function alisonDay(time: number): AlisonDay {
  const { period, acts, chair, beside } = SKY_DAY,
    t = ((time % period) + period) % period,
    act = acts.find((a) => t < a.t1) ?? acts[acts.length - 1],
    into = t - act.t0,
    out: AlisonDay = { station: act.station, pose: 'stand', phase: 0, x: 0, z: 0, heading: 0, amount: 0, seat: 0, step: 0, side: [0, 0], rest: [0, 0, 0, 0], can: [0, 0, 0, 0], carry: act.carry, lift: 0, pour: 0, front: 0, tail: 0, stoop: 0 },
    // Her chair's seat over the floor where she is (the table stands level on the dome).
    seat = () => skyTop(SKY_STATIONS.tea.x, SKY_STATIONS.tea.z) + SKY_SEATS.height - skyFloor(out.x, out.z);
  switch (act.kind) {
    case 'seated':
      Object.assign(out, { pose: into < act.settle ? 'sit' : 'sip', phase: sipPhase(t), x: chair.x, z: chair.z, heading: chair.facing });
      out.seat = seat();
      break;
    case 'saucer': {
      const f = into / (act.t1 - act.t0);
      Object.assign(out, { pose: 'set', phase: act.down ? f : 1 - f, x: chair.x, z: chair.z, heading: chair.facing });
      out.seat = seat();
      break;
    }
    case 'rise': {
      const f = into / (act.t1 - act.t0),
        b = act.up ? f : 1 - f,
        e = smoothstep(b);
      Object.assign(out, { pose: 'rise', phase: b, x: chair.x * (1 - e) + beside[0] * e, z: chair.z * (1 - e) + beside[1] * e, heading: chair.facing });
      out.seat = seat();
      break;
    }
    case 'stand':
      Object.assign(out, { x: act.x, z: act.z, heading: act.heading });
      break;
    case 'scope':
      Object.assign(out, { pose: 'telescope', x: act.x, z: act.z, heading: act.heading, stoop: smoothstep(Math.min(into, act.t1 - act.t0 - into) / SKY_SCOPE.ease) });
      break;
    case 'take': {
      const f = into / (act.t1 - act.t0);
      Object.assign(out, { pose: 'take', phase: act.up ? f : 1 - f, x: act.x, z: act.z, heading: act.heading });
      break;
    }
    case 'turn':
      Object.assign(out, { x: act.x, z: act.z, heading: act.from + (act.to - act.from) * smoothstep(into / (act.t1 - act.t0)) });
      break;
    case 'walk': {
      const { along, pace } = walkProgress(act.length, into, SKY_GAIT),
        p = samplePolyline(act.line, Math.min(act.length - 1e-9, along), false, true);
      Object.assign(out, { pose: 'walk', phase: (act.walked + along) / SKY_GAIT.stride, x: p.x, z: p.z, heading: p.heading, amount: pace / SKY_GAIT.speed });
      break;
    }
    case 'water': {
      const W = SKY_WATERING,
        m = wateringTimes(act.steps),
        k = Math.floor((into - m.start) / (W.stepTime + W.pause)),
        within = into - m.start - k * (W.stepTime + W.pause),
        stepping = into >= m.start && k < act.steps && within < W.stepTime,
        done = into < m.start ? 0 : Math.min(act.steps, k + (stepping ? smoothstep(within / W.stepTime) : 1));
      // (The world's east in her frame: its x and z there, as her heading turns her.)
      Object.assign(out, {
        pose: 'water',
        phase: into / W.sway,
        x: act.x + act.step * done,
        z: act.z,
        heading: act.heading,
        step: stepping ? within / W.stepTime : 0,
        side: [act.step * Math.cos(act.heading), act.step * Math.sin(act.heading)],
        lift: smoothstep(into / W.lift) * (1 - smoothstep((into - m.gone) / W.lift)),
        pour: smoothstep((into - m.held) / W.tilt) * (1 - smoothstep((into - m.end) / W.tilt)),
        front: Math.min(1, Math.max(0, (into - m.on) / W.reveal)),
        tail: Math.min(1, Math.max(0, (into - m.off) / W.leave)),
      });
      break;
    }
  }
  out.heading = Math.atan2(Math.sin(out.heading), Math.cos(out.heading));
  return placesFor(out);
}
/**
 * When the town is held (Pause; under reduced motion the town starts paused) Alison rests: she
 * settles where she is, over `settle` seconds of real time (`take` if she is bending to her can, a
 * bigger movement: straightening, or going down to it, at about its own pace; `reduced` under reduced
 * motion, nearly a cut), into a still pose, and comes back into her day as smoothly when it is let go
 * (town-sky's alison(), which keeps her own clock still while she is held and until she is back, so
 * nothing she does runs on under her).
 */
export const SKY_HOLD = { settle: 0.5, take: 1, reduced: 0.15 };
/**
 * The still pose Alison settles into if her day is held at `time` (alisonDay's answer there, made
 * still; pure): where she is, as she is, but never mid-movement. Seated, her cup comes down to rest on
 * its saucer, and the saucer goes on to the table or back into her hand, whichever is nearer;
 * getting up or sitting down, she finishes whichever she is nearer; walking, she stands, her feet
 * together where she is; turning, she stands as she is turned; bending to her can, she straightens,
 * with it or without it as she is nearer; watering, her feet come together, the can comes level and
 * stops swaying, held out over the bed or at her side as she is nearer, and the water stops (its
 * tail goes down into the bed: alisonStream, in real time); at the telescope, she is stooped to it or
 * straight, as she is nearer.
 */
export function alisonStill(time: number): AlisonDay {
  const out = alisonDay(time),
    near = (v: number) => (v < 0.5 ? 0 : 1),
    { chair, beside } = SKY_DAY;
  switch (out.pose) {
    case 'sip':
      out.phase = out.phase < 0.5 ? Math.min(out.phase, 0.12) : Math.max(out.phase, 0.88);
      break;
    case 'set':
    case 'take':
      out.phase = near(out.phase);
      break;
    case 'rise': {
      const b = near(out.phase);
      Object.assign(out, { phase: b, x: chair.x * (1 - b) + beside[0] * b, z: chair.z * (1 - b) + beside[1] * b });
      break;
    }
    case 'walk':
      out.amount = 0;
      break;
    case 'water':
      Object.assign(out, { step: 0, pour: 0, lift: near(out.lift), front: out.front > 0 ? 1 : 0, tail: out.front > 0 ? 1 : 0 });
      break;
    case 'telescope':
      out.stoop = near(out.stoop);
      break;
  }
  return placesFor(out);
}
/**
 * Alison part of the way `e` from one moment's answer `a` to another's `b` of the same pose (her
 * live day and the still pose it settles into): every number mixed, her heading the shorter way
 * round, and where her saucer and her can stand taken again in her frame as she then stands.
 */
export function alisonBlend(a: AlisonDay, b: AlisonDay, e: number): AlisonDay {
  return placesFor(blendDay(a, b, e, ['phase', 'x', 'z', 'amount', 'seat', 'step', 'lift', 'pour', 'front', 'tail', 'stoop'], ['side']));
}
/**
 * The water from her can `dt` seconds on, as it goes in real time while her day is held or let go
 * (alisonDay's front and tail, SKY_WATERING): it runs while the can is tipped half way or more
 * (`pour`), coming out of the rose over `reveal` seconds, front first; once it stops, what is out goes
 * on falling and its top leaves the rose, all of it gone down into the bed `leave` seconds later. A
 * stream still going down finishes before a new one comes; water never goes back up into the rose.
 */
export function alisonStream(s: { front: number; tail: number }, pour: number, dt: number) {
  const W = SKY_WATERING;
  let { front, tail } = s;
  if (tail >= 1) front = tail = 0;
  if (front > 0 && (tail > 0 || pour < 0.5)) {
    front = Math.min(1, front + dt / W.reveal);
    tail = Math.min(1, tail + dt / W.leave);
  } else if (pour >= 0.5) front = Math.min(1, front + dt / W.reveal);
  return { front, tail };
}

/* ------------------------------------------------------------------ */
/* The tropic island                                                   */
/* ------------------------------------------------------------------ */

/*
 * The tropic island (TROPIC, its coast TROPIC_COAST and TROPIC_BUILDING, above the sites): a
 * neighbour's island on the sea off the south shore, 12 of open water from the town's waterline, with
 * nothing joining it to the town. Points on it are given in the world's x, z or in its own frame
 * (tropicLocal: x east, z south, from its middle); bearings are the scene's (a bearing b points along
 * (sin b, cos b): 0 south, pi/2 east, pi north). Its waterline is one smooth closed line, one point
 * on every ray from its middle (tropicReach); the rest is laid out along those rays: on the ray of
 * bearing b the beach is tropicBeach(b) wide inside the waterline, and the turf's edge is at their
 * difference. Its shore's stations stand evenly along the waterline (tropicBearings), and
 * tropicDistance is the true distance from it. The town's other ground knows nothing of it (the
 * ground masks' R, B and A are nought over it, as over the airport's deck); only the sea's shallows
 * ring it (town-ground's addShallowsSteps).
 */
/** The rest of its shore's functions (seaIsland's, by their tropic names). */
export const {
  local: tropicLocal, rockiness: tropicRockiness, sand: tropicSand, beach: tropicBeach, at: tropicAt, shorePoint: tropicShorePoint,
  bearingAround: tropicBearingAround, round: TROPIC_ROUND, normal: tropicNormal, bearings: tropicBearings, outline: tropicOutline,
  distance: tropicDistance, inland: tropicInland, on: onTropic,
} = tropicIsle;
/**
 * The level terrace the building stands on, in the island's own frame: its podium
 * (TROPIC_BUILDING), the round plaza before its door (TROPIC_PLAZA, `r` round its middle) and the
 * walks' forecourt and café terrace either side of it (TROPIC_PATHS), each grown by `grow`, at
 * TROPIC.pad; the lawn eases into it over `ease`. The land lays no paving on the
 * plaza: the garden builds it (town-tropic-garden's plaza, the photo's circular paving, its north
 * third under the roof's front edge), its stone `lift` over this level ground, and the walks start at
 * its rim.
 */
export const TROPIC_PAD = { grow: 0.6, ease: 1.4 };
export const TROPIC_PLAZA = { x: -1.35, z: 2.3, r: 1.7, lift: 0.012 };
/**
 * One soft mound on the south-west lawn (the photo's grassy hill), on the knoll at the bay's west end
 * (TROPIC_COAST), in the island's own frame: `h` over the dome at (x, z), a cosine bump `r` round,
 * drawn down to the lawn near the turf's edge. Its
 * slope, the dome's with it, is 1:5 at most (no one on it stands visibly tilted): that is what holds
 * it lower than the photo's hill (0.6 high and 5 across would be 1:2.7).
 */
export const TROPIC_MOUND = { x: -6.8, z: 5.0, r: 2.6, h: 0.22 };
/**
 * The top of the tropic island's lawn at a world point: a gentle dome, TROPIC.dome over the turf's
 * lip in the middle and level with it at the turf's edge, the mound on it, and the level terrace
 * (TROPIC_PAD) at TROPIC.pad; the terrace and the mound are drawn down to the dome over the last
 * seventh of the way to the edge, so the lawn always meets the beach at its lip. Off the lawn, 0
 * (the beach's own heights are its shore profile's). What stands on the island stands on this, and
 * batch() bakes the island's contact shade from it.
 */
export function tropicTop(x: number, z: number) {
  const { lawn } = tropicAt(x, z);
  if (lawn >= 1) return 0;
  const [lx, lz] = tropicLocal(x, z),
    B = TROPIC_BUILDING,
    P = TROPIC_PLAZA,
    M = TROPIC_MOUND,
    G = TROPIC_PAD,
    edge = 1 - smoothstep((lawn - 0.86) / 0.14),
    dome = TROPIC.dome * (1 - lawn ** 2.4),
    podium = Math.hypot(Math.max(0, Math.abs(lx - B.x) - B.hw - G.grow), Math.max(0, Math.abs(lz - B.z) - B.hd - G.grow)),
    C = TROPIC_PATHS.cafe,
    F = TROPIC_PATHS.forecourt,
    court = Math.max(0, Math.min(Math.hypot(lx - P.x, lz - P.z) - P.r, boxDistance(lx, lz, C.x0, C.x1, C.z0, C.z1), boxDistance(lx, lz, F.x0, F.x1, F.z0, F.z1)) - G.grow),
    terrace = (1 - smoothstep(Math.min(podium, court) / G.ease)) * edge,
    m = Math.hypot(lx - M.x, lz - M.z) / M.r,
    mound = m < 1 ? M.h * 0.5 * (1 + Math.cos(Math.PI * m)) * edge : 0;
  return dome + mound + (TROPIC.pad - dome - mound) * terrace;
}
/**
 * The tropic island's walks before SDE4 (work/ual-design/walks/design.md: "two destinations, one
 * forecourt"), in its own frame, solved from the plaza (TROPIC_PLAZA), the building's plan
 * (TROPIC_BUILDING: the podium's south face, its east and west ends and the veranda's ramp) and the
 * coast (the turf's lip on the entrance's axis), with the handful of named measures below. The
 * entrance's axis (the plaza's x) runs straight on to the sea; the building's front is one paved line;
 * off its east end one arc leads to a seat in the big rain tree's shade; the rest is open lawn.
 * The plaza is the hinge of a cross, each arm meeting its rim square, on a diameter: the entrance's
 * step to its north, the forecourt to its east, the café terrace to its west, the bay walk to its south.
 * - `forecourt` (the main line, east arm): a straight band along the podium's south face from the
 *   plaza's rim to the podium's east end, its north edge the podium's face (no lawn between), its south
 *   edge one straight line `z1`: the face and `depth`, or the ramp's foot and `clear`, whichever is
 *   further out. The veranda's ramp lands on it.
 * - `cafe` (the main line, west arm): the forecourt's counterpart, a rectangle on the line of the
 *   podium's face, from the plaza's rim `length` west (past the building's south-west corner), `depth`
 *   deep, its two far corners rounded `corner`, one L-shaped room with the plaza; the café table at the
 *   middle of the room's visible part (west of the plaza's rim at the room's middle depth: `tableX`,
 *   `tableZ`), its sitter facing `heading` (south-east, over the lawn to the bay and toward the
 *   island's file). (A round terrace was studied beside it and dropped: work/ual-design/walks/design.md.)
 * - `split`: where the kerb's stone changes from the main line's to the tree walk's, a straight line
 *   across the forecourt's east end.
 * - `bay` (the main walk, south arm): straight down the entrance's axis from the plaza's rim to the
 *   landing, `width` across (the town's pavement), its end square under the landing's deck.
 * - `landing`: a low wide oak deck `width` by `depth` across the axis, carried level over the turf's
 *   lip (`onLawn` of it on the lawn, the rest over the sand), its deck `over` above the walk's surface
 *   where they meet, broad steps down to the sand on its seaward side (the garden builds it:
 *   town-tropic-garden's tropicLanding).
 * - `tree` (the lesser walk): it leaves the forecourt's east end in line with it (its south edge the
 *   forecourt's, run straight on), and one arc of `radius` turns it `turn` toward the north-east, to the
 *   seat; `width` across.
 * - `seat`: a round paved place `r` round under the big rain tree's hem (`r` as the bench's back corners
 *   keep 0.16 inside its rim), its middle `r` on along the walk's line past the arc's end (the walk runs
 *   `into` it; the arc's `turn` as keeps the seat's rim 1.2 in from the turf's lip); an oak bench on its
 *   far rim faces back over the open lawn to the bay (the garden's).
 * - `main` and `tree.kerb`: the flush kerbs: grey granite `main.kerb` wide along every lawn edge of the
 *   main line (forecourt, café terrace, bay walk), the light kerb `tree.kerb` wide along the tree walk
 *   and the seat; every concave junction filleted `fillet` (the kerb runs on round it). Kerbs are the
 *   paving's own outer band (tropicPaving's `kerb`), so they run on through every junction; none runs
 *   along the podium or the plaza's rim.
 * - `stretch`: Filip's call stretch on the bay walk (FILIP_SITE.call): straight 1.6, its near end
 *   (south) so that his pacing turn (0.3) stays `inland` in from the turf's lip, his two pacing lanes
 *   `pace` either side of the axis.
 * - `lift`: every surface's height over the lawn.
 */
export const TROPIC_PATHS = (() => {
  const Q = TROPIC_PLAZA,
    B = TROPIC_BUILDING,
    face = B.z + B.hd,
    east = B.x + B.hw,
    west = B.x - B.hw,
    rampFoot = face + B.ramp.run,
    lift = 0.03,
    main = { kerb: 0.11, fillet: 0.3 },
    forecourt = { depth: 1.2, clear: 0.28 },
    z1 = Math.max(face + forecourt.depth, rampFoot + forecourt.clear),
    cafe = { length: 2.4, depth: 2.1, corner: 0.3, heading: 0.85 },
    // The café room's visible part, west of the plaza's rim at its middle depth: the table stands at its middle.
    cafeRim = Q.x - Math.sqrt(Q.r ** 2 - (face + cafe.depth / 2 - Q.z) ** 2),
    bay = { width: 1.1 },
    // The turf's lip on the entrance's axis: the first point south of the plaza that is off the lawn.
    lip = (() => {
      let a = Q.z + Q.r,
        b = Q.z + 12;
      for (let k = 0; k < 60; k++) {
        const m = (a + b) / 2;
        if (tropicInland(Q.x, m) > 0) a = m;
        else b = m;
      }
      return a;
    })(),
    landing = { width: 2.1, depth: 1.2, onLawn: 0.65, over: 0.03 },
    tree = { width: 0.7, kerb: 0.1, radius: 2.3, turn: (31 * Math.PI) / 180, into: 0.4 },
    seatR = 0.9,
    // The tree walk's line: z `line`, its arc about (east, line - radius), from bearing 0 to `turn`.
    line = z1 - tree.width / 2,
    centre: XZ = [east, line - tree.radius],
    arcEnd: XZ = [centre[0] + tree.radius * Math.sin(tree.turn), centre[1] + tree.radius * Math.cos(tree.turn)],
    ahead: XZ = [Math.cos(tree.turn), -Math.sin(tree.turn)],
    inland = 1.2,
    pace = 0.3,
    // The stretch's near end: as far south as keeps his pacing turn there (a half circle `pace` round
    // the axis) `inland` and a hair in from the turf's lip.
    near = (() => {
      const turnOk = (z: number) => Array.from({ length: 13 }, (_, k) => (k / 12) * Math.PI).every((a) => tropicInland(Q.x + Math.cos(a) * pace, z + Math.sin(a) * pace) >= inland + 0.02);
      let a = Q.z,
        b = lip;
      for (let k = 0; k < 50; k++) {
        const m = (a + b) / 2;
        if (turnOk(m)) a = m;
        else b = m;
      }
      return a;
    })();
  return {
    lift,
    face,
    east,
    west,
    rampFoot,
    // Where the kerb's stone changes, the main line's grey granite to the tree walk's light kerb: on a
    // straight line across the forecourt's end, just inside it.
    split: east - 0.1,
    main,
    forecourt: { ...forecourt, x0: Q.x, x1: east, z0: face, z1 },
    cafe: { ...cafe, x0: Q.x - Q.r - cafe.length, x1: Q.x - Q.r, z0: face, z1: face + cafe.depth, tableX: (Q.x - Q.r - cafe.length + cafeRim) / 2, tableZ: face + cafe.depth / 2 },
    bay: { ...bay, x: Q.x, z0: Q.z + Math.sqrt(Q.r ** 2 - (bay.width / 2) ** 2), end: lip - landing.onLawn + 0.05 },
    lip,
    landing: { ...landing, x: Q.x, z0: lip - landing.onLawn, z1: lip - landing.onLawn + landing.depth },
    tree: { ...tree, line, centre, arcEnd, ahead },
    seat: { x: arcEnd[0] + seatR * ahead[0], z: arcEnd[1] + seatR * ahead[1], r: seatR },
    stretch: [[Q.x + pace, near], [Q.x + pace, near - 1.6]] as [XZ, XZ],
    inland,
    pace,
  };
})();
/** A box's signed distance (x0..x1 by z0..z1), negative inside. */
function boxDistance(x: number, z: number, x0: number, x1: number, z0: number, z1: number) {
  const dx = Math.max(x0 - x, x - x1),
    dz = Math.max(z0 - z, z - z1);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
}
/** A box's signed distance with every corner rounded `r`. */
function roundBoxDistance(x: number, z: number, x0: number, x1: number, z0: number, z1: number, r: number) {
  return boxDistance(x, z, x0 + r, x1 - r, z0 + r, z1 - r) - r;
}
/** The union of two signed distances with the concave corners between them filleted `r` (a circle's arc where they meet square). */
function roundUnion(a: number, b: number, r: number) {
  const u = Math.max(r - a, 0),
    v = Math.max(r - b, 0);
  return Math.max(r, Math.min(a, b)) - Math.hypot(u, v);
}
/**
 * The tropic island's paving at a point of its own frame (TROPIC_PATHS), as signed distances
 * (negative inside):
 * - `union`: everything paved or built as one shape (the plaza, the podium, the forecourt, the café
 *   terrace, the bay walk, the tree walk and the seat), its concave junctions filleted; its edge is
 *   the lawn's edge;
 * - `paving`: what the land paves, the paved shapes less the plaza (the garden's: the land's paving
 *   runs 0.01 onto its rim) and the podium (tucked 0.02 under its face);
 * - `kerb`: the width of the flush kerb there (the main line's, or the tree walk's east of the
 *   forecourt's end), so the kerb is where union > -kerb inside the paving.
 * (`W`, the walks' plan, is TROPIC_PATHS: check-town hands it broken copies, which its rules must refuse.)
 */
export function tropicPaving(x: number, z: number, W: typeof TROPIC_PATHS = TROPIC_PATHS) {
  const Q = TROPIC_PLAZA,
    B = TROPIC_BUILDING,
    r = W.main.fillet,
    plaza = Math.hypot(x - Q.x, z - Q.z) - Q.r,
    podium = boxDistance(x, z, B.x - B.hw, B.x + B.hw, B.z - B.hd, B.z + B.hd),
    F = W.forecourt,
    fore = boxDistance(x, z, Q.x, F.x1, F.z0 - 0.5, F.z1),
    C = W.cafe,
    cafe = roundBoxDistance(x, z, C.x0, Q.x + C.corner, C.z0, C.z1, C.corner),
    bay = boxDistance(x, z, W.bay.x - W.bay.width / 2, W.bay.x + W.bay.width / 2, Q.z, W.bay.end),
    T0 = W.tree,
    h = T0.width / 2,
    [cx, cz] = T0.centre,
    a = Math.atan2(x - cx, z - cz),
    // The arc's band between its two end lines (and the band run straight back west into the forecourt).
    arc = a >= 0 && a <= T0.turn ? Math.abs(Math.hypot(x - cx, z - cz) - T0.radius) - h : Infinity,
    back = boxDistance(x, z, Q.x, W.east, T0.line - h, T0.line + h),
    // On past the arc's end into the seat, square.
    u = (x - T0.arcEnd[0]) * T0.ahead[0] + (z - T0.arcEnd[1]) * T0.ahead[1],
    v = -(x - T0.arcEnd[0]) * T0.ahead[1] + (z - T0.arcEnd[1]) * T0.ahead[0],
    into = Math.max(Math.abs(u - T0.into / 2) - T0.into / 2, Math.abs(v) - h),
    // (Outside the arc's wedge, cut square across its two ends: the end lines are the band's own.)
    ends = () =>
      Math.min(
        ...[0, T0.turn].map((t) => {
          const ex = cx + T0.radius * Math.sin(t),
            ez = cz + T0.radius * Math.cos(t),
            nx = Math.sin(t),
            nz = Math.cos(t),
            along = (x - ex) * nx + (z - ez) * nz,
            clamp = Math.max(-h, Math.min(h, along));
          return Math.hypot(x - ex - nx * clamp, z - ez - nz * clamp);
        }),
      ),
    treeWalk = Math.min(arc === Infinity ? ends() : arc, back, into),
    seat = Math.hypot(x - W.seat.x, z - W.seat.z) - W.seat.r;
  let main = roundUnion(plaza, fore, r);
  main = roundUnion(main, cafe, r);
  main = roundUnion(main, bay, r);
  const lesser = roundUnion(treeWalk, seat, r),
    walks = roundUnion(main, lesser, r),
    union = Math.min(walks, podium),
    paving = Math.max(walks, -(plaza + 0.01), -(podium + 0.02));
  return { union, paving, kerb: x > W.split ? T0.kerb : W.main.kerb };
}
/**
 * The walks' middle lines in the world, fine polylines (about 0.05 apart): the forecourt's from the
 * plaza's rim to the podium's east end, on its own middle; the bay walk's from the plaza's rim to its
 * end under the landing, on the axis; the tree walk's from the forecourt's east end round its arc to
 * the seat's middle.
 */
export const TROPIC_PATH_LINES = (() => {
  const W = TROPIC_PATHS,
    Q = TROPIC_PLAZA,
    at = (x: number, z: number): XZ => [TROPIC.x + x, TROPIC.z + z],
    straight = (a: XZ, b: XZ) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
      return Array.from({ length: n + 1 }, (_, k): XZ => at(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
    },
    T0 = W.tree,
    mid = (W.forecourt.z0 + W.forecourt.z1) / 2,
    steps = Math.ceil((T0.radius * T0.turn) / 0.05),
    arc = Array.from({ length: steps + 1 }, (_, k): XZ => {
      const a = (k / steps) * T0.turn;
      return at(T0.centre[0] + T0.radius * Math.sin(a), T0.centre[1] + T0.radius * Math.cos(a));
    });
  return {
    forecourt: straight([Q.x + Math.sqrt(Q.r ** 2 - (mid - Q.z) ** 2), mid], [W.east, mid]),
    bay: straight([Q.x, Q.z + Q.r], [Q.x, W.bay.end]),
    tree: [...arc, ...straight(T0.arcEnd, [W.seat.x, W.seat.z]).slice(1)],
  };
})();
/**
 * How far a world point is inside the tropic island's paving laid by the land (tropicPaving's
 * `paving`: the forecourt, the café terrace, the bay walk, the tree walk and the seat), negative
 * outside; the plaza (the garden's) and the podium are not counted.
 */
export function tropicWalkInside(x: number, z: number) {
  const [lx, lz] = tropicLocal(x, z);
  return -tropicPaving(lx, lz).paving;
}
/**
 * The ground drawn at a world point of the tropic island, what a figure stands on: the lawn
 * (tropicTop), or the land's paving where it is on it (its lift over the lawn), the step up eased over
 * `ease` of the lawn outside the paving's edge, as on the sky island (skyFloor); and on the plaza its
 * stone (TROPIC_PLAZA.lift over the lawn), eased in over its outer `ease` (the higher of the two: where
 * a walk meets the plaza's rim, his step down from the walk onto its stone eases over that `ease`). (The landing and the building's podium, deck and ramp are their builders'
 * own floors.)
 */
export const TROPIC_FLOOR = { ease: 0.15 };
export function tropicFloor(x: number, z: number) {
  const [lx, lz] = tropicLocal(x, z),
    Q = TROPIC_PLAZA,
    top = tropicTop(x, z),
    walk = pathFloor(top, -tropicPaving(lx, lz).paving, TROPIC_PATHS.lift, TROPIC_FLOOR.ease),
    plaza = pathFloor(top, Q.r - Math.hypot(lx - Q.x, lz - Q.z) - TROPIC_FLOOR.ease, Q.lift, TROPIC_FLOOR.ease);
  return Math.max(walk, plaza);
}

/* ------------------------------------------------------------------ */
/* Harbour                                                             */
/* ------------------------------------------------------------------ */

const pierBearing = 1.0;
const pierDir: XZ = [Math.cos(pierBearing), Math.sin(pierBearing)];
const pierTangent: XZ = [-pierDir[1], pierDir[0]];
// The deck starts just inside the outline, so about 2.7 of its 6.0 run over water.
const pierStartRadius = islandRadius(pierBearing) - 0.6;
export const pier = {
  start: [pierDir[0] * pierStartRadius, pierDir[1] * pierStartRadius] as XZ,
  dir: pierDir,
  tangent: pierTangent,
  length: 6.0,
  width: 1.5,
};
export const pierEnd: XZ = [
  pier.start[0] + pierDir[0] * pier.length,
  pier.start[1] + pierDir[1] * pier.length,
];
// The loop clears the pier head, the two channel buoys and the dinghy.
export const boatLoop = {
  cx: pierEnd[0] + pierDir[0] * 3.2 + pierTangent[0] * 0.5,
  cz: pierEnd[1] + pierDir[1] * 3.2 + pierTangent[1] * 0.5,
  along: 3.3,
  across: 1.7,
};
export function boatPose(time: number) {
  const t = time * 0.1;
  const u = Math.cos(t) * boatLoop.along,
    v = Math.sin(t) * boatLoop.across;
  const x = boatLoop.cx + pierTangent[0] * u + pierDir[0] * v,
    z = boatLoop.cz + pierTangent[1] * u + pierDir[1] * v;
  const du = -Math.sin(t) * boatLoop.along,
    dv = Math.cos(t) * boatLoop.across;
  const dx = pierTangent[0] * du + pierDir[0] * dv,
    dz = pierTangent[1] * du + pierDir[1] * dv;
  return {
    x,
    z,
    y: Math.sin(time * 1.7) * 0.012, // the hull sits in the water
    heading: Math.atan2(dx, dz),
    roll: Math.sin(time * 1.1) * 0.03,
  };
}
export const lighthouseRock: XZ = [-8, 31.5];
/** A pier-local point (x across, + towards the hut; z out to sea) in world x, z. */
export const pierPoint = (x: number, z: number): XZ => [
  pier.start[0] + pierDir[0] * z + pierDir[1] * x,
  pier.start[1] + pierDir[1] * z - pierDir[0] * x,
];
/**
 * Out from outline sample i (fractional) by `width` along the outline's normal, smoothed over two
 * neighbours each side as the shore mesh is; between samples it is lerped. At an integer i this
 * is exactly the shore mesh's own point.
 */
export function shoreAt(i: number, width: number): XZ {
  const n = OUTLINE_SAMPLES,
    at = (k: number): XZ => {
      const j = ((k % n) + n) % n,
        p = islandOutline[j],
        prev = islandOutline[(j + n - 2) % n],
        next = islandOutline[(j + 2) % n];
      const dx = next[0] - prev[0],
        dz = next[1] - prev[1],
        l = Math.hypot(dx, dz) || 1;
      return [p[0] + (dz / l) * width, p[1] - (dx / l) * width];
    };
  const k = Math.floor(i),
    t = i - k,
    a = at(k);
  if (t === 0) return a;
  const b = at(k + 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** rotation.y turning local +z out to sea at sample i (local +x then runs along the shore). */
export const shoreTurn = (i: number) => {
  const [ax, az] = shoreAt(i, 0),
    [bx, bz] = shoreAt(i, 1);
  return Math.atan2(bx - ax, bz - az);
};
/**
 * The harbour's working details, pier-local (x across, + towards the hut; z out to sea). The
 * dinghy is moored to the pile heads at z 3.5 and 6.1 (the code's bollards) by two lines from
 * fairleads inside its hull (dinghy-local x, y, z). The boat never rests, so its berth at the
 * pier head is an empty bollard with a coiled line on the planks beside it; the coil shares the
 * bollard's world x, so the lead between them runs along world z (see pierAndHarbour).
 */
export const harbour = {
  dinghy: { x: -1.4, z: 5.3, turn: 0.06 },
  lines: [
    { fairlead: [0.1, 0.1, -0.6], pile: [-0.72, 3.5] }, // stern line, aft
    { fairlead: [0.12, 0.1, 0.5], pile: [-0.72, 6.1] }, // bow line, forward to the head pile
  ] as { fairlead: [number, number, number]; pile: XZ }[],
  headBollard: [0.2, 5.95] as XZ,
  berthCoil: [0.5, 5.48] as XZ,
  pileWrack: [[-0.98, 3.6], [0.98, 3.4]] as XZ[],
};
/**
 * Beach details either side of the pier, in shore coordinates: outline sample i (fractional) and
 * width w out from the outline. `foot` is the plan radius every part stays inside. The hut side
 * (samples 29-31) is the working quay: creels, a float and a coil on the dry sand. The dinghy side
 * (37-43) has a net drying on a frame, two strand lines of wrack, driftwood, and rock pools on the
 * wet sand against the boulder at sample 42.
 */
export const shoreProps = {
  creelStack: { i: 30.3, w: 0.8, foot: 0.51 },
  creel: { i: 30.7, w: 1.65, turn: 0, foot: 0.31 }, // square to the stack: a creel set at an angle on its own read as a chest
  floats: [{ i: 29.6, w: 0.62, foot: 0.12 }],
  coil: { i: 29.6, w: 1.45, foot: 0.23 },
  netFrame: { from: { i: 37.4, w: 0.65 }, to: { i: 39.2, w: 0.65 }, foot: 0.3 }, // a capsule: the hangs splay to 0.24, the hem floats to 0.3
  driftwood: { from: { i: 40.05, w: 1.45 }, to: { i: 41.2, w: 1.38 }, foot: 0.1, rootFoot: 0.17 }, // a capsule, the root flare at `from`
  // Tucked against the boulder at sample 42 (seaward of it and beside it), so its rock is their rim; foot = 1.3 r (stretched along the shore, ragged).
  rockPools: [{ i: 42, w: 2.0, r: 0.32, foot: 0.42 }, { i: 42.65, w: 1.5, r: 0.2, foot: 0.26 }],
  // Strand lines: ribbons of weed along the shore from sample `from` to `to` at about w (older and browner up the beach). foot: half-width, wobble and bow.
  wrack: [{ from: 38.45, to: 39.4, w: 1.66, foot: 0.17 }, { from: 39.95, to: 40.75, w: 2.62, foot: 0.17 }],
};

/* ------------------------------------------------------------------ */
/* Planting and street furniture                                       */
/* ------------------------------------------------------------------ */

export type TreeSpec = {
  x: number;
  z: number;
  size: number;
  kind: 'round' | 'pine' | 'autumn' | 'birch' | 'rowan';
  id: string;
};
function nearJunction(x: number, z: number, radius: number) {
  return (
    junctions.some(([jx, jz]) => Math.hypot(jx - x, jz - z) < radius) ||
    Math.hypot(x, z) < PLAZA_RADIUS + radius
  );
}
function insideRect(x: number, z: number, r: { x: number; z: number; w: number; d: number }, pad = 0) {
  return Math.abs(x - r.x) < r.w / 2 + pad && Math.abs(z - r.z) < r.d / 2 + pad;
}
function nearSite(x: number, z: number, pad: number, list = siteList) {
  return list.some((s) => Math.hypot(s.x - x, s.z - z) < Math.max(s.w, s.d) / 2 + pad);
}
/** Within `reach` of a cottage's spot as the planting was laid out (PLANTED). */
const byPlantedCottage = (x: number, z: number, reach: number) => PLANTED.cottages.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < reach);
export function plantingPlan(): TreeSpec[] {
  const trees: TreeSpec[] = [],
    laidOut = PLANTED.sites();
  const push = (x: number, z: number, size: number, kind: TreeSpec['kind']) =>
    trees.push({ x, z, size, kind, id: 'tree-' + trees.length });
  // Avenue trees: outside the ring and along the four avenues, never at a junction.
  const outer = offsetPolyline(ringLine, -2.7);
  const outerLength = polylineLength(outer, true);
  for (let d = 1.6; d < outerLength; d += 3.7) {
    const p = samplePolyline(outer, d, true);
    if (p.x < -15.5) continue; // the terrace gardens face this side
    if (nearJunction(p.x, p.z, 3.2)) continue;
    // Bigger canopies: keep clear of the crane hoarding and the cottages and their front gardens.
    if (insideRect(p.x, p.z, reservedPlot, 1.0)) continue;
    if (byPlantedCottage(p.x, p.z, 3.0)) continue;
    push(p.x, p.z, 0.82 + hash(d * 3) * 0.12, 'round');
  }
  for (const avenue of avenues)
    for (const side of [-1, 1]) {
      const length = Math.hypot(avenue.to[0] - avenue.from[0], avenue.to[1] - avenue.from[1]);
      const dx = (avenue.to[0] - avenue.from[0]) / length,
        dz = (avenue.to[1] - avenue.from[1]) / length;
      for (let d = 2.4; d < length - 2.6; d += 3.4) {
        const x = avenue.from[0] + dx * d - dz * side * 2.7,
          z = avenue.from[1] + dz * d + dx * side * 2.7;
        if (nearSite(x, z, 0.9, laidOut) || insideRect(x, z, park, 0.4)) continue;
        push(x, z, 0.78 + hash(d * 7 + side) * 0.1, 'round');
      }
    }
  // Plaza trees flank the planters in each quadrant, clear of the causeways.
  for (let i = 0; i < 4; i++)
    for (const side of [-1, 1]) {
      const a = (Math.PI / 2) * i + Math.PI / 4 + side * 0.4;
      const x = Math.cos(a) * 4.55,
        z = Math.sin(a) * 4.55;
      // The phone box takes this tree's place on the plaza edge.
      if (Math.hypot(x - phoneBoxSpot[0], z - phoneBoxSpot[1]) < 1.4) continue;
      push(x, z, 0.6, 'round');
    }
  // Park: four trees framing the bandstand, each at least 3.4 from the park centre and clear of
  // the flower beds, the benches, the memory board and the gravel strip.
  const parkFrom = trees.length;
  for (const [dx, dz, size, kind] of [[-3.4, 0.1, 1.05, 'round'], [3.6, -0.6, 0.95, 'autumn'], [-3.3, -2.25, 0.9, 'round'], [3.4, -2.35, 0.85, 'round']] as const)
    push(park.x + dx, park.z + dz, size, kind);
  // Terrace gardens: one tree behind each gap, never in a gap or a front garden. The trunks stand
  // 1.44 from the nearest walls, clear of the canopy's reach (about 1.0) and 1.3 inside the shore.
  for (const [x, z] of [
    [-24.9, terraceRow.z - terraceRow.spacing / 2],
    [-24.9, terraceRow.z + terraceRow.spacing / 2],
  ] as XZ[])
    push(x, z, 0.85, 'round');
  // Outskirts: a seeded scatter that keeps clear of streets, sites and the shore.
  const scatterFrom = trees.length;
  for (let i = 0; i < 900 && trees.length < 118; i++) {
    const x = (hash(i * 5 + 1) - 0.5) * 60,
      z = (hash(i * 5 + 2) - 0.5) * 60;
    if (!onIsland(x, z, 3.4)) continue;
    if (distanceToStreets(x, z) < 2.3) continue;
    if (nearSite(x, z, 2.2, laidOut) || insideRect(x, z, park, 1.2)) continue;
    if (insideRect(x, z, reservedPlot, 1.6)) continue;
    if (byPlantedCottage(x, z, 3.2)) continue;
    if (Math.hypot(x - pier.start[0], z - pier.start[1]) < 4.8) continue;
    if (x > -27.5 && x < -16.5 && Math.abs(z - terraceRow.z) < terraceRow.spacing + 4) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.9)) continue;
    const hilly = terrainHeight(x, z) > 0.15 || z < -16;
    push(
      x,
      z,
      0.9 + hash(i + 81) * 0.5,
      hilly && hash(i + 9) < 0.55 ? 'pine' : hash(i + 17) < 0.14 ? 'autumn' : 'round',
    );
  }
  // The paddock takes the one scatter tree that stood in it, and the residence's ground the rowan
  // by its north wall (tree-60, which stood by the north cottage). Filtering afterwards (rather
  // than in the scatter loop) leaves every other tree, its id and its species where they were.
  const species = scottishSpecies(trees.filter((t) => !insideRect(t.x, t.z, paddock, 1.2)), [parkFrom, parkFrom + 4], scatterFrom);
  return species.filter((t) => !insideRect(t.x, t.z, residencePlot));
}
/**
 * Silver birch and rowan among the outskirts' and the park's round trees. Only `kind` changes:
 * every tree keeps its place, size and id, and the ring, avenue, plaza and terrace-garden trees,
 * the pines and the autumn accents stay as they are. Both are picked by a hash of the tree's id
 * number, so dropping a tree from the plan changes no other tree's species.
 * - Rowans stand alone (none within ROWAN_APART of another) by a cottage, the paddock's edge or
 *   the park's edge, the park's own trees included.
 * - Birches stand in loose groups of two or three on the hills and towards the coast and moor:
 *   a seed tree and its nearest one or two neighbours within BIRCH_REACH.
 * Nothing changes in the terrace clearing.
 */
const ROWANS = 6,
  ROWAN_APART = 5,
  BIRCHES = 9,
  BIRCH_REACH = 4.6;
function scottishSpecies(trees: TreeSpec[], parkIds: [number, number], scatterFrom: number) {
  const number = (t: TreeSpec) => Number(t.id.slice(5)),
    gap = (t: TreeSpec, r: { x: number; z: number; w: number; d: number }) =>
      Math.hypot(Math.max(0, Math.abs(t.x - r.x) - r.w / 2), Math.max(0, Math.abs(t.z - r.z) - r.d / 2)),
    inPark = (t: TreeSpec) => number(t) >= parkIds[0] && number(t) < parkIds[1],
    byHash = (seed: number) => (a: TreeSpec, b: TreeSpec) => hash(number(a) * 13 + seed) - hash(number(b) * 13 + seed);
  // The round trees that may change: not an accent (treeLook turns every 23rd), not in the clearing.
  const open = trees.filter(
    (t) =>
      t.kind === 'round' &&
      (number(t) * 7) % 23 !== 0 &&
      (number(t) >= scatterFrom || inPark(t)) &&
      !insideRect(t.x, t.z, terraceClearing, 1.5),
  );
  const rowanSpot = (t: TreeSpec) =>
    inPark(t) || gap(t, park) < 3 || gap(t, paddock) < 3 || byPlantedCottage(t.x, t.z, 5);
  const rowans: TreeSpec[] = [];
  for (const t of open.filter(rowanSpot).sort(byHash(5)))
    if (rowans.length < ROWANS && rowans.every((r) => Math.hypot(r.x - t.x, r.z - t.z) >= ROWAN_APART)) rowans.push(t);
  const wild = (t: TreeSpec) =>
    !rowans.includes(t) && (terrainHeight(t.x, t.z) > 0.1 || islandRadius(Math.atan2(t.z, t.x)) - Math.hypot(t.x, t.z) < 7.5);
  const birches: TreeSpec[] = [];
  for (const seed of open.filter(wild).sort(byHash(9))) {
    if (birches.length >= BIRCHES - 1 || birches.includes(seed)) continue;
    const want = hash(number(seed) * 13 + 1) < 0.5 ? 2 : 3,
      group = [seed, ...open
        .filter((t) => t !== seed && !rowans.includes(t) && !birches.includes(t) && Math.hypot(t.x - seed.x, t.z - seed.z) < BIRCH_REACH)
        .sort((a, b) => Math.hypot(a.x - seed.x, a.z - seed.z) - Math.hypot(b.x - seed.x, b.z - seed.z))]
        .slice(0, Math.min(want, BIRCHES - birches.length));
    if (group.length >= 2) birches.push(...group);
  }
  return trees.map((t) => (rowans.includes(t) ? { ...t, kind: 'rowan' as const } : birches.includes(t) ? { ...t, kind: 'birch' as const } : t));
}

export type LampSpec = { x: number; z: number; id: string };
export function lampPlan(): LampSpec[] {
  const lamps: LampSpec[] = [];
  const push = (x: number, z: number) => lamps.push({ x, z, id: 'lamp-' + lamps.length });
  for (const avenue of avenues)
    for (const side of [-1, 1]) {
      const length = Math.hypot(avenue.to[0] - avenue.from[0], avenue.to[1] - avenue.from[1]);
      const dx = (avenue.to[0] - avenue.from[0]) / length,
        dz = (avenue.to[1] - avenue.from[1]) / length;
      // Stop 2.4 short of the ring so no avenue lamp stands on the ring pavement.
      for (let d = 1.1; d < length - 2.4; d += 5.2)
        push(avenue.from[0] + dx * d - dz * side * 1.25, avenue.from[1] + dz * d + dx * side * 1.25);
    }
  // Ring lamps on the kerb side of the inner pavement: bases span 1.05-1.39, clear of the kerb
  // (to 1.03) and of the walkers at 1.62.
  const inner = offsetPolyline(ringLine, 1.22);
  const innerLength = polylineLength(inner, true);
  for (let d = 3; d < innerLength; d += 9.0) {
    const p = samplePolyline(inner, d, true);
    if (nearJunction(p.x, p.z, 2.4)) continue;
    push(p.x, p.z);
  }
  // No lamps on the plaza: the pool ring fills it, and the avenue lamps light the gate.
  return lamps;
}

/** Pedestrians walk the pavements of the ring and the avenues as one long loop. */
export function walkLoop(offset: number): XZ[] {
  return offsetPolyline(ringLine, offset);
}
/**
 * Height of the surface under a walker: the pavement, except where an avenue opens into the
 * ring. There the inner walkers step onto the avenue's kerb (0.85-1.03 from its centre line)
 * and down to the zebra at road level, and back up on the far side. Where the kerb is dropped
 * at the zebras (droppedFloor) they walk down its ramp and over the tactile slabs instead.
 */
export function walkFloor(x: number, z: number) {
  const dropped = droppedFloor(x, z);
  if (dropped !== undefined) return terrainHeight(x, z) + dropped;
  let d = Infinity;
  for (const a of avenues) if (a.crossing) d = Math.min(d, distanceToSegment([x, z], a.from, a.to));
  const step = (from: number, to: number) => {
    const t = Math.min(1, Math.max(0, (d - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  const edge = ROAD_WIDTH / 2;
  return (
    terrainHeight(x, z) +
    levels.road +
    (levels.kerb - levels.road) * step(edge - 0.08, edge + 0.02) -
    (levels.kerb - levels.pavement) * step(edge + 0.14, edge + 0.22)
  );
}
export const tramLoop = ringLine;

/* ------------------------------------------------------------------ */
/* Street life                                                         */
/* ------------------------------------------------------------------ */

/** The tram's cruising pace on the ring (units per second). The cyclist keeps the same lap time. */
export const TRAM_SPEED = 2.1;
const RING_LENGTH = polylineLength(ringLine, true);
/** Half the distance between the tram's two bogies (its skirts at z ±1.1 in buildTram). */
const TRAM_BOGIE = 1.1;
/**
 * The cyclist's lane: 0.6 outside the ring's centre line. The ring runs clockwise on the map and
 * negative offsets are its outer side, so the cyclist keeps left, as in Glasgow: clear of the
 * tram's rails (0.42) and inside the kerb (0.85).
 */
export const cyclistLane = offsetPolyline(ringLine, -0.6);
const LANE_LENGTH = polylineLength(cyclistLane, true);
/**
 * Where the cyclist is at time 0 (the pose reduced motion holds): just into the south-west corner,
 * where the Life chapter's camera sees the whole bike rather than half of it behind an outer ring
 * tree. Everything else in the timetable below is measured from here.
 */
const CYCLIST_START = LANE_LENGTH / 2 + 1.5;

/* ------------------------------------------------------------------ */
/* Traffic signals and the rules of the road                           */
/* ------------------------------------------------------------------ */

/**
 * UK signals where the three avenues meet the ring (the north avenue ends at the Town Hall and
 * has none). Every junction runs the same cycle: the ring approach shows green, then amber, then
 * red; after a second of all-red the avenue shows red+amber, green and amber; after another second
 * of all-red the ring shows red+amber and then green again. The ring gets the larger share of the
 * green. `period` (P) is the sum of the parts: change the greens to change it.
 */
export const SIGNAL = (() => {
  const parts = { ringGreen: 5, avenueGreen: 3, amber: 3, allRed: 1, redAmber: 2 };
  return { ...parts, period: parts.ringGreen + parts.avenueGreen + 2 * (parts.amber + parts.allRed + parts.redAmber) };
})();
/** A signal's aspect: the UK sequence runs green, amber, red, red+amber, green. */
export type Aspect = 'green' | 'amber' | 'red' | 'redAmber';
export type Approach = 'ring' | 'avenue';
export type JunctionId = 'south' | 'west' | 'east';
/** The ring approach's aspect `u` seconds into its junction's cycle (its green comes on at 0). */
function ringAspect(u: number): Aspect {
  const { ringGreen, amber, redAmber, period } = SIGNAL;
  return u < ringGreen ? 'green' : u < ringGreen + amber ? 'amber' : u < period - redAmber ? 'red' : 'redAmber';
}
/** The avenue approach's aspect `u` seconds into the cycle: red all through the ring's turn and the all-reds. */
function avenueAspect(u: number): Aspect {
  const { ringGreen, avenueGreen, amber, allRed, redAmber } = SIGNAL,
    v = u - (ringGreen + amber + allRed);
  return v < 0 ? 'red' : v < redAmber ? 'redAmber' : v < redAmber + avenueGreen ? 'green' : v < redAmber + avenueGreen + amber ? 'amber' : 'red';
}
/** Distance along a closed polyline to the point on it nearest `p`. */
function alongPolyline(points: XZ[], p: XZ) {
  let best = Infinity,
    at = 0,
    walked = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = distanceToSegment(p, a, b);
    if (d < best) {
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (length * length || 1)));
      best = d;
      at = walked + t * length;
    }
    walked += length;
  }
  return at;
}
/**
 * The signalled junctions: the centre `at`, the avenue's direction out of the plaza `u`, the
 * clockwise ring traffic's direction there `t` (every junction lies on a straight run of the ring),
 * and how far round the ring and the cyclist's lane it lies.
 */
export const signalJunctions = avenues
  .filter((a) => a.crossing)
  .map((a) => {
    const length = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]),
      u: XZ = [(a.to[0] - a.from[0]) / length, (a.to[1] - a.from[1]) / length],
      ringAt = alongPolyline(ringLine, a.to),
      { heading } = samplePolyline(ringLine, ringAt, true);
    return {
      id: a.id as JunctionId,
      at: a.to,
      from: a.from,
      length,
      u,
      t: [Math.sin(heading), Math.cos(heading)] as XZ,
      ring: ringAt,
      lane: alongPolyline(cyclistLane, a.to),
    };
  });
const junctionById = (id: JunctionId) => signalJunctions.find((j) => j.id === id)!;
/**
 * The white stop lines: across the ring's whole carriageway `setback` before each junction's
 * centre (its middle; `width` wide), and across the avenue's outbound lane `avenueBack` short of
 * the avenue's end, on the plaza side of its zebra. Vehicles stop `gap` short of the line.
 */
export const STOP_LINE = { setback: 1.55, avenueBack: 2.55, width: 0.12, gap: 0.05 };
/**
 * The signal posts, just past their stop lines: the ring's on its near-side (left, outer) kerb
 * `ringSetback` before the junction's centre and `ringOffset` out from the ring's centre line, the
 * avenue's on the avenue's left pavement `avenueBack` short of its end, `avenueOffset` from its
 * centre line. Both offsets keep the posts between the kerb (to 1.03) and the walkers (1.62).
 */
export const SIGNAL_POST = { ringSetback: 1.25, ringOffset: 1.22, avenueBack: 2.25, avenueOffset: 1.2 };
/**
 * The clearing round the terrace row that the outskirts' trees keep out of (the three homes, their
 * gardens and the gaps between them); the moorland props and the signals keep out of it too.
 */
const terraceClearing = { x: terraceRow.x, z: terraceRow.z, w: 11, d: 2 * (terraceRow.spacing + 4) };
export type SignalPost = { junction: JunctionId; approach: Approach; x: number; z: number; facing: XZ; heading: number };
/**
 * Two signals per junction, each facing the traffic it controls: the ring's faces the clockwise
 * traffic coming up to the junction, the avenue's the traffic coming out from the plaza. The west
 * junction's ring signal would stand on the outer pavement in front of the terrace's gardens, in
 * the clearing the homes keep (terraceClearing), so it stands on the inner kerb instead, as an
 * offside primary does. `heading` is rotation.y turning a post's local +z (its lenses) to `facing`.
 */
export const signalPosts: SignalPost[] = signalJunctions.flatMap((j) => {
  const { ringSetback, ringOffset, avenueBack, avenueOffset } = SIGNAL_POST,
    inner: XZ = [-j.t[1], j.t[0]], // right of the ring traffic: into the ring
    left: XZ = [j.u[1], -j.u[0]]; // left of the avenue traffic leaving the plaza
  const ringAt = (side: number): XZ => [
    j.at[0] - j.t[0] * ringSetback + inner[0] * ringOffset * side,
    j.at[1] - j.t[1] * ringSetback + inner[1] * ringOffset * side,
  ];
  const outer = ringAt(-1),
    [rx, rz] = insideRect(outer[0], outer[1], terraceClearing, 0.5) ? ringAt(1) : outer,
    along = j.length - avenueBack,
    ax = j.from[0] + j.u[0] * along + left[0] * avenueOffset,
    az = j.from[1] + j.u[1] * along + left[1] * avenueOffset;
  const post = (approach: Approach, x: number, z: number, facing: XZ): SignalPost => ({
    junction: j.id,
    approach,
    x,
    z,
    facing,
    heading: Math.atan2(facing[0], facing[1]),
  });
  return [post('ring', rx, rz, [-j.t[0], -j.t[1]]), post('avenue', ax, az, [-j.u[0], -j.u[1]])];
});
/**
 * The stop lines as boxes: centre, the direction of the traffic they stop (`along`, the line's
 * thin side) and their length across the road.
 */
export const stopLines = signalJunctions.flatMap((j) => {
  const { setback, avenueBack } = STOP_LINE,
    left: XZ = [j.u[1], -j.u[0]],
    half = ROAD_WIDTH / 2;
  return [
    { junction: j.id, approach: 'ring' as Approach, x: j.at[0] - j.t[0] * setback, z: j.at[1] - j.t[1] * setback, along: j.t, length: ROAD_WIDTH - 0.1 },
    {
      junction: j.id,
      approach: 'avenue' as Approach,
      x: j.from[0] + j.u[0] * (j.length - avenueBack) + left[0] * (half / 2 + 0.005),
      z: j.from[1] + j.u[1] * (j.length - avenueBack) + left[1] * (half / 2 + 0.005),
      along: j.u,
      length: half - 0.11,
    },
  ];
});

/**
 * The rules of the road. The tram and the cyclist run clockwise and each obeys the ring signals:
 * once a lap it comes up to the east junction on red, brakes to a stop with its front at the stop
 * line, waits, and moves off REACT seconds after its green comes on; at the south and west
 * junctions it always meets green, mid-way through it. Everything is a pure function of town
 * time: no state is kept from frame to frame, so reduced motion (time held at 0), Inspect, the
 * checks and the reading camera all see the same thing.
 *
 * Periodic by construction: a lap, with its wait and the time lost braking and pulling away, takes
 * exactly LAP = 3 x SIGNAL.period seconds and every lap is the same. Each vehicle's wait is what is
 * left of LAP after its drive (its timetable's `wait`). The cyclist rides a cycle ahead of the tram:
 * it stops at the east junction one cycle before the tram does, about a third of a lap away (the
 * two keep at least 20 apart; half a lap would need LAP = 2 or 4 cycles, a much faster or slower
 * ride). The junctions' offsets follow from that timetable (signalOffsets below), so changing
 * SIGNAL, LAP, a speed or a start re-solves them; check-town proves the result.
 */
export const LAP = 3 * SIGNAL.period;
/** Seconds between a vehicle's green coming on and its moving off. */
const REACT = 0.5;
/** The junction where both vehicles stop each lap: the one the opening overview shows clear of the hero copy on most screens. */
export const STOP_JUNCTION: JunctionId = 'east';
/**
 * How each vehicle drives: its cruising `speed`, the distances over which it brakes to a stop and
 * pulls away again (`brake`, `pull`; the speed eases along a smoothstep in time, so neither end has
 * a jolt), and its `nose`, how far its front reaches ahead of the point its pose is taken at: the
 * tram's front bogie plus its overhang (the lamps at z 1.8, r 0.09), the bike's front tyre.
 */
export const TRAM_DRIVE = { speed: TRAM_SPEED, brake: 1.5, pull: 1.5, nose: TRAM_BOGIE + 0.79 };
export const CYCLIST_DRIVE = { speed: (TRAM_SPEED * LANE_LENGTH) / RING_LENGTH, brake: 1.2, pull: 1.2, nose: 0.45 };
type Drive = typeof TRAM_DRIVE;
/**
 * A vehicle's timetable: it moves off its stop at time `go` (and every LAP after), from distance
 * `stopAt` round its path (and one `length` further each lap). Pulling away takes 2 pull / speed
 * seconds, braking 2 brake / speed, and it stands for `wait`.
 */
function timetable(drive: Drive, length: number, stopAt: number, go: number) {
  const pulling = (2 * drive.pull) / drive.speed,
    braking = (2 * drive.brake) / drive.speed,
    cruising = (length - drive.pull - drive.brake) / drive.speed;
  return { ...drive, length, stopAt, go, pulling, cruising, braking, wait: LAP - pulling - cruising - braking };
}
export type Timetable = ReturnType<typeof timetable>;
/** Distance round its path at `time`: pull away, cruise, brake, stand; the same every lap. */
export function driveDistance(tt: Timetable, time: number) {
  const lap = Math.floor((time - tt.go) / LAP),
    s = time - tt.go - lap * LAP,
    { pull, brake, speed, pulling, cruising, braking, length } = tt;
  let along: number;
  if (s < pulling) {
    const x = s / pulling;
    along = pull * x * x * x * (2 - x); // speed × smoothstep(x)
  } else if (s < pulling + cruising) along = pull + speed * (s - pulling);
  else if (s < pulling + cruising + braking) {
    const x = (s - pulling - cruising) / braking;
    along = length - brake + brake * x * (2 - 2 * x * x + x * x * x); // speed × (1 - smoothstep(x))
  } else along = length;
  return tt.stopAt + lap * length + along;
}
/** The near edge of a junction's ring stop line, as a distance round a path that passes it at `at`. */
const lineEdge = (at: number) => at - STOP_LINE.setback - STOP_LINE.width / 2;
/**
 * The cyclist cruises through CYCLIST_START at time 0, reaches the east stop line `gap` further on
 * (braking over its last `brake`), stands, and moves off at `go`; the tram moves off the same stop
 * one cycle later.
 */
const cyclistStop = lineEdge(junctionById(STOP_JUNCTION).lane) - STOP_LINE.gap - CYCLIST_DRIVE.nose,
  cyclistGap = (((cyclistStop - CYCLIST_START) % LANE_LENGTH) + LANE_LENGTH) % LANE_LENGTH,
  cyclistWait = timetable(CYCLIST_DRIVE, LANE_LENGTH, 0, 0).wait,
  cyclistGo = (cyclistGap + CYCLIST_DRIVE.brake) / CYCLIST_DRIVE.speed + cyclistWait;
export const CYCLIST_TIMETABLE = timetable(CYCLIST_DRIVE, LANE_LENGTH, CYCLIST_START + cyclistGap, cyclistGo);
export const TRAM_TIMETABLE = timetable(
  TRAM_DRIVE,
  RING_LENGTH,
  lineEdge(junctionById(STOP_JUNCTION).ring) - STOP_LINE.gap - TRAM_DRIVE.nose,
  cyclistGo + SIGNAL.period,
);
/** The tram's distance round the ring (its bogies' midpoint) and the cyclist's round its lane, at `time`. */
export const tramDistance = (time: number) => driveDistance(TRAM_TIMETABLE, time);
export const cyclistDistance = (time: number) => driveDistance(CYCLIST_TIMETABLE, time);
/**
 * When a vehicle's front crosses a junction's ring stop line, in seconds after it moves off (it is
 * cruising by then), with `at` the junction's distance round the vehicle's path.
 */
function passAfterGo(tt: Timetable, at: number) {
  const ahead = (((lineEdge(at) - tt.nose - tt.stopAt) % tt.length) + tt.length) % tt.length;
  return tt.pulling + (ahead - tt.pull) / tt.speed;
}
/**
 * Each junction's offset: when its ring green comes on, in seconds of the cycle. At the stop
 * junction the green comes on REACT before the vehicles move off; elsewhere the green is centred
 * on the two vehicles' passes (a cycle apart in time, so a fraction of a second apart in phase).
 */
export const signalOffsets = Object.fromEntries(
  signalJunctions.map((j) => {
    const P = SIGNAL.period,
      wrap = (t: number) => ((t % P) + P) % P;
    if (j.id === STOP_JUNCTION) return [j.id, wrap(CYCLIST_TIMETABLE.go - REACT)];
    const tram = TRAM_TIMETABLE.go + passAfterGo(TRAM_TIMETABLE, j.ring),
      bike = CYCLIST_TIMETABLE.go + passAfterGo(CYCLIST_TIMETABLE, j.lane),
      apart = wrap(bike - tram + P / 2) - P / 2;
    return [j.id, wrap(tram + apart / 2 - SIGNAL.ringGreen / 2)];
  }),
) as Record<JunctionId, number>;
/** What a junction's signal shows its approach at `time` (seconds of town time). */
export function signalState(junction: JunctionId, approach: Approach, time: number): Aspect {
  const P = SIGNAL.period,
    u = (((time - signalOffsets[junction]) % P) + P) % P;
  return approach === 'ring' ? ringAspect(u) : avenueAspect(u);
}

/**
 * Where the tram is at `time` (seconds of town time; held at 0 under reduced motion), as its
 * timetable drives it. Like a real tram it rides on two bogies that both stay on the rails: the
 * body sits midway between them and faces from the rear one to the front one, so it swings round
 * each corner arc as one smooth turn instead of stepping 9° at every sample of the arc, and its
 * ends overhang the curve as a long car's do.
 */
export const tramPose = (time: number) => {
  const d = tramDistance(time),
    front = samplePolyline(tramLoop, d + TRAM_BOGIE, true),
    rear = samplePolyline(tramLoop, d - TRAM_BOGIE, true);
  return {
    x: (front.x + rear.x) / 2,
    z: (front.z + rear.z) / 2,
    heading: Math.atan2(front.x - rear.x, front.z - rear.z),
  };
};
/**
 * The cyclist at `time`, as its timetable drives it: steering evenly round the four corner arcs (a
 * smooth heading, not one 9° step per sample) and leaning into them (eased over a unit either side
 * of each arc's start), the crank turning with the distance ridden, so it stands still while the
 * bike waits at a red (the pedals level at time 0).
 */
export function cyclistPose(time: number) {
  const d = cyclistDistance(time),
    p = samplePolyline(cyclistLane, d, true, true);
  const k = Math.min(Math.abs(p.x) - (ring.hw - ring.radius), Math.abs(p.z - ring.cz) - (ring.hd - ring.radius)),
    t = Math.min(1, Math.max(0, k + 0.6));
  return { ...p, lean: 0.13 * t * t * (3 - 2 * t), crank: 3.3 * (d - CYCLIST_START) + Math.PI / 2 };
}

/* ------------------------------------------------------------------ */
/* The plane's loop                                                    */
/* ------------------------------------------------------------------ */

/**
 * The plane's loop, in seconds: three of the tram's laps. It stands on its stand, pushes back,
 * taxis out, turns onto runway 27 at its east end and takes off westbound, climbing out west and
 * then west-north-west over the sea until it is lost in the haze; it comes back from the east, lands
 * on 27, rolls out, taxis back and parks. Like the tram's timetable it is a pure function of time
 * and the same every loop; reduced motion and Pause keep it on its stand (city-scene).
 */
export const PLANE_LOOP = 3 * LAP;
/**
 * The loop's timetable (seconds into it): pushback, taxi, the turn onto 27, the take-off roll (it
 * lifts off at its end, its rotation starting a little before), the climb out until it is lost,
 * then back: the start of the approach, touchdown, the end of the roll-out (taxi speed) and the stand.
 * It goes and comes back where no standard frame sees it (check-town): the site's own framings on
 * phones, tablets and desktops at every Rotate stop and through the idle drift, and all of them
 * zoomed out to the widest on the island, the shadow's home or the airport. A phone pinched out to
 * 0.45 at 5pi/4 still saw it climbing toward the frame's bottom 330 out, so it is lost at 112 s, and
 * comes back 240 out, out of the side of an upright tablet's widest frame at 3pi/4. To fly that far
 * at its speeds it leaves 6 s earlier and lands 16 s later than it first did, so it stands 15 s on
 * its stand. A frame zoomed right out over a neighbour's island can still reach either place: so the
 * plane shrinks away over its last second out there and grows in over its first back (planePose's
 * `size`), and never pops.
 */
export const PLANE_TIMES = { pushback: [12, 22], taxi: [24, 48], turn: [48, 52], roll: [52, 58], lost: 112, approach: 113, touchdown: 156, rollOut: 161, parked: 177 };
/**
 * Where it goes. Its wings (3.8 across, their tips' lights 1.97 out) overhang the 0.9 taxiway by 1.5
 * either side, and the jet bridge's north side and the hall's north wall stand 2.15 and 1.4 off the
 * taxiway's centre line: taxiing past them it would run its starboard wing into both. So it uses the
 * taxiway only west of them, as at a small airfield with no taxiway to the threshold: it pushes back
 * along the lead-in line to `pushback` (its middle), turns out onto the taxiway, taxis west and
 * through the west stub onto the runway, backtracks east to the runway's end and turns about there on
 * its main gear (at x `pivot`) to line up on 27; landing, it rolls out to the west stub, turns off
 * through it onto the taxiway and taxis back east along it and the lead-in line to the stand. Its
 * turns through the stub are centred at x `stub`, so its main gear runs down the stub's centre line
 * (its wingtip swings round 0.3 clear of the hangar), and the S-bend onto the lead-in line starts at
 * x `bend`. On the runway it keeps to `track`, a quarter south of the centre line, so its starboard
 * wingtip's light stays 0.3 inside the deck's north edge even as it swings out turning off at the
 * stub; its main gear stops at x `pivot`, its nose wheel still on the runway's end, to turn about,
 * and touches down at x `touchdown`, just past the threshold. It comes back from `far` east along
 * the track; on the way out it climbs west-north-west (`climb`: where it turns, over how long and
 * how far round) until it is lost, farther out still (PLANE_TIMES).
 */
export const PLANE_ROUTE = {
  pushback: -9.75,
  pivot: 2.3,
  touchdown: 2.8,
  stub: TAXIWAY.stubs[0] + (TAXIWAY.z - RUNWAY.z - 0.25) / 2,
  bend: -10.2,
  track: RUNWAY.z + 0.25,
  far: 240,
  climb: { at: -40, over: 34, turn: 0.4 },
};
/**
 * Speeds (units per second): taxiing through the turns and along the runway, at lift-off and on
 * the climb, on the approach and at touchdown; the climb's and the approach's gradients; the
 * heights it climbs to and comes in at; its pitch at rotation and in the flare; and how far it
 * banks for each radian a second it turns (never past `bank`).
 */
export const PLANE_FLIGHT = {
  turning: 1.0,
  liftOff: 3.6,
  climbing: 6.0,
  approach: 6.0,
  touchdown: 3.2,
  climb: 0.16,
  glide: 0.09,
  cruise: 12,
  inbound: 7,
  rotate: 0.14,
  flare: 0.09,
  bankRate: 0.95,
  bank: 0.12,
};
/** The plane's nose wheels' distance ahead of its main wheels, and its middle's ahead of them (plan.PLANE). */
const PLANE_WHEELBASE = PLANE.nose - PLANE.main,
  PLANE_BACK = -PLANE.main;
/** A polyline the plane's main gear follows, sampled by distance (past either end, straight on). */
function planeRoute(points: XZ[]) {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = along[along.length - 1];
  return {
    length,
    /** The distance along it of point `i`. */
    along: (i: number) => along[i],
    at(d: number): XZ {
      let lo = 1,
        hi = points.length - 1;
      if (d >= length) lo = hi;
      else if (d > 0)
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (along[mid] < d) lo = mid + 1;
          else hi = mid;
        }
      const a = points[lo - 1],
        b = points[lo],
        t = (d - along[lo - 1]) / (along[lo] - along[lo - 1] || 1);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    },
  };
}
/** An arc about (cx, cz) of radius r from angle a0 to a1 (x = cos, z = sin), about 0.05 apart; its first point left off. */
function planeArc(cx: number, cz: number, r: number, a0: number, a1: number): XZ[] {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 0.05));
  return Array.from({ length: n }, (_, k): XZ => {
    const a = a0 + ((a1 - a0) * (k + 1)) / n;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
}
/**
 * Distance covered `t` seconds into a leg whose speed eases (a smoothstep in time, as the tram's
 * does) from each knot's speed to the next's: [time, speed] pairs, the first at the leg's start.
 * Past the last knot it holds the last speed.
 */
function planeEase(knots: [number, number][], t: number) {
  let s = 0;
  for (let i = 0; i + 1 < knots.length; i++) {
    const [t0, v0] = knots[i],
      [t1, v1] = knots[i + 1];
    if (t <= t0) return s;
    const span = t1 - t0,
      x = Math.min(1, (t - t0) / span);
    s += span * (v0 * x + (v1 - v0) * (x * x * x - (x * x * x * x) / 2));
  }
  const [tn, vn] = knots[knots.length - 1];
  return s + vn * Math.max(0, t - tn);
}
/** The speed `t` seconds into such a leg. */
function planeSpeed(knots: [number, number][], t: number) {
  for (let i = 0; i + 1 < knots.length; i++) {
    const [t0, v0] = knots[i],
      [t1, v1] = knots[i + 1];
    if (t <= t1) {
      const x = Math.max(0, (t - t0) / (t1 - t0));
      return v0 + (v1 - v0) * x * x * (3 - 2 * x);
    }
  }
  return knots[knots.length - 1][1];
}
/**
 * The plane's routes (its main gear's paths) and each leg's speeds. Taxiing out: east from where
 * pushback leaves it, so its nose wheel runs straight into the turn north onto the taxiway (round the
 * stand's lead-in line's offset to it, 3.4), west along the taxiway, round through the west stub
 * onto the track and east to the pivot. Climbing out: west along the track from the pivot, easing
 * round to west-north-west. Coming in: west along the track from far out, round through the west
 * stub onto the taxiway, east along it, the S-bend onto the lead-in line and on to the stand.
 */
export const PLANE_PATHS = (() => {
  const R = PLANE_ROUTE,
    lead = STAND.z,
    taxiway = TAXIWAY.z,
    bend = (lead - taxiway) / 2,
    stubTurn = (taxiway - R.track) / 2,
    turnOut = R.pushback - PLANE_BACK + PLANE_WHEELBASE,
    out: XZ[] = [[R.pushback - PLANE_BACK, lead], [turnOut, lead], ...planeArc(turnOut, lead - bend, bend, Math.PI / 2, -Math.PI / 2)];
  out.push([R.stub, taxiway], ...planeArc(R.stub, taxiway - stubTurn, stubTurn, Math.PI / 2, (3 * Math.PI) / 2));
  const stubEnd = out.length - 1;
  out.push([R.pivot + PLANE_WHEELBASE + 4, R.track]);
  const taxiOut = planeRoute(out);
  // The climb out: past x `at` the heading eases from west round toward the north by `turn`, over `over` units.
  const { at, over, turn } = R.climb,
    up: XZ[] = [[R.pivot, R.track]];
  for (let d = 0, x = R.pivot, z = R.track; d < 400; d += 0.5) {
    const s = Math.min(1, Math.max(0, (d + 0.25 - (R.pivot - at)) / over)),
      heading = -Math.PI / 2 - turn * s * s * (3 - 2 * s);
    x += Math.sin(heading) * 0.5;
    z += Math.cos(heading) * 0.5;
    up.push([x, z]);
  }
  const climbOut = planeRoute(up);
  const back: XZ[] = [[R.far, R.track], [R.stub, R.track], ...planeArc(R.stub, R.track + stubTurn, stubTurn, -Math.PI / 2, (-3 * Math.PI) / 2)];
  back.push([R.bend, taxiway], ...planeArc(R.bend, taxiway + bend, bend, -Math.PI / 2, 0), ...planeArc(R.bend + 2 * bend, taxiway + bend, bend, Math.PI, Math.PI / 2));
  back.push([STAND.x + PLANE_WHEELBASE + 4, lead]);
  const comeIn = planeRoute(back);
  return {
    taxiOut,
    climbOut,
    comeIn,
    /** Along the taxi out: where the main gear leaves the turn through the stub, and stops at the pivot. */
    stubEnd: taxiOut.along(stubEnd),
    pivot: taxiOut.length - PLANE_WHEELBASE - 4,
    /** Along the way in: touchdown (the main gear's) and the stand. */
    touchdown: R.far - R.touchdown,
    stand: comeIn.length - PLANE_WHEELBASE - 4 - PLANE_BACK,
  };
})();
/**
 * Each leg's speeds, as planeEase's knots in the loop's seconds. Pushback eases to its pace and back
 * to a stop over 2.5 s at either end. The taxi out goes at `turning` through the turns and faster
 * along the runway, braking to a stop at the pivot over its last 3 s. The take-off roll eases from
 * rest to `liftOff` and the climb on to `climbing`. Coming in it holds `approach`, eases to
 * `touchdown` by touchdown, and to taxi speed over the roll-out, which it holds back to the stand.
 */
export const PLANE_LEGS = (() => {
  const T = PLANE_TIMES,
    F = PLANE_FLIGHT,
    W = PLANE_PATHS,
    [p0, p1] = T.pushback,
    pace = (STAND.x - PLANE_ROUTE.pushback) / (p1 - p0 - 2.5),
    [t0, t1] = T.taxi,
    v1 = F.turning,
    out = t0 + 2 + (W.stubEnd - v1) / v1,
    runway = (W.pivot - W.stubEnd - v1) / (t1 - 3 - (out + 2) + 2.5),
    [r0, r1] = T.roll,
    // The approach holds its speed until it must start slowing to touch down on time.
    ease = (2 * (W.touchdown + T.approach * F.approach - (T.touchdown * (F.approach + F.touchdown)) / 2)) / (F.approach - F.touchdown),
    taxi = (W.stand - W.touchdown - (F.touchdown * (T.rollOut - T.touchdown)) / 2) / ((T.rollOut - T.touchdown) / 2 + (T.parked - 2 - T.rollOut) + 1);
  return {
    pushback: [[p0, 0], [p0 + 2.5, pace], [p1 - 2.5, pace], [p1, 0]] as [number, number][],
    taxi: [[t0, 0], [t0 + 2, v1], [out, v1], [out + 2, runway], [t1 - 3, runway], [t1, 0]] as [number, number][],
    climb: [[r0, 0], [r1, F.liftOff], [r1 + 10, F.climbing]] as [number, number][],
    land: [[T.approach, F.approach], [ease, F.approach], [T.touchdown, F.touchdown], [T.rollOut, taxi], [T.parked - 2, taxi], [T.parked, 0]] as [number, number][],
  };
})();
/** Where the plane is on a route with its main gear `d` along it: that point, the way its nose points (toward its nose wheels, PLANE_WHEELBASE on) and that heading. */
function planeOn(route: (typeof PLANE_PATHS)['taxiOut'], d: number) {
  const [mx, mz] = route.at(d),
    [nx, nz] = route.at(d + PLANE_WHEELBASE),
    l = Math.hypot(nx - mx, nz - mz) || 1;
  return { mx, mz, ux: (nx - mx) / l, uz: (nz - mz) / l, heading: Math.atan2(nx - mx, nz - mz) };
}
const planeStep = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/**
 * The main gear's height over the runway `u` past lift-off: the climb's gradient eases in over the
 * first 6 units, and the climb levels off toward `cruise` (a tanh, so it never kinks). Also how
 * steep it still is, as a share of the full gradient.
 */
function planeClimb(u: number) {
  const { climb, cruise } = PLANE_FLIGHT,
    straight = u < 6 ? (climb * u * u) / 12 : climb * (u - 3),
    k = Math.tanh(straight / cruise);
  return { y: cruise * k, steep: (u < 6 ? u / 6 : 1) * (1 - k * k) };
}
/**
 * The main gear's height on the way in, `r` short of touchdown: the glide's gradient, rounded off into
 * the flare over the last 3 units (it touches down sinking at a sixth of the glide's rate) and, far
 * out, levelling off at `inbound`.
 */
function planeDescent(r: number) {
  const { glide, inbound } = PLANE_FLIGHT,
    x = r / 3,
    straight = r < 3 ? glide * 3 * (-0.85 * x * x * x + 1.7 * x * x + 0.15 * x) : glide * r;
  return inbound * Math.tanh(straight / inbound);
}
export type PlanePhase = 'parked' | 'pushback' | 'taxi' | 'turn' | 'take-off' | 'climb' | 'away' | 'approach' | 'roll-out' | 'taxi-in';
/**
 * Where the plane is in its loop at `time`: on which leg (pushback, the taxi out, the climb out
 * from the take-off roll on, the way in from the approach on, or none: parked, the wait after
 * pushback, the turn onto 27) and how far its main gear has come along it (for pushback, how far
 * back it has been pushed), with its speed. Like the tram's distance, each only ever grows.
 */
export function planeTravel(time: number) {
  const P = PLANE_LOOP,
    t = ((time % P) + P) % P,
    T = PLANE_TIMES,
    L = PLANE_LEGS,
    leg = (name: 'pushback' | 'taxi' | 'climb' | 'land', s: number) => ({ leg: name, t, d: planeEase(L[name], s), speed: planeSpeed(L[name], s) });
  if (t >= T.pushback[0] && t < T.pushback[1]) return leg('pushback', t);
  if (t >= T.taxi[0] && t < T.taxi[1]) return leg('taxi', t);
  if (t >= T.roll[0] && t < T.approach) return leg('climb', Math.min(t, T.lost));
  if (t >= T.approach && t < T.parked) return leg('land', t);
  return { leg: null, t, d: 0, speed: 0 };
}
/**
 * The plane at `time` (seconds of town time; city-scene holds it at 0, on its stand, under reduced
 * motion and while paused): its middle (x, y, z; y the airside's top when it stands on its wheels),
 * its heading (rotation.y, the nose along (sin, cos)), its pitch (nose up) and bank (port wing up)
 * in radians, whether it is on its wheels, whether it is to be drawn (not while it is away, lost
 * in the haze between climbing out and coming back) and how much of its size it has (all of it, but
 * in the second before it is lost and the one after it comes back). On the ground its main gear follows the
 * routes (PLANE_PATHS) and it faces its nose wheels a wheelbase further on, as the tram faces from
 * its rear bogie to its front one, so it turns smoothly however the route bends; it pivots about its
 * main gear to line up; it pitches about its main gear (rotating to take off, flaring to land) and
 * banks with its rate of turn in the air. Periodic: ((time % PLANE_LOOP) + PLANE_LOOP) % PLANE_LOOP.
 */
export function planePose(time: number): { x: number; y: number; z: number; heading: number; pitch: number; bank: number; ground: boolean; visible: boolean; size: number; phase: PlanePhase } {
  const T = PLANE_TIMES,
    R = PLANE_ROUTE,
    F = PLANE_FLIGHT,
    W = PLANE_PATHS,
    { leg, t, d, speed } = planeTravel(time);
  const at = (on: ReturnType<typeof planeOn>, gear: number, pitch: number, bank: number, ground: boolean, phase: PlanePhase, visible = true, size = 1) => ({
    x: on.mx + on.ux * PLANE_BACK * Math.cos(pitch),
    y: gear + PLANE_BACK * Math.sin(pitch),
    z: on.mz + on.uz * PLANE_BACK * Math.cos(pitch),
    heading: on.heading,
    pitch,
    bank,
    ground,
    visible,
    size,
    phase,
  });
  // Pushed straight back along the lead-in line, nose still east (then a moment's wait there).
  if (leg === 'pushback' || (t >= T.pushback[1] && t < T.taxi[0]))
    return { x: STAND.x - (leg ? d : STAND.x - R.pushback), y: AIRSIDE, z: STAND.z, heading: STAND.heading, pitch: 0, bank: 0, ground: true, visible: true, size: 1, phase: 'pushback' };
  if (leg === 'taxi') return at(planeOn(W.taxiOut, d), AIRSIDE, 0, 0, true, 'taxi');
  // The turn about onto 27: round through the south (clear of the deck's north edge), on its main gear.
  if (t >= T.turn[0] && t < T.roll[0]) {
    const heading = Math.PI / 2 - Math.PI * planeStep((t - T.turn[0]) / (T.turn[1] - T.turn[0]));
    return at({ mx: R.pivot, mz: R.track, ux: Math.sin(heading), uz: Math.cos(heading), heading }, AIRSIDE, 0, 0, true, 'turn');
  }
  if (leg === 'climb') {
    // The take-off roll, rotation (the nose up over the last 1.6 units of it and the first 2.5 of the
    // climb) and the climb out, banking into the turn; held where it is lost once it is away.
    const lift = (F.liftOff * (T.roll[1] - T.roll[0])) / 2,
      { y, steep } = planeClimb(Math.max(0, d - lift)),
      pitch = planeStep((d - lift + 1.6) / 4.1) * (0.03 + (F.rotate - 0.03) * steep),
      wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)),
      turning = (wrap(planeOn(W.climbOut, d + 1).heading - planeOn(W.climbOut, d - 1).heading) / 2) * speed,
      bank = d > lift ? Math.max(-F.bank, Math.min(F.bank, -F.bankRate * turning)) : 0;
    return at(planeOn(W.climbOut, d), AIRSIDE + y, pitch, bank, d <= lift, t >= T.lost ? 'away' : d <= lift ? 'take-off' : 'climb', t < T.lost, planeStep(T.lost - t));
  }
  if (leg === 'land') {
    // Coming in: the approach, touchdown with the nose up in the flare, lowering it over the first
    // 2.5 of the roll-out, and the taxi back.
    const r = W.touchdown - d,
      pitch = r > 0 ? 0.02 + (F.flare - 0.02) * (1 - planeStep(r / 6)) : F.flare * (1 - planeStep(-r / 2.5));
    return at(planeOn(W.comeIn, d), AIRSIDE + (r > 0 ? planeDescent(r) : 0), pitch, 0, r <= 0, r > 0 ? 'approach' : t < T.rollOut ? 'roll-out' : 'taxi-in', true, planeStep(t - T.approach));
  }
  return { x: STAND.x, y: AIRSIDE, z: STAND.z, heading: STAND.heading, pitch: 0, bank: 0, ground: true, visible: true, size: 1, phase: 'parked' };
}
/**
 * The dog walk: a slim lap of the open lawn between the corner park's east edge and the south
 * avenue's trees, 0.4 off the park, clear of the trunks and the pavements. The dog trots on a
 * lane 0.3 inside it (right of travel on the clockwise loop), a little ahead of the walker.
 */
export const dogLoop = densify(roundedRect(0.55, 3.2, 0.5, 0, 6).map(([x, z]): XZ => [x - 4.45, z + 9.25]), 0.2);
export const dogLane = offsetPolyline(dogLoop, 0.3);
const WALK_LENGTH = polylineLength(dogLoop, true),
  DOG_LENGTH = polylineLength(dogLane, true);
/** Pace (units per second), each cycle's seconds walking and standing, and the dog's lead. */
export const DOG_WALK = { speed: 0.5, walk: 11, stop: 4, lead: 0.45 };
/**
 * The walker and the dog at `time`: every 15 s they walk for 11 and stand for 4 while the dog
 * sniffs (`sniff` eases 0 to 1 and back over half a second). Both turn evenly round the loop's
 * ends (smooth headings: the corners are sampled in 15° steps, too coarse to show close up). Time 0
 * falls mid-stop at the loop's south end, nearest the Life camera, so reduced motion holds a still
 * pose there.
 */
export function dogWalkPose(time: number) {
  const { speed, walk, stop, lead } = DOG_WALK,
    t = time + 1.5;
  const n = Math.floor(t / (walk + stop)),
    into = t - n * (walk + stop);
  const s = WALK_LENGTH / 2 + speed * (n * walk + Math.max(0, into - stop));
  const sniff = into < stop ? Math.min(1, into / 0.5, (stop - into) / 0.5) : 0;
  return {
    s,
    sniff,
    walker: samplePolyline(dogLoop, s, true, true),
    dog: samplePolyline(dogLane, ((s + lead) / WALK_LENGTH) * DOG_LENGTH, true, true),
  };
}
/**
 * Ducks on the gate's pool, which lies between radii 2.7 and 3.9 in four sectors centred on the
 * diagonals (the causeways cut the axes). A hen and a drake paddle one path in the south-east
 * sector, the drake 1.3 behind in phase; a lone hen keeps the south-west one. Each traces a slow
 * Lissajous about the pool's mid-line (r 3.3): `a` and `ra` are its swings in angle and radius,
 * `rate` its pace in phase per second (at most about 0.04 units per second).
 */
export const ducks = [
  { mid: Math.PI / 4, a: 0.22, ra: 0.18, q: 0, shift: 0, rate: 0.05, look: 'hen' },
  { mid: Math.PI / 4, a: 0.22, ra: 0.18, q: 0, shift: -1.3, rate: 0.05, look: 'drake' },
  { mid: (3 * Math.PI) / 4, a: 0.2, ra: 0.16, q: 1.0, shift: 2.0, rate: 0.042, look: 'hen' },
] as const;
/** Duck `i` at phase `u`: its position and heading (rotation.y, along its path). */
export function duckPose(i: number, u: number) {
  const d = ducks[i],
    v = u + d.shift,
    phi = d.mid + d.a * Math.sin(v),
    r = 3.3 + d.ra * Math.sin(2 * v + d.q);
  const dphi = d.a * Math.cos(v),
    dr = 2 * d.ra * Math.cos(2 * v + d.q),
    c = Math.cos(phi),
    s = Math.sin(phi);
  return { x: r * c, z: r * s, heading: Math.atan2(dr * c - r * s * dphi, dr * s + r * c * dphi) };
}
/**
 * The height of duck `i`'s origin (its body centre) and its forward tip (`dip`, radians about its
 * own x): a slow bob, and about every 25 s a 1.75 s tip toward the water, never in step with the
 * others and none at night (roosting). The body rises a little with the tip, so the chest stays
 * off the pool's bed (0.02); the water's surface (0.07) cuts the body below its centre.
 */
export function duckBob(i: number, time: number, night: number) {
  const f = (((time / 25 + i * 0.37) % 1) + 1) % 1;
  const bump = Math.sin(Math.PI * Math.min(1, Math.max(0, (f - 0.93) / 0.07)));
  const dip = 0.3 * (1 - night) * bump;
  return { dip, y: DUCK_REST + 0.006 * Math.sin(time * 1.3 + i) + 0.05 * dip };
}
/** A duck's body centre at rest: as low as its bob keeps its chest off the bed (0.02), so the surface (0.07) cuts its side about a third of the way up. */
export const DUCK_REST = 0.0965;
/**
 * The bike rack at the Research Studio: two Sheffield hoops in a row along x on the west edge of
 * its entrance apron (centred x 5.93, at each `hoops` z, on the apron's top `y`), between the
 * bench and the canopy's south post and clear of the way from the path to the door, with a bike
 * leaning on each. The studio chapter (bearing -0.7) sees it beside the entrance, clear of the
 * gate's attic. (An empty third hoop stood alone beside the attic's finial there and read as a
 * dark hook or a cane handle.) It is part of the studio's shell, so it answers the pointer, rings
 * and inspects with the studio.
 */
export const bikeRack = { x: 5.93, y: 0.06, hoops: [-5.95, -5.35], parked: [0, 1] };

/**
 * Thistles at the foot of the paddock's dyke, in two tight clumps of four plants by its south
 * (sea) corners: 0.23-0.47 out from the wall's outer face, so each rosette (r 0.17) clears the
 * stones, off the mown lawn and away from the gate in the north wall.
 */
export const thistles: XZ[] = [
  [-13.86, 23.06],
  [-13.58, 23.0],
  [-13.68, 23.24],
  [-13.48, 23.2],
  [-9.46, 23.06],
  [-9.18, 23.0],
  [-9.28, 23.24],
  [-9.08, 23.2],
];
export type HeatherDrift = {
  id: string;
  x: number;
  z: number;
  /** The small, low tufts (world x, z and radius) that make up the drift's mat. */
  lumps: { x: number; z: number; r: number }[];
};
/** How far a drift's lumps reach from its centre. */
export const heatherReach = (d: HeatherDrift) => Math.max(...d.lumps.map((l) => Math.hypot(l.x - d.x, l.z - d.z) + l.r));
/**
 * Heather on the moor: at most 12 drifts on the four hills (never on the beach), most of them
 * small cushions of six to eight tufts and about one in three a wider patch of twelve. Candidates are
 * seeded round each hill in turn; a drift stays off the mown town lawn, the terrace, the streets
 * and the buildings, clear of the trees' trunks, the paddock, the thistles, the sheep, the stone
 * ring and, by 3.5, the other drifts.
 */
export function heatherPlan(trees: TreeSpec[] = plantingPlan()): HeatherDrift[] {
  const drifts: HeatherDrift[] = [];
  for (let i = 0; i < 1500 && drifts.length < 12; i++) {
    const m = mounds[i % mounds.length],
      ma = hash(i * 7 + 3) * Math.PI * 2,
      md = Math.sqrt(hash(i * 7 + 4)) * m.r * 0.85;
    const x = m.x + Math.cos(ma) * md,
      z = m.z + Math.sin(ma) * md,
      spin = hash(i * 7 + 6) * Math.PI * 2;
    // (The tests that need only the drift's middle come first: most places fail one of them.)
    if (Math.hypot(x - pier.start[0], z - pier.start[1]) < 5.5 || Math.hypot(x - stoneRing.x, z - stoneRing.z) < stoneRing.r + 2.2) continue;
    if (drifts.some((o) => Math.hypot(o.x - x, o.z - z) < 3.5)) continue;
    if (!(terrainHeight(x, z) > 0.2) || distanceToStreets(x, z) < 2.5) continue;
    const wide = hash(i * 7 + 2) < 0.3,
      n = wide ? 12 : 6 + Math.floor(hash(i * 7 + 1) * 3),
      spread = wide ? 0.42 : 0.3;
    // A sunflower spiral of overlapping tufts, so the drift reads as one bumpy cushion.
    const lumps = Array.from({ length: n }, (_, k) => {
      const a = spin + k * 2.4 + 0.6 * hash(i * 7 + 5 + k),
        d = spread * Math.sqrt((k + 0.3 * hash(i * 11 + k)) / n),
        r = (k === 0 ? 0.2 : 0.14) + 0.07 * hash(i * 13 + k * 5);
      return { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, r };
    });
    const drift = { id: 'heather-' + drifts.length, x, z, lumps },
      reach = heatherReach(drift);
    if (!onIsland(x, z, 0.3 + reach)) continue;
    if (lumps.some((l) => lawnCore(l.x, l.z) > 0.02)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.35 * t.size + 0.5 + reach)) continue;
    if (cottages.some((c) => Math.hypot(c.x - x, c.z - z) < 3.4 + reach)) continue;
    if (nearSite(x, z, 1.5 + reach)) continue;
    if (insideRect(x, z, terraceClearing, reach) || insideRect(x, z, paddock, 1.0 + reach)) continue;
    if (insideRect(x, z, reservedPlot, 1.5 + reach)) continue;
    if (thistles.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 0.5 + reach)) continue;
    if (flock.some((s) => Math.hypot(s.x - x, s.z - z) < 0.8 + reach)) continue;
    drifts.push(drift);
  }
  return drifts;
}

export type SheepSpec = { id: string; x: number; z: number; heading: number; grazing: boolean };
/**
 * Blackface sheep on the two empty hilltops, three on the north-west hill and two on the
 * north-east one: at least 0.9 clear of the canopies, 1.6 of the coast, 7 of the streets and
 * about 10 of the cottages. `heading` is rotation.y, so the nose points along (sin h, cos h);
 * the ones on the steeper flanks stand along the slope. From the opening bearing none stands
 * just behind a tree's top, or it would seem to perch on the canopy (sheep-0 stands beside the
 * pine tree-46, not straight behind it).
 */
export const flock: SheepSpec[] = [
  { id: 'sheep-0', x: -19.3, z: -19.8, heading: 2.3, grazing: true },
  { id: 'sheep-1', x: -21.2, z: -20.95, heading: -1.0, grazing: false },
  { id: 'sheep-2', x: -17.3, z: -20.3, heading: -2.7, grazing: true },
  { id: 'sheep-3', x: 22.5, z: -19.75, heading: -1.9, grazing: true },
  { id: 'sheep-4', x: 21.3, z: -18.6, heading: 0.6, grazing: false },
];
/** A sheep's four hooves in world x, z (local x ±0.1, z ±0.18). */
export function sheepFeet(s: SheepSpec): XZ[] {
  const c = Math.cos(s.heading),
    n = Math.sin(s.heading);
  return [[-0.1, 0.18], [0.1, 0.18], [-0.1, -0.18], [0.1, -0.18]].map(([lx, lz]) => [s.x + lx * c + lz * n, s.z - lx * n + lz * c]);
}

export type StandingStone = { x: number; z: number; ry: number; w: number; h: number; recumbent: boolean };
/**
 * The ring's stones: seven on eight slots, one long gone. As in the recumbent circles of
 * Aberdeenshire, a long stone lies on its side between the two tallest; here it is on the seaward
 * (north-north-west) side, so the opening camera sees it framed by its flankers against the sand
 * rather than behind tree-71, and the empty slot is the one that tree hides. `ry` (rotation.y)
 * turns each stone's broad face to the centre and its length along the ring.
 */
export function standingStones(): StandingStone[] {
  const stones: StandingStone[] = [];
  for (let k = 0; k < 8; k++) {
    if (k === 2) continue;
    const a = (k * Math.PI) / 4 + 0.3,
      recumbent = k === 5,
      flanker = k === 4 || k === 6;
    stones.push({
      x: stoneRing.x + Math.cos(a) * stoneRing.r,
      z: stoneRing.z + Math.sin(a) * stoneRing.r,
      ry: Math.PI / 2 - a,
      recumbent,
      w: recumbent ? 1.0 : 0.38 + 0.12 * hash(k * 3 + 1),
      h: recumbent ? 0.3 : flanker ? 1.18 + 0.07 * hash(k * 3 + 2) : 0.75 + 0.3 * hash(k * 3 + 2),
    });
  }
  return stones;
}

/* ------------------------------------------------------------------ */
/* Street details: plaza granite, dropped kerbs, covers and wear      */
/* ------------------------------------------------------------------ */

/**
 * The plaza's granite, as the paving shader lays it by world position: flags in concentric rings
 * round the gate (`ring` wide, about `flag` long, every other ring offset by half a flag; the
 * outermost from the pool's outer coping to `setts` is narrower), and a band of darker setts
 * (`settRows` rows, about `sett` long) from `setts` out to the kerb ring at `rim`, the band the
 * avenues and the forecourt meet. The rings' joints fall on the pool copings' edges (2.4, and
 * `coping`, town-shared's POOL.outer + POOL.coping), so `ring` must divide both.
 */
export const PLAZA_PAVING = { rim: 5.1, setts: 4.72, coping: 4.2, ring: 0.6, flag: 0.9, sett: 0.24, settRows: 2 };
/**
 * UK dropped kerbs at the zebras. At each end of a crossing (on the ring's inner pavement, where
 * the walkers cross the avenue) the avenue's kerb drops to `top`, 0.02 over the road, along the
 * whole width of the ring's inner pavement; that pavement drops with it, its first `tactile` out
 * from the avenue's line laid in buff blister slabs, then ramps back up to the pavement by `ramp`.
 * The ring's own kerb keeps its height beside it.
 */
export const DROPPED_KERB = { top: 0.04, kerb: ROAD_WIDTH / 2 + 0.18, tactile: 1.51, ramp: 2.0 };
/** Each crossing's drop: its avenue, and the stretch of that avenue (from `from`) the drop spans: the ring's inner pavement. */
export const droppedCrossings = signalJunctions.map((j) => ({
  junction: j.id,
  from: j.from,
  u: j.u,
  along: [j.length - (ROAD_WIDTH / 2 + PAVEMENT_WIDTH), j.length - (ROAD_WIDTH / 2 + 0.09)] as XZ,
}));
/**
 * The walking surface's height above the terrain inside a dropped crossing (the road, the kerb's
 * small step up to `top`, the tactile slabs, the ramp), or undefined outside one. The ramp is a
 * smoothstep, flat where it meets the pavement and the slabs; the geometry follows it in three steps.
 */
export function droppedFloor(x: number, z: number): number | undefined {
  const { top, tactile, ramp } = DROPPED_KERB,
    edge = ROAD_WIDTH / 2,
    ease = (from: number, to: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
      return t * t * (3 - 2 * t);
    };
  for (const d of droppedCrossings) {
    const dx = x - d.from[0],
      dz = z - d.from[1],
      along = dx * d.u[0] + dz * d.u[1],
      c = Math.abs(dx * d.u[1] - dz * d.u[0]);
    if (along < d.along[0] || along > d.along[1] || c > ramp) continue;
    return levels.road + (top - levels.road) * ease(edge - 0.08, edge + 0.02, c) + (levels.pavement - top) * ease(tactile, ramp, c);
  }
  return undefined;
}
/** The pavement's top above the terrain: lower in a dropped crossing. Things standing on the pavement stand on this. */
export const pavementTop = (x: number, z: number) => droppedFloor(x, z) ?? levels.pavement;
/**
 * The roads' own coordinates: `along` the centre line (the ring from ringLine[0], clockwise, as
 * the tram runs; an avenue from its plaza end, `from`) and `across` it, positive to the right of
 * that direction (the ring's inner side; an avenue's inbound lane). The road ribbons carry the same
 * pair in their uv (an avenue's along plus 1000 × its place in ROADS), so the road shader's wear
 * lines up with these. The airport's road runs from the lane's start (AIRPORT_ROAD.lane) toward the
 * island, its uv along from 4000.
 */
export type RoadId = 'ring' | JunctionId | 'airport';
export const ROADS: RoadId[] = ['ring', 'south', 'west', 'east', 'airport'];
export type RoadSpot = { road: RoadId; along: number; across: number; x: number; z: number; heading: number };
export function roadSpot(road: RoadId, along: number, across: number): RoadSpot {
  let x: number, z: number, heading: number;
  if (road === 'ring') ({ x, z, heading } = samplePolyline(ringLine, along, true));
  else if (road === 'airport') ({ x, z, heading } = samplePolyline(airportRoad.slice(1), along));
  else {
    const a = avenues.find((v) => v.id === road)!,
      length = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]);
    heading = Math.atan2(a.to[0] - a.from[0], a.to[1] - a.from[1]);
    x = a.from[0] + ((a.to[0] - a.from[0]) * along) / length;
    z = a.from[1] + ((a.to[1] - a.from[1]) * along) / length;
  }
  // Right of travel: (-cos h, sin h) for a heading h measured as atan2(dx, dz).
  return { road, along, across, x: x - Math.cos(heading) * across, z: z + Math.sin(heading) * across, heading };
}
/**
 * Manhole covers: round, flush, dark iron with a raised rim and a grid of lugs, drawn by the road
 * shader at these points (city-materials' COVERS). On the ring they lie in the lanes outside the
 * tram's rails (±0.42), 0.65 out, never between them, about every 12-20 units and on either side
 * at random; each avenue has one in a lane, off its centre dashes. None in a junction, on a stop
 * line or a zebra, nor beside a signal.
 */
export const MANHOLE = { radius: 0.14 };
export const manholes: RoadSpot[] = (
  [
    ['ring', 6.1, 0.65],
    ['ring', 20.4, -0.65],
    ['ring', 39.0, 0.65],
    ['ring', 52.4, -0.65],
    ['ring', 69.4, -0.65],
    ['ring', 82.7, 0.65],
    ['ring', 102.2, -0.65],
    ['south', 5.6, 0.42],
    ['west', 3.0, -0.42],
    ['east', 6.9, 0.42],
  ] as const
).map(([road, along, across]) => roadSpot(road, along, across));
/**
 * Drain gullies: small iron gratings (`length` along the kerb, `width` out from it) in the gutter,
 * their outer edge 0.01 off the kerb's face, every 8-10 units along both kerbs of the ring and one
 * a side on each avenue. Each one steps on until it is clear of the lamps' and signals' bases (0.8
 * centre to centre), the stop lines and zebras (0.3) and, on the ring's inner kerb, the avenue
 * mouths, where that kerb stops.
 */
export const GULLY = { length: 0.26, width: 0.13, across: ROAD_WIDTH / 2 - 0.01 - 0.065 };
/** A zebra's block on its avenue: 0.9 along it, 1.32 across, centred on the ring's inner pavement. */
export const zebras = signalJunctions.map((j) => {
  const along = j.length - (ROAD_WIDTH / 2 + PAVEMENT_WIDTH / 2);
  return { junction: j.id, x: j.from[0] + j.u[0] * along, z: j.from[1] + j.u[1] * along, u: j.u, half: [0.45, 0.66] as XZ };
});
/** Signed distance from a point to a rectangle centred at (x, z), half-sizes `half` along u and across it. */
export function toRect(px: number, pz: number, r: { x: number; z: number; u: XZ; half: XZ }) {
  const a = Math.abs((px - r.x) * r.u[0] + (pz - r.z) * r.u[1]) - r.half[0],
    c = Math.abs((px - r.x) * r.u[1] - (pz - r.z) * r.u[0]) - r.half[1];
  return Math.hypot(Math.max(a, 0), Math.max(c, 0)) + Math.min(Math.max(a, c), 0);
}
/** A stop line as a rectangle (its `along` is the traffic's way, the line's thin side). */
export const stopLineRect = (l: (typeof stopLines)[number]) => ({ x: l.x, z: l.z, u: l.along, half: [STOP_LINE.width / 2, l.length / 2] as XZ });
/** A gully as a rectangle. */
export const gullyRect = (g: RoadSpot) => ({ x: g.x, z: g.z, u: [Math.sin(g.heading), Math.cos(g.heading)] as XZ, half: [GULLY.length / 2, GULLY.width / 2] as XZ });
export function gullyClear(g: RoadSpot, lamps = lampPlan()) {
  const r = gullyRect(g),
    corners = [-1, 1].flatMap((a) => [-1, 1].map((c): XZ => [r.x + r.u[0] * a * r.half[0] + r.u[1] * c * r.half[1], r.z + r.u[1] * a * r.half[0] - r.u[0] * c * r.half[1]]));
  if (lamps.some((l) => Math.hypot(l.x - g.x, l.z - g.z) < 0.8)) return false;
  if (signalPosts.some((p) => Math.hypot(p.x - g.x, p.z - g.z) < 0.8)) return false;
  for (const [x, z] of corners) {
    if (stopLines.some((l) => toRect(x, z, stopLineRect(l)) < 0.3)) return false;
    if (zebras.some((zb) => toRect(x, z, zb) < 0.3)) return false;
  }
  // The ring's inner kerb opens at each avenue mouth (to 1.03 either side of the avenue's line).
  if (g.road === 'ring' && g.across > 0 && signalJunctions.some((j) => Math.abs(((g.along - j.ring + RING_LENGTH / 2) % RING_LENGTH + RING_LENGTH) % RING_LENGTH - RING_LENGTH / 2) < 2.2)) return false;
  return true;
}
export const gullies: RoadSpot[] = (() => {
  const out: RoadSpot[] = [],
    lamps = lampPlan();
  for (const side of [1, -1]) {
    const first = side > 0 ? 1.4 : 5.3;
    for (let s = first, k = 0; s < first + RING_LENGTH - 7.6; k++) {
      let g = roadSpot('ring', s, side * GULLY.across);
      while (!gullyClear(g, lamps)) g = roadSpot('ring', (s += 0.2), side * GULLY.across);
      if (s >= first + RING_LENGTH - 7.6) break;
      out.push(roadSpot('ring', s % RING_LENGTH, side * GULLY.across));
      s += 8.3 + 1.4 * hash(k * 5 + (side > 0 ? 1 : 2));
    }
  }
  for (const road of ['south', 'west', 'east'] as const)
    for (const [along, side] of [[3.7, 1], [4.4, -1]] as const) out.push(roadSpot(road, along, side * GULLY.across));
  return out;
})();
/**
 * Road wear, drawn by the road shader and kept very faint: two or three repair patches of fresher
 * asphalt (on straight runs, as world rectangles x0, z0, x1, z1), plus the darker wheel tracks and
 * the waiting stains behind the stop lines, which follow the cyclist's lane, the rails and
 * stopLines by themselves. A patch keeps clear of the covers, gullies, stop lines and zebras.
 */
export const roadPatches = (
  [
    ['ring', [10.6, 11.9], [-0.75, -0.2]],
    ['ring', [94.6, 96.4], [-0.55, 0.62]],
    ['west', [6.2, 7.3], [0.12, 0.78]],
  ] as const
).map(([road, [s0, s1], [c0, c1]]) => {
  const corners = [roadSpot(road, s0, c0), roadSpot(road, s1, c1)];
  return {
    road,
    along: [s0, s1] as XZ,
    across: [c0, c1] as XZ,
    box: [Math.min(corners[0].x, corners[1].x), Math.min(corners[0].z, corners[1].z), Math.max(corners[0].x, corners[1].x), Math.max(corners[0].z, corners[1].z)],
  };
});
/**
 * The lighthouse on its rock, local to plan.lighthouseRock (y up). Bearings a point along
 * (sin a, cos a): the door faces the overview, the yard's gate and landing stair face the beach.
 * Heights: the yard floor, the parapet's top (under its cope), the door's head, the red bands,
 * the gallery's underside and floor, the glazing and the dome's rise. Each window is a bearing,
 * a height and whether it is the beacon window (lit all night). Radii: the platform's top and
 * foot, the parapet's inner and outer faces.
 */
export const LIGHTHOUSE = {
  door: 0.8,
  landward: Math.PI,
  floor: 0.7,
  platform: [1.6, 1.72] as XZ,
  wall: [1.4, 1.6] as XZ,
  wallTop: 1.0,
  gate: 0.6,
  lintel: 1.6,
  bands: [[1.86, 2.22], [2.84, 3.24]] as XZ[],
  windows: [[0.8, 2.52, true], [2.1, 1.42, false], [-0.5, 2.52, false], [3.4, 1.42, false]] as [number, number, boolean][],
  gallery: 3.8,
  deck: 4.0,
  glazing: [4.26, 5.0] as XZ,
  domeRise: 0.36,
};
/**
 * The pier's timber deck and its stone quay head, pier-local (x across, + towards the hut; z out
 * to sea; y up). The deck's planks stand `deck` high on piles (the pile rows `piles` along z, at
 * x ±`pileX`), 0.45 higher than the first deck so the piles and their cross-bracing show above
 * the water. The quay head the deck lands on spans x `quay.x` and z `quay.z` to 0, with `quay.steps`
 * steps of `quay.tread` down its landward face to the grass, `quay.width` wide. The ladder hangs
 * on the pier head's end, its stiles at x `ladder.x` ± `ladder.half`.
 */
export const PIER_DECK = {
  deck: 0.65,
  piles: [0.9, 2.2, 3.5, 4.8, 6.1],
  pileX: 0.72,
  quay: { x: [-0.95, 0.9] as XZ, z: -1.0, steps: 3, tread: 0.26, width: 0.9 },
  ladder: { x: -0.25, half: 0.21 },
};
