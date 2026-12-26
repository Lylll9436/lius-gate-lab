import * as T from 'three';
import { blob, DEPTH, lathe, paint, part as meshOf, shade, torsoAt } from './city-people';
import { atEase, FORE, HIP, SHOULDER, smooth, TAU, THIGH_R, UPPER, type FigureJoints, type Material, type V3 } from './figure-rig';
import { weldedApart } from './town-batch';
import type { Steps } from './town-shared';

/*
 * Matias Quintana's little figure for the zoo island: the zoo's keeper, his look only (his poses and his
 * day are cuy-figure.ts's). He is built on the rig the town's named figures share (figure-rig.ts:
 * Alison's and Filip's joints, pivots and hierarchy), his root scaled MATIAS_SCALE all over. His look is
 * his public profile's: short dark curls, high on top and tight at the sides, a trimmed moustache and a
 * short beard along the jaw, light tan skin, thick dark brows, a broad smile, a slate-blue crew-neck
 * T-shirt; with it khaki trousers, brown boots and a keeper's waistcoat in sage canvas. His only Andean
 * accent is the woven band of his bass's strap (the step: stairs, as in terraces and textiles).
 *
 * Every part is one mesh a surface kind with its colours on its vertices, as the others' are: fifteen in
 * all, his props with him; and his head, which theirs have in their bodies, turns on a neck of its own. Each is built of the triangles a visitor can see: whatever lies inside another
 * part of him (the shirt under the waistcoat, the curls' undersides, the skin under the beard and the
 * crop) is left out, and rounds have as many sides as their size on screen asks at the closest zoom.
 * Everything is in the rig's own units (his root's frame) unless it says otherwise.
 */

/** A mesh of him, of painted pieces: only what shows. */
const part = (g: T.Object3D, pieces: T.BufferGeometry[], material: Material, kind: 'fabric' | 'paint', name?: string) => meshOf(g, pieces.map((p) => shownOnly(p)), material, kind, name);
/** How much taller than Alison he is: his root is scaled this much all over. */
export const MATIAS_SCALE = 1.06;
/** What the cuys eat out of his hand: the bunch he holds out, and the heap on his barrow (cuy-built's) that he takes it from. */
export const CUY_GREENS = ['#526933', '#60773a', '#455c30', '#6c7f40'];
/** His colours (sRGB), each at or under the figures' HSV saturation 0.55. */
const MATIAS_LOOK = {
  hair: '#3b2c25',
  beard: '#5a4336',
  brows: '#35281f',
  skin: '#e6b68f',
  eyes: '#2b2622',
  teeth: '#fbf4e8',
  shirt: '#5a7a92',
  rib: '#4b687e',
  canvas: '#97a386',
  canvasDark: '#7b8a6d',
  trousers: '#b99f74',
  boots: '#70503b',
  sole: '#45352b',
  // The props: greens; the bass (a muted oxblood body, a cream guard, a maple neck, a dark board); the camera.
  leaf: CUY_GREENS,
  stem: '#93a964',
  twine: '#cbb284',
  bass: '#9b554a',
  guard: '#eee3cd',
  maple: '#cda371',
  board: '#5a4133',
  string: '#c9c0ae',
  metal: '#8d9092',
  pickup: '#37312f',
  camera: '#3c3d41',
  lens: '#23272c',
  lensRing: '#8b9096',
  stick: '#b9bcba',
  // The woven band.
  weave: { ground: '#4a4643', cream: '#eee3cd', crimson: '#a75a50', mustard: '#cea461', teal: '#5c8f8a' },
};

/* ------------------------------------------------------------------ */
/* Small builders: corners, triangles, tubes, slabs                     */
/* ------------------------------------------------------------------ */
/** A corner of a triangle: its place, its normal and its colour, and (the strap's) the row it is on. */
type Corner = { p: T.Vector3; n: T.Vector3; c: T.Color; row?: number };
const vec = (p: readonly number[]) => new T.Vector3(p[0], p[1], p[2]);
const tint = (hex: string, k = 1) => new T.Color(hex).multiplyScalar(k);
/** Triangles gathered into one un-indexed geometry, each turned out (as its corners' normals face). */
function mesher() {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [],
    rows: number[] = [],
    u = new T.Vector3(),
    w = new T.Vector3();
  const m = {
    tri(a: Corner, b: Corner, c: Corner) {
      u.subVectors(b.p, a.p);
      w.subVectors(c.p, a.p);
      u.cross(w);
      if (u.lengthSq() < 1e-18) return;
      const flip = u.dot(a.n) + u.dot(b.n) + u.dot(c.n) < 0;
      for (const k of flip ? [a, c, b] : [a, b, c]) {
        pos.push(k.p.x, k.p.y, k.p.z);
        nor.push(k.n.x, k.n.y, k.n.z);
        col.push(k.c.r, k.c.g, k.c.b);
        rows.push(k.row ?? 0);
      }
    },
    quad(a: Corner, b: Corner, c: Corner, d: Corner) {
      m.tri(a, b, c);
      m.tri(a, c, d);
    },
    /** Each corner's row, in the geometry's order. */
    rows: () => Uint8Array.from(rows),
    geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      return g;
    },
  };
  return m;
}
/** A painted geometry without the triangles whose three corners are all `hidden`, and without those of no size (a lathe's, at its poles). */
function shownOnly(geometry: T.BufferGeometry, hidden: (x: number, y: number, z: number) => boolean = () => false) {
  const p = geometry.getAttribute('position'),
    keep: number[] = [],
    [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, i + k));
    if (![a, b, c].every((v) => hidden(v.x, v.y, v.z)) && b.sub(a).cross(c.sub(a)).lengthSq() > 1e-18) keep.push(i, i + 1, i + 2);
  }
  const g = new T.BufferGeometry(),
    along = geometry.userData.along as Uint8Array | undefined;
  if (along) g.userData.along = Uint8Array.from(keep, (i) => along[i]);
  for (const name of ['position', 'normal', 'color']) {
    const from = geometry.getAttribute(name),
      out = new Float32Array(keep.length * 3);
    keep.forEach((i, k) => out.set([from.getX(i), from.getY(i), from.getZ(i)], k * 3));
    g.setAttribute(name, new T.BufferAttribute(out, 3));
  }
  return g;
}
/** A list's value at t (0..1): a Catmull-Rom through it, held at its ends. */
function along(r: number[], t: number) {
  const m = r.length - 1,
    f = Math.min(m - 1e-9, Math.max(0, t * m)),
    i = Math.floor(f),
    s = f - i,
    r0 = r[Math.max(0, i - 1)],
    r1 = r[i],
    r2 = r[i + 1],
    r3 = r[Math.min(m, i + 2)];
  return r1 + 0.5 * s * (r2 - r0 + s * (2 * r0 - 5 * r1 + 4 * r2 - r3 + s * (3 * (r1 - r2) + r3 - r0)));
}
type Sweep = { c: T.Vector3[]; r: number[]; rings: { p: T.Vector3; n: T.Vector3 }[][]; poles: ({ p: T.Vector3; n: T.Vector3 } | null)[] };
/**
 * A smooth tube along a curve through `spine`, its half-width running through `r` (one a point or
 * fewer), `flat` as thick as it is wide along `up` (round if not given; `up` may turn along it), each end
 * closed round by `caps` rings and a point (none: that end is left open, where it is sunk in something);
 * `lobe` [how many, how deep, how far they twist] gives its section soft lobes, as a lock of hair has
 * strands. Every normal is the surface's own.
 */
function sweep(spine: T.Vector3[], r: number[], o: { radial?: number; steps?: number; flat?: number; up?: V3 | ((u: number) => T.Vector3); caps?: [number | null, number | null]; lobe?: [number, number, number] } = {}): Sweep {
  const curve = new T.CatmullRomCurve3(spine, false, 'centripetal'),
    n = o.steps ?? Math.max(4, spine.length * 2),
    radial = o.radial ?? 8,
    flat = o.flat ?? 1,
    [cap0, cap1] = o.caps ?? [1, 1],
    length = curve.getLength(),
    c: T.Vector3[] = [],
    t: T.Vector3[] = [],
    N: T.Vector3[] = [],
    R: number[] = [];
  const upAt = (u: number) => (typeof o.up === 'function' ? o.up(u) : o.up ? vec(o.up) : null),
    [lobes, deep, twist] = o.lobe ?? [0, 0, 0];
  let last = upAt(0) ?? new T.Vector3(0.3, 1, 0.2).normalize();
  for (let i = 0; i <= n; i++) {
    const q = curve.getPointAt(i / n),
      tt = curve.getTangentAt(i / n),
      up = upAt(i / n) ?? last.clone();
    up.addScaledVector(tt, -up.dot(tt));
    if (up.lengthSq() < 0.02) up.copy(last).addScaledVector(tt, -last.dot(tt));
    up.normalize();
    last = up;
    c.push(q);
    t.push(tt);
    N.push(up);
    R.push(Math.max(1e-4, along(r, i / n)));
  }
  const rings: Sweep['rings'] = [],
    ring = (i: number, lat: number, end: number) => {
      const S = new T.Vector3().crossVectors(N[i], t[i]),
        cl = Math.cos(lat),
        sl = Math.sin(lat),
        i0 = Math.max(0, i - 1),
        i1 = Math.min(n, i + 1),
        slope = lat ? 0 : T.MathUtils.clamp(((R[i1] - R[i0]) * n) / ((i1 - i0) * length), -0.9, 0.9);
      rings.push(
        Array.from({ length: radial }, (_, j) => {
          const a = (TAU * j) / radial,
            w = lobes * a + (twist * i) / n,
            rho = 1 + deep * Math.cos(w),
            turn = -deep * lobes * Math.sin(w),
            x = Math.cos(a),
            y = Math.sin(a),
            p = c[i].clone().addScaledVector(S, R[i] * rho * x * cl).addScaledVector(N[i], R[i] * rho * flat * y * cl).addScaledVector(t[i], R[i] * flat * sl * end),
            nn = S.clone().multiplyScalar((x * rho + y * turn) * cl).addScaledVector(N[i], ((y * rho - x * turn) * cl) / flat).addScaledVector(t[i], lat ? (sl * end) / flat : -slope).normalize();
          return { p, n: nn };
        }),
      );
    };
  for (let k = cap0 ?? 0; k >= 1; k--) ring(0, ((Math.PI / 2) * k) / ((cap0 ?? 0) + 1), -1);
  for (let i = 0; i <= n; i++) ring(i, 0, 1);
  for (let k = 1; k <= (cap1 ?? 0); k++) ring(n, ((Math.PI / 2) * k) / ((cap1 ?? 0) + 1), 1);
  return {
    c,
    r: R,
    rings,
    poles: [
      cap0 === null ? null : { p: c[0].clone().addScaledVector(t[0], -R[0] * flat), n: t[0].clone().negate() },
      cap1 === null ? null : { p: c[n].clone().addScaledVector(t[n], R[n] * flat), n: t[n].clone() },
    ],
  };
}
/** A sweep's triangles, coloured by `colour` (from each corner's place, normal and share of the way along). */
function skin(s: Sweep, colour: (p: T.Vector3, n: T.Vector3, u: number) => T.Color) {
  const m = mesher(),
    last = s.rings.length - 1,
    R = s.rings.map((ring, i) => ring.map((q) => ({ ...q, c: colour(q.p, q.n, i / last) }))),
    [A, B] = s.poles.map((q, k) => q && { ...q, c: colour(q.p, q.n, k) });
  for (let j = 0; j < R[0].length; j++) {
    const k = (j + 1) % R[0].length;
    if (A) m.tri(A, R[0][j], R[0][k]);
    if (B) m.tri(B, R[last][j], R[last][k]);
    for (let i = 0; i < last; i++) m.quad(R[i][j], R[i][k], R[i + 1][k], R[i + 1][j]);
  }
  return m.geometry();
}
/** A grid of corners as triangles: rows of corners, each row closed round if `round`; a cell whose corners are all `null` is left out. */
function patch(rows: (Corner | null)[][], round = false) {
  const m = mesher();
  for (let i = 0; i + 1 < rows.length; i++)
    for (let j = 0; j + (round ? 0 : 1) < rows[i].length; j++) {
      const k = (j + 1) % rows[i].length,
        q = [rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]];
      if (q.every((c): c is Corner => !!c)) m.quad(q[0], q[1], q[2], q[3]);
    }
  return m.geometry();
}
/** The same grid with each corner's normal taken from its neighbours (facing as it faced), so what is raised shades as form; with `edges` its own edges keep the normals they had. */
function formed(rows: Corner[][], round = false, edges = false) {
  const n = rows.length,
    at = (i: number, j: number) => {
      const row = rows[T.MathUtils.clamp(i, 0, n - 1)],
        k = row.length;
      return row[round ? (j + k) % k : T.MathUtils.clamp(j, 0, k - 1)].p;
    },
    normals = rows.map((row, i) =>
      row.map((q, j) => {
        if (edges && (i === 0 || i === n - 1 || (!round && (j === 0 || j === row.length - 1)))) return q.n;
        const v = at(i + 1, j).clone().sub(at(i - 1, j)).cross(at(i, j + 1).clone().sub(at(i, j - 1)));
        return v.lengthSq() < 1e-18 ? q.n : v.normalize().multiplyScalar(v.dot(q.n) < 0 ? -1 : 1);
      }),
    );
  return rows.map((row, i) => row.map((q, j) => ({ ...q, n: normals[i][j] })));
}
/** Points round a closed outline ([x, y]) by a smooth curve through its corners, `n` in all. */
function outline(points: [number, number][], n: number): [number, number][] {
  const curve = new T.CatmullRomCurve3(points.map(([x, y]) => new T.Vector3(x, y, 0)), true, 'centripetal');
  return curve.getSpacedPoints(n).slice(0, n).map((p) => [p.x, p.y]);
}
/**
 * A slab: the outline (in x and y) from z0 to z1, its edges rounded by `round` in `arc` steps; `colour`
 * from each corner's place and normal; without its `back` (and the rounding there) where that is sunk in
 * something or never seen. Un-indexed, painted.
 */
function slab(loop: [number, number][], z0: number, z1: number, round: number, colour: string | ((p: T.Vector3, n: T.Vector3) => string), arc = 2, back = false) {
  const n = loop.length,
    area = loop.reduce((s, [x, y], i) => s + x * loop[(i + 1) % n][1] - loop[(i + 1) % n][0] * y, 0),
    pts = area > 0 ? loop : [...loop].reverse(),
    out = pts.map((_, i) => {
      const [x0, y0] = pts[(i + n - 1) % n],
        [x1, y1] = pts[(i + 1) % n],
        l = Math.hypot(x1 - x0, y1 - y0) || 1;
      return [(y1 - y0) / l, -(x1 - x0) / l];
    }),
    profile: [number, number, number, number][] = []; // inset, z, normal out, normal z
  for (let k = back ? 0 : arc; k <= arc; k++) {
    const a = ((Math.PI / 2) * k) / arc;
    profile.push([round * (1 - Math.sin(a)), back ? z0 + round * (1 - Math.cos(a)) : z0, Math.sin(a), -Math.cos(a)]);
  }
  for (let k = arc; k >= 0; k--) {
    const a = ((Math.PI / 2) * k) / arc;
    profile.push([round * (1 - Math.sin(a)), z1 - round * (1 - Math.cos(a)), Math.sin(a), Math.cos(a)]);
  }
  const paintAt = (p: T.Vector3, nn: T.Vector3) => tint(typeof colour === 'string' ? colour : colour(p, nn)),
    m = mesher(),
    rings = profile.map(([inset, z, a, b]) =>
      pts.map(([x, y], i): Corner => {
        const p = new T.Vector3(x - out[i][0] * inset, y - out[i][1] * inset, z),
          nn = new T.Vector3(out[i][0] * a, out[i][1] * a, b).normalize();
        return { p, n: nn, c: paintAt(p, nn) };
      }),
    );
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) m.quad(rings[k][i], rings[k][(i + 1) % n], rings[k + 1][(i + 1) % n], rings[k + 1][i]);
  for (const [ring, nz] of [[rings[0], -1], [rings[rings.length - 1], 1]] as const) {
    if (nz < 0 && !back) continue;
    const flat = new T.Vector3(0, 0, nz),
      face = ring.map((q) => ({ p: q.p, n: flat, c: paintAt(q.p, flat) }));
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(ring.map((q) => new T.Vector2(q.p.x, q.p.y)), [])) m.tri(face[a], face[b], face[c]);
  }
  return m.geometry();
}
/** A rounded rectangle's outline, w by h about (x, y), its corners r round in k steps. */
function rounded(x: number, y: number, w: number, h: number, r: number, k = 1): [number, number][] {
  const out: [number, number][] = [];
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
    for (let i = 0; i <= k; i++) {
      const a = (Math.PI / 2) * (a0 + i / k);
      out.push([x + sx * (w / 2 - r) + r * Math.cos(a), y + sy * (h / 2 - r) + r * Math.sin(a)]);
    }
  return out;
}

/* ------------------------------------------------------------------ */
/* His head                                                             */
/* ------------------------------------------------------------------ */
/**
 * His head, his own: an egg with a broad, rounded jaw (his face's lower half stands nearly upright,
 * so his smile and his beard are seen from the town's high camera). Its widest ring `y` up, its middle
 * `z` ahead, `r` its half-width and half-depth there; it rises `up` to the crown and falls `down` to the
 * chin's end; its lower half is a fuller curve (`full`, 2 an ellipse) and narrows across by `jaw` and in
 * depth by `tuck` while its middle comes forward by `chin`.
 */
const MATIAS_HEAD = { y: 0.754, z: 0.005, up: 0.15, down: 0.172, r: [0.141, 0.14] as [number, number], jaw: 0.15, tuck: 0.1, chin: 0.02, full: 2.35 };
const headS = (y: number) => T.MathUtils.clamp((y - MATIAS_HEAD.y) / (y < MATIAS_HEAD.y ? MATIAS_HEAD.down : MATIAS_HEAD.up), -1, 1);
function headRing(y: number) {
  const H = MATIAS_HEAD,
    s = headS(y),
    low = s < 0 ? (-s) ** 1.5 : 0,
    p = s < 0 ? H.full : 2;
  return { s, p, mid: H.z + H.chin * low, X: H.r[0] * (1 - H.jaw * low), Z: H.r[1] * (1 - H.tuck * low), q: Math.max(0, 1 - Math.abs(s) ** p) ** (1 / p) };
}
/** How far out a point is on his head's own scale: 1 on its surface, less inside. */
function matiasHeadReach(x: number, y: number, z: number) {
  const R = headRing(y),
    over = y > MATIAS_HEAD.y + MATIAS_HEAD.up || y < MATIAS_HEAD.y - MATIAS_HEAD.down ? 1 + Math.abs(y - MATIAS_HEAD.y) : 0;
  return over || (Math.hypot(x / R.X, (z - R.mid) / R.Z) ** R.p + Math.abs(R.s) ** R.p) ** (1 / R.p);
}
/** A point on his head at azimuth a (0 ahead, + to his left) and height y, and its normal. */
function onHead(a: number, y: number) {
  const R = headRing(y),
    p = new T.Vector3(R.X * R.q * Math.sin(a), y, R.mid + R.Z * R.q * Math.cos(a));
  return { p, n: headNormal(p, a) };
}
function headNormal(p: T.Vector3, a: number) {
  const e = 1e-4,
    f = matiasHeadReach,
    n = new T.Vector3(f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z), f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z), f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e));
  return n.lengthSq() > 1e-12 ? n.normalize() : new T.Vector3(Math.sin(a), 0, Math.cos(a));
}
/** The azimuth of the face's point at x across and height y. */
const azimuth = (x: number, y: number) => {
  const R = headRing(y);
  return Math.asin(T.MathUtils.clamp(x / (R.X * R.q), -1, 1));
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * His beard along the jaw, one side from the middle of his chin to the sideburn: its upper (front) edge
 * and its lower (back) edge, each [azimuth, height]. Its upper edge peaks a little under his lip, runs
 * low along the jaw and turns up in front of the ear into his hair.
 */
const JAW: { top: [number, number][]; foot: [number, number][] } = {
  top: [[0, 0.6625], [0.12, 0.6565], [0.3, 0.654], [0.5, 0.6605], [0.7, 0.6745], [0.88, 0.6935], [1.02, 0.7205], [1.115, 0.759], [1.155, 0.8], [1.165, 0.835]],
  foot: [[0, 0.59], [0.14, 0.59], [0.34, 0.591], [0.57, 0.595], [0.82, 0.605], [1.03, 0.623], [1.21, 0.651], [1.35, 0.7], [1.41, 0.77], [1.41, 0.83]],
};
/** His moustache's line ([x, y] and its half-thickness, his left; mirrored): fuller either side of the middle, its ends thinning out at the corners of his mouth. */
const TACHE: [number, number, number][] = [[0, 0.7035, 0.0092], [0.013, 0.7058, 0.0118], [0.028, 0.7055, 0.0118], [0.042, 0.702, 0.0102], [0.053, 0.697, 0.0082], [0.061, 0.6905, 0.0062]];
/** The tight crop's lower edge, one side: from under the fringe over the temple and the ear, down to the nape. */
const CROP: [number, number][] = [[0.62, 0.856], [0.82, 0.84], [1.0, 0.811], [1.16, 0.776], [1.4, 0.764], [1.64, 0.761], [1.86, 0.732], [2.16, 0.699], [2.6, 0.683], [Math.PI, 0.677]];
/** The crop's lower edge at azimuth a. */
const cropAt = (a: number) => {
  const b = Math.abs(a);
  if (b < CROP[0][0]) return Infinity;
  const i = CROP.findIndex(([q]) => q >= b),
    [a0, y0] = CROP[Math.max(0, i - 1)],
    [a1, y1] = CROP[Math.max(0, i)];
  return i < 1 ? y1 : y0 + ((y1 - y0) * (b - a0)) / (a1 - a0);
};
/** A corner on his head, `out` proud of it. */
const onSkin = (a: number, y: number, out: number, c: T.Color): Corner => {
  const { p, n } = onHead(a, y);
  return { p: p.addScaledVector(n, out), n, c };
};
const both = <V,>(one: V[], flip: (v: V) => V) => [...one.slice(1).reverse().map(flip), ...one],
  mirrored = ([a, y]: [number, number]): [number, number] => [-a, y];
/**
 * His head: skin, and on it his short beard, his moustache and the tight crop of his sides as thin
 * raised shades of it. Each is a shell a few thousandths thick whose rows run along its own edges, and
 * both its form and its colour ease in from the skin's there, so it has a soft, even edge and is never
 * a mask, a sticker or a smudge. (No skin is drawn where the crop or the shirt lies well over it.)
 */
function skinPiece() {
  const L = MATIAS_LOOK,
    base = tint(L.skin),
    dark = tint(L.hair, 0.6),
    n = 20,
    rows = [0.588, 0.606, 0.632, 0.662, 0.695, 0.73, 0.768, 0.806, 0.842, 0.876].map((y) =>
      Array.from({ length: n }, (_, j) => {
        const a = wrap((TAU * (j + 0.5)) / n),
          b = Math.abs(a),
          under = y - cropAt(a);
        // (It goes on a little way under the crop, sunk there so none of it comes through, and nothing is
        // seen between the two. Under the crop and the curls it is dark, so no skin shows between two locks.)
        if (under > 0.09) return null;
        return onSkin(a, y, under > 0.035 ? -0.006 : 0, y > 0.87 || (b > 0.8 && y > 0.85) || (b > 1 && y > 0.8) || (b > 1.9 && y > 0.75) ? dark : base);
      }),
    );
  return patch(rows, true);
}
/** The beard along his jaw: across it, how far from its upper edge, and how much of it is there. */
function beardPiece() {
  const base = tint(MATIAS_LOOK.skin),
    beard = tint(MATIAS_LOOK.beard),
    top = both(JAW.top, mirrored),
    foot = both(JAW.foot, mirrored);
  return patch(
    formed(
      [[0, 0], [0.12, 0.32], [0.28, 0.78], [0.56, 1], [1, 0.92]].map(([w, m]) =>
        top.map((e, i) => {
          // (Fullest on the chin and in front of the ear, a lighter shade along the jaw between them.)
          const full = 1 - 0.3 * smooth(Math.abs(e[0]), 0.3, 0.6) * (1 - smooth(Math.abs(e[0]), 0.9, 1.12));
          return onSkin(T.MathUtils.lerp(e[0], foot[i][0], w), T.MathUtils.lerp(e[1], foot[i][1], w), 0.0062 * m - 0.0026 * (1 - m) ** 4, base.clone().lerp(beard, 0.95 * m * full));
        }),
      ),
      false,
      true,
    ),
  );
}
/** The moustache: along its line, its section a soft mound. */
function tachePiece() {
  const base = tint(MATIAS_LOOK.skin),
    beard = tint(MATIAS_LOOK.beard),
    line = both(TACHE, ([x, y, r]): [number, number, number] => [-x, y, r]),
    n = 12;
  return patch(
    formed(
      [-1, -0.5, 0, 0.5, 1].map((w) =>
        Array.from({ length: n + 1 }, (_, i) => {
          const u = i / n,
            at = (t: number, k: 0 | 1 | 2) => along(line.map((q) => q[k]), T.MathUtils.clamp(t, 0, 1)),
            dx = at(u + 0.01, 0) - at(u - 0.01, 0),
            dy = at(u + 0.01, 1) - at(u - 0.01, 1),
            l = Math.hypot(dx, dy) || 1,
            h = at(u, 2) * 1.28,
            x = at(u, 0) - (dy / l) * h * w,
            y = at(u, 1) + (dx / l) * h * w,
            m = (1 - smooth(Math.abs(w), 0.28, 1)) * smooth(Math.min(u, 1 - u), -0.01, 0.16);
          return onSkin(azimuth(x, y), y, 0.0072 * m - 0.0026 * (1 - m) ** 4, base.clone().lerp(beard, 0.97 * m));
        }),
      ),
      false,
      true,
    ),
  );
}
/** The crop: up from its lower edge, thin at first (the skin shows through a tight cut), then full, to where the curls cover it. */
function cropPiece() {
  const base = tint(MATIAS_LOOK.skin),
    hair = tint(MATIAS_LOOK.hair),
    edge = [...CROP, ...CROP.slice(0, -1).reverse().map(mirrored)];
  return patch(
    formed(
      [
        ...[[0, 0], [0.011, 0.45], [0.028, 0.88], [0.052, 1]].map(([d, m]) => edge.map(([a, y]) => onSkin(a, Math.min(y + d, 0.89), 0.0085 * m - 0.0026 * (1 - m) ** 4, base.clone().lerp(hair, 0.96 * m)))),
        ...[0.5, 1].map((t) => edge.map(([a, y]) => onSkin(a, T.MathUtils.lerp(Math.min(y + 0.052, 0.89), 0.893, t), 0.0079, hair))),
      ],
      false,
      true,
    ),
  );
}
/**
 * A feature drawn on his face: a strip from x0 to x1 between the heights lo(t) and hi(t) (t 0..1
 * across), lying `out` proud of the skin, one flat colour; `sky` turns its
 * shading up toward the light (his smile, which faces down a little, would go grey in his own shade).
 */
function drawn(xs: (t: number) => number, lo: (t: number) => number, hi: (t: number) => number, n: number, colour: string, out = 0.0022, sky = 0) {
  const m = mesher(),
    c = tint(colour),
    at = (x: number, y: number): Corner => {
      const a = azimuth(x, y),
        q = onHead(a, y);
      return { p: q.p.addScaledVector(q.n, out), n: q.n.lerp(new T.Vector3(0, 1, 0), sky).normalize(), c };
    };
  for (let i = 0; i < n; i++) {
    const t0 = i / n,
      t1 = (i + 1) / n;
    m.quad(at(xs(t0), lo(t0)), at(xs(t1), lo(t1)), at(xs(t1), hi(t1)), at(xs(t0), hi(t0)));
  }
  return m.geometry();
}
/** His mouth: a broad smile, its corners `w` out and `up` over its middle, its upper edge's middle `y` up, open `open`. */
const SMILE = { y: 0.683, w: 0.048, up: 0.0165, open: 0.0235 };
/** His eyes (the residents' dark ovals), his thick, gently arched brows and his smile. */
function features() {
  const L = MATIAS_LOOK,
    out: T.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Each eye: an upright oval.
    const ex = 0.0525,
      ey = 0.7705,
      rx = 0.0112,
      ry = 0.0148,
      arc = (t: number) => Math.sin(Math.PI * T.MathUtils.clamp(t, 0.02, 0.98));
    out.push(drawn((t) => s * ex - rx * Math.cos(Math.PI * t), (t) => ey - ry * arc(t), (t) => ey + ry * arc(t), 7, L.eyes));
    // Each brow: from its full inner end, up to a soft arch and well down to a tapered outer end (from
    // the town's high camera a level brow reads as a frown: its outer end lies further round the head).
    const brow = (t: number) => 0.8106 + 0.0066 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)) - 0.0172 * t * t,
      half = (t: number) => 0.0068 * Math.min(1, 0.74 + t * 1.6) * (1 - (0.68 * Math.max(0, t - 0.35)) / 0.65);
    out.push(drawn((t) => s * (0.0265 + 0.0575 * t), (t) => brow(t) - half(t), (t) => brow(t) + half(t), 6, L.brows));
  }
  // The smile: a crescent, open and bright.
  const S = SMILE,
    x = (t: number) => S.w * (2 * t - 1),
    bow = (t: number) => S.up * (2 * t - 1) ** 2,
    gap = (t: number) => S.open * (1 - (2 * t - 1) ** 2) ** 0.75;
  out.push(drawn((t) => x(t) * 1.06, (t) => S.y - 0.002 + bow(t) - gap(t) - 0.0028, (t) => S.y + bow(t) + 0.0022, 12, shade(L.beard, 0.66), 0.0042));
  out.push(drawn((t) => x(t) * 0.94, (t) => S.y + bow(t) - gap(t), (t) => S.y + bow(t) + 0.0003, 12, L.teeth, 0.0056, 0.55));
  return out;
}

/* ------------------------------------------------------------------ */
/* His curls                                                            */
/* ------------------------------------------------------------------ */
/** The dome his curls lie on: over his crown, broad and a little flat on top, as his hair is. */
const DOME = { c: [0, 0.79, 0.002] as V3, r: [0.147, 0.133, 0.147] as V3 };
/**
 * A curl: where its middle lies on the dome (azimuth `a`, 0 ahead and + to his left; `p` down from the
 * crown), the bearing it starts from round its own middle (`dir`, pi/2 the side toward the crown), how
 * far it turns (`turn`, its sign the way), the radius it turns on (`R`, `long` times that down the
 * dome) and its own thickness (`r`), and how high it lies (`h`).
 */
type Curl = { a: number; p: number; dir: number; turn: number; R: number; r: number; h: number; long: number };
function curlSpine(k: Curl) {
  const [cx, cy, cz] = DOME.c,
    [rx, ry, rz] = DOME.r,
    on = (a: number, p: number) => new T.Vector3(Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)),
    m = on(k.a, k.p),
    // Down the dome, and across it to his left.
    down = on(k.a, k.p + 1e-3).sub(m).normalize(),
    across = new T.Vector3().crossVectors(m, down).normalize(),
    n = 7;
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n,
      w = k.dir + k.turn * u,
      R = (k.R * T.MathUtils.lerp(1.15, 0.62, u)) / 0.143,
      d = m.clone().addScaledVector(across, R * Math.cos(w)).addScaledVector(down, -R * k.long * Math.sin(w)).normalize(),
      // The root is down in the mass, the middle rides high, the tip tucks in.
      h = k.h + T.MathUtils.lerp(-0.014, 0, smooth(u, 0, 0.4)) - 0.004 * smooth(u, 0.7, 1),
      nn = new T.Vector3(d.x / rx, d.y / ry, d.z / rz).normalize();
    return new T.Vector3(cx + d.x * rx, cy + d.y * ry, cz + d.z * rz).addScaledVector(nn, h);
  });
}
/**
 * His curls in rows from the brow up, as his hair grows: the fringe over his forehead with the row over
 * the tight sides and round the back, a second row over their roots, a third, and two on the crown. Each
 * is a lock of its own: its root under the row above, a turn of about 240 degrees, one way or the other,
 * and a tapering tip; no two alike in place, size or turn. They stand higher over the brow, as his do.
 */
function curls() {
  const out: Curl[] = [],
    // (n, p, first azimuth, turn radius, thickness, height, length down)
    rows: [number, number, number, number, number, number, number][] = [
      [12, 0.99, 0.1, 0.0262, 0.0236, 0.0028, 1.2],
      [9, 0.68, 0.38, 0.0283, 0.0256, 0.007, 1.13],
      [5, 0.37, 0.05, 0.029, 0.0266, 0.0098, 1.08],
      [2, 0.09, 0.9, 0.0275, 0.0255, 0.0105, 1],
    ];
  rows.forEach(([n, p, a0, R, r, h, long], row) => {
    for (let i = 0; i < n; i++) {
      const noise = (k: number) => {
          const v = Math.sin((row * 31 + i) * 12.9898 + k * 78.233) * 43758.5453;
          return v - Math.floor(v) - 0.5;
        },
        a = wrap(a0 + (TAU * i) / n + noise(1) * 0.16),
        ahead = Math.max(0, Math.cos(a)),
        aside = row ? 0 : Math.sin(a) ** 2,
        way = (i + row) % 2 ? 1 : -1,
        size = 1 + noise(2) * 0.22;
      out.push({ a, p: p + noise(3) * 0.09 - (row ? 0 : 0.085 * ahead ** 2) - 0.07 * aside, dir: Math.PI / 2 + noise(4) * 0.9 - way * 0.25, turn: way * (4.15 + noise(5) * 0.8), R: R * size, r: r * (1 + noise(2) * 0.16), h: h + 0.006 * ahead - 0.005 * aside, long });
    }
  });
  return out;
}
/** The curls as built, a few a step: the painted pieces (the curls, and under them the dark of the mass), and whether a point lies under them. */
function* hairSteps(): Steps<{ pieces: T.BufferGeometry[]; covers: (x: number, y: number, z: number) => boolean }> {
  const L = MATIAS_LOOK,
    sweeps = curls().map((k) => sweep(curlSpine(k), [0.62, 0.92, 1, 1, 0.86, 0.5].map((q) => q * k.r), { radial: 6, steps: 7, caps: [null, 0], lobe: [2, 0.09, 3.2] }));
  yield;
  // The hair's distance field: the nearest curl's surface (each a chain of its rings' middles).
  const reach = sweeps.map(({ c, r }) => {
      const m = c[3].clone().add(c[4]).multiplyScalar(0.5);
      return { m, far: Math.max(...c.map((q, i) => q.distanceTo(m) + r[i])) };
    }),
    field = (x: number, y: number, z: number, skip = -1, k = 1) => {
      let best = 1;
      for (let s = 0; s < sweeps.length; s++) {
        if (s === skip) continue;
        const { m, far } = reach[s];
        if (Math.hypot(x - m.x, y - m.y, z - m.z) - far > best) continue;
        const { c, r } = sweeps[s];
        for (let i = 0; i + 1 < c.length; i++) {
          const P = c[i],
            Q = c[i + 1],
            sx = Q.x - P.x,
            sy = Q.y - P.y,
            sz = Q.z - P.z,
            t = T.MathUtils.clamp(((x - P.x) * sx + (y - P.y) * sy + (z - P.z) * sz) / (sx * sx + sy * sy + sz * sz || 1), 0, 1);
          best = Math.min(best, Math.hypot(x - P.x - sx * t, y - P.y - sy * t, z - P.z - sz * t) - k * (r[i] + (r[i + 1] - r[i]) * t));
        }
      }
      return best;
    },
    [cx, cy, cz] = DOME.c,
    dome = (x: number, y: number, z: number) => (Math.hypot((x - cx) / DOME.r[0], (y - cy) / DOME.r[1], (z - cz) / DOME.r[2]) - 1) * 0.14 + 0.004,
    dark = tint(L.hair, 0.4),
    mid = tint(L.hair),
    light = tint(L.hair, 1.9),
    colour = (p: T.Vector3, n: T.Vector3) => {
      let shut = 0;
      for (const [d, w] of [[0.009, 0.5], [0.024, 0.5]]) {
        const x = p.x + n.x * d,
          y = p.y + n.y * d,
          z = p.z + n.z * d;
        shut += (w * Math.max(0, d - Math.min(field(x, y, z), dome(x, y, z)))) / d;
      }
      shut = Math.min(1, shut);
      return mid.clone().lerp(light, 0.6 * smooth(n.y, 0, 0.95) * (1 - shut)).lerp(dark, smooth(shut, 0.12, 0.85));
    },
    // The dark of the mass, under and between the curls.
    pieces = [paint(new T.SphereGeometry(1, 12, 4, 0, TAU, 0, 0.98).scale(DOME.r[0] - 0.0005, DOME.r[1] - 0.0005, DOME.r[2] - 0.0005).translate(cx, cy, cz), shade(L.hair, 0.42))];
  for (let i = 0; i < sweeps.length; i++) {
    if (i % 3 === 2) yield;
    pieces.push(shownOnly(skin(sweeps[i], colour), (x, y, z) => dome(x, y, z) < 0.0015 || field(x, y, z, i, 0.9) < -0.001));
  }
  return {
    pieces,
    // (Under the dome only where its dark cap is: below it his forehead and the tight crop show.)
    covers: (x, y, z) => field(x, y, z, -1, 0.88) < -0.003 || (y > cy + DOME.r[1] * 0.7 && dome(x, y, z) < -0.004),
  };
}

/* ------------------------------------------------------------------ */
/* His clothes                                                          */
/* ------------------------------------------------------------------ */
/** His torso's half-width at height y: a resident's, a little leaner at the waist (the waistcoat over it brings it back to theirs). */
const girth = (y: number) => torsoAt(y) * (1 - 0.075 * (1 - smooth(y, 0.36, 0.57)));
const PROFILE = [0.27, 0.285, 0.33, 0.365, 0.4, 0.435, 0.47, 0.5, 0.53, 0.56, 0.585, 0.602, 0.618, 0.638].map((y): [number, number] => [girth(y), y]);
/** The torso's surface point at azimuth a and height y, `out` proud of it, and its normal. */
function onTorso(a: number, y: number, out = 0) {
  const e = 0.004,
    r = girth(y),
    dr = (girth(Math.min(0.641, y + e)) - girth(Math.max(0.269, y - e))) / (Math.min(0.641, y + e) - Math.max(0.269, y - e)),
    n = new T.Vector3(Math.sin(a), -dr, Math.cos(a) / DEPTH).normalize();
  return { p: new T.Vector3(r * Math.sin(a), y, r * Math.cos(a) * DEPTH).addScaledVector(n, out), n };
}
/** The height at azimuth a where his head meets his shoulders. */
function crease(a: number) {
  let lo = 0.575,
    hi = 0.64;
  for (let k = 0; k < 20; k++) {
    const m = (lo + hi) / 2,
      { p } = onTorso(a, m);
    if (matiasHeadReach(p.x, p.y, p.z) > 1) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** The waistcoat's front edge from its hem to his neck ([azimuth, height], his left; mirrored), its back's hem and neck, its thickness and its armhole. */
const VEST = {
  front: [[0.27, 0.327], [0.215, 0.342], [0.205, 0.385], [0.205, 0.43], [0.22, 0.47], [0.3, 0.512], [0.47, 0.553], [0.72, 0.59], [1.02, 0.616]] as [number, number][],
  back: [0.322, 0.619],
  thick: 0.013,
  arm: { at: [0.176, 0.588, 0.0] as V3, r: 0.06 },
};
/** How far a point of the torso (azimuth, height) is outside the waistcoat's armhole (negative in it). */
const armhole = (a: number, y: number) => {
  const { p } = onTorso(a, y),
    [x0, y0, z0] = VEST.arm.at;
  return Math.hypot(Math.abs(p.x) - x0, p.y - y0, p.z - z0) - VEST.arm.r;
};
/** The azimuth of the waistcoat's front edge at height y. */
const frontAt = (y: number) => {
  const F = VEST.front,
    i = Math.max(1, F.findIndex((q) => q[1] >= y));
  return y > F[F.length - 1][1] ? F[F.length - 1][0] : F[i - 1][0] + ((F[i][0] - F[i - 1][0]) * Math.max(0, y - F[i - 1][1])) / (F[i][1] - F[i - 1][1]);
};
/** The T-shirt's body over the trousers' waist, its hem a soft edge over them, and the ribbed crew neck closed round his neck; what the waistcoat hides of it left out. */
function* shirtSteps(): Steps<T.BufferGeometry[]> {
  const L = MATIAS_LOOK,
    hidden = (x: number, y: number, z: number) => {
      const a = Math.abs(Math.atan2(x, z / DEPTH));
      return y > 0.35 && y < 0.6 && a > frontAt(y) + 0.1 && armhole(a, y) > 0.012;
    },
    // The neck band: a soft rib, half sunk in the shoulders, from under his jaw to 0.028 down them.
    n = 18,
    radial = 3,
    ring = Array.from({ length: n + 1 }, (_, i) => {
      const a = (TAU * i) / n,
        c = crease(a),
        A = onTorso(a, Math.min(0.64, c + 0.006)),
        B = onTorso(a, c - 0.0145),
        mid = A.p.clone().add(B.p).multiplyScalar(0.5),
        down = B.p.clone().sub(A.p),
        half = down.length() / 2,
        up = A.n.clone().add(B.n).normalize();
      down.normalize();
      return Array.from({ length: radial + 1 }, (_, j): Corner => {
        const w = (Math.PI * (j + 0.35)) / (radial + 0.35),
          nn = down.clone().multiplyScalar(-Math.cos(w)).addScaledVector(up, Math.sin(w) * 1.4).normalize();
        return { p: mid.clone().addScaledVector(down, -Math.cos(w) * half * 1.1).addScaledVector(up, Math.sin(w) * 0.0095 - 0.001), n: nn, c: tint(L.rib) };
      });
    });
  yield;
  return [
    // The trousers' seat, under the hem (closed below, or the sun would shine through him onto the ground).
    paint(lathe([[0, 0.263], [0.128, 0.266], [0.147, 0.29], [0.149, 0.312]], 14).scale(1, 1, DEPTH), L.trousers, [0.26, 0.33, 0.9, 1]),
    shownOnly(paint(lathe([[0.142, 0.297], [0.1545, 0.301], [0.1575, 0.309], [0.1555, 0.326], ...[0.375, 0.43, 0.48, 0.53, 0.575, 0.606].map((y) => [girth(y) + 0.003 * (y < 0.6 ? 1 : 0), y]), [0, 0.642]], 20).scale(1, 1, DEPTH), L.shirt, [0.29, 0.6, 0.88, 1.03]), hidden),
    patch(ring),
  ];
}
/** The torso as a solid for the canvas to lie on: its profile's own distance (0.86 as deep as it is wide). */
function torsoAway(x: number, y: number, z: number) {
  const rho = Math.hypot(x, z / DEPTH);
  let best = 1e9;
  for (let i = 1; i < PROFILE.length; i++) {
    const [r0, y0] = PROFILE[i - 1],
      [r1, y1] = PROFILE[i],
      t = T.MathUtils.clamp(((rho - r0) * (r1 - r0) + (y - y0) * (y1 - y0)) / ((r1 - r0) ** 2 + (y1 - y0) ** 2), 0, 1);
    best = Math.min(best, Math.hypot(rho - r0 - (r1 - r0) * t, y - y0 - (y1 - y0) * t));
  }
  return y > PROFILE[0][1] && rho < girth(y) ? -best : best;
}
/** A patch pocket on the canvas: a soft pad at azimuth a and height y, w by h, with its flap. */
function pocket(a: number, y: number, w: number, h: number, colour: string, flap = true) {
  const { p, n } = onTorso(a, y, VEST.thick),
    turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), n),
    place = (g: T.BufferGeometry) => g.applyQuaternion(turn).translate(p.x, p.y, p.z);
  const pieces = [place(slab(rounded(0, 0, w, h, Math.min(0.01, h * 0.3)), -0.012, 0.0085, 0.006, shade(colour, 0.93), 1))];
  if (flap) pieces.push(place(slab(rounded(0, h * 0.34, w * 1.1, h * 0.36, 0.008), -0.012, 0.0145, 0.006, shade(colour, 0.84), 1)));
  return pieces;
}
/**
 * The keeper's waistcoat: sage canvas, one cloth lying on his torso from one front edge round his back to
 * the other, open down the front over his T-shirt and cut away to his neck, its edges rolled and bound a
 * shade darker, its armholes cut clean; two flapped pockets low on it, a plain one on his chest, a half
 * belt on its back and a seam across his shoulder blades.
 */
function* waistcoatSteps(): Steps<T.BufferGeometry[]> {
  const L = MATIAS_LOOK,
    V = VEST,
    base = tint(L.canvas),
    edge = tint(L.canvasDark),
    rows = [0, 0.028, 0.06, 0.19, 0.34, 0.49, 0.62, 0.74, 0.86, 0.96, 1],
    half = [0, 0.02, 0.046, 0.13, 0.25, 0.4, 0.55, 0.7, 0.85, 1],
    cols = [...half.map((s): [number, number] => [1, s]), ...half.slice(0, -1).reverse().map((s): [number, number] => [-1, s])],
    front = (v: number) => [along(V.front.map((q) => q[0]), v), along(V.front.map((q) => q[1]), v)];
  type Node = { side: number; s: number; v: number; hole: number };
  const node = (side: number, s: number, v: number): Node => {
      const [a, y] = place(s, v);
      return { side, s, v, hole: armhole(a, y) };
    },
    place = (s: number, v: number): [number, number] => {
      const [a0, y0] = front(v);
      return [T.MathUtils.lerp(a0, Math.PI, s), T.MathUtils.lerp(y0, T.MathUtils.lerp(V.back[0], V.back[1], v), smooth(s, 0, 0.35))];
    },
    /** The cloth at a node: how far in from its nearest edge (about, in units) it has rolled up to its thickness. */
    lift = (q: Node) => {
      const d = Math.min(q.s * 0.42, q.v * 0.3, (1 - q.v) * 0.3, q.hole);
      return { d, roll: d <= 1e-4 ? -0.35 : Math.sin((Math.min(1, d / 0.011) * Math.PI) / 2) };
    },
    cloth = (side: number, s: number, v: number, roll: number) => {
      const [a, y] = place(s, v);
      return onTorso(side * a, y, V.thick * roll);
    },
    corner = (q: Node): Corner => {
      const { d, roll } = lift(q),
        at = cloth(q.side, q.s, q.v, roll),
        // (Its normal leans out over a rolled edge, as the bound edge turns under.)
        away = new T.Vector3();
      if (roll < 0.98) {
        const e = 0.012,
          to = (s: number, v: number) => lift(node(q.side, T.MathUtils.clamp(s, 0, 1), T.MathUtils.clamp(v, 0, 1))).roll,
          ds = (to(q.s + e, q.v) - to(q.s - e, q.v)) * V.thick,
          dv = (to(q.s, q.v + e) - to(q.s, q.v - e)) * V.thick,
          S = cloth(q.side, Math.min(1, q.s + e), q.v, 0).p.sub(cloth(q.side, Math.max(0, q.s - e), q.v, 0).p),
          U = cloth(q.side, q.s, Math.min(1, q.v + e), 0).p.sub(cloth(q.side, q.s, Math.max(0, q.v - e), 0).p);
        away.addScaledVector(S, -ds / Math.max(1e-6, S.lengthSq())).addScaledVector(U, -dv / Math.max(1e-6, U.lengthSq()));
        if (away.length() > 1.1) away.setLength(1.1);
      }
      return { p: at.p, n: at.n.clone().add(away).normalize(), c: base.clone().lerp(edge, 1 - smooth(d, 0.008, 0.017)).multiplyScalar(T.MathUtils.lerp(0.9, 1.03, smooth(at.p.y, 0.32, 0.6))) };
    },
    m = mesher(),
    grid = rows.map((v) => cols.map(([side, s]) => node(side, s, v)));
  for (let i = 0; i + 1 < grid.length; i++) {
    if (i % 3 === 0) yield;
    for (let j = 0; j + 1 < cols.length; j++) {
      // (Each triangle cut where the armhole's edge crosses it.)
      const q = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]];
      for (const tri of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
        const poly: Node[] = [];
        tri.forEach((a, k) => {
          const b = tri[(k + 1) % 3];
          if (a.hole >= 0) poly.push(a);
          if (a.hole >= 0 !== b.hole >= 0) {
            const f = a.hole / (a.hole - b.hole);
            poly.push({ side: a.s === 1 ? b.side : a.side, s: a.s + (b.s - a.s) * f, v: a.v + (b.v - a.v) * f, hole: 0 });
          }
        });
        const c = poly.map(corner);
        for (let k = 1; k + 1 < c.length; k++) m.tri(c[0], c[k], c[k + 1]);
      }
    }
  }
  yield;
  // The yoke: a seam across his shoulder blades, a low ridge of three rows.
  const seam = Array.from({ length: 9 }, (_, i) => {
    const a = 2.12 + (2.04 * i) / 8,
      y = 0.548 - 0.012 * Math.sin((Math.PI * i) / 8);
    return [-1, 0, 1].map((k): Corner => {
      const q = onTorso(a, y + 0.0075 * k, V.thick + (k ? -0.001 : 0.0062));
      return { p: q.p, n: q.n.clone().add(new T.Vector3(0, 0.75 * k, 0)).normalize(), c: edge };
    });
  });
  return [
    m.geometry(),
    patch(seam),
    ...[-1, 1].flatMap((k) => pocket(k * 0.66, 0.392, 0.082, 0.072, L.canvas)),
    ...pocket(0.64, 0.508, 0.052, 0.048, L.canvas, false),
    ...pocket(Math.PI, 0.405, 0.12, 0.026, L.canvasDark, false),
  ];
}

/* ------------------------------------------------------------------ */
/* His props                                                            */
/* ------------------------------------------------------------------ */
/**
 * His props, each a group in his root (the strap in the bass's), hidden until a pose shows it: the
 * greens (held by their stems, long along +z), the bass (its body's middle its origin, its neck along +x,
 * its strings' side +y up when he plays, its face +z), its strap (with his fingers on its neck and
 * strings, all in the bass's frame) and the camera on its stick (held where its origin is, long along +y).
 */
type MatiasProps = { greens: T.Group; bass: T.Group; strap: T.Group; camera: T.Group };
/**
 * A prop's mesh whose vertices a pose moves on the mesh itself (movePieces), as Alison's water is: `piece`
 * says which of its pieces a vertex belongs to, `row` (the strap's) which of its rows. Each corner is a
 * vertex once, but for those of another piece or row; and indexed, the mesh keeps its vertices, in this
 * order, through batching.
 */
function moving(g: T.Group, pieces: T.BufferGeometry[], material: Material, kind: 'fabric' | 'paint') {
  const m = meshOf(g, pieces, material, kind, g.name),
    of = pieces.flatMap((p, i) => Array.from({ length: p.getAttribute('position').count }, (_, k) => i * 256 + ((p.userData.along as Uint8Array | undefined)?.[k] ?? 0))),
    { geometry, first } = weldedApart(m.geometry, of);
  m.geometry = geometry;
  g.userData.rest = Float32Array.from(geometry.getAttribute('position').array);
  g.userData.piece = Uint8Array.from(first, (c) => of[c] >> 8);
  g.userData.row = Uint8Array.from(first, (c) => of[c] & 255);
}
const corner = new T.Vector3();
/** (And the way it faces, for a prop whose pieces turn.) */
const facing = new T.Vector3();
/**
 * Move a prop's vertices for `now` (the numbers its shape depends on: nothing is done while they stay the
 * same): `place` takes each from where it rests, given its piece and its row; and turns its normal, if the prop
 * keeps those (`userData.faces`).
 */
export function movePieces(g: T.Object3D, now: number[], place: (p: T.Vector3, piece: number, row: number, n: T.Vector3) => void) {
  const mesh = g.children.find((c): c is T.Mesh => c instanceof T.Mesh),
    rest = g.userData.rest as Float32Array | undefined,
    { piece, row, faces, wide = 0 } = g.userData as { piece: Uint8Array; row: Uint8Array; faces?: Float32Array; wide?: number };
  if (!mesh || !rest) return;
  const at = mesh.geometry.getAttribute('position') as T.BufferAttribute,
    turns = mesh.geometry.getAttribute('normal') as T.BufferAttribute,
    was = mesh.userData.now as number[] | undefined;
  if (at.count * 3 !== rest.length || (was && was.every((v, i) => v === now[i]))) return;
  // (The mesh as built holds every vertex at rest, its widest but for `wide`: the bounds it is culled by stay those.)
  if (!was) {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    mesh.geometry.boundingSphere!.radius += wide;
  }
  for (let i = 0; i < at.count; i++) {
    if (faces) facing.fromArray(faces, i * 3);
    place(corner.fromArray(rest, i * 3), piece[i], row[i], facing);
    at.setXYZ(i, corner.x, corner.y, corner.z);
    if (faces) turns.setXYZ(i, facing.x, facing.y, facing.z);
  }
  at.needsUpdate = true;
  if (faces) turns.needsUpdate = true;
  mesh.userData.now = now;
}
/**
 * How a hand holds a bar of a prop, in the prop's frame: the bar's middle there (`at`), the way it runs
 * (`bar`), the way from it to the palm (`palm`) and its half-thickness (`r`); the hand's centre is then
 * `r` and PALM off the bar toward the palm, the closed fingers going round the bar's far side.
 */
export type Hold = { at: V3; bar: V3; palm: V3; r: number; way: 1 | -1 };
const PALM = 0.018;
export const MATIAS_HOLDS: Record<'greens' | 'camera' | 'neck', Hold> = {
  greens: { at: [0, 0, 0], bar: [0, 0, 1], palm: [-0.994, -0.109, 0], r: 0.036, way: 1 },
  camera: { at: [0, 0, 0], bar: [0, 1, 0], palm: [-0.318, 0, -0.948], r: 0.037, way: -1 },
  // (Where the neck is held at rest: 0.305 up it; his hand goes up and down it as he plays.)
  neck: { at: [0.305, 0, 0.014], bar: [1, 0, 0], palm: [0, -0.756, -0.655], r: 0.037, way: -1 },
};
/** The hand's centre at a hold, in the prop's frame. */
export const palmOf = (h: Hold): V3 => [0, 1, 2].map((i) => h.at[i] + h.palm[i] * (h.r + PALM)) as V3;
/** The hand's centre over the strings as he plucks them, in the bass's frame. */
export const MATIAS_PLUCK: V3 = [-0.034, 0.046, 0.086];
/** A mitten's fingers closed round a bar: one soft band from the palm round the bar's far side, and the thumb over it from the other. */
function fingers(h: Hold) {
  const at = vec(h.at),
    d = vec(h.bar).normalize(),
    q = vec(h.palm),
    s = new T.Vector3().crossVectors(d, q).multiplyScalar(h.way),
    round = (a: number, out: number, shift: number) => at.clone().addScaledVector(q, Math.cos(a) * out).addScaledVector(s, Math.sin(a) * out).addScaledVector(d, shift),
    flesh = tint(MATIAS_LOOK.skin),
    band = (a0: number, a1: number, wide: number[], shift: number, flat: number, steps: number) =>
      skin(sweep(Array.from({ length: 6 }, (_, i) => round(a0 + ((a1 - a0) * i) / 5, h.r + 0.0125, shift)), wide, { radial: 5, steps, caps: [null, 0], flat, up: (u) => round(a0 + (a1 - a0) * u, 1, 0).sub(at) }), () => flesh.clone()),
    m = [band(0.35, 3.75, [0.036, 0.038, 0.037, 0.034, 0.027], 0, 0.42, 6), band(-0.4, -2.35, [0.021, 0.022, 0.019], 0.012, 0.72, 3)];
  return joined(m);
}
/** Painted, un-indexed geometries as one (their corners' rows too, if any has them). */
function joined(list: T.BufferGeometry[]) {
  const g = new T.BufferGeometry();
  if (list.some((p) => p.userData.along)) g.userData.along = Uint8Array.from(list.flatMap((p) => Array.from((p.userData.along as Uint8Array | undefined) ?? new Uint8Array(p.getAttribute('position').count))));
  for (const name of ['position', 'normal', 'color']) {
    const out = new Float32Array(list.reduce((n, p) => n + p.getAttribute(name).count * 3, 0));
    let k = 0;
    for (const p of list) {
      out.set(p.getAttribute(name).array as Float32Array, k);
      k += p.getAttribute(name).count * 3;
    }
    g.setAttribute(name, new T.BufferAttribute(out, 3));
  }
  return g;
}
/** The bass's body as a bass's is: two horns, the upper the longer, and an offset waist. Its tail at 0, its long axis x, 1 long. */
const BODY: [number, number][] = [
  [0, 0.02], [0.045, 0.24], [0.2, 0.34], [0.36, 0.305], [0.5, 0.25], [0.64, 0.275], [0.8, 0.34], [0.955, 0.345], [1.0, 0.275], [0.91, 0.19], [0.83, 0.11],
  [0.8, 0], [0.785, -0.12], [0.84, -0.2], [0.895, -0.285], [0.85, -0.345], [0.72, -0.325], [0.55, -0.265], [0.42, -0.26], [0.28, -0.33], [0.15, -0.37], [0.03, -0.26],
];
/** The bass (rig units): its body `long`, its `tail` behind its middle, `thick`; its neck to `neck` and its head to `head` ahead of it. */
export const BASS = { long: 0.31, tail: -0.135, thick: 0.07, neck: 0.42, head: 0.555 };
/** The bass, its back (against him, or on the bench) left open. */
function bassPieces() {
  const L = MATIAS_LOOK,
    B = BASS,
    at = ([x, y]: [number, number]): [number, number] => [B.tail + x * B.long, y * B.long],
    h = B.thick / 2,
    guard: [number, number][] = [[0.8, 0.13], [0.835, -0.02], [0.79, -0.18], [0.66, -0.22], [0.5, -0.17], [0.36, -0.2], [0.22, -0.27], [0.17, -0.2], [0.25, -0.07], [0.42, -0.02], [0.56, 0.1], [0.68, 0.17]],
    peg = (r: number, tall: number) => lathe([[r, 0], [r * 0.93, tall * 0.8], [0, tall]], 7);
  return [
    slab(outline(BODY.map(at), 30), -h, h, 0.02, (_, n) => (n.z > 0.5 ? L.bass : shade(L.bass, 0.88)), 2),
    slab(outline(guard.map(at), 18), h - 0.004, h + 0.006, 0.004, L.guard, 1),
    // The neck, its board dark, and the strings as two pale bands down it to the bridge.
    slab(rounded((0.09 + B.neck) / 2, 0, B.neck - 0.09, 0.07, 0.012), -0.022, 0.05, 0.016, (_, n) => (n.z > 0.6 ? L.board : L.maple), 2, true),
    ...[-0.0145, 0.0145].map((y) => {
      const m = mesher(),
        x0 = B.tail + 0.05,
        x1 = B.neck,
        c = tint(L.string),
        row = (x: number): Corner[] => [[-0.00775, 0.049, -0.9], [-0.0055, 0.0555, -0.35], [0.0055, 0.0555, 0.35], [0.00775, 0.049, 0.9]].map(([dy, z, n]) => ({ p: new T.Vector3(x, y + dy, z), n: new T.Vector3(0, n, 1).normalize(), c })),
        [a, b] = [row(x0), row(x1)];
      for (let k = 0; k < 3; k++) m.quad(a[k], a[k + 1], b[k + 1], b[k]);
      return m.geometry();
    }),
    slab(rounded(0.018, 0, 0.052, 0.086, 0.01), h, 0.049, 0.007, L.pickup, 1),
    slab(rounded(B.tail + 0.047, 0, 0.044, 0.08, 0.008), h, 0.052, 0.006, L.metal, 1),
    // The headstock, its tuners two and two chunky lugs on its upper edge, and two knobs on the body.
    slab(outline([[B.neck - 0.02, 0.034], [B.neck + 0.03, 0.05], [B.neck + 0.09, 0.056], [B.head, 0.04], [B.head + 0.005, 0.004], [B.neck + 0.09, -0.03], [B.neck + 0.03, -0.038], [B.neck - 0.02, -0.034]], 14), -0.028, 0.042, 0.014, L.maple, 1, true),
    ...[0.032, 0.08].map((x) => paint(peg(0.02, 0.036).translate(B.neck + x, 0.046, 0.005), L.metal)),
    ...[[-0.062, -0.085], [-0.022, -0.078]].map(([x, y]) => paint(peg(0.0145, 0.02).rotateX(Math.PI / 2).translate(x, y, h + 0.002), L.metal)),
  ];
}
/** The greens' blades: each its bearing across (radians), its rise, its length, how far its tip droops, its half-width, its green; and how far along it its rows of corners are, the last its tip. */
const BLADES: readonly (readonly [turn: number, rise: number, long: number, droop: number, wide: number, green: number])[] = [
  [0.02, 0.2, 0.4, 0.13, 0.036, 0],
  [-0.26, 0.12, 0.38, 0.12, 0.035, 1],
  [0.3, 0.13, 0.37, 0.11, 0.035, 1],
  [-0.13, 0.03, 0.36, 0.07, 0.036, 2],
  [0.16, 0.02, 0.35, 0.06, 0.036, 2],
  [-0.48, 0.05, 0.32, 0.09, 0.034, 0],
  [0.52, 0.06, 0.31, 0.09, 0.034, 3],
  [-0.04, -0.12, 0.31, 0.02, 0.034, 0],
];
const BLADE_ROWS = [0.05, 0.27, 0.48, 0.67, 0.84, 0.95, 1];
export const LEAVES = BLADES.length;
/** The middle of blade `k`, `u` of the way along it. */
function bladeAt(k: number, u: number, into = new T.Vector3()) {
  const [turn, rise, long, droop] = BLADES[k],
    out = -0.02 + (long + 0.02) * u;
  return into.set(Math.sin(turn) * out, rise * long * u * 1.6 - droop * u ** 2.4 * 1.5, Math.cos(turn) * out);
}
const [b0, b1] = [new T.Vector3(), new T.Vector3()];
/** A corner of the greens with their blades bitten off, `left(k)` of each one's length still there (`row`: whose corner it is, movePieces'): it goes back along its blade, as wide as it was. */
export function bitten(p: T.Vector3, row: number, left: (k: number) => number) {
  if (!row) return p;
  const k = (row - 1) >> 3,
    u = BLADE_ROWS[(row - 1) & 7];
  return p.add(bladeAt(k, u * left(k), b0)).sub(bladeAt(k, u, b1));
}
/**
 * The greens: long blades from the stems in his hand, each a leaf with a fold down its middle, widest
 * past its middle and running out to a soft point, arching over at the ends; darker ones behind, tied
 * with twine just ahead of his hand.
 */
function greensPieces() {
  const L = MATIAS_LOOK,
    m = mesher();
  for (const [blade, [turn, , , , wide, green]] of BLADES.entries()) {
    const n = 6,
      leaf = tint(L.leaf[green]),
      stem = tint(L.stem),
      side = new T.Vector3(Math.cos(turn), 0, -Math.sin(turn)),
      up = new T.Vector3(0, 1, 0),
      line = (u: number) => bladeAt(blade, u),
      // Its section: the two edges, the fold's ridge over them and the under side, a shade deeper.
      rows = Array.from({ length: n }, (_, i) => {
        const u = BLADE_ROWS[i],
          p = line(u),
          t = line(u + 0.01).sub(p).normalize(),
          rise1 = up.clone().addScaledVector(t, -up.dot(t)).normalize(),
          w = wide * (u < 0.62 ? T.MathUtils.lerp(0.42, 1, smooth(u, 0.02, 0.62)) : Math.sqrt(1 - ((u - 0.62) / 0.38) ** 2) ** 0.9),
          c = stem.clone().lerp(leaf, smooth(u, 0.08, 0.34)),
          at = (k: number, lift: number, face: number, lean: number, tone: number): Corner => ({ p: p.clone().addScaledVector(side, k * w).addScaledVector(rise1, lift), n: rise1.clone().multiplyScalar(face).addScaledVector(side, lean).normalize(), c: c.clone().multiplyScalar(tone), row: blade * 8 + i + 1 });
        return { w, top: [at(-1, 0.011, 1, 0.28, 0.98), at(0, 0.0075, 1, 0, 1.12), at(1, 0.011, 1, -0.28, 0.98)], low: [at(-1, 0.011, -1, -0.3, 0.78), at(0, -0.0085, -1, 0, 0.72), at(1, 0.011, -1, 0.3, 0.78)] };
      }),
      end = line(1),
      tip = (face: number, tone: number): Corner => ({ p: end, n: new T.Vector3(0, face, 0), c: leaf.clone().multiplyScalar(tone), row: blade * 8 + n + 1 });
    for (const [face, tone] of [['top', 1], ['low', 0.76]] as const) {
      for (let i = 0; i + 1 < n; i++) for (let j = 0; j < 2; j++) m.quad(rows[i][face][j], rows[i][face][j + 1], rows[i + 1][face][j + 1], rows[i + 1][face][j]);
      for (let j = 0; j < 2; j++) m.tri(rows[n - 1][face][j], rows[n - 1][face][j + 1], tip(face === 'top' ? 1 : -1, tone));
    }
  }
  const blades = m.geometry();
  blades.userData.along = m.rows();
  return [
    blades,
    paint(lathe([[0, -0.055], [0.028, -0.055], [0.036, -0.044], [0.036, 0.02], [0.03, 0.05]], 8).rotateX(Math.PI / 2), L.stem, [-0.04, 0.04, 0.9, 1.03]),
    paint(lathe([[0.034, 0.042], [0.0465, 0.049], [0.0465, 0.061], [0.034, 0.068]], 9).rotateX(Math.PI / 2), L.twine),
  ];
}
/**
 * The camera on its stick: a pale, slim stick (0.07 through) with a dark grip, a collar, and on it a small
 * upright camera, wider than the stick, with a big round lens on its front and its back (it sees all round
 * him), no logo. Its origin the grip, its long axis y; the stick slides into the grip (`draw`: how far)
 * and the camera with it, so that it goes in his waistcoat.
 */
export const CAMERA = { long: 0.3, draw: 0.215, body: [0.122, 0.172, 0.082] as V3 };
function cameraPieces() {
  const L = MATIAS_LOOK,
    C = CAMERA,
    [w, h, d] = C.body,
    y = C.long + h / 2;
  return {
    grip: paint(lathe([[0, -0.085], [0.031, -0.085], [0.0385, -0.075], [0.0385, 0.052], [0.0355, 0.056]], 10), shade(L.camera, 1.15)),
    stick: paint(lathe([[0.0355, 0.03], [0.0355, C.long - 0.026]], 10), L.stick),
    head: joined([
      paint(lathe([[0.0355, C.long - 0.03], [0.046, C.long - 0.022], [0.046, C.long + 0.006]], 10), shade(L.camera, 1.15)),
      slab(rounded(0, y, w, h, 0.042, 3), -d / 2, d / 2, 0.022, L.camera, 2, true),
      ...[-1, 1].map((s) =>
        paint(lathe([[0.047, -0.004], [0.045, 0.008], [0.0375, 0.009], [0.021, 0.0225], [0, 0.0255]], 12).rotateX((s * Math.PI) / 2).translate(0, y + 0.028, (s * d) / 2), (p) => {
          const r = Math.hypot(p.x, p.y - y - 0.028);
          return r > 0.037 ? L.lensRing : r > 0.015 && r < 0.03 && p.x < -0.004 && p.y > y + 0.034 ? shade(L.lensRing, 1.25) : L.lens;
        }),
      ),
    ]),
  };
}
/** How he holds the bass as he plays, in his body's frame (his torso's, upright): its place and its turn. Its neck goes up to his left and a little ahead, its face tipped up. */
export const MATIAS_PLAYS = { at: [-0.045, 0.4853, 0.1828] as V3, turn: [-0.1479, -0.0601, 0.1261, 0.9791] as [number, number, number, number] };
/** The strap's rows (its corners carry the row they are on); and the middle of each, in the bass's frame, and how it is turned: its x across the band, its y the way its pattern faces, its z back along it. */
export const STRAP_ROWS = 30;
/**
 * The bass's woven strap as he wears it, in the bass's frame: a band 0.078 wide from the upper horn over his
 * left shoulder, across his back and round his right side to the tail, lying on what is under it. A
 * charcoal ground between crimson edges, and up and down it a cream stair with mustard or teal under it by
 * turns: flat cells, so it is a weave and never a print. On its back, seen when it hangs, the colours without
 * the stair.
 */
function* strapSteps(): Steps<{ piece: T.BufferGeometry; middles: T.Vector3[]; turns: T.Quaternion[] }> {
  const W = MATIAS_LOOK.weave,
    B = BASS,
    frame = new T.Matrix4().compose(vec(MATIAS_PLAYS.at), new T.Quaternion(...MATIAS_PLAYS.turn).normalize(), new T.Vector3(1, 1, 1)),
    back = frame.clone().invert(),
    on = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyMatrix4(frame),
    way = (x: number, y: number, z: number) => new T.Vector3(x, y, z).transformDirection(frame),
    lay = (a: number, y: number) => onTorso(a, y, VEST.thick + 0.004),
    path = [
      { p: on(B.tail + 0.9 * B.long, 0.29 * B.long, 0.034), n: way(0, 0, 1) },
      { p: on(B.tail + 0.93 * B.long, 0.4 * B.long, 0.004), n: way(0, 0.8, 0.6) },
      lay(0.72, 0.588),
      lay(1.2, 0.609),
      lay(1.85, 0.609),
      lay(2.4, 0.588),
      lay(2.95, 0.54),
      lay(3.5, 0.485),
      lay(4.05, 0.44),
      lay(4.55, 0.416),
      { p: new T.Vector3(-0.176, 0.42, 0.07), n: new T.Vector3(-1, 0.1, 0) },
      { p: on(B.tail + 0.004, 0, -0.018), n: way(-1, 0, -0.15) },
    ],
    /** A corner laid on his torso where the band comes near it. */
    settle = (p: T.Vector3, up: T.Vector3) => {
      const d = torsoAway(p.x, p.y, p.z),
        e = 2e-3,
        g = new T.Vector3(torsoAway(p.x + e, p.y, p.z) - torsoAway(p.x - e, p.y, p.z), torsoAway(p.x, p.y + e, p.z) - torsoAway(p.x, p.y - e, p.z), torsoAway(p.x, p.y, p.z + e) - torsoAway(p.x, p.y, p.z - e)).normalize(),
        near = 1 - smooth(d, 0.045, 0.085);
      return { p: p.addScaledVector(g, (VEST.thick + 0.004 - d) * near), n: up.clone().lerp(g, near).normalize() };
    },
    curve = new T.CatmullRomCurve3(path.map((q) => q.p), false, 'centripetal'),
    n = STRAP_ROWS,
    wide = 6,
    half = 0.039,
    m = mesher(),
    rows = Array.from({ length: n + 1 }, (_, i) => {
      const u = i / n,
        p = curve.getPointAt(u),
        t = curve.getTangentAt(u),
        f = curve.getUtoTmapping(u, 0) * (path.length - 1),
        k = Math.min(path.length - 2, Math.floor(f)),
        up = path[k].n.clone().lerp(path[k + 1].n, smooth(f - k, 0, 1));
      up.addScaledVector(t, -up.dot(t)).normalize();
      return { i, p, up, s: new T.Vector3().crossVectors(t, up) };
    }),
    stair = [1, 2, 3, 4, 3, 2];
  type Row = (typeof rows)[number];
  const at = (R: Row, x: number, lift: number, c: T.Color): Corner => {
    const q = settle(R.p.clone().addScaledVector(R.s, x), R.up);
    return { p: q.p.addScaledVector(q.n, lift).applyMatrix4(back), n: q.n.transformDirection(back), c, row: R.i };
  };
  for (let i = 0; i < n; i++) {
    if (i % 10 === 0) yield;
    const A = rows[i],
      B = rows[i + 1],
      h = stair[i % 6],
      fill = Math.floor(i / 6) % 2 ? W.teal : W.mustard,
      // Cells of one colour across are one quad.
      cells = Array.from({ length: wide }, (_, j) => (j === 0 || j === wide - 1 ? W.crimson : j === h ? W.cream : j < h ? fill : W.ground));
    for (let j = 0, k = 1; j < wide; j = k++) {
      while (k < wide && cells[k] === cells[j]) k++;
      const c = tint(cells[j]),
        x0 = -half + (2 * half * j) / wide,
        x1 = -half + (2 * half * k) / wide;
      m.quad(at(A, x0, 0.009, c), at(A, x1, 0.009, c), at(B, x1, 0.009, c), at(B, x0, 0.009, c));
    }
    for (const s of [-1, 1]) {
      const q = (R: Row, l: number): Corner => ({ ...at(R, s * half, l, tint(W.crimson, 0.8)), n: R.s.clone().multiplyScalar(s).transformDirection(back) });
      m.quad(q(A, 0.009), q(A, -0.004), q(B, -0.004), q(B, 0.009));
    }
    const under = (R: Row, j: number, hex: string): Corner => {
      const c = at(R, half * (j - 1.5) * 2 / 3, -0.004, tint(hex, 0.9));
      return { ...c, n: c.n.negate() };
    };
    for (const [j, hex] of [W.crimson, h > 2 ? fill : W.ground, W.crimson].entries()) m.quad(under(A, j, hex), under(A, j + 1, hex), under(B, j + 1, hex), under(B, j, hex));
  }
  const g = m.geometry();
  g.userData.along = m.rows();
  return {
    piece: g,
    middles: rows.map((R) => at(R, 0, 0.004, tint(W.crimson)).p),
    turns: rows.map((R) => new T.Quaternion().setFromRotationMatrix(back.clone().multiply(new T.Matrix4().makeBasis(R.s, R.up, new T.Vector3().crossVectors(R.s, R.up))).setPosition(0, 0, 0))),
  };
}
/** Each piece of his moving props, by its number in its mesh. */
export const PIECES = { greens: { fist: 0, leaves: 1 }, camera: { fist: 0, grip: 1, stick: 2, head: 3 }, strap: { neck: 0, pluck: 1, band: 2 } } as const;

/* ------------------------------------------------------------------ */
/* His figure                                                           */
/* ------------------------------------------------------------------ */
/** The shared rig's joints, and his neck's: his head turns on it (in his body, its pivot NECK). */
type MatiasJoints = FigureJoints & { head: T.Object3D };
/** Where his head turns: in his collar, over the middle of his shoulders. */
const NECK: V3 = [0, 0.625, 0.005];
/** His figure: his root (scaled MATIAS_SCALE), the joints in it, and his props. */
export type MatiasFigure = { root: T.Group; joints: MatiasJoints; props: MatiasProps };
/**
 * His figure in steps, his root scaled MATIAS_SCALE: the shared rig's joints at its pivots, in his own
 * look. Returns `{ root, joints, props }` as createAlison and createFilip do, standing at ease, his props
 * hidden. Batched part by part he is fifteen meshes, his props' four and his head's two with him.
 */
export function* createMatiasSteps(material: Material): Steps<MatiasFigure> {
  const L = MATIAS_LOOK,
    root = new T.Group(),
    body = new T.Group(),
    neck = new T.Group(),
    /** A mesh of his head: made where it is on him, and turned about his neck. */
    onNeck = (pieces: T.BufferGeometry[], kind: 'fabric' | 'paint', name: string) => part(neck, pieces, material, kind, name).position.set(-NECK[0], -NECK[1], -NECK[2]);
  root.name = 'matias';
  root.scale.setScalar(MATIAS_SCALE);
  body.name = 'body';
  root.add(body);
  neck.name = 'head';
  neck.position.set(...NECK);
  body.add(neck);
  const cloth = yield* shirtSteps();
  yield;
  cloth.push(...(yield* waistcoatSteps()));
  yield;
  part(body, cloth, material, 'fabric', 'matias-cloth');
  yield;
  const hair = yield* hairSteps();
  onNeck(hair.pieces, 'fabric', 'matias-hair');
  yield;
  // His face: the skin less what the hair covers, the beard, the moustache and the crop on it, his eyes,
  // brows and smile drawn on it, and his nose and ears set in it. (What is in his collar shows as he nods.)
  const shows = (g: T.BufferGeometry) => shownOnly(g, hair.covers),
    face = [shows(skinPiece())];
  yield;
  face.push(shows(beardPiece()), tachePiece());
  yield;
  face.push(shows(cropPiece()), ...features());
  yield;
  const nose = onHead(0, 0.7295),
    sunk = (x: number, y: number, z: number) => matiasHeadReach(x, y, z) < 0.97;
  face.push(shownOnly(paint(blob([0.0235, 0.0205, 0.0215], [0, 0.7295, nose.p.z - 0.005], 9), shade(L.skin, 0.96)), sunk));
  for (const s of [-1, 1]) face.push(shownOnly(paint(blob([0.03, 0.042, 0.032], [s * 0.129, 0.744, 0.0], 9, [0, 0, s * -0.1]), (p) => (Math.abs(p.x) > 0.1515 ? shade(L.skin, 0.99) : shade(L.skin, 0.92))), sunk));
  onNeck(face, 'paint', 'matias-face');
  yield;
  const legs: T.Object3D[] = [],
    knees: T.Object3D[] = [],
    arms: T.Object3D[] = [],
    elbows: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    // The legs: khaki to the boot's top; the boot a shaft, a rounded toe and a darker welted sole.
    const hip = new T.Group();
    hip.name = side < 0 ? 'leg-left' : 'leg-right';
    hip.position.set(side * 0.065, HIP, 0);
    root.add(hip);
    part(hip, [paint(lathe([[0.05, 0.027], [THIGH_R, 0.0], [0.061, -0.07], [0.0575, -0.14], [0.034, -0.166], [0, -0.172]], 10), L.trousers, [-0.17, 0.02, 0.93, 1.02])], material, 'fabric');
    const knee = new T.Group();
    knee.name = 'knee';
    knee.position.y = -0.14;
    hip.add(knee);
    const foot = blob([0.058, 0.044, 0.09], [0, 0, 0], 10),
      fp = foot.getAttribute('position');
    for (let i = 0; i < fp.count; i++) if (fp.getY(i) < 0) fp.setY(i, fp.getY(i) * 0.8); // the rig's flatter sole
    foot.computeVertexNormals();
    foot.translate(0, -0.135, 0.025);
    part(knee, [
      paint(lathe([[0, 0.024], [0.034, 0.02], [0.0555, 0.004], [0.0545, -0.036], [0.0595, -0.06], [0.047, -0.068]], 10), (p) => (p.y < -0.046 ? shade(L.trousers, 0.84) : L.trousers), [-0.06, 0.02, 0.9, 0.96]),
      paint(lathe([[0.0505, -0.062], [0.0485, -0.1], [0.05, -0.125]], 10), shade(L.boots, 0.94)),
      paint(foot, (p) => (p.y < -0.153 ? L.sole : L.boots)),
    ], material, 'fabric', 'shoe');
    // The arms: a short T-shirt sleeve with its hem, then his bare arm and hand, its thumb forward and in.
    const arm = new T.Group();
    arm.name = side < 0 ? 'arm-left' : 'arm-right';
    arm.position.set(side * SHOULDER.x, SHOULDER.y, 0);
    arm.rotation.z = side * 0.12;
    root.add(arm);
    part(arm, [
      paint(lathe([[0, 0.047], [0.028, 0.0425], [0.047, 0.028], [0.0562, 0.004], [0.056, -0.04], [0.0575, -0.071], [0.0535, -0.0785], [0.042, -0.079]], 12), (p) => (p.y < -0.058 ? shade(L.shirt, 0.9) : L.shirt), [-0.08, 0.03, 0.94, 1.03]),
      paint(lathe([[0.041, -0.074], [0.0425, -UPPER], [0.032, -0.128], [0, -0.139]], 10), shade(L.skin, 0.97)),
    ], material, 'fabric');
    const elbow = new T.Group();
    elbow.name = 'elbow';
    elbow.position.y = -UPPER;
    arm.add(elbow);
    part(elbow, [
      paint(lathe([[0, 0.043], [0.03, 0.032], [0.0425, 0.0], [0.0415, -0.035], [0.035, -0.078]], 10), shade(L.skin, 0.98)),
      paint(blob([0.042, 0.05, 0.046], [0, -FORE, 0], 10), L.skin),
      paint(blob([0.0185, 0.029, 0.0195], [-side * 0.029, -FORE + 0.01, 0.033], 6, [0.45, 0, side * 0.2]), L.skin),
    ], material, 'fabric');
    legs.push(hip);
    knees.push(knee);
    arms.push(arm);
    elbows.push(elbow);
    yield;
  }
  const props: MatiasProps = { greens: new T.Group(), bass: new T.Group(), strap: new T.Group(), camera: new T.Group() };
  for (const [name, g] of Object.entries(props)) {
    g.name = name;
    g.visible = false;
    if (g !== props.strap) root.add(g);
  }
  props.bass.add(props.strap);
  moving(props.greens, [fingers(MATIAS_HOLDS.greens), shownOnly(joined(greensPieces()))], material, 'fabric');
  yield;
  part(props.bass, bassPieces(), material, 'paint', 'bass');
  yield;
  const strap = yield* strapSteps(),
    // His right hand's fingers, down on the strings.
    pluck = skin(sweep([[-0.036, 0.05, 0.094], [-0.03, 0.02, 0.098], [-0.024, -0.006, 0.078]].map(vec), [0.034, 0.033, 0.026], { radial: 7, steps: 4, caps: [null, 0], flat: 0.5, up: [0, 0.25, 1] }), () => tint(L.skin));
  moving(props.strap, [fingers(MATIAS_HOLDS.neck), pluck, strap.piece], material, 'fabric');
  Object.assign(props.strap.userData, { middles: strap.middles, turns: strap.turns, long: strap.middles.reduce((s, p, i, all) => s + (i ? p.distanceTo(all[i - 1]) : 0), 0), faces: Float32Array.from(props.strap.children.find((c): c is T.Mesh => c instanceof T.Mesh)!.geometry.getAttribute('normal').array), wide: 0.3 });
  yield;
  const { grip, stick, head } = cameraPieces();
  moving(props.camera, [fingers(MATIAS_HOLDS.camera), ...[grip, stick, head].map((p) => shownOnly(p))], material, 'paint');
  root.userData.gait = { phase: 0, amount: 0 };
  root.userData.sole = 0;
  root.userData.lift = 0;
  const joints: MatiasJoints = {
    root,
    body,
    head: neck,
    legs: legs as [T.Object3D, T.Object3D],
    knees: knees as [T.Object3D, T.Object3D],
    arms: arms as [T.Object3D, T.Object3D],
    elbows: elbows as [T.Object3D, T.Object3D],
  };
  atEase(joints);
  return { root, joints, props };
}
