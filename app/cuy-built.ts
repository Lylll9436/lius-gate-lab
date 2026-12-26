import * as T from 'three';
import { WASH_PEAK } from './city-materials';
import { hash, noise2, palette, sstep, type TownContext } from './town-shared';
import { CUY_LOOK as L, groundAt } from './cuy-land';
import { CUY_WALLS, DOOR_LIGHT, bench, lantern } from './cuy-house';
import { Stock, blade, blend, block, cloth, cuts, frustum, plate, shade, stone, tone, tube, turned, under, underside, type P2, type Pen, type RGB, type Steps, type V3 } from './cuy-mason';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';

/*
 * What visitors walk on, through and past on the zoo island: the jetty and its reed boats, the gate and
 * the low walls either side of it, the loop's two bridges and its boardwalk, the cuys' own bridge, the
 * walls and rails one leans on, two benches, the aviary, the keeper's barrow and five low lamps.
 */
const W = CUY_WALLS;
const { PI, abs, atan2, cos, hypot, max, min, sin } = Math;

/* ------------------------------------------------------------------ */
/* Lines                                                                */
/* ------------------------------------------------------------------ */
/** The place a share t of the way along a line, and the way it runs there (rotation.y of a thing whose front goes on along it). */
export function onLine(line: XZ[], t: number) {
  let r = t * C.lengthOf(line);
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]],
      d = hypot(b[0] - a[0], b[1] - a[1]);
    if (r <= d || k + 2 === line.length) return { x: a[0] + ((b[0] - a[0]) * r) / d, z: a[1] + ((b[1] - a[1]) * r) / d, ry: atan2(b[0] - a[0], b[1] - a[1]) };
    r -= d;
  }
  throw new Error('A line of no length.');
}
/** The cuys' bridge along its line (cuy-plan's), its two corners just rounded. */
export const cuyLine: XZ[] = (() => {
  const L = C.cuyBridge,
    r = 0.26,
    out: XZ[] = [L[0]];
  for (let i = 1; i + 1 < L.length; i++) {
    const [a, b, c] = [L[i - 1], L[i], L[i + 1]],
      toward = (q: XZ): XZ => {
        const l = hypot(q[0] - b[0], q[1] - b[1]);
        return [b[0] + ((q[0] - b[0]) * r) / l, b[1] + ((q[1] - b[1]) * r) / l];
      },
      [p, q] = [toward(a), toward(c)];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      out.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * b[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * b[1] + t * t * q[1]]);
    }
  }
  out.push(L[L.length - 1]);
  return out;
})();
/** The height of the cuys' deck a share t of the way along it (0 their day meadow, 1 their square): level over the water, up to the square at its end. */
export const cuyDeck = (t: number) => C.CUY_BRIDGE.y + (C.SIERRA.lower + 0.03 - C.CUY_BRIDGE.y) * C.ease((t - 0.62) / 0.36);

/* ------------------------------------------------------------------ */
/* Lamps                                                                */
/* ------------------------------------------------------------------ */
/** Where the wash's up scallop has faded out (city-materials' WASH_SHAPE, as town-tropic's POOL_EDGE). */
const POOL_EDGE = 0.85;
/** The lamps' pools: the tropic island's (TROPIC_LAMPS.pool), a little wider on open ground; the cuys' own pair of lanterns light a smaller one. They lie `lift` over the ground: over all that is laid on it, the kerbs and the sand's ripples too. */
export const ZOO_POOL = { r: 1.15, small: 0.72, strength: 0.42, lift: 0.045 };
/** Every pool: where it lies and how far it reaches (cuy-plan's LAMPS, the house's front door, and the foot of the cuys' ramp, where cuy-town stands its two lanterns). */
const lights = (): [number, number, number][] => [...C.LAMPS.map(([x, z]): [number, number, number] => [x, z, ZOO_POOL.r]), [DOOR_LIGHT.x, DOOR_LIGHT.z, ZOO_POOL.r], [...C.polar(C.TOWN.ramp.phi, C.SIERRA.r1 - 0.92), ZOO_POOL.small]];
/** The nearest light's on a place of the ground, as batch()'s aWash has it. */
const lampLight = (all = lights()) => (x: number, _y: number, z: number) => {
  let d = 1;
  for (const [lx, lz, r] of all) d = min(d, hypot(x - lx, z - lz) / r);
  return [ZOO_POOL.strength, 0, WASH_PEAK + (POOL_EDGE - WASH_PEAK) * d, -1];
};
/** One ground in a lamp's pool: what lies inside its line (where that is under 0; without one, all the rest), and its colour. */
type Ground = { inside?: C.Field; tone: (x: number, z: number) => RGB };
/** What is paved: the plaza, the house's forecourt, the arrival. */
const paving: C.Field = (x, z) => min(C.plaza(x, z), C.forecourt(x, z), C.arrival(x, z));
/** The grounds round a lamp in the order they are laid, each in cuy-land's own colour and cut along the plan's own line: the same ground with the light on it, not a disc over it. */
function grounds(lx: number, lz: number): Ground[] {
  const one = (hex: string) => () => tone(hex),
    // (Its broad patches between two tones; grass as the ground's own shader greys it.)
    two = ([a, b]: string[], grass = false) => (x: number, z: number): RGB => {
      const c = blend(tone(a), tone(b), sstep(noise2(x * 0.16 + 5, z * 0.16 + 3) * 0.6 + noise2(x * 0.43 + 11, z * 0.43 + 7) * 0.4, 0.3, 0.7));
      return grass ? [c[0] * 0.89, c[1] * 0.909, c[2] * 0.861] : c;
    },
    ring = (r: number, half: number): C.Field => (x, z) => abs(C.toPolar(x, z).r - r) - half;
  if (C.inSierra(lx, lz)) {
    // The crest walk's flags between their kerbs; or a terrace: the square, the two streets' earth, the turf.
    if (C.toPolar(lx, lz).r > C.SIERRA.r2) return [{ inside: ring(8.36, 0.41), tone: one(L.sett) }, { tone: one(L.settDark) }];
    return [{ inside: C.cuySquare, tone: one('#d8cfbb') }, ...[ring(5.19, 0.27), ring(6.64, 0.21)].map((inside) => ({ inside, tone: one('#dcc6a0') })), { tone: two(L.puna, true) }];
  }
  const [desert, forest, lawn] = [two(L.desert), two(L.forest, true), two(L.lawn, true)];
  return [
    // (Paving and shell walk each within its kerb.)
    { inside: (x, z) => paving(x, z) + 0.115, tone: one(L.plaza) },
    { inside: paving, tone: one(L.kerb) },
    { inside: C.selvaWalk, tone: one('#5f4c33') },
    { inside: (x, z) => C.costaWalk(x, z) + 0.115, tone: one(L.shell) },
    { inside: C.costaWalk, tone: one('#c9b592') },
    { inside: (x, z) => hypot(x - C.MEADOW.x, z - C.MEADOW.z) - C.MEADOW.r, tone: two(['#8fb04c', '#9dbb58'], true) },
    {
      tone: (x, z) => {
        const r = C.region(x, z);
        return (C.coast(x, z).inland < 0 || r === 'costa' ? desert : r === 'selva' ? forest : lawn)(x, z);
      },
    },
  ];
}
/** A corner of the ground in a pool: its place, its height, and where it lies to each line the pool is cut along. */
type Spot = { x: number; y: number; z: number; at: number[] };
/** A face cut along one of those lines: what is inside it, and the rest. */
function cutAlong(face: Spot[], line: number, spot: (x: number, z: number) => Spot): [Spot[], Spot[]] {
  const [inside, rest]: [Spot[], Spot[]] = [[], []];
  face.forEach((a, i) => {
    const b = face[(i + 1) % face.length],
      [p, q] = [a.at[line], b.at[line]];
    (p < 0 ? inside : rest).push(a);
    if (p < 0 !== q < 0) {
      const c = spot(a.x + ((b.x - a.x) * p) / (p - q), a.z + ((b.z - a.z) * p) / (p - q));
      inside.push(c);
      rest.push(c);
    }
  });
  return [inside, rest];
}
/** How far out from a lamp (`from` to `to`, on the bearing a) the ground goes on without a step: to the foot of a wall behind it, or the edge of one before it. */
function levelTo(lx: number, lz: number, a: number, from: number, to: number) {
  const h = (r: number) => groundAt(lx + r * sin(a), lz + r * cos(a));
  let [lo, hi, y0, y1] = [from, to, h(from), h(to)];
  if (abs(y1 - y0) < 0.12) return to;
  for (let i = 0; i < 5; i++) {
    const m = (lo + hi) / 2,
      y = h(m);
    if (abs(y - y0) > abs(y1 - y)) [hi, y1] = [m, y];
    else [lo, y0] = [m, y];
  }
  // (Still a step over so short a way: a wall, and no bank.)
  return abs(y1 - y0) > 0.08 ? lo : to;
}

export function createCuyBuilt(ctx: TownContext) {
  const { material } = ctx;

  /** One board across a frame, its walk on y 0: `half` its half length, `wide` along the way, its grain its own. */
  function board(p: Pen, half: number, thick: number, wide: number, c: RGB, cut: number) {
    const q = p.grain(0, cut * 7.3),
      [e, w] = [0.013, wide / 2],
      side = shade(c, 0.72);
    q.face([[-half, 0, w - e], [half, 0, w - e], [half, 0, -w + e], [-half, 0, -w + e]], [0, 1, 0], c);
    for (const s of [-1, 1]) {
      q.face([[-half, 0, s * (w - e)], [half, 0, s * (w - e)], [half, -e * 1.4, s * w], [-half, -e * 1.4, s * w]], [[0, 1, 0], [0, 1, 0], [0, 0.3, s], [0, 0.3, s]], [c, c, side, side]);
      q.face([[s * half, 0, -w + e], [s * half, 0, w - e], [s * half, -thick, w - e], [s * half, -thick, -w + e]], [s, 0, 0], [shade(c, 1.04), shade(c, 1.04), side, side]);
    }
  }
  /** Boards laid across a line (or a stretch of it, `span`), `pitch` apart, `half` wide either side (or as the place says), their walk at `y` (by the share of the way and the place), where `keep` lets them; over open water in so many lengths (`lids`) their underside, and close under the walk a dark bed: what shows between two of them in place of thin lines of bright water, or of the bank they come down to. */
  function boards(p: Pen, line: XZ[], half: number | ((x: number, z: number) => number), y: (t: number, x: number, z: number) => number, o: { pitch: number; thick?: number; tones: string[]; seed: number; span?: P2; lids?: number[]; lip?: number; keep?: (x: number, z: number) => boolean }) {
    const L = C.lengthOf(line),
      [from, to] = o.span ?? [0, 1],
      n = max(2, Math.round(((to - from) * L) / o.pitch)),
      wide = ((to - from) * L) / n - 0.012;
    for (let i = 0; i < n; i++) {
      const t = from + ((to - from) * (i + 0.5)) / n,
        { x, z } = onLine(line, t);
      if (o.keep && !o.keep(x, z)) continue;
      // The way over a board's own reach, so boards fan round a bend instead of turning by one short segment.
      const [a, b] = [onLine(line, max(0, t - 0.22 / L)), onLine(line, min(1, t + 0.22 / L))],
        run = hypot(b.x - a.x, b.z - a.z),
        climb = typeof half === 'number' ? atan2(y(min(1, t + 0.22 / L), b.x, b.z) - y(max(0, t - 0.22 / L), a.x, a.z), run) : 0,
        h = (typeof half === 'number' ? half : half(x, z)) * (0.985 + 0.03 * hash(o.seed + i * 5.9)),
        c = tone(o.tones[Math.floor(hash(o.seed * 3.1 + i * 7.7) * o.tones.length)], 0.95 + 0.1 * hash(o.seed + i * 3.3));
      board(p.at(x, y(t, x, z), z, atan2(b.x - a.x, b.z - a.z), -climb), h, o.thick ?? 0.08, wide, c, o.seed + i);
    }
    const edge = (o.lids ?? []).map((t) => {
      const { x, z } = onLine(line, t),
        [a, b] = [onLine(line, max(0, t - 0.1 / L)), onLine(line, min(1, t + 0.1 / L))],
        ry = atan2(b.x - a.x, b.z - a.z),
        h = typeof half === 'number' ? half : half(x, z),
        at = (w: number, down: number): V3 => [x + w * cos(ry), y(t, x, z) - down, z - w * sin(ry)],
        // (Both a little wider than the boards, `lip`, and the underside a little up between them, so that neither the slanting eye nor the sun finds a way between their ends.)
        low = (o.thick ?? 0.08) - 0.02,
        wide = h + (o.lip ?? 0.01);
      return { low: [at(wide, low), at(-wide, low)], bed: [at(wide, 0.022), at(-wide, 0.022)] };
    });
    for (let i = 0; i + 1 < edge.length; i++) {
      const [a, b] = [edge[i], edge[i + 1]];
      under(p, [a.low[0], a.low[1], b.low[1], b.low[0]], tone(o.tones[0], 0.5));
      p.face([a.bed[0], a.bed[1], b.bed[1], b.bed[0]], [0, 1, 0], tone(o.tones[0], 0.42));
    }
  }
  /** A square post, its foot on y 0, its head a low pyramid. */
  function post(p: Pen, w: number, h: number, c: RGB, foot = 0.8) {
    frustum(p, 0, w, w, h - 0.02, w, w, c, { foot });
    frustum(p, h - 0.02, w, w, h + 0.012, w * 0.4, w * 0.4, shade(c, 1.12), { top: true });
  }
  /**
   * A low wall along a line, one course of stones about `pitch` long, from `low` to `high` over the
   * ground (or over `level`), `half` thick either side, seen from both sides and above. Two neighbours
   * meet in one joint, narrower and lower than either, so a bend opens no gap between them. `under`:
   * the height of its underside, for the shadow's sake.
   */
  function lowWall(p: Pen, line: XZ[], o: { pitch: number; low: number; high: number; half: number; seed: number; keep?: (x: number, z: number) => boolean; level?: number; stones?: string[]; under?: number }) {
    const L = C.lengthOf(line),
      at = cuts(L, o.pitch, o.seed),
      n = at.length - 1,
      j = (i: number, k: number) => hash(o.seed * 9.1 + i * 3.7 + k),
      high = (i: number) => o.high * (0.94 + 0.12 * j(i, 1)),
      half = (i: number) => o.half * (0.93 + 0.14 * j(i, 2)),
      // A section of the wall: where along it, how thick and how high; its six points from the one side's foot over the top to the other's, and the ways out and along there.
      section = (d: number, w: number, h: number, round: number) => {
        const [q, a, b] = [onLine(line, d / L), onLine(line, max(0, d - 0.06) / L), onLine(line, min(L, d + 0.06) / L)],
          l = hypot(b.x - a.x, b.z - a.z),
          [tx, tz] = [(b.x - a.x) / l, (b.z - a.z) / l],
          y = o.level ?? groundAt(q.x, q.z),
          P = (s: number, v: number): V3 => [q.x + tz * s, y + v, q.z - tx * s],
          r = 0.012 + 0.043 * round;
        return { p: [P(w, o.low), P(w - 0.012, h - 0.03 * round), P(w - r, h), P(-w + r, h), P(-w + 0.012, h - 0.03 * round), P(-w, o.low)], n: (out: number, up: number, on: number): V3 => { const k = hypot(out, up, on); return [(tz * out + tx * on) / k, up / k, (-tx * out + tz * on) / k]; } };
      },
      // Each strip along a stone: its two points, their normals (out, up) and how light they are.
      strips: [number, number, P2, P2, number, number][] = [[0, 1, [1, 0], [1, 0.2], 0.66, 0.98], [1, 2, [1, 0.35], [0.3, 1], 1, 1.1], [2, 3, [0.15, 1], [-0.15, 1], 1.08, 1.08], [3, 4, [-0.3, 1], [-1, 0.35], 1.1, 1], [4, 5, [-1, 0.2], [-1, 0], 0.98, 0.66]];
    for (let i = 0; i < n; i++) {
      const mid = onLine(line, (at[i] + at[i + 1]) / 2 / L);
      if (o.keep && !o.keep(mid.x, mid.z)) continue;
      const joint = (k: number) => section(at[k], min(half(max(0, k - 1)), half(min(n - 1, k))) - 0.028, min(high(max(0, k - 1)), high(min(n - 1, k))) - 0.028, 0),
        rows = [joint(i), section(at[i] + 0.03, half(i), high(i), 1), section(at[i + 1] - 0.03, half(i), high(i), 1), joint(i + 1)],
        c = tone((o.stones ?? W.stone)[Math.floor(j(i, 3) * (o.stones ?? W.stone).length)], 1.02 + 0.1 * j(i, 4));
      for (let k = 0; k < 3; k++) {
        const [a, b] = [rows[k], rows[k + 1]],
          [da, db, na, nb] = [k ? 1 : 0.66, k < 2 ? 1 : 0.66, k ? 0 : -0.9, k < 2 ? 0 : 0.9];
        for (const [q, r, u, v, ku, kv] of strips) {
          const face: [V3, V3, RGB][] = [[a.p[q], a.n(u[0], u[1], na), shade(c, ku * da)], [b.p[q], b.n(u[0], u[1], nb), shade(c, ku * db)], [b.p[r], b.n(v[0], v[1], nb), shade(c, kv * db)], [a.p[r], a.n(v[0], v[1], na), shade(c, kv * da)]];
          // (A joint is not rounded: the strip along its edge runs out to a point there.)
          if (k !== 1 && (q === 1 || q === 3)) face.splice(k ? 2 : 3, 1);
          p.face(face.map(([at]) => at), face.map(([, n]) => n), face.map(([, , tint]) => tint));
        }
      }
      for (const [end, row, way] of [[0, 0, -1], [n - 1, 3, 1]]) if (i === end) for (let k = 1; k < 5; k++) p.face([rows[row].p[0], rows[row].p[k], rows[row].p[k + 1]], rows[row].n(0, 0, way), shade(c, 0.94));
      if (o.under !== undefined) under(p, [rows[0].p[0], rows[0].p[5], rows[3].p[5], rows[3].p[0]].map(([x, y, z]): V3 => [x, y - o.low + o.under!, z]), shade(c, 0.5));
    }
  }

  /* ---- the arrival ---- */
  /**
   * The gate: two battered piers of fitted stone, a double-jambed way between them narrower at its head,
   * one great lintel with a quiet woven band of steps let into it, a parapet that climbs in three
   * steps, and a banner in woven bands either side.
   */
  function* gate(p0: Pen): Steps {
    const [x, z] = C.onAxis(C.ARRIVAL.gate),
      f = p0.at(x, groundAt(x, z) - 0.02, z, C.AXIS),
      H = 1.86,
      rows = 5,
      inner = (y: number) => 0.78 - 0.13 * (y / H),
      outer = (y: number) => 1.52 - 0.12 * (y / H),
      deep = (y: number) => 0.37 - 0.07 * (y / H),
      normal = (a: V3, b: V3, c: V3): V3 => {
        const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]],
          n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
          l = hypot(...n);
        return [n[0] / l, n[1] / l, n[2] / l];
      };
    for (const s of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        const [y0, y1] = [r ? (r / rows) * H : -0.16, ((r + 1) / rows) * H],
          c = (k: number) => tone(W.stone[Math.floor(hash(r * 7 + k * 3 + s * 11 + 40) * 3)], 0.99 + 0.1 * hash(r * 3.3 + k * 5.1 + s)),
          foot = r ? 0.6 : 0.8,
          // A stone between shares u of the pier's breadth, on its face toward side q (1 the island's sea side, -1 the plaza's).
          face = (q: number, u0: number, u1: number, k: number) => {
            const X = (u: number, y: number) => s * (inner(y) + (outer(y) - inner(y)) * u),
              P = (u: number, y: number): V3 => [X(u, y), y, q * deep(y)],
              flip = s * q < 0,
              [a, b] = flip ? [u1, u0] : [u0, u1],
              quad: [V3, V3, V3, V3] = [P(a, y0), P(b, y0), P(b, y1), P(a, y1)],
              end = (u: number) => (u === 0 || u === 1 ? 1 : 0.6);
            stone(f, quad, normal(quad[0], quad[1], quad[3]), 0.036, 0.042, c(k), [foot, end(b), 0.68, end(a)]);
          };
        const cut = r === rows - 1 ? [0, 1] : [0, r % 2 ? 0.62 : 0.38, 1];
        for (let i = 0; i + 1 < cut.length; i++) {
          face(1, cut[i], cut[i + 1], i);
          face(-1, 1 - cut[i + 1], 1 - cut[i], i + 5);
        }
        // Its two ends, one stone each.
        for (const q of [0, 1]) {
          const e = q ? outer : inner,
            way = s * (q ? 1 : -1),
            quad: [V3, V3, V3, V3] = [[s * e(y0), y0, way * deep(y0)], [s * e(y0), y0, -way * deep(y0)], [s * e(y1), y1, -way * deep(y1)], [s * e(y1), y1, way * deep(y1)]];
          stone(f, quad, normal(quad[0], quad[1], quad[3]), 0.036, 0.042, c(q + 9), [foot, 1, 0.68, 1]);
        }
      }
      underside(f, s > 0 ? inner(0) : -outer(0), s > 0 ? outer(0) : -inner(0), 0.08, -deep(0), deep(0), tone(W.stone[0], 0.5));
      // The inner jamb, set in from the piers' faces: the highlands' double doorway.
      const jamb: P2[] = [[inner(0) - 0.12, -0.16], [inner(0) + 0.02, -0.16], [inner(H) + 0.02, H], [inner(H) - 0.12, H]];
      plate(f.at(0, 0, 0), s > 0 ? jamb : jamb.map(([a, b]): P2 => [-a, b]).reverse(), -0.25, 0.25, tone(W.stoneLight), { bevel: 0.025, back: true, open: [0, s > 0 ? 1 : 1, 2] });
      yield;
    }
    const pale = tone(W.stoneLight);
    block(f, -1.53, 1.53, H, H + 0.34, -0.36, 0.36, pale, { bevel: 0.05, hide: '' });
    // The band: small stepped diamonds in a row, as the plaza's one is, in clay red and teal on cream between two thin lines, flush in the stone.
    for (const s of [0, PI]) {
      const b = f.at(0, H + 0.17, 0, s),
        cell = 0.031,
        [red, teal, cream] = [W.clay, W.teal, W.cream].map((hex) => blend(tone(hex), pale, 0.16)),
        flat = (w: number, y0: number, y1: number, x: number, z: number, c: RGB) => b.face([[x - w, y0, z], [x + w, y0, z], [x + w, y1, z], [x - w, y1, z]], [0, 0, 1], c);
      flat(1.13, -0.125, 0.125, 0, 0.362, blend(red, pale, 0.2));
      flat(1.13, -0.089, 0.089, 0, 0.364, cream);
      for (let i = -3; i <= 3; i++) for (const [half, wide] of [[2.5, 1], [1.5, 3], [0.5, 5]]) flat((wide / 2) * cell, -half * cell, half * cell, i * 0.31, 0.3655 + wide * 0.0002, i % 2 ? teal : red);
    }
    [2.2, 1.36, 0.56].forEach((w, k) => block(f, -w / 2, w / 2, H + 0.34 + 0.24 * k, H + 0.58 + 0.24 * k, -0.28 + 0.02 * k, 0.28 - 0.02 * k, tone(W.stone[k % 2], 1.06), { bevel: 0.045 }));
    yield;
    // (Far enough out that neither's shadow reaches the lintel's top.)
    for (const s of [-1, 1]) banner(f.at(s * 2.13, 0, 0.12), s);
  }
  /** A tall banner on a timber pole: broad woven bands, a stepped figure on the widest, a fringe; a soft thickness of cloth in a slow fold. */
  function banner(p: Pen, seed: number) {
    const pole = tone(W.timberDark),
      half = 0.24,
      top = 2.68;
    tube(p, [[0, -0.3, 0], [0, 2.9, 0]], [0.064, 0.05], 7, pole);
    turned(p.at(0, 2.88, 0), [[0.05, 0], [0.085, 0.04], [0.085, 0.09], [0.04, 0.14], [0, 0.15]], 8, tone(W.mustard));
    tube(p, [[-half - 0.04, top + 0.03, 0.085], [half + 0.04, top + 0.03, 0.085]], 0.038, 6, tone(W.timber), { caps: true });
    const bands: [string, number][] = [[W.crimson, 0.32], [W.cream, 0.13], [W.teal, 0.26], [W.cream, 0.13], [W.mustard, 0.24], [W.crimson, 0.24]],
      fold = (y: number, u: number) => 0.095 + 0.03 * sin(y * 3.1 + seed) * (0.4 + u) + 0.018 * cos(u * 4 + seed);
    p.face([[-half, top, fold(top, -1) - 0.035], [half, top, fold(top, 1) - 0.035], [half, top, fold(top, 1) + 0.035], [-half, top, fold(top, -1) + 0.035]], [0, 1, 0], tone(W.crimson));
    let y = top;
    for (const [hex, h] of bands) {
      const [y0, y1, c] = [y - h, y, tone(hex)];
      for (const s of [1, -1])
        cloth(p, 2, 1, (u, v) => {
          const q = u * 2 - 1,
            yy = y0 + (y1 - y0) * v;
          return [s * q * half, yy, fold(yy, s * q) + s * 0.035];
        }, () => shade(c, s > 0 ? 1 : 0.94));
      for (const s of [-1, 1]) p.face([[s * half, y0, fold(y0, s) + 0.035], [s * half, y1, fold(y1, s) + 0.035], [s * half, y1, fold(y1, s) - 0.035], [s * half, y0, fold(y0, s) - 0.035]], [s, 0, 0], shade(c, 0.86));
      y = y0;
    }
    // A stepped figure in cream over the first broad band, on both sides.
    for (const s of [1, -1]) for (const [w, k] of [[0.3, 0], [0.18, 1], [0.06, 2]]) {
      const [y0, y1] = [top - 0.3 + k * 0.06, top - 0.24 + k * 0.06];
      p.face([[-w / 2, y0, fold(y0, 0) + s * 0.041], [w / 2, y0, fold(y0, 0) + s * 0.041], [w / 2, y1, fold(y1, 0) + s * 0.041], [-w / 2, y1, fold(y1, 0) + s * 0.041]], [0, 0, s], tone(W.cream));
    }
    for (let k = 0; k < 5; k++) {
      const x = ((k + 0.5) / 5 - 0.5) * 2 * half;
      frustum(p.at(x, y - 0.1, fold(y, x / half)), 0, 0.066, 0.066, 0.1, 0.08, 0.07, tone(W.cream, 0.92));
    }
  }
  /** Low dry-stone walls from the gate along the turf's edge, either side: the zoo's front. */
  function wings(p: Pen) {
    for (const s of [-1, 1]) {
      const line = Array.from({ length: 9 }, (_, k): XZ => {
        const q = k * 1.5;
        return C.onAxis(C.ARRIVAL.gate - 0.007 * q * q + (s < 0 ? 0.004 : -0.004) * q * q, s * (1.6 + q * 0.17));
      });
      lowWall(p, line, { pitch: 0.46, low: -0.16, high: 0.25, half: 0.165, seed: 40 + s, under: 0.06 });
      lowWall(p, line, { pitch: 0.38, low: 0.24, high: 0.45, half: 0.145, seed: 47 + s });
    }
  }
  function jetty(timber: Pen, masonry: Pen) {
    const A = C.ARRIVAL,
      [a, b] = [C.onAxis(A.deck0), C.onAxis(A.deck1)],
      walk = (t: number) => 0.24 + 0.06 * min(1, t * 3);
    boards(timber, [a, b], A.half, walk, { pitch: 0.235, thick: 0.1, tones: [W.timber, '#a87d55', '#b98e64'], seed: 3, lids: [0, 0.33, 1] });
    const long = A.deck1 - A.deck0,
      [mx, mz] = C.onAxis((A.deck0 + A.deck1) / 2),
      at = [mx, 0, mz, C.AXIS] as const,
      f = timber.at(...at),
      m = masonry.at(...at),
      dark = tone(W.timberDark);
    for (const s of [-1, 1]) {
      block(f.grain(2), s * (A.half - 0.1) - 0.06, s * (A.half - 0.1) + 0.06, 0.06, 0.2, -long / 2 + 0.3, long / 2 - 0.02, dark, { bevel: 0, hide: 'ub' });
      for (const [z, top] of [[-0.55, 0.2], [0.75, 0.66], [1.93, 0.7]]) {
        const q = f.at(s * (A.half + 0.03), 0, z);
        turned(q.grain(1, z), [[0.1, -0.5], [0.088, top]], 8, [shade(dark, 0.7), dark]);
        turned((top > 0.3 ? m.at(s * (A.half + 0.03), 0, z) : q).at(0, top, 0), top > 0.3 ? [[0.108, -0.02], [0.108, 0.035], [0.07, 0.07], [0, 0.075]] : [[0.088, 0], [0, 0.02]], 8, top > 0.3 ? tone(W.stoneLight) : shade(dark, 1.2));
      }
      const r = (y: number, z: number): V3 => [s * (A.half + 0.03), y, z];
      tube(m, [r(0.56, 0.78), r(0.45, 1.05), r(0.41, 1.34), r(0.45, 1.63), r(0.58, 1.9)], 0.037, 5, tone(palette.rope));
    }
  }
  /** A little totora reed boat of the north coast: two bundles bound together, cut square at the stern, their prow drawn up to one point. */
  function reedBoat(p: Pen, seed: number) {
    const [a, b] = [tone(W.straw, 1.0), tone(W.strawLit, 1.12)],
      cord = tone(W.crimson),
      line: V3[] = [[0.13, 0.05, -0.95], [0.142, 0.01, -0.6], [0.145, 0, -0.1], [0.132, 0.02, 0.35], [0.095, 0.12, 0.8], [0.052, 0.3, 1.1], [0.022, 0.54, 1.32]],
      radii = [0.128, 0.155, 0.16, 0.148, 0.115, 0.07, 0.036];
    for (const s of [-1, 1])
      tube(p, line.map(([x, y, z]): V3 => [s * x, y, z]), radii, 9, (i, w) => shade(blend(a, b, 0.5 + 0.5 * sin(w * 5 + seed + i * 0.4)), 0.94 + 0.1 * hash(i * 3.1 + s + seed)), { caps: true });
    // Three cords drawn tight round both bundles, and one that gathers the prow.
    for (const [i, t] of [[0, 0.75], [2, 0], [3, 0.2], [4, 0.75]]) {
      const [p0, p1] = [line[i], line[i + 1]],
        mix = (k: number) => p0[k] + (p1[k] - p0[k]) * t,
        [cx, y, z] = [mix(0), mix(1), mix(2)],
        // (Proud enough that no corner of a bundle comes through between two of its own.)
        r = (radii[i] + (radii[i + 1] - radii[i]) * t) * 1.06 + 0.012,
        long = hypot(p1[1] - p0[1], p1[2] - p0[2]),
        // The bundles' own way there: a cord lies square to it.
        [ay, az] = [(p1[1] - p0[1]) / long, (p1[2] - p0[2]) / long],
        // Round the right bundle from below to above, over the hollow, and round the left one.
        ring = Array.from({ length: 10 }, (_, k) => {
          const w = ((k % 5) / 4 - 0.5) * PI + (k < 5 ? 0 : PI);
          return { p: [(k < 5 ? cx : -cx) + r * cos(w), y + r * sin(w) * az, z - r * sin(w) * ay] as V3, n: [cos(w), sin(w) * az, -sin(w) * ay] as V3 };
        }),
        on = ([qx, qy, qz]: V3, u: number): V3 => [qx, qy + u * ay, qz + u * az];
      ring.forEach((q, k) => {
        const n = ring[(k + 1) % 10];
        p.face([on(q.p, -0.032), on(n.p, -0.032), on(n.p, 0.032), on(q.p, 0.032)], [q.n, n.n, n.n, q.n], cord);
      });
    }
  }
  function boats(p: Pen) {
    // Two stood up to dry by the gate, one moored at the jetty.
    for (const [t, s, ry, lean, seed] of [[6.9, -3.15, 0.5, 0.16, 1], [6.75, -3.85, 0.62, 0.2, 2]]) {
      const [x, z] = C.onAxis(t, s);
      reedBoat(p.at(x, groundAt(x, z) + 0.86, z, ry, -PI / 2 + lean).grain(2), seed);
    }
    const [x, z] = C.onAxis(10.1, -1.14);
    reedBoat(p.at(x, 0.03, z, C.AXIS + 0.12).grain(2), 3);
  }

  /* ---- the bridges and the boardwalk ---- */
  /** One of the loop's bridges over a channel: boards on two bowed beams, a rail and a lower one on four posts a side. */
  function loopBridge(p: Pen, from: number, to: number, seed: number) {
    const line = Array.from({ length: 13 }, (_, k): XZ => C.polar(from + ((to - from) * k) / 12, 8.3)),
      [y0, y1] = [groundAt(...line[0]) + 0.04, groundAt(...line[12]) + 0.04],
      y = (t: number) => y0 + (y1 - y0) * t + 0.2 * sin(PI * t),
      timber = tone(W.timber),
      dark = tone(W.timberDark);
    boards(p, line, 0.56, y, { pitch: 0.19, thick: 0.07, tones: [W.timber, '#a87d55', '#b98e64'], seed, lids: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    for (const s of [-1, 1]) {
      const side = (t: number, off: number, h: number): V3 => {
          const a = onLine(line, t);
          return [a.x + s * off * cos(a.ry), y(t) + h, a.z - s * off * sin(a.ry)];
        },
        run = (off: number, h: number, n: number) => Array.from({ length: n + 1 }, (_, k) => side(k / n, off, h));
      // The beam's outer face, from close under the walk (dark between the boards' ends) to well below them.
      for (let k = 0; k < 6; k++) {
        const q = (t: number, off: number, h: number) => side(t / 6, off, h),
          a = onLine(line, (k + 0.5) / 6).ry,
          n: V3 = [s * cos(a), 0, -s * sin(a)];
        p.face([q(k, 0.5, -0.024), q(k + 1, 0.5, -0.024), q(k + 1, 0.5, -0.23), q(k, 0.5, -0.23)], n, [dark, dark, shade(dark, 0.72), shade(dark, 0.72)]);
      }
      tube(p.grain(0, seed), run(0.52, 0.46, 6), 0.048, 6, timber, { caps: true });
      tube(p.grain(0, seed + 3), run(0.52, 0.22, 6), 0.037, 5, shade(timber, 0.94), { caps: true });
      for (let k = 0; k < 4; k++) {
        const [px, py, pz] = side(k / 3, 0.52, -0.12);
        post(p.at(px, py, pz, onLine(line, k / 3).ry).grain(1, k), 0.12, 0.67, dark);
      }
    }
  }
  /** The cuys' bridge: narrow boards on piles over the basin, a step in plan, a low round kerb either side. */
  function cuyBridge(p: Pen) {
    const half = C.CUY_BRIDGE.half,
      dark = tone(W.timberDark);
    // The kerbs' stations: close round the two corners, far along the straights; the underside's, wider.
    const L = C.lengthOf(cuyLine),
      // Its boards go from one bank to the other and rest on the edges of their stones, which are as high as they are; only the kerbs run on over them.
      bank = (from: number, step: number) => {
        let t = from;
        for (let k = 0; k < 24; k++, t += step) {
          const { x, z } = onLine(cuyLine, t);
          if (C.channels(x, z) < 0.035) break;
        }
        return t;
      },
      span: P2 = [bank(0, 0.004), bank(1, -0.004)],
      stations: number[] = [0],
      lids = [span[0]];
    let past = 0;
    for (let k = 0; k + 1 < cuyLine.length; k++) {
      past += hypot(cuyLine[k + 1][0] - cuyLine[k][0], cuyLine[k + 1][1] - cuyLine[k][1]);
      if (k % 7 === 0 || k % 2 === 0 || k + 2 === cuyLine.length) stations.push(past / L);
      if (k % 7 === 0 || k % 7 === 3 || k % 7 === 6) lids.push(min(span[1], past / L));
    }
    // (One more length where the deck begins to climb, or the bed would come up through it.)
    lids.push(0.64);
    boards(p, cuyLine, half, (t) => cuyDeck(t), { pitch: 0.158, thick: 0.07, tones: ['#b98d62', '#c49a6e', '#ad8158'], seed: 11, span, lids: lids.sort((a, b) => a - b), lip: 0.024 });
    stations.push(0.8, 0.9);
    stations.sort((a, b) => a - b);
    for (const s of [-1, 1]) {
      const side = (t: number, h: number): V3 => {
        const [a, b] = [onLine(cuyLine, max(0, t - 0.006)), onLine(cuyLine, min(1, t + 0.006))],
          at = onLine(cuyLine, t),
          ry = atan2(b.x - a.x, b.z - a.z);
        return [at.x + s * (half - 0.01) * cos(ry), cuyDeck(t) + h, at.z - s * (half - 0.01) * sin(ry)];
      };
      // (Inside a corner the stations crowd together: one is enough.)
      const kerb = stations.map((t) => side(t, 0.045)).filter((q, k, all) => k === 0 || k + 1 === all.length || hypot(q[0] - all[k - 1][0], q[2] - all[k - 1][2]) > 0.06);
      tube(p.grain(0, 5 + s), kerb, 0.038, 5, dark, { caps: true });
      for (let k = 0; k < 7; k++) {
        const [x, y, z] = side(0.065 + (k * 0.87) / 6, 0);
        turned(p.at(x, y, z).grain(1, k * 1.7 + s), [[0.056, -0.8], [0.052, 0.07], [0, 0.085]], 6, [shade(dark, 0.62), dark, shade(dark, 1.2)]);
      }
    }
  }
  /** The forest's boardwalk, its boards fanning round the bend, swelling before the aviary; the lamps light it. */
  const boardwalk = (p: Pen) =>
    boards(p.lit(lampLight()), C.LOOP.selva, C.boardHalf, (_t, x, z) => groundAt(x, z) + 0.085, { pitch: 0.265, thick: 0.08, tones: ['#a27a55', '#af8660', '#96704c'], seed: 17, keep: (x, z) => C.channels(x, z) > 0.12 && C.plaza(x, z) > -0.02 });

  /* ---- walls people lean on, rails, seats ---- */
  function* edges(p: Pen, timber: Pen): Steps {
    // The plaza's sitting wall along the basin, visitors' front row for the cuys' walk home: fitted stones under one course of pale copes.
    {
      const n = 9,
        [r, a0, a1] = [2.36, -0.5, 0.82];
      for (let k = 0; k < n; k++) {
        const phi = a0 + ((a1 - a0) * (k + 0.5)) / n,
          long = ((a1 - a0) / n) * r,
          [x, z] = C.polar(phi, r),
          q = p.at(x, 0.24, z, C.inward(phi));
        for (const s of [1, -1]) {
          const w = (long / 2) * (1 - (s * 0.13) / r),
            c = tone(W.stone[(k * 2 + (s > 0 ? 0 : 1)) % 3], 1.0 + 0.08 * hash(k * 3.7 + s));
          stone(q, [[-s * w, -0.05, s * 0.12], [s * w, -0.05, s * 0.12], [s * w, 0.29, s * 0.12], [-s * w, 0.29, s * 0.12]], [0, 0, s], 0.03, 0.03, c, [0.62, 0.6, 0.7, 0.6]);
        }
      }
      lowWall(p, Array.from({ length: 28 }, (_, k): XZ => C.polar(a0 + ((a1 - a0) * k) / 27, r)), { pitch: 0.35, level: 0.24, low: 0.285, high: 0.4, half: 0.17, seed: 63, stones: [W.stoneLight], under: 0.285 });
      for (const [phi, s] of [[a0, -1], [a1, 1]]) {
        const [x, z] = C.polar(phi, r),
          q = p.at(x, 0.24, z, C.inward(phi) + (s * PI) / 2);
        stone(q, [[-0.12, -0.05, 0], [0.12, -0.05, 0], [0.12, 0.3, 0], [-0.12, 0.3, 0]], [0, 0, 1], 0.03, 0.03, tone(W.stone[1]), [0.62, 1, 0.7, 1]);
      }
    }
    // The cuys' meadow: one course of round stones, open to the water, to the plaza and at the bridge's foot.
    {
      const M = C.MEADOW,
        ring = Array.from({ length: 73 }, (_, k): XZ => [M.x + (M.r + 0.02) * sin((k / 72) * 2 * PI), M.z + (M.r + 0.02) * cos((k / 72) * 2 * PI)]),
        open = ([x, z]: XZ) => C.channels(x, z) > 0.34 && C.plaza(x, z) > 0.12 && C.selvaWalk(x, z) > 0.1 && hypot(x - C.cuyBridge[0][0], z - C.cuyBridge[0][1]) > 0.85,
        runs: XZ[][] = [],
        run: XZ[] = [];
      for (const q of ring) {
        if (open(q)) run.push(q);
        else if (run.length) runs.push(run.splice(0));
      }
      if (run.length) runs.push(run);
      runs.filter((q) => q.length > 3).forEach((q, k) => lowWall(p, q, { pitch: 0.37, low: -0.08, high: 0.225, half: 0.11, seed: 71 + k, under: 0.05 }));
    }
    yield;
    // The pool's lookout: a timber rail on the water's side.
    {
      const [lx, lz] = C.LOOKOUTS.pool.at,
        r = C.LOOKOUTS.pool.r - 0.06,
        on = (a: number, h: number): V3 => [lx + r * sin(a), groundAt(lx + r * sin(a), lz + r * cos(a)) + h, lz + r * cos(a)],
        span = (h: number) => Array.from({ length: 10 }, (_, k) => on(-1.5 + k * 0.25, h));
      tube(timber.grain(0, 2), span(0.5), 0.05, 6, tone(W.timber), { caps: true });
      tube(timber.grain(0, 6), span(0.27), 0.038, 5, tone(W.timber, 0.94), { caps: true });
      for (let k = 0; k < 4; k++) {
        const [x, y, z] = on(-1.5 + k * 0.75, -0.06);
        post(timber.at(x, y, z, -1.5 + k * 0.75).grain(1, k * 2.1), 0.12, 0.64, tone(W.timberDark));
      }
    }
    // The bench on the crest, facing over the cuys' roofs, where the keeper plays; one before the aviary.
    const seat = (x: number, z: number, ry: number, long: number, seed: number, hex?: string) => {
        const y = groundAt(x, z) + 0.02;
        bench(timber.at(x, y, z, ry), p.at(x, y, z, ry), long, 0.44, seed, hex);
      },
      B = C.KEEPER.bass;
    seat(B.at[0] - 0.035 * sin(B.ry), B.at[1] - 0.035 * cos(B.ry), B.ry, 1.16, 1);
    // (Painted, on the boardwalk's bare boards.)
    seat(6.95, 1.95, atan2(C.AVIARY.at[0] - 6.95, C.AVIARY.at[1] - 1.95), 1.1, 2, W.blue);
  }

  /* ---- the aviary ---- */
  /**
   * An open pavilion: eight posts, a ring beam, eight ribs up to a small open eye; no mesh. In it a pale
   * perching tree and a stone bath. Returns where birds sit (the island's frame): a bough, and four
   * places on the ring beam.
   */
  function aviary(timber: Pen, masonry: Pen) {
    const [x, z] = C.AVIARY.at,
      R = C.AVIARY.r,
      at = [x, groundAt(x, z), z, 0.2] as const,
      [f, m] = [timber.at(...at), masonry.at(...at)],
      n = 8,
      H = 2.05,
      P = (k: number, r: number, h: number): V3 => [r * cos((k / n) * PI * 2), h, r * sin((k / n) * PI * 2)],
      wood = tone(W.timber);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * PI * 2,
        [px, , pz] = P(k, R, 0);
      block(f.at(px, 0, pz, -a).grain(1, k * 1.3), -0.062, 0.062, 0.12, H, -0.062, 0.062, tone(W.timber, 0.94 + 0.12 * hash(k * 3.1)), { bevel: 0.018, hide: 'ud' });
      frustum(m.at(px, 0, pz, -a), -0.08, 0.3, 0.3, 0.15, 0.22, 0.22, tone(W.stoneLight), { top: true, foot: 0.82 });
      const [p, q] = [P(k, R, H + 0.06), P(k + 1, R, H + 0.06)],
        long = hypot(q[0] - p[0], q[2] - p[2]) / 2 + 0.03;
      block(f.at((p[0] + q[0]) / 2, H + 0.06, (p[2] + q[2]) / 2, -a - PI / n + PI / 2).grain(0, k * 2.3), -long, long, -0.065, 0.065, -0.075, 0.075, wood, { bevel: 0.02, hide: 'lr' });
      tube(f.grain(0, k * 1.9), [P(k, R + 0.14, H + 0.05), P(k, R * 0.92, H + 0.34), P(k, R * 0.68, H + 0.59), P(k, 0.36, H + 0.78)], 0.05, 5, tone('#c09a6e', 0.95 + 0.1 * hash(k)), { caps: true });
    }
    // The eye: a ring the ribs come up to.
    tube(f.grain(0), Array.from({ length: 13 }, (_, k): V3 => [0.4 * cos((k / 6) * PI), H + 0.79, 0.4 * sin((k / 6) * PI)]), 0.058, 5, tone(W.timber, 1.06), { up: [0, 1, 0] });
    // The perching tree: a bleached trunk with five smooth boughs.
    const pale = (k: number) => (i: number) => tone('#d8ccb0', 0.86 + 0.05 * i + 0.06 * hash(k * 3.3 + i));
    tube(f.grain(0, 4), [[0, -0.1, 0], [0.05, 0.5, -0.03], [-0.03, 1.0, 0.03], [0.04, 1.55, 0]], [0.165, 0.115, 0.1, 0.075], 8, pale(0));
    const boughs: V3[] = [[0.86, 1.62, 0.3], [-0.42, 2.2, 0.62], [-0.8, 1.45, -0.42], [0.28, 1.98, -0.78], [0.12, 2.5, 0.05]];
    boughs.forEach(([bx, by, bz], k) => tube(f.grain(0, k * 2.7), [[0, 0.72 + 0.16 * k, 0], [bx * 0.5, by - 0.34, bz * 0.5], [bx * 0.86, by - 0.09, bz * 0.86], [bx, by, bz]], [0.076, 0.062, 0.048, 0.04], 6, pale(k + 1), { caps: true }));
    const bath = m.at(0.62, 0, 0.58),
      water = tone(palette.poolEdge);
    turned(bath, [[0.2, -0.04], [0.17, 0.06], [0.34, 0.17], [0.35, 0.215, true], [0.28, 0.215, true], [0.27, 0.16]], 14, tone(W.stoneLight));
    turned(bath, [[0.285, 0.188], [0, 0.19]], 12, water);
    const spots: V3[] = [[0.8, 1.68, 0.28], P(2.62, R * 0.93, H + 0.125), P(3.7, R * 0.93, H + 0.125), P(0.4, R * 0.93, H + 0.125), P(1.5, R * 0.93, H + 0.125)];
    return spots.map((s) => {
      const [sx, sy, sz] = f.place(s);
      return () => ({ x: sx, y: sy, z: sz });
    });
  }

  /** The keeper's barrow of greens, left by the meadow's wall. */
  function barrow(masonry: Pen, x: number, z: number, ry: number) {
    const p = masonry.at(x, groundAt(x, z) + 0.01, z, ry),
      blue = tone(W.blue),
      timber = tone(W.timber),
      // The tub: a rim round a deep bed, its long sides sloping.
      tub = p.at(0, 0.19, 0),
      foot: P2[] = [[-0.22, 0.15], [0.18, 0.15], [0.18, -0.15], [-0.22, -0.15]],
      rim: P2[] = [[-0.33, 0.2], [0.33, 0.2], [0.33, -0.2], [-0.33, -0.2]],
      ways: V3[] = [[0, -0.25, 0.97], [0.8, -0.6, 0], [0, -0.25, -0.97], [-0.88, -0.47, 0]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4,
        [a, b, c, d] = [foot[i], foot[j], rim[j], rim[i]],
        t = 0.88;
      tub.face([[a[0], 0, a[1]], [b[0], 0, b[1]], [c[0], 0.2, c[1]], [d[0], 0.2, d[1]]], ways[i], [shade(blue, 0.8), shade(blue, 0.8), blue, blue]);
      tub.face([[d[0], 0.2, d[1]], [c[0], 0.2, c[1]], [c[0] * t, 0.2, c[1] * t], [d[0] * t, 0.2, d[1] * t]], [0, 1, 0], tone(W.blue, 1.15));
      tub.face([[d[0] * t, 0.2, d[1] * t], [c[0] * t, 0.2, c[1] * t], [c[0] * t, 0.12, c[1] * t], [d[0] * t, 0.12, d[1] * t]], [-ways[i][0], 0, -ways[i][2]], tone(W.blueDark));
    }
    tub.face([[-0.29, 0.13, 0.176], [0.29, 0.13, 0.176], [0.29, 0.13, -0.176], [-0.29, 0.13, -0.176]], [0, 1, 0], tone('#54713a'));
    underside(tub, -0.22, 0.18, 0, -0.15, 0.15, tone(W.blueDark, 0.6));
    for (const s of [-1, 1]) {
      tube(p, [[-0.64, 0.31, s * 0.15], [-0.2, 0.22, s * 0.13], [0.4, 0.13, s * 0.07]], 0.036, 5, timber, { caps: true });
      tube(p, [[-0.2, 0.22, s * 0.14], [-0.25, 0, s * 0.17]], 0.036, 5, tone(W.timberDark));
    }
    turned(p.at(0.4, 0.13, -0.04, 0, PI / 2), [[0, -0.014], [0.05, -0.012], [0.055, 0.004], [0.13, 0.004, true], [0.13, 0.076, true], [0.055, 0.076], [0.05, 0.092], [0, 0.094]], 12, ['#9a8f80', '#9a8f80', W.charcoal, W.charcoal, W.charcoal, W.charcoal, '#9a8f80', '#9a8f80'].map((hex) => tone(hex)));
    // A heap of cut greens: long leaves standing in the middle, arching out over the rim all round.
    for (let k = 0; k < 14; k++) {
      const a = k * 2.39996 + 0.4,
        f = k / 14,
        [dx, dz] = [cos(a), sin(a)],
        [x0, z0] = [0.19 * Math.sqrt(f) * dx, 0.1 * Math.sqrt(f) * dz],
        tall = 0.23 - 0.1 * f + 0.05 * hash(k * 3.7),
        out = 0.05 + 0.2 * f,
        on = (u: number, h: number): V3 => [x0 + dx * out * u, 0.3 + tall * h, z0 + dz * out * u];
      blade(p, [[on(0, 0), 0.026], [on(0.4, 0.75), 0.05], [on(1, 1), 0.044]], on(1.7, 0.72), tone(['#7fa650', '#6b9643', '#92b25a'][k % 3], 0.95 + 0.12 * hash(k)));
    }
  }

  /* ---- lamps ---- */
  /** The lamps (cuy-plan's LAMPS): a stone foot, a short timber post and a small hipped lantern of clay and glass. */
  function lamps(g: T.Object3D, p: Pen) {
    C.LAMPS.forEach(([x, z], k) => {
      // (One stands on the boardwalk: on its boards.)
      const q = p.at(x, groundAt(x, z) + (C.selvaWalk(x, z) < -0.1 ? 0.085 : 0), z, C.AXIS + k * 0.9);
      frustum(q, -0.12, 0.3, 0.3, 0.13, 0.22, 0.22, tone(W.stoneLight), { top: true, foot: 0.82 });
      block(q, -0.058, 0.058, 0.13, 0.5, -0.058, 0.058, tone(W.timberDark), { bevel: 0.016, hide: 'ud' });
      lantern(g, material, q.at(0, 0.5, 0), 1.25);
    });
  }
  /**
   * The lamps' pools on the ground at night (the town's wall wash laid flat, as on the tropic island:
   * light on the ground's own colour, never a glow over it): a fan of the same ground round each lamp a
   * hair over it, as far as the foot of a wall that stands in it. By day it is not drawn at all.
   */
  function* pools(g: T.Object3D): Steps {
    // (Of a solid's kind, though it is ground: only those take the wash.)
    const s = new Stock('bark'),
      all = lights(),
      p = s.pen().lit(lampLight(all)),
      n = 12;
    for (const [lx, lz, reach] of all) {
      const laid = grounds(lx, lz),
        // (The first line is the water's, a hand's breadth inland: behind the banks' stones.)
        spot = (x: number, z: number): Spot => ({ x, y: groundAt(x, z) + ZOO_POOL.lift, z, at: [C.water(x, z) - 0.2, ...laid.map((q) => q.inside?.(x, z) ?? -1)] }),
        middle = spot(lx, lz),
        spokes = Array.from({ length: n }, (_, k) => {
          const a = (k / n) * 2 * PI;
          let [out, ended] = [0, false];
          return [0.3, 0.64, 1].map((share) => {
            const to = ended ? out : levelTo(lx, lz, a, out, share * reach);
            ended ||= to < share * reach;
            out = to;
            return spot(lx + to * sin(a), lz + to * cos(a));
          });
        }),
        lay = (face: Spot[], q: Ground) => {
          // (Where a spoke has ended, two corners are one.)
          const line = face.filter((a, i) => hypot(a.x - face[(i + 1) % face.length].x, a.z - face[(i + 1) % face.length].z) > 1e-4);
          for (let i = 1; i + 1 < line.length; i += 2) {
            const part = [line[0], line[i], line[i + 1], ...line.slice(i + 2, i + 3)];
            p.face(part.map((c): V3 => [c.x, c.y, c.z]), [0, 1, 0], part.map((c) => q.tone(c.x, c.z)));
          }
        };
      yield;
      for (let i = 0; i < 3; i++)
        for (let k = 0; k < n; k++) {
          const [a, b] = [spokes[k], spokes[(k + 1) % n]];
          let rest = cutAlong(i ? [a[i - 1], b[i - 1], b[i], a[i]] : [middle, a[0], b[0]], 0, spot)[1];
          laid.forEach((q, m) => {
            const [own, other] = cutAlong(rest, m + 1, spot);
            lay(own, q);
            rest = other;
          });
        }
      yield;
    }
    const holder = new T.Group(),
      m = s.mesh(material, 'cuy-lamp-pools', { shadow: false, own: true });
    holder.name = 'cuy-night';
    holder.userData.keepSeparate = true;
    holder.visible = false;
    if (m) holder.add(m);
    g.add(holder);
    ctx.animated.push({ object: holder, update: (_time, night) => void (holder.visible = night > 0.02) });
  }

  /** Everything here into g: masonry, the small masonry that carries its own shade, and timber, a mesh each; returns the aviary's perches. */
  function* cuyBuiltSteps(g: T.Object3D): Steps<(() => { x: number; y: number; z: number })[]> {
    const tall = new Stock('paint'),
      low = new Stock('paint'),
      timber = new Stock('wood'),
      [t, l, w] = [tall.pen(), low.pen(), timber.pen()];
    yield* gate(t);
    yield;
    wings(l);
    yield;
    jetty(w, t);
    yield;
    boats(w);
    yield;
    loopBridge(w, -0.845, -0.565, 5);
    loopBridge(w, 0.965, 1.225, 9);
    yield;
    boardwalk(w);
    yield;
    cuyBridge(w);
    yield;
    yield* edges(l, w);
    yield;
    const perch = aviary(w, t);
    yield;
    barrow(l, 4.35, -1.45, 0.5);
    yield;
    lamps(g, l);
    yield;
    yield* pools(g);
    for (const [stock, name, own] of [[tall, 'cuy-gate', false], [low, 'cuy-walls', true], [timber, 'cuy-timber', false]] as const) {
      const m = stock.mesh(material, name, { own });
      if (m) g.add(m);
      yield;
    }
    return perch;
  }
  return { cuyBuiltSteps };
}
