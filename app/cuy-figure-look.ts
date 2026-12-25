import * as T from 'three';
import { blob, DEPTH, lathe, paint, part, shade, TORSO, torsoAt } from './city-people';
import { atEase, figureHand, FORE, HIP, lean, reach, seated, SHOULDER, smooth, soleOf, TAU, THIGH_R, UPPER, walking, type FigureJoints, type Material, type V3 } from './figure-rig';
import { sculpt, type Shape } from './town-sculpt';

/*
 * Matias Quintana's little figure for the CUY island: the zoo's keeper. He is built on the rig the
 * town's named figures share (figure-rig.ts: Alison's and Filip's joints, pivots and poses), his root
 * scaled MATIAS_SCALE all over. His look is his public profile's: short dark curls, high on top and
 * tight at the sides, a trimmed moustache and a short beard along the jaw, light tan skin, thick dark
 * brows, a broad smile, a slate-blue crew-neck T-shirt; with it khaki trousers, brown boots and a
 * keeper's waistcoat in sage canvas. His only Andean accent is the woven band of his bass's strap
 * (the step: stairs, as in terraces and textiles).
 * Every part is one mesh a surface kind with its colours on its vertices, as the others' are.
 * Everything is in the rig's own units (his root's frame) unless it says otherwise.
 */

/** How much taller than Alison he is: his root is scaled this much all over. */
export const MATIAS_SCALE = 1.06;
/** His colours (sRGB), each at or under the figures' HSV saturation 0.55. */
export const MATIAS_LOOK = {
  hair: '#43322a',
  beard: '#5b4336',
  brows: '#35281f',
  skin: '#e6b68f',
  eyes: '#2b2622',
  teeth: '#f4eadb',
  shirt: '#5a7a92',
  rib: '#4b687e',
  canvas: '#97a386',
  canvasDark: '#7b8a6d',
  trousers: '#b99f74',
  boots: '#70503b',
  sole: '#45352b',
  // The props: greens; the bass (a muted oxblood body, a cream guard, a maple neck, a dark board); the camera.
  leaf: ['#7f9a4f', '#94ab5b', '#6c8a48', '#a5b86a'],
  stem: '#c3cf94',
  twine: '#cbb284',
  bass: '#9c4f43',
  guard: '#eee3cd',
  maple: '#cda371',
  board: '#5a4133',
  string: '#d9d2c3',
  metal: '#8d9092',
  pickup: '#37312f',
  camera: '#3c3d41',
  lens: '#23272c',
  lensRing: '#8b9096',
  stick: '#5a5d61',
  // The woven band.
  weave: { ground: '#4a4643', cream: '#eee3cd', crimson: '#a8564c', mustard: '#cf9f52', teal: '#5c8f8a' },
};

/* ------------------------------------------------------------------ */
/* Small builders: corners, triangles, tubes, slabs                     */
/* ------------------------------------------------------------------ */
type Corner = { p: T.Vector3; n: T.Vector3; c: T.Color };
const vec = (p: readonly number[]) => new T.Vector3(p[0], p[1], p[2]);
const tint = (hex: string, k = 1) => new T.Color(hex).multiplyScalar(k);
/** Triangles gathered into one un-indexed geometry, each turned out (as its corners' normals face). */
function mesher() {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [],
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
      }
    },
    quad(a: Corner, b: Corner, c: Corner, d: Corner) {
      m.tri(a, b, c);
      m.tri(a, c, d);
    },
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
/** A painted geometry without the triangles whose three corners are all `hidden`. */
function shownOnly(geometry: T.BufferGeometry, hidden: (x: number, y: number, z: number) => boolean) {
  const p = geometry.getAttribute('position'),
    keep: number[] = [];
  for (let i = 0; i < p.count; i += 3) if (![0, 1, 2].every((k) => hidden(p.getX(i + k), p.getY(i + k), p.getZ(i + k)))) keep.push(i, i + 1, i + 2);
  const g = new T.BufferGeometry();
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
type Sweep = { c: T.Vector3[]; r: number[]; rings: { p: T.Vector3; n: T.Vector3 }[][]; poles: [{ p: T.Vector3; n: T.Vector3 }, { p: T.Vector3; n: T.Vector3 }] };
/**
 * A smooth tube along a curve through `spine`, its half-width running through `r` (one a point or
 * fewer), `flat` as thick as it is wide along `up` (round if not given), closed with round ends;
 * every normal the surface's own.
 */
function sweep(spine: T.Vector3[], r: number[], o: { radial?: number; steps?: number; flat?: number; up?: V3; cap?: number } = {}): Sweep {
  const curve = new T.CatmullRomCurve3(spine, false, 'centripetal'),
    n = o.steps ?? Math.max(4, spine.length * 2),
    radial = o.radial ?? 8,
    flat = o.flat ?? 1,
    capRings = o.cap ?? 2,
    length = curve.getLength(),
    c: T.Vector3[] = [],
    t: T.Vector3[] = [],
    N: T.Vector3[] = [],
    R: number[] = [];
  let last = o.up ? vec(o.up) : new T.Vector3(0.3, 1, 0.2).normalize();
  for (let i = 0; i <= n; i++) {
    const q = curve.getPointAt(i / n),
      tt = curve.getTangentAt(i / n),
      up = (o.up ? vec(o.up) : last.clone()).addScaledVector(tt, 0);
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
            x = Math.cos(a),
            y = Math.sin(a),
            p = c[i].clone().addScaledVector(S, R[i] * x * cl).addScaledVector(N[i], R[i] * flat * y * cl).addScaledVector(t[i], R[i] * flat * sl * end),
            nn = S.clone().multiplyScalar(x * cl).addScaledVector(N[i], (y * cl) / flat).addScaledVector(t[i], lat ? (sl * end) / flat : -slope).normalize();
          return { p, n: nn };
        }),
      );
    };
  for (let k = capRings; k >= 1; k--) ring(0, ((Math.PI / 2) * k) / (capRings + 1), -1);
  for (let i = 0; i <= n; i++) ring(i, 0, 1);
  for (let k = 1; k <= capRings; k++) ring(n, ((Math.PI / 2) * k) / (capRings + 1), 1);
  return {
    c,
    r: R,
    rings,
    poles: [
      { p: c[0].clone().addScaledVector(t[0], -R[0] * flat), n: t[0].clone().negate() },
      { p: c[n].clone().addScaledVector(t[n], R[n] * flat), n: t[n].clone() },
    ],
  };
}
/** A sweep's triangles, coloured by `colour` (from each corner's place, normal and share of the way along). */
function skin(s: Sweep, colour: (p: T.Vector3, n: T.Vector3, u: number) => T.Color) {
  const m = mesher(),
    last = s.rings.length - 1,
    R = s.rings.map((ring, i) => ring.map((q) => ({ ...q, c: colour(q.p, q.n, i / last) }))),
    [A, B] = s.poles.map((q, k) => ({ ...q, c: colour(q.p, q.n, k) }));
  for (let j = 0; j < R[0].length; j++) {
    const k = (j + 1) % R[0].length;
    m.tri(A, R[0][j], R[0][k]);
    m.tri(B, R[last][j], R[last][k]);
    for (let i = 0; i < last; i++) m.quad(R[i][j], R[i][k], R[i + 1][k], R[i + 1][j]);
  }
  return m.geometry();
}
/** Points round a closed outline ([x, y]) by a smooth curve through its corners, `n` in all. */
function outline(points: [number, number][], n: number, tension?: number): [number, number][] {
  const curve = new T.CatmullRomCurve3(points.map(([x, y]) => new T.Vector3(x, y, 0)), true, tension === undefined ? 'centripetal' : 'catmullrom', tension);
  return curve.getSpacedPoints(n).slice(0, n).map((p) => [p.x, p.y]);
}
/**
 * A slab: the outline (in x and y) from z0 to z1, its edges rounded by `round`; `colour` from each
 * corner's place and normal. Un-indexed, painted.
 */
function slab(loop: [number, number][], z0: number, z1: number, round: number, colour: string | ((p: T.Vector3, n: T.Vector3) => string), arc = 3) {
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
  for (let k = 0; k <= arc; k++) {
    const a = ((Math.PI / 2) * k) / arc;
    profile.push([round * (1 - Math.sin(a)), z0 + round * (1 - Math.cos(a)), Math.sin(a), -Math.cos(a)]);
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
    const flat = new T.Vector3(0, 0, nz),
      face = ring.map((q) => ({ p: q.p, n: flat, c: paintAt(q.p, flat) }));
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(ring.map((q) => new T.Vector2(q.p.x, q.p.y)), [])) m.tri(face[a], face[b], face[c]);
  }
  return m.geometry();
}
/** A rounded rectangle's outline, w by h about (x, y). */
function rounded(x: number, y: number, w: number, h: number, r: number, k = 3): [number, number][] {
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
export const MATIAS_HEAD = { y: 0.754, z: 0.005, up: 0.15, down: 0.172, r: [0.141, 0.14] as [number, number], jaw: 0.15, tuck: 0.1, chin: 0.02, full: 2.35 };
const headS = (y: number) => T.MathUtils.clamp((y - MATIAS_HEAD.y) / (y < MATIAS_HEAD.y ? MATIAS_HEAD.down : MATIAS_HEAD.up), -1, 1);
function headRing(y: number) {
  const H = MATIAS_HEAD,
    s = headS(y),
    low = s < 0 ? (-s) ** 1.5 : 0,
    p = s < 0 ? H.full : 2;
  return { s, p, mid: H.z + H.chin * low, X: H.r[0] * (1 - H.jaw * low), Z: H.r[1] * (1 - H.tuck * low), q: Math.max(0, 1 - Math.abs(s) ** p) ** (1 / p) };
}
/** How far out a point is on his head's own scale: 1 on its surface, less inside. */
export function matiasHeadReach(x: number, y: number, z: number) {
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
/** A height at |azimuth| `a` from a list of [azimuth, height], eased between its points. */
function curveAt(P: readonly (readonly [number, number])[], a: number) {
  if (a <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++)
    if (a <= P[i][0]) return T.MathUtils.lerp(P[i - 1][1], P[i][1], smooth((a - P[i - 1][0]) / (P[i][0] - P[i - 1][0]), 0, 1) * 0.5 + ((a - P[i - 1][0]) / (P[i][0] - P[i - 1][0])) * 0.5);
  return P[P.length - 1][1];
}
/**
 * His beard's top edge, by azimuth (each side): low under his mouth, up along the jaw, and up in front
 * of the ear as the sideburn that runs into his hair.
 */
const JAW = [[0, 0.652], [0.3, 0.65], [0.55, 0.656], [0.8, 0.672], [1.0, 0.697], [1.1, 0.735], [1.16, 0.79], [1.22, 0.86]] as const;
/** His close-cropped sides' lower edge, by azimuth: over the temple, over the ear, down to the nape. */
const CROP = [[0, 0.86], [0.75, 0.85], [1.0, 0.826], [1.2, 0.79], [1.5, 0.772], [1.75, 0.76], [2.1, 0.715], [2.6, 0.672], [Math.PI, 0.665]] as const;
/** His mouth: a broad smile, its corners `w` out and `up` over its middle, its middle `y` up, open `open`. */
const SMILE = { y: 0.6835, w: 0.047, up: 0.012, open: 0.0215 };
/** His moustache's line ([x, y], his left; mirrored) and its half-thickness along it. */
const TACHE: [number, number, number][] = [[0, 0.7045, 0.0075], [0.018, 0.706, 0.0105], [0.038, 0.7015, 0.0095], [0.054, 0.691, 0.0072], [0.061, 0.676, 0.006], [0.062, 0.66, 0.006]];
/** How much of his beard (0..1) and of his cropped hair is at a point of his head. */
function shadeAt(a: number, y: number, x: number) {
  const b = Math.abs(a),
    m = Math.abs(x);
  // The jaw: from a soft top edge down.
  let beard = b < 1.7 ? 1 - smooth(y, curveAt(JAW, b) - 0.013, curveAt(JAW, b) + 0.003) : 0;
  // The moustache, and its ends round the mouth's corners down to the beard.
  if (b < 0.8)
    for (let i = 1; i < TACHE.length; i++) {
      const [x0, y0, r0] = TACHE[i - 1],
        [x1, y1, r1] = TACHE[i],
        t = T.MathUtils.clamp(((m - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1),
        d = Math.hypot(m - x0 - (x1 - x0) * t, y - y0 - (y1 - y0) * t) / T.MathUtils.lerp(r0, r1, t);
      beard = Math.max(beard, (1 - smooth(d, 0.55, 1.35)) * (i > 3 ? 0.72 : 1));
    }
  const crop = smooth(y, curveAt(CROP, b) - 0.012, curveAt(CROP, b) + 0.012);
  return { beard, crop };
}
/** How far his beard and his cropped hair stand off his skin. */
const lift = (beard: number, crop: number) => Math.max(0.0055 * beard, 0.008 * crop);
/**
 * His head in one surface: skin, with his short beard, his moustache and the tight crop of his sides
 * as thin raised shades of it, their edges soft (the colour and the form both ease in), so nothing of
 * them is a mask or a sticker. Finer over the lower face, where they are.
 */
function headGeometry() {
  const L = MATIAS_LOOK,
    side = [0, 0.075, 0.15, 0.225, 0.3, 0.375, 0.45, 0.53, 0.62, 0.72, 0.83, 0.94, 1.04, 1.13, 1.22, 1.33, 1.5, 1.7, 1.95, 2.25, 2.55, 2.85, Math.PI],
    cols = [...side.slice(1, -1).reverse().map((a) => -a), ...side],
    rows = [0.59, 0.6, 0.61, 0.62, 0.63, 0.639, 0.648, 0.657, 0.666, 0.675, 0.684, 0.692, 0.7, 0.708, 0.717, 0.73, 0.745, 0.76, 0.775, 0.79, 0.805, 0.82, 0.835, 0.85, 0.868, 0.886],
    hair = tint(L.hair),
    beardC = tint(L.beard),
    base = tint(L.skin),
    grid = rows.map((y) =>
      cols.map((a): Corner => {
        const { p, n } = onHead(a, y),
          { beard, crop } = shadeAt(a, y, p.x),
          c = base.clone().lerp(beardC, beard * 0.86).lerp(hair, crop * T.MathUtils.lerp(0.72, 1, smooth(y, 0.74, 0.85)));
        return { p: p.addScaledVector(n, lift(beard, crop)), n, c };
      }),
    ),
    m = mesher();
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < cols.length; j++) m.quad(grid[i][j], grid[i][(j + 1) % cols.length], grid[i + 1][(j + 1) % cols.length], grid[i + 1][j]);
  const top: Corner = { p: new T.Vector3(0, MATIAS_HEAD.y + MATIAS_HEAD.up + 0.008, MATIAS_HEAD.z), n: new T.Vector3(0, 1, 0), c: hair };
  for (let j = 0; j < cols.length; j++) m.tri(top, grid[rows.length - 1][j], grid[rows.length - 1][(j + 1) % cols.length]);
  return m.geometry();
}
/**
 * A feature drawn on his face: a strip from x0 to x1 between the heights lo(t) and hi(t) (t 0..1
 * across), lying `out` proud of the skin (or of the beard there), one flat colour.
 */
function drawn(xs: (t: number) => number, lo: (t: number) => number, hi: (t: number) => number, n: number, colour: string, out = 0.0022) {
  const m = mesher(),
    c = tint(colour),
    at = (x: number, y: number): Corner => {
      const a = azimuth(x, y),
        q = onHead(a, y),
        { beard, crop } = shadeAt(a, y, q.p.x);
      return { p: q.p.addScaledVector(q.n, out + lift(beard, crop)), n: q.n, c };
    };
  for (let i = 0; i < n; i++) {
    const t0 = i / n,
      t1 = (i + 1) / n;
    m.quad(at(xs(t0), lo(t0)), at(xs(t1), lo(t1)), at(xs(t1), hi(t1)), at(xs(t0), hi(t0)));
  }
  return m.geometry();
}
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
    out.push(drawn((t) => s * ex - rx * Math.cos(Math.PI * t), (t) => ey - ry * arc(t), (t) => ey + ry * arc(t), 8, L.eyes));
    // Each brow: from its full inner end, up to a soft arch and down to a tapered outer end.
    const brow = (t: number) => 0.8035 + 0.0085 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.02)) - 0.0035 * t,
      half = (t: number) => 0.0066 * Math.min(1, 0.72 + t * 1.6) * (1 - 0.72 * Math.max(0, t - 0.35) / 0.65);
    out.push(drawn((t) => s * (0.0255 + 0.0585 * t), (t) => brow(t) - half(t), (t) => brow(t) + half(t), 8, L.brows));
  }
  // The smile: a crescent, open and bright.
  const S = SMILE,
    x = (t: number) => S.w * (2 * t - 1),
    bow = (t: number) => S.up * (2 * t - 1) ** 2,
    gap = (t: number) => S.open * (1 - (2 * t - 1) ** 2) ** 0.75;
  out.push(drawn((t) => x(t) * 1.06, (t) => S.y - 0.002 + bow(t) - gap(t) - 0.0028, (t) => S.y + bow(t) + 0.0022, 14, shade(L.beard, 0.72), 0.0016));
  out.push(drawn((t) => x(t) * 0.94, (t) => S.y + bow(t) - gap(t), (t) => S.y + bow(t) + 0.0003, 14, L.teeth, 0.0032));
  return out;
}

/* ------------------------------------------------------------------ */
/* His curls                                                            */
/* ------------------------------------------------------------------ */
/** The dome his curls lie on: over his crown, a little forward. */
const DOME = { c: [0, 0.79, 0.004] as V3, r: [0.142, 0.142, 0.144] as V3 };
/**
 * A curl: where its middle lies on the dome (azimuth `a`, 0 ahead and + to his left; `p` down from the
 * crown), the bearing it starts from round its own middle (`dir`), how far it turns (`turn`, its sign
 * the way), the radius it turns on (`R`) and its own thickness (`r`), and how high it lies (`h`).
 */
export type Curl = { a: number; p: number; dir: number; turn: number; R: number; r: number; h?: number };
function curlSpine(k: Curl) {
  const [cx, cy, cz] = DOME.c,
    [rx, ry, rz] = DOME.r,
    on = (a: number, p: number) => new T.Vector3(Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)),
    m = on(k.a, k.p),
    // Down the dome, and across it to his left.
    down = on(k.a, k.p + 1e-3).sub(m).normalize(),
    across = new T.Vector3().crossVectors(m, down).negate().normalize(),
    pts: T.Vector3[] = [],
    n = 8;
  for (let i = 0; i <= n; i++) {
    const u = i / n,
      w = k.dir + k.turn * u,
      R = (k.R * T.MathUtils.lerp(1.12, 0.72, u)) / 0.143,
      d = m.clone().addScaledVector(across, R * Math.cos(w)).addScaledVector(down, -R * Math.sin(w)).normalize(),
      // The root is down in the mass, the middle rides high, the tip tucks in.
      h = (k.h ?? 0) + T.MathUtils.lerp(-0.016, 0, smooth(u, 0, 0.35)) - 0.006 * smooth(u, 0.7, 1),
      p = new T.Vector3(cx + d.x * rx, cy + d.y * ry, cz + d.z * rz),
      nn = new T.Vector3(d.x / rx, d.y / ry, d.z / rz).normalize();
    pts.push(p.addScaledVector(nn, h));
  }
  return pts;
}
/** His curls, in rows from the crown out: the fringe over his forehead, the sides over the tight crop, the back. */
export const CURLS: Curl[] = (() => {
  const out: Curl[] = [];
  const row = (n: number, p: number, a0: number, R: number, r: number, h = 0, skew = 0) => {
    for (let i = 0; i < n; i++) {
      const j = Math.sin(i * 12.9898 + n * 78.233 + p * 37.7) * 43758.5453,
        f = j - Math.floor(j),
        a = a0 + (TAU * i) / n + (f - 0.5) * 0.12,
        way = i % 2 ? 1 : -1;
      out.push({ a: wrap(a), p: p + (f - 0.5) * 0.1, dir: Math.PI * (0.35 + 0.5 * f) + skew, turn: way * (3.7 + 0.7 * f), R: R * (0.93 + 0.14 * f), r: r * (0.95 + 0.1 * f), h });
    }
  };
  row(11, 1.02, 0.14, 0.031, 0.0225, 0.004);
  row(8, 0.64, 0.4, 0.034, 0.025, 0.013);
  row(4, 0.25, 0.1, 0.034, 0.026, 0.021);
  return out;
})();
/** The curls as built: the painted pieces, and whether a point lies under them. */
function hairGeometry(curls: Curl[]) {
  const L = MATIAS_LOOK,
    sweeps = curls.map((k) => sweep(curlSpine(k), [k.r * 0.7, k.r * 0.98, k.r, k.r * 0.92, k.r * 0.62], { radial: 8, steps: 10, cap: 1 })),
    // The hair's distance field: the nearest curl's surface (each a chain of its rings' middles).
    field = (x: number, y: number, z: number, skip = -1) => {
      let best = 1;
      for (let s = 0; s < sweeps.length; s++) {
        if (s === skip) continue;
        const { c, r } = sweeps[s];
        if (Math.hypot(x - c[5].x, y - c[5].y, z - c[5].z) - 0.09 > best) continue;
        for (let i = 0; i + 1 < c.length; i++) {
          const P = c[i],
            Q = c[i + 1],
            sx = Q.x - P.x,
            sy = Q.y - P.y,
            sz = Q.z - P.z,
            t = T.MathUtils.clamp(((x - P.x) * sx + (y - P.y) * sy + (z - P.z) * sz) / (sx * sx + sy * sy + sz * sz || 1), 0, 1);
          best = Math.min(best, Math.hypot(x - P.x - sx * t, y - P.y - sy * t, z - P.z - sz * t) - r[i] - (r[i + 1] - r[i]) * t);
        }
      }
      return best;
    },
    dark = tint(L.hair, 0.42),
    mid = tint(L.hair),
    light = tint(L.hair, 1.75),
    colour = (p: T.Vector3, n: T.Vector3) => {
      let shut = 0;
      for (const [d, w] of [[0.008, 0.45], [0.018, 0.35], [0.034, 0.2]]) shut += (w * Math.max(0, d - Math.min(field(p.x + n.x * d, p.y + n.y * d, p.z + n.z * d), (matiasHeadReach(p.x + n.x * d, p.y + n.y * d, p.z + n.z * d) - 1) * 0.14))) / d;
      const c = mid.clone().lerp(light, 0.55 * smooth(n.y, 0.1, 0.95) * (1 - Math.min(1, shut * 1.4)));
      return c.lerp(dark, Math.min(1, shut * 1.15));
    };
  return {
    pieces: sweeps.map((s, i) => shownOnly(skin(s, colour), (x, y, z) => matiasHeadReach(x, y, z) < 1 || field(x, y, z, i) < -0.002)),
    covers: (x: number, y: number, z: number) => field(x, y, z) < -0.003,
  };
}

/* ------------------------------------------------------------------ */
/* His clothes                                                          */
/* ------------------------------------------------------------------ */
/** The torso's surface point at azimuth a and height y, `out` proud of it, and its normal. */
function onTorso(a: number, y: number, out = 0) {
  const e = 0.004,
    r = torsoAt(y),
    dr = (torsoAt(Math.min(0.641, y + e)) - torsoAt(Math.max(0.269, y - e))) / (Math.min(0.641, y + e) - Math.max(0.269, y - e)),
    n = new T.Vector3(Math.sin(a), -dr, Math.cos(a) / DEPTH).normalize();
  return { p: new T.Vector3(r * Math.sin(a), y, r * Math.cos(a) * DEPTH).addScaledVector(n, out), n };
}
/** The height at azimuth a where his head meets his shoulders. */
function crease(a: number) {
  let lo = 0.575,
    hi = 0.64;
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2,
      { p } = onTorso(a, m);
    if (matiasHeadReach(p.x, p.y, p.z) > 1) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** Whether a point is hidden inside his head or his torso. */
function insideBody(x: number, y: number, z: number, g = 0.9) {
  if (matiasHeadReach(x, y, z) < 0.95) return true;
  const r = torsoAt(y);
  return r > 0 && Math.hypot(x / r, z / (r * DEPTH)) < g;
}
/** The T-shirt's body over the trousers' waist, its hem a soft edge over them, and the ribbed crew neck closed round his neck. */
function shirtGeometry() {
  const L = MATIAS_LOOK,
    body = TORSO.filter(([, y]) => y > 0.33),
    out = [
      paint(lathe([[0, 0.262], [0.126, 0.264], [0.15, 0.283], [0.158, 0.31], [0.156, 0.335], [0, 0.34]], 18).scale(1, 1, DEPTH), L.trousers, [0.26, 0.33, 0.9, 1]),
      paint(lathe([[0, 0.298], [0.15, 0.297], [0.1655, 0.301], [0.1685, 0.309], [0.1665, 0.33], ...body.map(([r, y]) => [r + 0.003 * (y < 0.6 && r ? 1 : 0), y])], 20).scale(1, 1, DEPTH), L.shirt, [0.29, 0.6, 0.88, 1.03]),
    ],
    // The neck band: a soft rib, half sunk in the shoulders, from under his jaw to 0.028 down them.
    m = mesher(),
    n = 28,
    radial = 6,
    ring = Array.from({ length: n }, (_, i) => {
      const a = (TAU * i) / n,
        c = crease(a),
        A = onTorso(a, Math.min(0.64, c + 0.006)),
        B = onTorso(a, c - 0.017),
        mid = A.p.clone().add(B.p).multiplyScalar(0.5),
        down = B.p.clone().sub(A.p),
        half = down.length() / 2,
        up = A.n.clone().add(B.n).normalize();
      down.normalize();
      return Array.from({ length: radial + 1 }, (_, j): Corner => {
        const w = (Math.PI * j) / radial,
          nn = down.clone().multiplyScalar(-Math.cos(w)).addScaledVector(up, Math.sin(w) * 1.4).normalize();
        return { p: mid.clone().addScaledVector(down, -Math.cos(w) * half * 1.1).addScaledVector(up, Math.sin(w) * 0.0135 - 0.001), n: nn, c: tint(L.rib) };
      });
    });
  for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) m.quad(ring[i][j], ring[(i + 1) % n][j], ring[(i + 1) % n][j + 1], ring[i][j + 1]);
  out.push(m.geometry());
  return out;
}
/** The torso as a solid for the canvas to lie on: its profile's own distance (0.86 as deep as it is wide). */
const torsoShape: Shape = {
  d(x, y, z) {
    const rho = Math.hypot(x, z / DEPTH);
    let best = 1e9,
      inside = y > TORSO[0][1] && rho < torsoAt(y);
    for (let i = 1; i < TORSO.length; i++) {
      const [r0, y0] = TORSO[i - 1],
        [r1, y1] = TORSO[i],
        t = T.MathUtils.clamp(((rho - r0) * (r1 - r0) + (y - y0) * (y1 - y0)) / ((r1 - r0) ** 2 + (y1 - y0) ** 2), 0, 1);
      best = Math.min(best, Math.hypot(rho - r0 - (r1 - r0) * t, y - y0 - (y1 - y0) * t));
    }
    return inside ? -best : best;
  },
  min: [-0.17, 0.26, -0.15],
  max: [0.17, 0.65, 0.15],
};
const everywhere = { min: [-0.3, 0.1, -0.3] as V3, max: [0.3, 0.8, 0.3] as V3 };
/** Triangles of an indexed geometry that show, coloured from place and normal. */
function painted(g: T.BufferGeometry, colour: (p: T.Vector3, n: T.Vector3) => T.Color, hidden: (x: number, y: number, z: number) => boolean) {
  const flat = g.toNonIndexed(),
    p = flat.getAttribute('position'),
    n = flat.getAttribute('normal'),
    c = new Float32Array(p.count * 3),
    P = new T.Vector3(),
    N = new T.Vector3();
  for (let i = 0; i < p.count; i++) colour(P.fromBufferAttribute(p, i), N.fromBufferAttribute(n, i)).toArray(c, i * 3);
  flat.setAttribute('color', new T.BufferAttribute(c, 3));
  return shownOnly(flat, hidden);
}
/** A patch pocket on the canvas: a soft pad at azimuth a and height y, w by h, with its flap. */
function pocket(a: number, y: number, w: number, h: number, out: number, colour: string, flap = true) {
  const { p, n } = onTorso(a, y, out),
    turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), n),
    place = (g: T.BufferGeometry) => g.applyQuaternion(turn).translate(p.x, p.y, p.z);
  const pieces = [place(slab(rounded(0, 0, w, h, 0.014, 3), -0.012, 0.0085, 0.007, shade(colour, 0.93), 2))];
  if (flap) pieces.push(place(slab(rounded(0, h * 0.34, w * 1.1, h * 0.36, 0.01, 3), -0.012, 0.0145, 0.006, shade(colour, 0.84), 2)));
  return pieces;
}
/** The keeper's waistcoat: sage canvas, open down the front over his T-shirt, its edges bound a shade darker, two flapped pockets and one on his chest. */
function waistcoat() {
  const L = MATIAS_LOOK,
    s = sculpt([-0.21, 0.29, -0.19], [0.21, 0.67, 0.19], 0.0175),
    gap = (y: number) => 0.03 + 0.42 * Math.max(0, y - 0.5) + 0.25 * Math.max(0, 0.35 - y),
    front = (x: number, y: number, z: number) => (z > 0 ? Math.abs(x) - gap(y) : 0.2),
    neck = (x: number, z: number) => Math.hypot(x, z / DEPTH) - 0.086,
    arm = (x: number, y: number, z: number) => Math.hypot((Math.abs(x) - 0.176) * 1.0, y - 0.578, z * 1.05) - 0.076,
    hem = (x: number, y: number) => y - 0.318 - 0.03 * Math.min(1, Math.abs(x) / 0.12) ** 2 * 0;
  s.add({ d: (x, y, z) => torsoShape.d(x, y, z) - 0.0165, min: [-0.19, 0.24, -0.17], max: [0.19, 0.67, 0.17] });
  s.cut({ d: front, ...everywhere }, 0.014);
  s.cut({ d: (x, y, z) => (y > 0.5 ? neck(x, z) : 0.2), ...everywhere }, 0.014);
  s.cut({ d: arm, ...everywhere }, 0.014);
  s.cut({ d: hem, ...everywhere }, 0.014);
  const base = tint(L.canvas),
    edge = tint(L.canvasDark),
    colour = (p: T.Vector3) => {
      const d = Math.min(front(p.x, p.y, p.z), p.y > 0.5 ? neck(p.x, p.z) : 1, arm(p.x, p.y, p.z), hem(p.x, p.y));
      return base.clone().lerp(edge, 1 - smooth(d, 0.008, 0.024)).multiplyScalar(T.MathUtils.lerp(0.9, 1.03, smooth(p.y, 0.32, 0.6)));
    };
  return [
    painted(s.mesh(), colour, (x, y, z) => torsoShape.d(x, y, z) < 0.001),
    ...[-1, 1].flatMap((k) => pocket(k * 0.66, 0.392, 0.082, 0.072, 0.0165, L.canvas)),
    ...pocket(0.62, 0.507, 0.055, 0.05, 0.0165, L.canvas, false),
  ];
}
/** The keeper's apron: a sage canvas bib and short skirt, tied at the back, its straps over his shoulders. */
function apron() {
  const L = MATIAS_LOOK,
    s = sculpt([-0.23, 0.17, -0.2], [0.23, 0.67, 0.23], 0.0175),
    // The skirt: a panel falling from the waist, a little flared.
    skirt: Shape = { d: (x, y, z) => (Math.hypot(x, z / 0.93) - 0.17 - 0.09 * Math.max(0, 0.36 - y)) * 0.95, min: [-0.22, 0.17, -0.2], max: [0.22, 0.42, 0.23] },
    wide = (y: number) => (y > 0.4 ? T.MathUtils.lerp(0.62, 0.95, 1 - smooth(y, 0.4, 0.5)) : 1.15),
    sides = (x: number, y: number, z: number) => (wide(y) - Math.abs(Math.atan2(x, z))) * 0.15,
    hem = (y: number) => y - 0.2,
    top = (y: number) => 0.555 - y;
  s.add({ d: (x, y, z) => Math.max(torsoShape.d(x, y, z) - 0.0145, 0.3 - y), min: [-0.19, 0.28, -0.17], max: [0.19, 0.6, 0.17] });
  s.add({ d: (x, y, z) => Math.max(skirt.d(x, y, z), y - 0.385), min: skirt.min, max: skirt.max }, 0.01);
  s.cut({ d: sides, ...everywhere }, 0.014);
  s.cut({ d: (_x, y) => hem(y), ...everywhere }, 0.014);
  s.cut({ d: (_x, y) => top(y), ...everywhere }, 0.014);
  // Hollow under the skirt, so the legs move in it.
  s.cut({ d: (x, y, z) => -(Math.hypot(x, z / 0.93) - 0.155 - 0.09 * Math.max(0, 0.36 - y)) * -1, min: [-0.2, 0.17, -0.2], max: [0.2, 0.262, 0.2] }, 0.006);
  const base = tint(L.canvas),
    edge = tint(L.canvasDark),
    colour = (p: T.Vector3) => base.clone().lerp(edge, 1 - smooth(Math.min(sides(p.x, p.y, p.z), hem(p.y), top(p.y)), 0.006, 0.022)).multiplyScalar(T.MathUtils.lerp(0.9, 1.03, smooth(p.y, 0.2, 0.5))),
    band = (pts: V3[], up: V3, r = 0.02) => skin(sweep(pts.map(vec), [r, r], { flat: 0.45, radial: 6, steps: 12, cap: 1, up }), () => edge.clone()),
    on = (a: number, y: number, o = 0.008) => onTorso(a, y, o).p.toArray() as V3,
    tie = lathe([[0.158, 0.352], [0.172, 0.355], [0.174, 0.372], [0.172, 0.389], [0.158, 0.392]], 20).scale(1, 1, DEPTH);
  return [
    painted(s.mesh(), colour, (x, y, z) => torsoShape.d(x, y, z) < 0.001),
    paint(tie, L.canvasDark),
    ...[-1, 1].map((k) => band([on(k * 0.55, 0.54), on(k * 0.72, 0.585), on(k * 1.15, 0.624, 0.012), on(k * 2.0, 0.624, 0.012), on(k * 2.6, 0.6)], [0, 1, 0.1])),
    ...pocket(0, 0.3, 0.13, 0.07, 0.021, L.canvas, false),
  ];
}

/* ------------------------------------------------------------------ */
/* His props                                                            */
/* ------------------------------------------------------------------ */
/** His props, each a group in his root, hidden until a pose shows it: the greens (held by their stems, long along +z), the bass (its body's middle its origin, its neck along +x, its face +z) and the camera on its stick (held where its origin is, long along +y). */
export type MatiasProps = { greens: T.Group; bass: T.Group; camera: T.Group };
/** The bass's body as a bass's is: two horns, the upper the longer, and an offset waist. Its tail at 0, its long axis x, 1 long. */
const BODY: [number, number][] = [
  [0, 0.02], [0.045, 0.24], [0.2, 0.34], [0.36, 0.305], [0.5, 0.25], [0.64, 0.275], [0.8, 0.34], [0.955, 0.345], [1.0, 0.275], [0.91, 0.19], [0.83, 0.11],
  [0.8, 0], [0.785, -0.12], [0.84, -0.2], [0.895, -0.285], [0.85, -0.345], [0.72, -0.325], [0.55, -0.265], [0.42, -0.26], [0.28, -0.33], [0.15, -0.37], [0.03, -0.26],
];
export const BASS = { long: 0.31, tail: -0.135, thick: 0.07, neck: 0.42, head: 0.555 };
function bassPieces() {
  const L = MATIAS_LOOK,
    B = BASS,
    at = ([x, y]: [number, number]): [number, number] => [B.tail + x * B.long, y * B.long],
    h = B.thick / 2,
    guard: [number, number][] = [[0.8, 0.13], [0.835, -0.02], [0.79, -0.18], [0.66, -0.22], [0.5, -0.17], [0.36, -0.2], [0.22, -0.27], [0.17, -0.2], [0.25, -0.07], [0.42, -0.02], [0.56, 0.1], [0.68, 0.17]];
  return [
    slab(outline(BODY.map(at), 40), -h, h, 0.02, (p, n) => (n.z > 0.5 ? L.bass : shade(L.bass, 0.88))),
    slab(outline(guard.map(at), 24), h - 0.01, h + 0.006, 0.004, L.guard, 1),
    // The neck, its board dark, and the strings as one pale band down it to the bridge.
    slab(rounded((0.09 + B.neck) / 2, 0, B.neck - 0.09, 0.07, 0.012, 2), -0.022, 0.05, 0.016, (p, n) => (n.z > 0.6 ? L.board : L.maple)),
    slab(rounded((B.neck + B.tail + 0.05) / 2, 0, B.neck - B.tail - 0.05, 0.034, 0.006, 1), 0.03, 0.0555, 0.004, L.string, 1),
    slab(rounded(0.018, 0, 0.052, 0.086, 0.01, 2), 0.02, 0.049, 0.008, L.pickup, 1),
    slab(rounded(B.tail + 0.047, 0, 0.044, 0.08, 0.008, 2), 0.02, 0.052, 0.006, L.metal, 1),
    // The headstock, its tuners two and two chunky lugs on its upper edge.
    slab(outline([[B.neck - 0.02, 0.034], [B.neck + 0.03, 0.05], [B.neck + 0.09, 0.056], [B.head, 0.04], [B.head + 0.005, 0.004], [B.neck + 0.09, -0.03], [B.neck + 0.03, -0.038], [B.neck - 0.02, -0.034]], 20), -0.028, 0.042, 0.014, L.maple),
    ...[0.032, 0.08].map((x) => paint(blob([0.021, 0.026, 0.021], [B.neck + x, 0.062, 0.005], 8), L.metal)),
    ...[[-0.062, -0.085], [-0.022, -0.078]].map(([x, y]) => paint(blob([0.015, 0.015, 0.014], [x, y, h + 0.008], 8), L.metal)),
  ];
}
/** The greens: long soft blades from the stems in his hand, fanning and bending over at their tips, tied with twine. */
function greensPieces() {
  const L = MATIAS_LOOK,
    out: T.BufferGeometry[] = [];
  // Each blade: across, up, length, droop.
  const blades: [number, number, number, number][] = [[0, 0.02, 0.33, 0.05], [-0.05, 0.004, 0.31, 0.06], [0.052, 0.006, 0.3, 0.055], [-0.028, -0.02, 0.27, 0.05], [0.03, -0.022, 0.28, 0.045], [-0.082, -0.012, 0.25, 0.05], [0.084, -0.008, 0.24, 0.05]];
  blades.forEach(([x, y, l, droop], i) => {
    const s = sweep(
      [[x * 0.12, y * 0.3, -0.075], [x * 0.18, y * 0.5, 0.02], [x * 0.7, y + 0.012, l * 0.55], [x * 1.25, y - droop, l]].map(vec),
      [0.016, 0.018, 0.033, 0.034, 0.014],
      { radial: 8, steps: 8, flat: 0.5, up: [0, 1, 0], cap: 1 },
    );
    const leaf = tint(L.leaf[i % L.leaf.length]),
      stem = tint(L.stem);
    out.push(skin(s, (p, n) => stem.clone().lerp(leaf, smooth(p.z, -0.01, 0.1)).multiplyScalar(0.92 + 0.12 * Math.max(0, n.y))));
  });
  out.push(paint(blob([0.039, 0.036, 0.034], [0, 0, -0.03], 8), L.stem), paint(new T.TorusGeometry(0.036, 0.011, 5, 12).translate(0, 0, 0.052), L.twine));
  return out;
}
/** The camera on its stick: a chunky graphite stick and, on it, a small upright camera with a round lens on its front and its back, no logo. Its origin the grip. */
export const CAMERA = { grip: 0.07, long: 0.33, body: [0.092, 0.135, 0.076] as V3 };
function cameraPieces() {
  const L = MATIAS_LOOK,
    C = CAMERA,
    [w, h, d] = C.body,
    y = C.long + h / 2 - 0.01;
  return [
    paint(lathe([[0, -0.075], [0.03, -0.075], [0.037, -0.066], [0.037, 0.05], [0.0355, 0.06], [0.0355, C.long], [0, C.long]], 12), (p) => (p.y < 0.055 ? shade(L.stick, 0.72) : L.stick)),
    slab(rounded(0, y, w, h, 0.034, 5), -d / 2, d / 2, 0.02, L.camera, 3),
    ...[-1, 1].flatMap((s) => [
      paint(new T.CylinderGeometry(0.036, 0.038, 0.012, 16).rotateX(Math.PI / 2).translate(0, y + 0.022, (s * d) / 2), L.lensRing),
      paint(blob([0.029, 0.029, 0.019], [0, y + 0.022, s * (d / 2 + 0.004)], 12), L.lens),
    ]),
  ];
}
/**
 * A woven band along a path ([place, the way its face turns] each), 0.075 wide: charcoal-edged, with a
 * stepped zigzag in cream, crimson, mustard and teal, one flat cell a stitch.
 */
function strapPieces(path: { p: T.Vector3; n: T.Vector3 }[]) {
  const W = MATIAS_LOOK.weave,
    curve = new T.CatmullRomCurve3(path.map((q) => q.p), false, 'centripetal'),
    length = curve.getLength(),
    cell = 0.015,
    n = Math.round(length / cell),
    wide = 5,
    half = (wide * cell) / 2,
    m = mesher(),
    steps = [0, 1, 2, 3, 2, 1],
    at = (i: number) => {
      const u = i / n,
        p = curve.getPointAt(u),
        t = curve.getTangentAt(u),
        f = curve.getUtoTmapping(u, u * length) * (path.length - 1),
        k = Math.min(path.length - 2, Math.floor(f)),
        up = path[k].n.clone().lerp(path[k + 1].n, f - k);
      up.addScaledVector(t, -up.dot(t)).normalize();
      return { p, up, s: new T.Vector3().crossVectors(t, up) };
    },
    rows = Array.from({ length: n + 1 }, (_, i) => at(i)),
    edge = tint(W.ground);
  for (let i = 0; i < n; i++) {
    const A = rows[i],
      B = rows[i + 1],
      h = steps[i % 6],
      other = Math.floor(i / 6) % 2 ? W.teal : W.crimson,
      corner = (R: typeof A, x: number, lift: number, c: T.Color): Corner => ({ p: R.p.clone().addScaledVector(R.s, x).addScaledVector(R.up, lift), n: R.up, c });
    for (let j = 0; j < wide; j++) {
      const c = tint(j === h + (h > 2 ? 0 : 0) || j === h + 1 ? (j === h ? W.cream : W.mustard) : j < h ? other : W.ground),
        x0 = -half + j * cell,
        x1 = x0 + cell;
      m.quad(corner(A, x0, 0.011, c), corner(A, x1, 0.011, c), corner(B, x1, 0.011, c), corner(B, x0, 0.011, c));
    }
    for (const s of [-1, 1]) {
      const q = (R: typeof A, l: number): Corner => ({ ...corner(R, s * half, l, edge), n: R.s.clone().multiplyScalar(s) });
      m.quad(q(A, 0.011), q(B, 0.011), q(B, -0.008), q(A, -0.008));
    }
  }
  return m.geometry();
}

/* ------------------------------------------------------------------ */
/* His figure                                                           */
/* ------------------------------------------------------------------ */
export type MatiasOptions = { garment?: 'waistcoat' | 'apron' | 'none'; curls?: Curl[] };
export type MatiasJoints = FigureJoints;
/** His height standing, to the top of his curls (the island's units), and one stride (two steps). */
export const MATIAS = { scale: MATIAS_SCALE, height: 0.97 * MATIAS_SCALE, stride: (TAU / 17) * MATIAS_SCALE };
/**
 * His figure, his root scaled MATIAS_SCALE: the shared rig's joints at its pivots, in his own look.
 * Returns `{ root, joints, props }` as createAlison and createFilip do, standing at ease, his props hidden.
 */
export function createMatias(material: Material, o: MatiasOptions = {}) {
  const L = MATIAS_LOOK,
    root = new T.Group(),
    body = new T.Group();
  root.name = 'matias';
  root.scale.setScalar(MATIAS_SCALE);
  body.name = 'body';
  root.add(body);
  const garment = o.garment ?? 'waistcoat';
  part(body, [...shirtGeometry(), ...(garment === 'waistcoat' ? waistcoat() : garment === 'apron' ? apron() : [])], material, 'fabric', 'matias-clothes');
  const hair = hairGeometry(o.curls ?? CURLS);
  part(body, hair.pieces, material, 'fabric', 'matias-hair');
  const nose = onHead(0, 0.7295),
    ears = [-1, 1].map((s) => paint(blob([0.03, 0.042, 0.032], [s * 0.129, 0.744, 0.0], 10, [0, 0, s * -0.1]), (p) => (Math.abs(p.x) > 0.1515 ? shade(L.skin, 0.99) : shade(L.skin, 0.92))));
  part(body, [
    shownOnly(headGeometry(), (x, y, z) => hair.covers(x, y, z) || (y < 0.64 && torsoShape.d(x, y, z) < -0.012)),
    ...features(),
    paint(blob([0.0235, 0.0205, 0.0215], [0, 0.7295, nose.p.z - 0.005], 10), shade(L.skin, 0.96)),
    ...ears,
  ], material, 'paint', 'matias-face');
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
    part(hip, [paint(lathe([[0, 0.03], [0.05, 0.025], [THIGH_R, 0.0], [0.061, -0.07], [0.0575, -0.14], [0.034, -0.166], [0, -0.172]], 12), L.trousers, [-0.17, 0.02, 0.93, 1.02])], material, 'fabric');
    const knee = new T.Group();
    knee.name = 'knee';
    knee.position.y = -0.14;
    hip.add(knee);
    const foot = blob([0.058, 0.044, 0.09], [0, 0, 0], 12),
      fp = foot.getAttribute('position');
    for (let i = 0; i < fp.count; i++) if (fp.getY(i) < 0) fp.setY(i, fp.getY(i) * 0.8); // the rig's flatter sole
    foot.computeVertexNormals();
    foot.translate(0, -0.135, 0.025);
    part(knee, [
      paint(lathe([[0, 0.024], [0.034, 0.02], [0.0555, 0.004], [0.0545, -0.036], [0.058, -0.052], [0.0595, -0.062], [0.05, -0.068], [0, -0.068]], 12), (p) => (p.y < -0.046 ? shade(L.trousers, 0.84) : L.trousers), [-0.06, 0.02, 0.9, 0.96]),
      paint(lathe([[0, -0.05], [0.047, -0.055], [0.0505, -0.068], [0.0485, -0.1], [0.05, -0.125], [0, -0.13]], 12), shade(L.boots, 0.94)),
      paint(foot, (p) => (p.y < -0.153 ? L.sole : L.boots)),
    ], material, 'fabric', 'shoe');
    // The arms: a short T-shirt sleeve with its hem, then his bare arm and hand, its thumb forward and in.
    const arm = new T.Group();
    arm.name = side < 0 ? 'arm-left' : 'arm-right';
    arm.position.set(side * SHOULDER.x, SHOULDER.y, 0);
    arm.rotation.z = side * 0.12;
    root.add(arm);
    part(arm, [
      paint(lathe([[0, 0.047], [0.026, 0.043], [0.044, 0.031], [0.054, 0.013], [0.0565, -0.003], [0.056, -0.04], [0.0575, -0.071], [0.0545, -0.078], [0.04, -0.079], [0, -0.079]], 14), (p) => (p.y < -0.058 ? shade(L.shirt, 0.9) : L.shirt), [-0.08, 0.03, 0.94, 1.03]),
      paint(lathe([[0, -0.06], [0.041, -0.066], [0.0425, -UPPER], [0.032, -0.128], [0, -0.139]], 12), shade(L.skin, 0.97)),
    ], material, 'fabric');
    const elbow = new T.Group();
    elbow.name = 'elbow';
    elbow.position.y = -UPPER;
    arm.add(elbow);
    part(elbow, [
      paint(lathe([[0, 0.043], [0.03, 0.032], [0.0425, 0.0], [0.0415, -0.035], [0.037, -0.07], [0.028, -0.086], [0, -0.092]], 12), shade(L.skin, 0.98)),
      paint(blob([0.042, 0.05, 0.046], [0, -FORE, 0], 10), L.skin),
      paint(blob([0.0165, 0.027, 0.018], [-side * 0.03, -FORE + 0.012, 0.03], 7, [0.45, 0, side * 0.2]), L.skin),
    ], material, 'fabric');
    legs.push(hip);
    knees.push(knee);
    arms.push(arm);
    elbows.push(elbow);
  }
  const props: MatiasProps = { greens: new T.Group(), bass: new T.Group(), camera: new T.Group() };
  for (const [name, g] of Object.entries(props)) {
    g.name = name;
    g.visible = false;
    root.add(g);
  }
  part(props.greens, greensPieces(), material, 'fabric', 'greens');
  part(props.bass, bassPieces(), material, 'paint', 'bass');
  part(props.camera, cameraPieces(), material, 'paint', 'camera');
  root.userData.gait = { phase: 0, amount: 0 };
  root.userData.sole = 0;
  root.userData.lift = 0;
  const joints: MatiasJoints = {
    root,
    body,
    legs: legs as [T.Object3D, T.Object3D],
    knees: knees as [T.Object3D, T.Object3D],
    arms: arms as [T.Object3D, T.Object3D],
    elbows: elbows as [T.Object3D, T.Object3D],
  };
  atEase(joints);
  return { root, joints, props };
}

/* ------------------------------------------------------------------ */
/* His still poses                                                      */
/* ------------------------------------------------------------------ */
export const MATIAS_POSES = ['stand', 'feed', 'bass', 'camera'] as const;
export type MatiasPose = (typeof MATIAS_POSES)[number];
/** The seat he plays the bass on (the island's units, about his origin on the ground, +z the way he faces): its top `height` up, reaching from `back` behind him to `front` ahead. */
export const MATIAS_SEAT = { height: 0.44, back: -0.17, front: 0.1 };
export type StillOptions = MatiasOptions & { seat?: number };
/** Turn a prop so its long axis (`axis`) points along `to`, its `face` as near `look` as it can. */
function aim(g: T.Object3D, axis: V3, to: T.Vector3, face: V3, look: T.Vector3) {
  const X = to.clone().normalize(),
    Z = look.clone().addScaledVector(X, -look.dot(X)).normalize(),
    M = new T.Matrix4().makeBasis(X, new T.Vector3().crossVectors(Z, X), Z),
    x = vec(axis).normalize(),
    z = vec(face).normalize(),
    N = new T.Matrix4().makeBasis(x, new T.Vector3().crossVectors(z, x), z).transpose();
  g.quaternion.setFromRotationMatrix(M.multiply(N));
}
/** A leg solved from its hip to put its shoe's middle at (y, z) in the root's frame, the knee bending forward. */
function step(j: FigureJoints, k: 0 | 1, y: number, z: number, splay = 0) {
  const S = Math.hypot(0.135, 0.025),
    tilt = Math.atan2(0.025, 0.135),
    dz = z - j.legs[k].position.z,
    dy = y - HIP,
    d = Math.min(Math.hypot(dz, dy), 0.14 + S - 1e-4);
  j.legs[k].rotation.set(-(Math.atan2(dz, -dy) + Math.acos((0.14 * 0.14 + d * d - S * S) / (2 * 0.14 * d))), 0, (k ? 1 : -1) * splay);
  j.knees[k].rotation.set(Math.PI - Math.acos((0.14 * 0.14 + S * S - d * d) / (2 * 0.14 * S)) + tilt, 0, 0);
}
/** Pose him, his props with him: returns his root's lift (the root's frame, before its scale). */
function pose(b: ReturnType<typeof createMatias>, kind: MatiasPose, material: Material, o: StillOptions) {
  const { joints: j, props } = b;
  atEase(j);
  if (kind === 'camera') {
    // A slow step, his right arm up in front with the stick, his left swinging a little.
    const up = walking(j, 0.2, 0.62);
    lean(j, 0.03, [0, 0.004, 0.012]);
    const hand: V3 = [-0.185, 0.672, 0.166];
    reach(j, 0, hand, [-0.9, -0.9, -0.1]);
    props.camera.visible = true;
    props.camera.position.set(...hand);
    aim(props.camera, [0, 1, 0], new T.Vector3(-0.03, 1, 0.1), [0, 0, 1], new T.Vector3(0.12, 0, 1));
    return up;
  }
  if (kind === 'feed') {
    // Down on his right knee, his left foot flat ahead: the hips low, the body leaning to the cuys.
    const down = -0.118;
    lean(j, 0.3, [0.01, -0.004, 0.03]);
    // The kneeling leg: the thigh just off plumb, the shin back along the ground, its toe tucked under.
    j.legs[0].rotation.set(0.06, 0, -0.06);
    j.knees[0].rotation.set(1.33, 0, 0);
    step(j, 1, -down + 0.0352, 0.135, 0.05);
    const hand: V3 = [-0.05, 0.415, 0.235];
    reach(j, 0, hand, [-0.9, -0.2, -0.3]);
    reach(j, 1, [0.1, 0.39, 0.2], [0.9, -0.1, -0.3]);
    props.greens.visible = true;
    props.greens.position.set(...hand);
    aim(props.greens, [0, 0, 1], new T.Vector3(0.12, -0.42, 1), [0, 1, 0], new T.Vector3(0, 1, 0.3));
    return down;
  }
  if (kind === 'bass') {
    const up = seated(j, (o.seat ?? MATIAS_SEAT.height) / MATIAS_SCALE);
    lean(j, 0.06, [0.02, 0.002, 0.05]);
    // His boots hang easy, one a little ahead of the other.
    j.knees[0].rotation.x = Math.PI / 2 - 0.02;
    j.knees[1].rotation.x = Math.PI / 2 - 0.34;
    // The bass on his right thigh, against him, its neck up to his left and a little ahead, its face tipped up.
    const at = new T.Vector3(-0.045, 0.472, 0.196),
      neck = new T.Vector3(1, 0.27, 0.1).normalize(),
      face = new T.Vector3(-0.1, 0.2, 1);
    props.bass.visible = true;
    props.bass.position.copy(at);
    aim(props.bass, [1, 0, 0], neck, [0, 0, 1], face);
    props.bass.updateMatrix();
    const on = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyMatrix4(props.bass.matrix),
      pluck = on(-0.022, 0.03, 0.078),
      fret = on(0.315, 0.004, 0.012);
    reach(j, 0, pluck.toArray() as V3, [-0.8, 0.5, -0.3]);
    reach(j, 1, fret.toArray() as V3, [0.5, -0.9, 0]);
    // The strap: from the upper horn over his left shoulder, across his back and round to the tail.
    const b0 = on(BASS.tail + 0.9 * BASS.long, 0.3 * BASS.long, 0.02),
      b1 = on(BASS.tail + 0.02, 0.02, 0),
      q = (a: number, y: number, out: number) => {
        const s = onTorso(a, y, out),
          c = Math.cos(0.06),
          n = Math.sin(0.06),
          rot = (v: T.Vector3, dy = 0) => new T.Vector3(v.x, dy + (v.y - dy) * c - v.z * n, (v.y - dy) * n + v.z * c);
        return { p: rot(s.p, HIP), n: rot(s.n) };
      },
      path = [
        { p: b0, n: new T.Vector3(0.2, 0.3, 1).normalize() },
        q(0.62, 0.575, 0.022),
        q(1.0, 0.615, 0.02),
        q(1.75, 0.622, 0.02),
        q(2.5, 0.59, 0.02),
        q(3.1, 0.53, 0.02),
        q(3.75, 0.47, 0.02),
        q(4.35, 0.425, 0.02),
        { p: b1.clone().add(new T.Vector3(-0.03, 0, -0.03)), n: new T.Vector3(-1, 0.1, 0.1).normalize() },
        { p: b1, n: new T.Vector3(-1, 0.1, 0.4).normalize() },
      ],
      strap = new T.Group();
    strap.name = 'strap';
    part(strap, [strapPieces(path)], material, 'fabric', 'strap');
    b.root.add(strap);
    return up;
  }
  return 0;
}
/**
 * Matias standing still in a pose with its props, the props it does not use left out: a group with
 * its origin on the ground under him, facing +z, 1.0 tall. 'stand' at ease; 'feed' down on one knee,
 * a bundle of greens held out low ahead (their tips at about z 0.5, y 0.13); 'bass' seated on
 * MATIAS_SEAT, playing; 'camera' in a slow step, the camera held up a little above his head.
 */
export function matiasStill(material: Material, kind: MatiasPose = 'stand', o: StillOptions = {}) {
  const b = createMatias(material, o),
    out = new T.Group();
  out.name = `matias-${kind}`;
  b.root.position.y = pose(b, kind, material, o) * MATIAS_SCALE;
  for (const p of Object.values(b.props)) if (!p.visible) p.removeFromParent();
  out.add(b.root);
  return out;
}
/** Where hand k is as he is posed (his root's frame), for the checks. */
export const matiasHand = (j: FigureJoints, k: 0 | 1) => figureHand(j, k);
/** The lowest point of a boot as he is posed (his root's frame). */
export const matiasSole = (j: FigureJoints, k: 0 | 1) => soleOf(j.legs[k], j.knees[k]);
