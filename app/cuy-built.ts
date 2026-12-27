import * as T from 'three';
import { WASH_PEAK, washLight } from './city-materials';
import { hash, palette, type Steps, type TownContext } from './town-shared';
import { groundAt } from './cuy-land';
import { CUY_WALLS, DOOR_LIGHT, bench, lantern } from './cuy-house';
import { climber } from './cuy-plants';
import { CUY_GREENS } from './cuy-figure-look';
import { createSheet, type Sheet } from './cuy-shapes';
import { Stock, blade, blend, block, cloth, cuts, frustum, plate, shade, stone, tone, tube, turned, under, underside, unit, type P2, type Pen, type RGB, type V3 } from './cuy-mason';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';

/*
 * What visitors walk on, through and past on the zoo island: the jetty and its reed boats, the gate and
 * the low walls either side of it, the loop's two bridges and its boardwalk, the cuys' own bridge, the
 * walls and rails one leans on, two benches, the macaws' pergola, the keeper's barrow, six low lamps and
 * the keeper's own two lanterns.
 */
const W = CUY_WALLS;
const { PI, abs, atan2, cos, hypot, max, min, sin } = Math;

/* ------------------------------------------------------------------ */
/* Lines                                                                */
/* ------------------------------------------------------------------ */
/** The place a share t of the way along a line, and the way it runs there (rotation.y of a thing whose front goes on along it). */
function onLine(line: XZ[], t: number) {
  let r = t * C.lengthOf(line);
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]],
      d = hypot(b[0] - a[0], b[1] - a[1]);
    if (r <= d || k + 2 === line.length) return { x: a[0] + ((b[0] - a[0]) * r) / d, z: a[1] + ((b[1] - a[1]) * r) / d, ry: atan2(b[0] - a[0], b[1] - a[1]) };
    r -= d;
  }
  throw new Error('A line of no length.');
}
/** How far off from (x, z) along (dx, dz) a line is met; Infinity where it is not. */
function meets(line: XZ[], x: number, z: number, dx: number, dz: number) {
  let near = Infinity;
  for (let k = 0; k + 1 < line.length; k++) {
    const [[ax, az], [bx, bz]] = [line[k], line[k + 1]],
      [ex, ez, wx, wz] = [bx - ax, bz - az, ax - x, az - z],
      over = dx * ez - dz * ex,
      off = (wx * ez - wz * ex) / over,
      on = (wx * dz - wz * dx) / over;
    if (off > 0 && on >= 0 && on <= 1) near = min(near, off);
  }
  return near;
}

/* ------------------------------------------------------------------ */
/* Lamps                                                                */
/* ------------------------------------------------------------------ */
/** Where the wash's up scallop has faded out (city-materials' WASH_SHAPE, as town-tropic's POOL_EDGE). */
const POOL_EDGE = 0.85;
/**
 * The lamps' pools, how far each reaches and how strong it is: the tropic island's (TROPIC_LAMPS.pool), a little wider on open
 * ground; the pair at the gate light the whole threshold between them, each little more than half as strongly, for at night the way
 * in comes third, after the house and the cuys' town; the cuys' own pair of lanterns a smaller one. The keeper's two light his two scenes,
 * wide and gently: the meadow as far as the last cuy that waits its turn, and all round his bench.
 */
const ZOO_POOL: Record<'open' | 'gate' | 'small' | 'meadow' | 'bench', P2> = { open: [1.15, 0.42], gate: [1.4, 0.24], small: [0.72, 0.42], meadow: [1.9, 0.3], bench: [1.35, 0.3] };
/** The keeper's two lanterns, as small as the cuys' own (cuy-plan's KEEPER): one hangs on his barrow's tub, clear of the end he reaches over, the other he has set down on his bench, a little askew. How high over the ground its foot is, and how far round from what it is on it is turned. */
const HIS_LANTERNS = [
  { ...C.KEEPER.barrow, up: 0.23, turn: 0 },
  { ...C.KEEPER.bass, up: 0.46, turn: 0.3 },
];
/** Every pool: where it lies, how far it reaches and how strong it is (cuy-plan's LAMPS, the house's front door, the foot of the cuys' ramp, where cuy-town stands its two lanterns, and the keeper's own two). */
const lights = (): [...XZ, ...P2][] => [
  ...C.LAMPS.map((at, k): [...XZ, ...P2] => [...at, ...(C.byTheGate(k) ? ZOO_POOL.gate : ZOO_POOL.open)]),
  [DOOR_LIGHT.x, DOOR_LIGHT.z, ...ZOO_POOL.open],
  [...C.polar(C.TOWN.ramp.phi, C.SIERRA.r1 - 0.92), ...ZOO_POOL.small],
  [...C.KEEPER.barrow.lantern, ...ZOO_POOL.meadow],
  [...C.KEEPER.bass.lantern, ...ZOO_POOL.bench],
];
/** The nearest light's on a place of the ground, as batch()'s aWash has it. */
const lampLight = (all = lights()) => (x: number, _y: number, z: number) => {
  let [d, strength] = [Infinity, 0];
  for (const [lx, lz, r, its] of all) {
    const near = hypot(x - lx, z - lz) / r;
    if (near < d) [d, strength] = [near, its];
  }
  return [strength, 0, WASH_PEAK + (POOL_EDGE - WASH_PEAK) * min(1, d), -1];
};
/** The flames themselves: the lamps', and the keeper's. */
const flames = (): V3[] => [
  ...C.LAMPS.map(([x, z]): V3 => [x, groundAt(x, z) + FLAME.up, z]),
  ...HIS_LANTERNS.map(({ at, lantern: [x, z], up }): V3 => [x, groundAt(...at) + up + 0.09, z]),
];
/** Their light on what stands by them (the gate's piers and low walls, the wall round the meadow, his bench's boards and his barrow): by how near a flame is, and how far a face is turned to it. */
const flameLight = (all = flames()) => (x: number, y: number, z: number, [a, b, c]: V3) => {
  let [s, u] = [0, POOL_EDGE];
  for (const [lx, ly, lz] of all) {
    const [dx, dy, dz] = [lx - x, ly - y, lz - z],
      d = hypot(dx, dy, dz);
    if (d > FLAME.far) continue;
    const on = min(1, 1.5 * max(0, (a * dx + b * dy + c * dz) / d));
    if (on * (1 - d / FLAME.far) > s * (1 - (u - WASH_PEAK) / (POOL_EDGE - WASH_PEAK))) [s, u] = [on, WASH_PEAK + ((POOL_EDGE - WASH_PEAK) * d) / FLAME.far];
  }
  return [FLAME.strength * s, 0, u, -1];
};
/** The lamps' flames: how high over the ground, how far their light goes on what stands by them, and how strong it is. */
const FLAME = { up: 0.69, far: 2.3, strength: 0.35 };
/**
 * The sky's light on open ground as the page draws it (linear; red, green, blue): at night, by the sun as it goes down, and how it
 * falls from the one to the other (a power of what is left of the day). The lamps' light on the ground is worked out as a share of it.
 */
const SKY_LIGHT = [[0.144, 1.38, 1.3], [0.177, 0.95, 1], [0.225, 0.77, 0.65]];
/**
 * A lamp's light on the ground: whatever is drawn there, made as much lighter as the lamp's light adds to the sky's (the shape
 * is the town's wall wash, laid flat; uv is the way out from the lamp, 1 at the pool's edge). So it is light on the ground's own
 * colour, never a glow over it, and every joint, kerb, flag and ripple in it stays. It lies on the ground or a little under it, and in
 * depth it counts as standing 0.07 over where it lies: over all that is laid there, the kerbs and the ripples too, and yet only to the line
 * where a wall or a floor begins.
 */
const poolLight = () =>
  new T.ShaderMaterial({
    uniforms: { light: { value: new T.Color(0, 0, 0) } },
    vertexShader: 'attribute float strength;varying vec3 vOut;void main(){vOut=vec3(uv,strength);vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;p.z+=.07/viewMatrix[1].z;p=projectionMatrix*p;gl_Position.z=p.z/p.w*gl_Position.w;}',
    fragmentShader: `uniform vec3 light;varying vec3 vOut;void main(){float u=${WASH_PEAK}+${POOL_EDGE - WASH_PEAK}*length(vOut.xy);gl_FragColor=vec4(light*vOut.z*(1.-smoothstep(.2,${POOL_EDGE},u))*(.5+.5/(1.+3.*u)),1.);}`,
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.DstColorFactor,
    blendDst: T.OneFactor,
    // (The target's alpha stays as it was: the composite divides by it.)
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneFactor,
  });

export function createCuyBuilt(ctx: TownContext) {
  const { material } = ctx;

  /** One board across a frame, its walk on y 0: `half` its half length, its two long edges at `near` and `far` along the way (at its left end, at its right: it narrows inside a bend), its grain its own. */
  function board(p: Pen, half: number, thick: number, near: P2, far: P2, c: RGB, cut: number) {
    const q = p.grain(0, cut * 7.3),
      e = 0.013,
      side = shade(c, 0.72);
    q.face([[-half, 0, far[0] - e], [half, 0, far[1] - e], [half, 0, near[1] + e], [-half, 0, near[0] + e]], [0, 1, 0], c);
    for (const [s, [l, r]] of [[-1, near], [1, far]] as const) q.face([[-half, 0, l - s * e], [half, 0, r - s * e], [half, -e * 1.4, r], [-half, -e * 1.4, l]], [[0, 1, 0], [0, 1, 0], [0, 0.3, s], [0, 0.3, s]], [c, c, side, side]);
    for (const [s, k] of [[-1, 0], [1, 1]] as const) q.face([[s * half, 0, near[k] + e], [s * half, 0, far[k] - e], [s * half, -thick, far[k] - e], [s * half, -thick, near[k] + e]], [s, 0, 0], [shade(c, 1.04), shade(c, 1.04), side, side]);
  }
  /** The last board of a way that ends along a curve (`end`, negative on the way's side of it): its far edge follows the curve, with a face under it. */
  function lastBoard(p: Pen, half: number, thick: number, near: P2, end: C.Field, c: RGB, cut: number) {
    const q = p.grain(0, cut * 7.3),
      [e, n, side] = [0.013, 6, shade(c, 0.72)],
      row = Array.from({ length: n + 1 }, (_, k) => {
        const f = k / n,
          x = half * (2 * f - 1),
          z0 = near[0] + (near[1] - near[0]) * f;
        let [z1, over] = [z0, z0 + 0.6];
        for (let i = 0; i < 20; i++) {
          const z = (z1 + over) / 2,
            [X, , Z] = q.place([x, 0, z]);
          if (end(X, Z) < 0) z1 = z;
          else over = z;
        }
        return [x, z0, z1];
      }),
      out = row.map((_, k): V3 => {
        const [a, b] = [row[max(0, k - 1)], row[min(n, k + 1)]];
        return unit([a[2] - b[2], 0, b[0] - a[0]]);
      });
    for (let k = 0; k < n; k++) {
      const [[xa, a0, a1], [xb, b0, b1]] = [row[k], row[k + 1]],
        [u, v] = [out[k], out[k + 1]],
        tip = (w: V3): V3 => [w[0], 0.3, w[2]];
      q.face([[xa, 0, a1 - e], [xb, 0, b1 - e], [xb, 0, b0 + e], [xa, 0, a0 + e]], [0, 1, 0], c);
      q.face([[xa, 0, a1 - e], [xb, 0, b1 - e], [xb, -e * 1.4, b1], [xa, -e * 1.4, a1]], [[0, 1, 0], [0, 1, 0], tip(v), tip(u)], [c, c, side, side]);
      q.face([[xa, -e * 1.4, a1], [xb, -e * 1.4, b1], [xb, -thick, b1], [xa, -thick, a1]], [u, v, v, u], side);
    }
    q.face([[-half, 0, near[0] + e], [half, 0, near[1] + e], [half, -e * 1.4, near[1]], [-half, -e * 1.4, near[0]]], [[0, 1, 0], [0, 1, 0], [0, 0.3, -1], [0, 0.3, -1]], [c, c, side, side]);
    for (const [s, [x, z0, z1]] of [[-1, row[0]], [1, row[n]]] as const) q.face([[x, 0, z0 + e], [x, 0, z1 - e], [x, -thick, z1 - e], [x, -thick, z0 + e]], [s, 0, 0], [shade(c, 1.04), shade(c, 1.04), side, side]);
  }
  /** Boards laid across a line (or a stretch of it, `span`), `pitch` apart, `half` wide either side (or as the place says), their walk at `y` (by the share of the way and the place), where `keep` lets them, the last one cut to where they `end` if that is said; over open water in so many lengths (`lids`) their underside, and close under the walk a dark bed: what shows between two of them in place of thin lines of bright water, or of the bank they come down to. */
  function boards(p: Pen, line: XZ[], half: number | ((x: number, z: number) => number), y: (t: number, x: number, z: number) => number, o: { pitch: number; thick?: number; tones: string[]; seed: number; span?: P2; end?: C.Field; lids?: number[]; lip?: number; keep?: (x: number, z: number) => boolean }) {
    const L = C.lengthOf(line),
      [from, to] = o.span ?? [0, 1],
      n = max(2, Math.round(((to - from) * L) / o.pitch)),
      // The place and the way there over a board's own reach, so boards fan round a bend instead of turning by one short segment.
      cross = (t: number) => {
        const { x, z } = onLine(line, t),
          [a, b] = [onLine(line, max(0, t - 0.22 / L)), onLine(line, min(1, t + 0.22 / L))];
        return { x, z, ry: atan2(b.x - a.x, b.z - a.z), climb: atan2(y(min(1, t + 0.22 / L), b.x, b.z) - y(max(0, t - 0.22 / L), a.x, a.z), hypot(b.x - a.x, b.z - a.z)) };
      };
    for (let i = 0; i < n; i++) {
      const t = from + ((to - from) * (i + 0.5)) / n,
        { x, z, ry, climb } = cross(t);
      if (o.keep && !o.keep(x, z)) continue;
      const h = (typeof half === 'number' ? half : half(x, z)) * (0.985 + 0.03 * hash(o.seed + i * 5.9)),
        c = tone(o.tones[Math.floor(hash(o.seed * 3.1 + i * 7.7) * o.tones.length)], 0.95 + 0.1 * hash(o.seed + i * 3.3)),
        // Its joints with its neighbours, each one line across the way that both keep to, or two boards would lie in one place inside a bend.
        joint = (k: number, gap: number): P2 => {
          const q = cross(from + ((to - from) * k) / n),
            [dx, dz] = [q.x - x, q.z - z],
            [u, w] = [dx * cos(ry) - dz * sin(ry), dx * sin(ry) + dz * cos(ry)],
            lean = Math.tan(q.ry - ry);
          return [w + (h + u) * lean + gap, w - (h - u) * lean + gap];
        },
        [near, far] = [joint(i, 0.006), joint(i + 1, -0.006)];
      // (Round a corner tighter than the way is wide the inner ends stay a thumb wide.)
      for (const k of [0, 1]) if (far[k] - near[k] < 0.035) [near[k], far[k]] = [(near[k] + far[k]) / 2 - 0.0175, (near[k] + far[k]) / 2 + 0.0175];
      const q = p.at(x, y(t, x, z), z, ry, typeof half === 'number' ? -climb : 0);
      if (o.end && i === n - 1) lastBoard(q, h, o.thick ?? 0.08, near, o.end, c, o.seed + i);
      else board(q, h, o.thick ?? 0.08, near, far, c, o.seed + i);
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
      return { low: [at(wide, low), at(-wide, low)], bed: [at(wide, 0.016), at(-wide, 0.016)] };
    });
    // (Inside a corner the ends of its lengths all but meet in one place. Where the way climbs round it, each lies there no higher than the one beside it, or the bed comes up through the lower boards.)
    const beds = edge.map(({ bed }, i) => bed.map(([x, , z], s): V3 => [x, min(...edge.slice(max(0, i - 1), i + 2).map((e) => e.bed[s]).filter((q) => hypot(q[0] - x, q[2] - z) < 0.04).map((q) => q[1])), z]));
    for (let i = 0; i + 1 < edge.length; i++) {
      const [a, b] = [edge[i], edge[i + 1]];
      under(p, [a.low[0], a.low[1], b.low[1], b.low[0]], tone(o.tones[0], 0.5));
      p.face([beds[i][0], beds[i][1], beds[i + 1][1], beds[i + 1][0]], [0, 1, 0], tone(o.tones[0], 0.42));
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
      // (Lit where it stands before its own middle: nothing behind that sees a lamp.)
      light = flameLight(),
      f = p0.lit((x, y, z, n) => (C.offAxis(x, z)[0] < C.ARRIVAL.gate ? [0, 0, POOL_EDGE, -1] : light(x, y, z, n))).at(x, groundAt(x, z) - 0.02, z, C.AXIS),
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
      plate(f.at(0, 0, 0), s > 0 ? jamb : jamb.map(([a, b]): P2 => [-a, b]).reverse(), -0.25, 0.25, tone(W.stoneLight), { bevel: 0.025, back: true, open: [0, 1, 2] });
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
    // (Low enough, and far enough out, that neither's shadow reaches the lintel's top.)
    for (const s of [-1, 1]) banner(f.at(s * 2.16, 0, 0.12), s);
  }
  /** A tall banner on a timber pole: broad woven bands, a stepped figure on the widest, a fringe; a soft thickness of cloth in a slow fold. */
  function banner(p: Pen, seed: number) {
    const pole = tone(W.timberDark),
      half = 0.24,
      top = 2.68;
    tube(p, [[0, -0.3, 0], [0, 2.82, 0]], [0.064, 0.05], 7, pole);
    turned(p.at(0, 2.8, 0), [[0.05, 0], [0.085, 0.04], [0.085, 0.09], [0.04, 0.14], [0, 0.15]], 10, tone(W.mustard));
    tube(p, [[-half - 0.04, top + 0.03, 0.085], [half + 0.04, top + 0.03, 0.085]], 0.038, 6, tone(W.timber), { caps: true });
    const bands: [string, number][] = [[W.crimson, 0.32], [W.cream, 0.13], [W.teal, 0.26], [W.cream, 0.13], [W.mustard, 0.24], [W.crimson, 0.24]],
      fold = (y: number, u: number) => 0.095 + 0.03 * sin(y * 3.1 + seed) * (0.4 + u) + 0.018 * cos(u * 4 + seed),
      // Where the cloth is drawn: flat from its middle to either hem.
      hang = (x: number, y: number) => fold(y, 0) + (fold(y, x < 0 ? -1 : 1) - fold(y, 0)) * abs(x / half);
    // (Its top edge in two halves, as the cloth under it folds.)
    for (const u of [-1, 0]) p.face([[u * half, top, fold(top, u) - 0.035], [(u + 1) * half, top, fold(top, u + 1) - 0.035], [(u + 1) * half, top, fold(top, u + 1) + 0.035], [u * half, top, fold(top, u) + 0.035]], [0, 1, 0], tone(W.crimson));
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
    // A stepped figure in cream over the first broad band, on both sides: in halves, each flat over its own half of the cloth (and just clear of its fold).
    const foot = top - bands[0][1],
      lie = (x: number, yy: number) => hang(x, foot) + ((hang(x, top) - hang(x, foot)) * (yy - foot)) / (top - foot);
    for (const s of [1, -1]) for (const [w, k] of [[0.15, 0], [0.09, 1], [0.03, 2]]) for (const [a, b] of [[-w, 0], [0, w]]) {
      const [y0, y1] = [top - 0.29 + k * 0.06, top - 0.23 + k * 0.06];
      p.face([[a, y0], [b, y0], [b, y1], [a, y1]].map(([x, yy]): V3 => [x, yy, lie(x, yy) + s * 0.044]), [0, 0, s], tone(W.cream));
    }
    for (let k = 0; k < 5; k++) {
      const x = ((k + 0.5) / 5 - 0.5) * 2 * half;
      frustum(p.at(x, y - 0.1, hang(x, y)), 0, 0.066, 0.066, 0.108, 0.079, 0.05, tone(W.cream, 0.92));
    }
  }
  /** How far down the gate's axis the low wall on one side of it stands, `out` from the axis: it curves back along the turf's edge. */
  const wingAt = (side: number, out: number) => C.ARRIVAL.gate - (side < 0 ? 0.003 : 0.011) * ((out - 1.6) / 0.17) ** 2;
  /** Low dry-stone walls from the gate along the turf's edge, either side: the zoo's front. */
  function wings(p: Pen) {
    for (const s of [-1, 1]) {
      const line = Array.from({ length: 9 }, (_, k): XZ => {
        const out = 1.6 + k * 0.255;
        return C.onAxis(wingAt(s, out), s * out);
      });
      lowWall(p, line, { pitch: 0.46, low: -0.16, high: 0.25, half: 0.165, seed: 40 + s, under: 0.06 });
      lowWall(p, line, { pitch: 0.38, low: 0.24, high: 0.45, half: 0.145, seed: 47 + s });
    }
  }
  /** The jetty's boards where they begin, before the gate: from there they rise a little. */
  const JETTY_HEAD = 0.24;
  function jetty(timber: Pen, masonry: Pen) {
    const A = C.ARRIVAL,
      [a, b] = [C.onAxis(A.deck0), C.onAxis(A.deck1)],
      walk = (t: number) => JETTY_HEAD + 0.06 * min(1, t * 3);
    boards(timber.lit(lampLight()), [a, b], A.half, walk, { pitch: 0.235, thick: 0.1, tones: [W.timber, '#a87d55', '#b98e64'], seed: 3, lids: [0, 0.33, 1] });
    const long = A.deck1 - A.deck0,
      [mx, mz] = C.onAxis((A.deck0 + A.deck1) / 2),
      at = [mx, 0, mz, C.AXIS] as const,
      f = timber.at(...at),
      m = masonry.at(...at),
      dark = tone(W.timberDark);
    for (const s of [-1, 1]) {
      // (With a top, or the sea shines up through it between the boards' ends; just under the boards' own underside.)
      block(f.grain(2), s * (A.half - 0.1) - 0.06, s * (A.half - 0.1) + 0.06, 0.06, 0.185, -long / 2 + 0.3, long / 2 - 0.02, dark, { bevel: 0, hide: 'b' });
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
        // (Just proud enough that no corner of a bundle comes through between two of its own.)
        r = (radii[i] + (radii[i + 1] - radii[i]) * t) * 1.035 + 0.005,
        long = hypot(p1[1] - p0[1], p1[2] - p0[2]),
        // The bundles' own way there: a cord lies square to it.
        [ay, az] = [(p1[1] - p0[1]) / long, (p1[2] - p0[2]) / long],
        // Round the right bundle from below to above, over the hollow, and round the left one.
        ring = Array.from({ length: 14 }, (_, k) => {
          const w = ((k % 7) / 6 - 0.5) * PI + (k < 7 ? 0 : PI);
          return { p: [(k < 7 ? cx : -cx) + r * cos(w), y + r * sin(w) * az, z - r * sin(w) * ay] as V3, n: [cos(w), sin(w) * az, -sin(w) * ay] as V3 };
        }),
        on = ([qx, qy, qz]: V3, u: number): V3 => [qx, qy + u * ay, qz + u * az];
      ring.forEach((q, k) => {
        const n = ring[(k + 1) % 14];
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
    const [x, z] = C.MOORED.at;
    reedBoat(p.at(x, 0.03, z, C.MOORED.turn).grain(2), 3);
  }

  /* ---- the bridges and the boardwalk ---- */
  /** One of the loop's bridges over a channel: boards on two bowed beams, a rail and a lower one on four posts a side. */
  function loopBridge(p: Pen, span: (typeof C.BRIDGES.spans)[number], seed: number) {
    const B = C.BRIDGES,
      line = Array.from({ length: 13 }, (_, k): XZ => C.polar(span.from + ((span.to - span.from) * k) / 12, B.r)),
      y = (t: number) => C.bridgeDeck(span, t),
      timber = tone(W.timber),
      dark = tone(W.timberDark);
    boards(p, line, B.half, y, { pitch: 0.19, thick: 0.07, tones: [W.timber, '#a87d55', '#b98e64'], seed, lids: [0, 0.2, 0.4, 0.6, 0.8, 1] });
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
  /** The cuys' bridge: narrow boards on piles over the basin, a step in plan, a low round kerb either side; its boards run on over the coping at either end (their dark bed too) and come down behind it. */
  function cuyBridge(p: Pen) {
    const { half, up } = C.CUY_BRIDGE,
      line = C.cuyLine,
      dark = tone(W.timberDark),
      L = C.lengthOf(line),
      climb = (t: number) => up[0] + (up[1] - up[0]) * t,
      sorted = (list: number[]) => list.sort((a, b) => a - b),
      // The kerbs' stations: close round the two corners, far along the straights, and where the deck climbs; its underside's, wider.
      stations: number[] = [0, climb(0.15), climb(0.5), climb(0.85)],
      lids = [0, climb(0), climb(0.25), climb(0.5), climb(0.75), climb(1), 1];
    let past = 0;
    for (let k = 0; k + 1 < line.length; k++) {
      past += hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      if (k % 7 === 0 || k % 2 === 0 || k + 2 === line.length) stations.push(past / L);
      if ((k % 7 === 0 || k % 7 === 3 || k % 7 === 6) && k + 2 < line.length) lids.push(past / L);
    }
    boards(p, line, half, C.cuyDeck, { pitch: 0.158, thick: 0.07, tones: ['#b98d62', '#c49a6e', '#ad8158'], seed: 11, lids: sorted(lids), lip: 0.024 });
    sorted(stations);
    for (const s of [-1, 1]) {
      const side = (t: number, h: number): V3 => {
        const [a, b] = [onLine(line, max(0, t - 0.006)), onLine(line, min(1, t + 0.006))],
          at = onLine(line, t),
          ry = atan2(b.x - a.x, b.z - a.z);
        return [at.x + s * (half - 0.01) * cos(ry), C.cuyDeck(t) + h, at.z - s * (half - 0.01) * sin(ry)];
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
  /** The forest's boardwalk, from the last board of the bridge to the plaza's kerb, whose curve its last board is cut to, its boards fanning round the bend, swelling before the pergola; the lamps light it. */
  function boardwalk(p: Pen) {
    const line = C.LOOP.selva,
      on = (t: number) => ((q) => C.boardwalk(q.x, q.z) < 0)(onLine(line, t));
    let [from, to] = [0, 1];
    while (!on(from)) from += 0.0005;
    while (!on(to)) to -= 0.0005;
    // (The kerb crosses the walk at a slant: the last board reaches past the middle's end by as much as it goes on at the nearer side, and the bed stops short of the farther.)
    const L = C.lengthOf(line),
      bed = to - 0.05 / L;
    to += 0.1 / L;
    boards(p.lit(lampLight()), line, C.boardHalf, (_t, x, z) => groundAt(x, z) + C.FLOOR.boards, { pitch: 0.265, thick: 0.08, tones: ['#a27a55', '#af8660', '#96704c'], seed: 17, span: [from, to], end: C.boardEnd, lids: Array.from({ length: 27 }, (_, k) => from + ((bed - from) * k) / 26), lip: -0.006 });
  }

  /* ---- walls people lean on, rails, seats ---- */
  /** The lines the low wall round the cuys' meadow stands along: open to the water, to the plaza and at the bridge's foot. */
  function meadowWalls() {
    const { x, z, r } = C.MEADOW,
      runs: XZ[][] = [[]];
    for (let k = 0; k <= 72; k++) {
      const a = (k / 72) * 2 * PI,
        q: XZ = [x + (r + 0.02) * sin(a), z + (r + 0.02) * cos(a)];
      if (C.meadowWall(...q) > 0) runs[0].push(q);
      else if (runs[0].length) runs.unshift([]);
    }
    return runs.filter((q) => q.length > 3).reverse();
  }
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
    // The cuys' meadow: one course of round stones.
    meadowWalls().forEach((q, k) => lowWall(p.lit(flameLight()), q, { pitch: 0.37, low: -0.08, high: 0.225, half: 0.11, seed: 71 + k, under: 0.05 }));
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
    // The bench on the crest, facing over the cuys' roofs, where the keeper plays; one before the macaws' pergola.
    const light = flameLight(),
      seat = (x: number, z: number, ry: number, long: number, seed: number, hex?: string) => {
        const y = groundAt(x, z) + 0.02;
        // (Its boards only: a stone's side, all in the light and all but edge-on, is a bright line beside it.)
        bench(timber.lit(light).at(x, y, z, ry), p.at(x, y, z, ry), long, 0.44, seed, hex);
      },
      B = C.KEEPER.bass;
    seat(B.at[0] - 0.035 * sin(B.ry), B.at[1] - 0.035 * cos(B.ry), B.ry, 1.16, 1);
    // (Painted, on the boardwalk's bare boards.)
    const [ax, az] = C.LOOKOUTS.pergola.bench;
    seat(ax, az, atan2(C.PERGOLA.at[0] - ax, C.PERGOLA.at[1] - az), 1.1, 2, W.blue);
  }

  /* ---- the macaws' pergola ---- */
  /**
   * An open pergola the macaws come to by themselves: eight posts and a ring beam, nothing over them and
   * nothing between; in it a pale perching tree and a stone bath. A climber of the forest goes up one of
   * the posts and on along a third of the beam, in under the canopy (into `leaves`). Returns where birds
   * sit (the island's frame): a bough, and four places on the beam.
   */
  function pergola(timber: Pen, masonry: Pen, leaves: Sheet) {
    const [x, z] = C.PERGOLA.at,
      R = C.PERGOLA.r,
      at = [x, groundAt(x, z), z, 0.2] as const,
      [f, m] = [timber.at(...at), masonry.at(...at)],
      n = 8,
      H = 2.05,
      P = (k: number, r: number, h: number): V3 => [r * cos((k / n) * PI * 2), h, r * sin((k / n) * PI * 2)],
      /** The ground at a place in it, which falls to the beach, against its middle's. */
      low = (px: number, pz: number) => ((q) => groundAt(q[0], q[2]) - at[1])(f.place([px, 0, pz])),
      wood = tone(W.timber),
      // The beam's section, half as deep and half as high as it is, its edges taken off; a bay's ends are mitred to the next one's, and a post's head stands up into it, all of it.
      [deep, high, e] = [0.085, 0.065, 0.02],
      round: P2[] = [[deep, e - high], [deep, high - e], [deep - e, high], [e - deep, high], [-deep, high - e], [-deep, e - high], [e - deep, -high], [deep - e, -high]],
      ways: V3[] = [[0, 0, 1], [0, 1, 0], [0, 0, -1], [0, -1, 0]];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * PI * 2,
        [px, , pz] = P(k, R, 0),
        foot = low(px, pz);
      block(f.at(px, 0, pz, -a).grain(1, k * 1.3), -0.062, 0.062, foot + 0.12, H + 0.02, -0.062, 0.062, tone(W.timber, 0.94 + 0.12 * hash(k * 3.1)), { bevel: 0.018, hide: 'ud' });
      frustum(m.at(px, foot, pz, -a), -0.08, 0.3, 0.3, 0.15, 0.22, 0.22, tone(W.stoneLight), { top: true, foot: 0.82 });
      const [mx, , mz] = P(k + 0.5, R * cos(PI / n), 0),
        bay = f.at(mx, H + 0.06, mz, PI / 2 - a - PI / n).grain(0, k * 2.3),
        end = ([out, y]: P2, s: number): V3 => [s * (R * cos(PI / n) + out) * Math.tan(PI / n), y, out];
      round.forEach((p, j) => {
        const q = round[(j + 1) % 8],
          [u, v] = [ways[j >> 1], ways[((j + 1) >> 1) % 4]];
        bay.face([end(p, -1), end(p, 1), end(q, 1), end(q, -1)], [u, u, v, v], j % 2 ? shade(wood, j < 4 ? 1.1 : 0.82) : wood);
      });
    }
    // The perching tree: a bleached trunk with five smooth boughs.
    const pale = (k: number) => (i: number) => tone('#d8ccb0', 0.86 + 0.05 * i + 0.06 * hash(k * 3.3 + i));
    tube(f.grain(0, 4), [[0, -0.1, 0], [0.05, 0.5, -0.03], [-0.03, 1.0, 0.03], [0.04, 1.55, 0]], [0.165, 0.115, 0.1, 0.075], 8, pale(0));
    const boughs: V3[] = [[0.86, 1.62, 0.3], [-0.42, 2.2, 0.62], [-0.8, 1.45, -0.42], [0.28, 1.98, -0.78], [0.12, 2.5, 0.05]];
    boughs.forEach(([bx, by, bz], k) => tube(f.grain(0, k * 2.7), [[0, 0.72 + 0.16 * k, 0], [bx * 0.5, by - 0.34, bz * 0.5], [bx * 0.86, by - 0.09, bz * 0.86], [bx, by, bz]], [0.076, 0.062, 0.048, 0.04], 6, pale(k + 1), { caps: true }));
    const bath = m.at(0.62, low(0.62, 0.58), 0.58),
      water = tone(palette.poolEdge);
    turned(bath, [[0.2, -0.04], [0.17, 0.06], [0.34, 0.17], [0.35, 0.215, true], [0.28, 0.215, true], [0.27, 0.16]], 16, tone(W.stoneLight));
    turned(bath, [[0.285, 0.188], [0, 0.19]], 16, water);
    const spots: V3[] = [[0.8, 1.68, 0.28], P(2.62, R * 0.93, H + 0.125), P(3.7, R * 0.93, H + 0.125), P(0.4, R * 0.93, H + 0.125), P(1.5, R * 0.93, H + 0.125)];
    // The climber: up the post on the canopy's side of the birds, and from its head on along the beam, away from them.
    climber(leaves, f.place(P(0, R, low(R, 0))), H - low(R, 0), [8, 7, 6, 5.35].map((k) => f.place(P(k, k % 1 ? R * 0.93 : R, H + 0.125))), f.place([0, 0, 0]));
    return spots.map((s) => {
      const [sx, sy, sz] = f.place(s);
      return () => ({ x: sx, y: sy, z: sz });
    });
  }

  /** The keeper's barrow of greens, left by the meadow's wall. */
  function barrow(masonry: Pen, x: number, z: number, ry: number) {
    const at = [x, groundAt(x, z) + 0.01, z, ry] as const,
      p = masonry.lit(flameLight()).at(...at),
      // (In the tub, whose side keeps the lantern's light from them.)
      heap = masonry.at(...at),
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
    turned(p.at(0.4, 0.13, -0.04, 0, PI / 2), [[0, -0.014], [0.05, -0.012], [0.055, 0.004], [0.13, 0.004, true], [0.13, 0.076, true], [0.055, 0.076], [0.05, 0.092], [0, 0.094]], 18, ['#9a8f80', '#9a8f80', W.charcoal, W.charcoal, W.charcoal, W.charcoal, '#9a8f80', '#9a8f80'].map((hex) => tone(hex)));
    // A heap of cut greens: long leaves standing in the middle, arching out over the rim all round.
    for (let k = 0; k < 14; k++) {
      const a = k * 2.39996 + 0.4,
        f = k / 14,
        [dx, dz] = [cos(a), sin(a)],
        [x0, z0] = [0.19 * Math.sqrt(f) * dx, 0.1 * Math.sqrt(f) * dz],
        tall = 0.23 - 0.1 * f + 0.05 * hash(k * 3.7),
        out = 0.05 + 0.2 * f,
        on = (u: number, h: number): V3 => [x0 + dx * out * u, 0.3 + tall * h, z0 + dz * out * u];
      blade(heap, [[on(0, 0), 0.026], [on(0.4, 0.75), 0.05], [on(1, 1), 0.044]], on(1.7, 0.72), tone(CUY_GREENS[[1, 0, 3][k % 3]], 1.14 + 0.14 * hash(k)));
    }
  }

  /* ---- lamps ---- */
  /** The lamps (cuy-plan's LAMPS): a stone foot, a short timber post and a small hipped lantern of clay and glass. */
  function lamps(g: T.Object3D, p: Pen) {
    C.LAMPS.forEach(([x, z], k) => {
      const q = p.at(x, groundAt(x, z), z, C.lampTurn(k));
      frustum(q, -0.12, 0.3, 0.3, 0.13, 0.22, 0.22, tone(W.stoneLight), { top: true, foot: 0.82 });
      block(q, -0.058, 0.058, 0.13, 0.5, -0.058, 0.058, tone(W.timberDark), { bevel: 0.016, hide: 'ud' });
      lantern(g, material, q.at(0, 0.5, 0), 1.25);
    });
    for (const { at, ry, lantern: [x, z], up, turn } of HIS_LANTERNS) {
      const q = p.at(x, groundAt(...at) + up, z, ry + turn);
      lantern(g, material, q, 0.62);
      // (What hangs wants an underside: the shadow is drawn from it.)
      if (!turn) underside(q, -0.066, 0.066, 0, -0.066, 0.066, tone(W.timberDark, 0.6));
    }
  }
  /**
   * The lamps' pools on the ground at night: round each lamp a fan, from its stone foot out, on into the foot of a wall that stands in it and as far as the edge of a terrace, that lights what is on it. By day it is not drawn at all.
   * The pair at the gate stand among things that have the lamps' light on themselves: their fans end at the piers and the low walls, and at the walk's kerb. The walk between them has a strip of its own from each, as even as its flags, up to the jetty's boards.
   * So does the low wall round the meadow, hardly lower than the lantern on the barrow hangs: a fan that comes to it lights the grass up to its face, dives in under its stones, and goes on past its end.
   */
  function* pools(g: T.Object3D): Steps {
    const [pos, uv, strengths, n]: [number[], number[], number[], number] = [[], [], [], 16],
      wide = 1 / cos(PI / n),
      { gate, deck0 } = C.ARRIVAL,
      // The walk's kerb, and the piers' faces and their outer corners, where their stones swell out furthest.
      [kerb, front, end] = [0.665, gate + 0.41, 1.56],
      shut = (x: number, z: number) => {
        const [t, s] = C.offAxis(x, z),
          out = abs(s);
        return out < kerb || t < (out < end ? front : wingAt(s, out) + 0.165);
      },
      // The meadow's wall, all round it: its inner face, its outer one and its two ends.
      M = C.MEADOW,
      walls = meadowWalls().map((q) => {
        const [inner, outer] = [-0.1, 0.1].map((off) => q.map(([x, z]): XZ => [M.x + (x - M.x) * (1 + off / M.r), M.z + (z - M.z) * (1 + off / M.r)]));
        return [...inner, ...outer.reverse(), inner[0]];
      });
    for (const [k, [lx, lz, reach, strength]] of lights().entries()) {
      const lamp = k < C.LAMPS.length,
        atGate = C.byTheGate(k),
        under = atGate ? 0 : 0.025,
        turn = lamp ? C.lampTurn(k) : 0,
        ways = Array.from({ length: n }, (_, i) => turn + (i / n) * 2 * PI),
        /** How far off along a way the wall is, if it is in the lamp's reach, and where along the ways it begins and ends to be so. */
        wall = (way: number) => ((off) => (off < 0.98 * reach ? off : 0))(min(...walls.map((q) => meets(q, lx, lz, sin(way), cos(way))))),
        turns = Array.from({ length: 48 }, (_, i) => (i / 24) * PI).flatMap((a) => {
          let [on, by] = [a, a + PI / 24];
          if (!wall(on) === !wall(by)) return [];
          for (let i = 0; i < 12; i++) {
            const mid = (on + by) / 2;
            if (!wall(mid) === !wall(a)) on = mid;
            else by = mid;
          }
          return by;
        }),
        // (Each corner with its share of the lamp's strength, all of it if none is given.)
        face = (...corners: [...V3, number?][]) => {
          for (const [x, y, z, share = 1] of corners) {
            pos.push(x, y, z);
            uv.push((x - lx) / reach, (z - lz) / reach);
            strengths.push(strength * share);
          }
        };
      if (atGate)
        for (const [t, out] of [[front, kerb], [front, end - 0.01], [wingAt(k ? 1 : -1, 2.15) + 0.165, 2.15]]) {
          const [x, z] = C.onAxis(t, k ? out : -out);
          ways.push(atan2(x - lx, z - lz));
        }
      // (By the wall its spokes are dealt out anew: two side by side at either end of what the wall shuts off, the others evenly along the light's edge.)
      if (turns.length)
        ways.splice(0, n, ...turns.flatMap((a, i) => {
          const b = turns[i + 1] ?? turns[0] + 2 * PI,
            all = max(2, Math.round(((b - a) / (2 * PI)) * n)),
            edge = Array.from({ length: 65 }, (_, j): XZ => {
              const way = a + 0.003 + ((b - a - 0.006) * j) / 64,
                off = wall(way) || reach;
              return [off * sin(way), off * cos(way)];
            });
          return Array.from({ length: all }, (_, j) => ((q) => atan2(q.x, q.z))(onLine(edge, j / (all - 1))));
        }));
      const spokes = ways.map((way) => (way + 4 * PI) % (2 * PI)).sort((a, b) => a - b).map((way) => {
        const [dx, dz] = [sin(way), cos(way)],
          foot = lamp ? 0.131 / max(abs(cos(way - turn)), abs(sin(way - turn))) : 0,
          level = [groundAt(lx, lz)];
        // (By a hand's breadth at a time: up a wall's foot the fan goes on level, and the wall hides the rest of it; at an edge it ends.)
        for (let r = 0.1; r < wide * reach + 0.05; r += 0.1) {
          const [was, h] = [level[level.length - 1], groundAt(lx + dx * r, lz + dz * r)];
          if (h < was - 0.1) break;
          level.push(h < was + 0.1 ? h : was);
        }
        let last = min(0.1 * (level.length - 1), wide * reach);
        if (atGate) for (let r = foot; r < last; r += 0.002) if (shut(lx + dx * r, lz + dz * r)) last = r;
        // (Past the wall's end the shadow's edge is the softer the farther off it is. The two spokes by it do not dive: the sliver between them would be seen from the side.)
        const [left, at, right] = [-0.006, 0, 0.006].map((by) => ((off) => (off < last ? off : 0))(wall(way + by))),
          soft = at || (left || right) > 0.9 * reach ? 0 : left || right,
          dives = at && left && right ? 0.08 : 0;
        if (at) last = min(last, at + 0.1);
        return [foot, at || soft || foot + 0.4 * (last - foot), last].map((r, i): [...V3, number] => {
          const [x, z] = [lx + dx * r, lz + dz * r],
            [h, even] = [groundAt(x, z), level[Math.round(r / 0.1)]],
            [t, s] = C.offAxis(x, z),
            // (Beside the walk the ground is laid lower than the walk is.)
            dip = atGate ? 0.05 * max(0, 1 - max(0, abs(s) - kerb, t - deck0) / 0.4) : 0;
          return [x, (abs(h - even) < 0.1 ? h : even) - under - (i === 2 ? dives : 0) - dip, z, soft && i === 2 ? 0 : 1];
        });
      });
      spokes.forEach(([a, b, c], i) => {
        const [d, e, f] = spokes[(i + 1) % spokes.length];
        face(a, b, e);
        if (lamp) face(a, e, d);
        face(b, c, f);
        face(b, f, e);
      });
      if (atGate) {
        // (Its last edge is the boards' own, as high as they are: it lights none of them. Its sides end short of the kerb's
        // nose: over that they lit the sand below a second time, a broken line of bright points along the kerb.)
        const rows = [gate - 0.45, front, deck0 + 0.004].map((t, i) => [0.03 - kerb, kerb - 0.03].map((s): V3 => {
          const [x, z] = C.onAxis(t, s);
          return [x, i < 2 ? groundAt(...C.onAxis(t)) : JETTY_HEAD, z];
        }));
        for (const i of [0, 1]) {
          const [[a, d], [b, c]] = [rows[i], rows[i + 1]];
          face(a, b, c);
          face(a, c, d);
        }
      }
      yield;
    }
    const light = poolLight(),
      fans = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3)).setAttribute('uv', new T.Float32BufferAttribute(uv, 2)).setAttribute('strength', new T.Float32BufferAttribute(strengths, 1)),
      holder = new T.Group(),
      m = new T.Mesh(fans, light),
      lamp = washLight().toArray();
    m.name = 'cuy-lamp-pools';
    holder.name = 'cuy-night';
    holder.userData.keepSeparate = true;
    holder.visible = false;
    holder.add(m);
    g.add(holder);
    ctx.animated.push({
      object: holder,
      update(_time, night) {
        holder.visible = night > 0.02;
        light.uniforms.light.value.fromArray(SKY_LIGHT.map(([low, dusk, power], k) => (lamp[k] * night) / (low + (dusk - low) * (1 - night) ** power)));
      },
    });
  }

  /** Everything here into g: masonry, the small masonry that carries its own shade, and timber, a mesh each, and the pergola's climber; returns the macaws' perches. */
  function* cuyBuiltSteps(g: T.Object3D): Steps<(() => { x: number; y: number; z: number })[]> {
    const tall = new Stock('paint'),
      low = new Stock('paint'),
      timber = new Stock('wood'),
      [t, l, w] = [tall.pen(), low.pen(), timber.pen()];
    yield* gate(t);
    yield;
    wings(l.lit(flameLight()));
    yield;
    jetty(w, t);
    yield;
    boats(w);
    yield;
    C.BRIDGES.spans.forEach((span, k) => loopBridge(w, span, 5 + 4 * k));
    yield;
    boardwalk(w);
    yield;
    cuyBridge(w);
    yield;
    yield* edges(l, w);
    yield;
    const climbing = createSheet(),
      perch = pergola(w, t, climbing);
    yield;
    barrow(l, ...C.KEEPER.barrow.at, C.KEEPER.barrow.ry);
    yield;
    lamps(g, l);
    yield;
    yield* pools(g);
    for (const [stock, name, own] of [[tall, 'cuy-gate', false], [low, 'cuy-walls', true], [timber, 'cuy-timber', false]] as const) {
      const m = stock.mesh(material, name, { own });
      if (m) g.add(m);
      yield;
    }
    const green = new T.Mesh(climbing.geometry(), material('#ffffff', 'foliage'));
    green.name = 'cuy-climber';
    green.castShadow = green.receiveShadow = true;
    g.add(green);
    return perch;
  }
  return { cuyBuiltSteps };
}
