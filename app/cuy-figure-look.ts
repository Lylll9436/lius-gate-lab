import * as T from 'three';
import { blob, DEPTH, lathe, paint, part, shade, torsoAt } from './city-people';
import { atEase, figureHand, FORE, HIP, lean, reach, seated, SHOULDER, smooth, soleOf, TAU, THIGH_R, UPPER, walking, type FigureJoints, type Material, type V3 } from './figure-rig';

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
  leaf: ['#6c8c40', '#7f9d4b', '#587a3b', '#8ea852'],
  stem: '#a9bd78',
  twine: '#cbb284',
  bass: '#9c4f43',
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
 * fewer), `flat` as thick as it is wide along `up` (round if not given; `up` may turn along it), closed
 * with round ends; `lobe` [how many, how deep, how far they twist] gives its section soft lobes, as a
 * lock of hair has strands. Every normal is the surface's own.
 */
function sweep(spine: T.Vector3[], r: number[], o: { radial?: number; steps?: number; flat?: number; up?: V3 | ((u: number) => T.Vector3); cap?: number; lobe?: [number, number, number] } = {}): Sweep {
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
/** A grid of corners as triangles: rows of corners, each row closed round if `round`. */
function patch(rows: Corner[][], round = false) {
  const m = mesher();
  for (let i = 0; i + 1 < rows.length; i++)
    for (let j = 0; j + (round ? 0 : 1) < rows[i].length; j++) {
      const k = (j + 1) % rows[i].length;
      m.quad(rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]);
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
function outline(points: [number, number][], n: number, tension?: number): [number, number][] {
  const curve = new T.CatmullRomCurve3(points.map(([x, y]) => new T.Vector3(x, y, 0)), true, tension === undefined ? 'centripetal' : 'catmullrom', tension);
  return curve.getSpacedPoints(n).slice(0, n).map((p) => [p.x, p.y]);
}
/**
 * A slab: the outline (in x and y) from z0 to z1, its edges rounded by `round`; `colour` from each
 * corner's place and normal; without its `back` (and the rounding there) if that is sunk in something.
 * Un-indexed, painted.
 */
function slab(loop: [number, number][], z0: number, z1: number, round: number, colour: string | ((p: T.Vector3, n: T.Vector3) => string), arc = 3, back = true) {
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
/**
 * His beard along the jaw, one side from the middle of his chin to the sideburn: its upper (front) edge
 * and its lower (back) edge, each [azimuth, height]. Its upper edge peaks a little under his lip, runs
 * low along the jaw and turns up in front of the ear into his hair.
 */
const JAW: { top: [number, number][]; foot: [number, number][] } = {
  top: [[0, 0.6625], [0.075, 0.6595], [0.17, 0.6535], [0.33, 0.654], [0.48, 0.6595], [0.64, 0.6695], [0.8, 0.6835], [0.92, 0.699], [1.01, 0.717], [1.075, 0.738], [1.12, 0.762], [1.145, 0.786], [1.16, 0.812], [1.165, 0.835]],
  foot: [[0, 0.59], [0.09, 0.59], [0.2, 0.59], [0.37, 0.591], [0.54, 0.594], [0.72, 0.6], [0.9, 0.61], [1.06, 0.626], [1.2, 0.648], [1.31, 0.677], [1.37, 0.71], [1.4, 0.75], [1.41, 0.79], [1.41, 0.83]],
};
/** His moustache's line ([x, y] and its half-thickness, his left; mirrored): fuller either side of the middle, its ends thinning out at the corners of his mouth. */
const TACHE: [number, number, number][] = [[0, 0.7035, 0.0092], [0.013, 0.7058, 0.0118], [0.028, 0.7045, 0.0122], [0.042, 0.699, 0.0108], [0.0525, 0.6905, 0.0088], [0.0585, 0.681, 0.0068]];
/** The tight crop's lower edge, one side: from under the fringe over the temple and the ear, down to the nape. */
const CROP: [number, number][] = [[0.62, 0.856], [0.8, 0.842], [0.95, 0.822], [1.06, 0.798], [1.16, 0.776], [1.3, 0.766], [1.46, 0.764], [1.62, 0.762], [1.78, 0.744], [1.95, 0.718], [2.18, 0.698], [2.5, 0.685], [2.82, 0.679], [Math.PI, 0.677]];
/** A corner on his head, `out` proud of it. */
const onSkin = (a: number, y: number, out: number, c: T.Color): Corner => {
  const { p, n } = onHead(a, y);
  return { p: p.addScaledVector(n, out), n, c };
};
/**
 * His head: skin, and on it his short beard, his moustache and the tight crop of his sides as thin
 * raised shades of it. Each is a shell a few thousandths thick whose rows run along its own edges, and
 * both its form and its colour ease in from the skin's there, so it has a soft, even edge and is never
 * a mask, a sticker or a smudge.
 */
function headPieces() {
  const L = MATIAS_LOOK,
    base = tint(L.skin),
    beard = tint(L.beard),
    hair = tint(L.hair),
    both = <V,>(one: V[], flip: (v: V) => V) => [...one.slice(1).reverse().map(flip), ...one],
    mirror = ([a, y]: [number, number]): [number, number] => [-a, y],
    skinRows = [0.585, 0.6, 0.618, 0.638, 0.66, 0.685, 0.71, 0.735, 0.76, 0.785, 0.81, 0.835, 0.86, 0.884].map((y) =>
      Array.from({ length: 22 }, (_, j) => {
        const a = wrap((TAU * j) / 22),
          b = Math.abs(a);
        // (Under the crop and the curls it is dark, so no skin shows between two locks.)
        return onSkin(a, y, 0, y > 0.875 || (b > 0.8 && y > 0.85) || (b > 1 && y > 0.8) || (b > 1.9 && y > 0.75) ? tint(L.hair, 0.6) : base);
      }),
    ),
    // The jaw: across it, how far from its upper edge, and how much of it is there.
    across = [[0, 0], [0.1, 0.24], [0.22, 0.6], [0.37, 0.9], [0.62, 1], [1, 0.92]],
    top = both(JAW.top, mirror),
    foot = both(JAW.foot, mirror),
    jaw = across.map(([w, m]) =>
      top.map((e, i) => {
        // (Fullest on the chin and in front of the ear, a lighter shade along the jaw between them.)
        const full = 1 - 0.3 * smooth(Math.abs(e[0]), 0.3, 0.6) * (1 - smooth(Math.abs(e[0]), 0.9, 1.12));
        return onSkin(T.MathUtils.lerp(e[0], foot[i][0], w), T.MathUtils.lerp(e[1], foot[i][1], w), 0.0062 * m - 0.0026 * (1 - m) ** 4, base.clone().lerp(beard, 0.95 * m * full));
      }),
    ),
    // The moustache: along its line, its section a soft mound.
    line = both(TACHE, ([x, y, r]): [number, number, number] => [-x, y, r]),
    n = 22,
    tache = [-1, -0.62, -0.3, 0, 0.3, 0.62, 1].map((w) =>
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
    // The crop: up from its lower edge, thin at first (the skin shows through a tight cut), then full.
    over = [[0, 0], [0.007, 0.3], [0.016, 0.62], [0.03, 0.9], [0.052, 1]],
    edge = [...CROP, ...CROP.slice(0, -1).reverse().map(mirror)],
    crop = [
      ...over.map(([d, m]) => edge.map(([a, y]) => onSkin(a, Math.min(y + d, 0.89), 0.0085 * m - 0.0026 * (1 - m) ** 4, base.clone().lerp(hair, 0.96 * m)))),
      ...[0.3, 0.6, 1].map((t) => edge.map(([a, y]) => onSkin(a, T.MathUtils.lerp(Math.min(y + 0.052, 0.89), 0.893, t), 0.0079, hair))),
    ];
  return [patch(skinRows, true), patch(formed(jaw, false, true)), patch(formed(tache, false, true)), patch(formed(crop, false, true))];
}
/**
 * A feature drawn on his face: a strip from x0 to x1 between the heights lo(t) and hi(t) (t 0..1
 * across), lying `out` proud of the skin, one flat colour.
 */
function drawn(xs: (t: number) => number, lo: (t: number) => number, hi: (t: number) => number, n: number, colour: string, out = 0.0022) {
  const m = mesher(),
    c = tint(colour),
    at = (x: number, y: number): Corner => {
      const a = azimuth(x, y),
        q = onHead(a, y);
      return { p: q.p.addScaledVector(q.n, out), n: q.n, c };
    };
  for (let i = 0; i < n; i++) {
    const t0 = i / n,
      t1 = (i + 1) / n;
    m.quad(at(xs(t0), lo(t0)), at(xs(t1), lo(t1)), at(xs(t1), hi(t1)), at(xs(t0), hi(t0)));
  }
  return m.geometry();
}
/** His mouth: a broad smile, its corners `w` out and `up` over its middle, its upper edge's middle `y` up, open `open`. */
const SMILE = { y: 0.6835, w: 0.046, up: 0.0125, open: 0.0205 };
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
    const brow = (t: number) => 0.8095 + 0.0062 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)) - 0.0125 * t * t,
      half = (t: number) => 0.0068 * Math.min(1, 0.74 + t * 1.6) * (1 - (0.68 * Math.max(0, t - 0.35)) / 0.65);
    out.push(drawn((t) => s * (0.0265 + 0.0575 * t), (t) => brow(t) - half(t), (t) => brow(t) + half(t), 8, L.brows));
  }
  // The smile: a crescent, open and bright.
  const S = SMILE,
    x = (t: number) => S.w * (2 * t - 1),
    bow = (t: number) => S.up * (2 * t - 1) ** 2,
    gap = (t: number) => S.open * (1 - (2 * t - 1) ** 2) ** 0.75;
  out.push(drawn((t) => x(t) * 1.06, (t) => S.y - 0.002 + bow(t) - gap(t) - 0.0028, (t) => S.y + bow(t) + 0.0022, 14, shade(L.beard, 0.66), 0.0042));
  out.push(drawn((t) => x(t) * 0.94, (t) => S.y + bow(t) - gap(t), (t) => S.y + bow(t) + 0.0003, 14, L.teeth, 0.0056));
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
export type Curl = { a: number; p: number; dir: number; turn: number; R: number; r: number; h?: number; long?: number };
function curlSpine(k: Curl) {
  const [cx, cy, cz] = DOME.c,
    [rx, ry, rz] = DOME.r,
    on = (a: number, p: number) => new T.Vector3(Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)),
    m = on(k.a, k.p),
    // Down the dome, and across it to his left.
    down = on(k.a, k.p + 1e-3).sub(m).normalize(),
    across = new T.Vector3().crossVectors(m, down).normalize(),
    n = 8;
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n,
      w = k.dir + k.turn * u,
      R = (k.R * T.MathUtils.lerp(1.15, 0.62, u)) / 0.143,
      d = m.clone().addScaledVector(across, R * Math.cos(w)).addScaledVector(down, -R * (k.long ?? 1.15) * Math.sin(w)).normalize(),
      // The root is down in the mass, the middle rides high, the tip tucks in.
      h = (k.h ?? 0) + T.MathUtils.lerp(-0.014, 0, smooth(u, 0, 0.4)) - 0.004 * smooth(u, 0.7, 1),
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
export const CURLS: Curl[] = (() => {
  const out: Curl[] = [],
    // (n, p, first azimuth, turn radius, thickness, height, length down)
    rows: [number, number, number, number, number, number, number][] = [
      [13, 0.99, 0.1, 0.0245, 0.0222, 0.003, 1.22],
      [10, 0.69, 0.38, 0.0262, 0.0238, 0.007, 1.14],
      [6, 0.39, 0.05, 0.0265, 0.0245, 0.0095, 1.08],
      [2, 0.08, 0.9, 0.0265, 0.0245, 0.0105, 1],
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
})();
/** The curls as built: the painted pieces (the curls, and under them the dark of the mass), and whether a point lies under them. */
function hairGeometry(curls: Curl[]) {
  const L = MATIAS_LOOK,
    sweeps = curls.map((k) => sweep(curlSpine(k), [0.62, 0.92, 1, 1, 0.86, 0.5].map((q) => q * k.r), { radial: 7, steps: 8, cap: 1, lobe: [2, 0.09, 3.2] })),
    // The hair's distance field: the nearest curl's surface (each a chain of its rings' middles).
    field = (x: number, y: number, z: number, skip = -1, k = 1) => {
      let best = 1;
      for (let s = 0; s < sweeps.length; s++) {
        if (s === skip) continue;
        const { c, r } = sweeps[s];
        if (Math.hypot(x - c[4].x, y - c[4].y, z - c[4].z) - 0.09 > best) continue;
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
      for (const [d, w] of [[0.008, 0.4], [0.018, 0.35], [0.034, 0.25]]) {
        const x = p.x + n.x * d,
          y = p.y + n.y * d,
          z = p.z + n.z * d;
        shut += (w * Math.max(0, d - Math.min(field(x, y, z), dome(x, y, z)))) / d;
      }
      shut = Math.min(1, shut);
      return mid.clone().lerp(light, 0.6 * smooth(n.y, 0, 0.95) * (1 - shut)).lerp(dark, smooth(shut, 0.12, 0.85));
    },
    // The dark of the mass, under and between the curls.
    under = paint(new T.SphereGeometry(1, 14, 4, 0, TAU, 0, 0.98).scale(DOME.r[0] - 0.004, DOME.r[1] - 0.004, DOME.r[2] - 0.004).translate(cx, cy, cz), shade(L.hair, 0.42));
  return {
    pieces: [under, ...sweeps.map((s, i) => shownOnly(skin(s, colour), (x, y, z) => dome(x, y, z) < -0.002 || field(x, y, z, i, 0.88) < -0.002))],
    // (Under the dome only where its dark cap is: below it his forehead and the tight crop show.)
    covers: (x: number, y: number, z: number) => field(x, y, z, -1, 0.88) < -0.003 || (y > cy + DOME.r[1] * 0.7 && dome(x, y, z) < -0.004),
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
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2,
      { p } = onTorso(a, m);
    if (matiasHeadReach(p.x, p.y, p.z) > 1) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** The T-shirt's body over the trousers' waist, its hem a soft edge over them, and the ribbed crew neck closed round his neck; what the waistcoat hides of it left out (`under`). */
function shirtGeometry(under = false) {
  const L = MATIAS_LOOK,
    body = PROFILE.filter(([, y]) => y > 0.33),
    hidden = (x: number, y: number, z: number) => under && y > 0.35 && y < 0.6 && Math.abs(Math.atan2(x, z)) > 0.75 && armhole(Math.atan2(x, z / DEPTH), y) > 0.022,
    out = [
      paint(lathe([[0, 0.262], [0.12, 0.264], [0.143, 0.283], [0.149, 0.31], [0.147, 0.335], [0, 0.34]], 18).scale(1, 1, DEPTH), L.trousers, [0.26, 0.33, 0.9, 1]),
      shownOnly(paint(lathe([[0, 0.298], [0.14, 0.297], [0.1545, 0.301], [0.1575, 0.309], [0.1555, 0.325], ...body.map(([r, y]) => [r + 0.003 * (y < 0.6 ? 1 : 0), y]), [0, 0.642]], 20).scale(1, 1, DEPTH), L.shirt, [0.29, 0.6, 0.88, 1.03]), hidden),
    ],
    // The neck band: a soft rib, half sunk in the shoulders, from under his jaw to 0.028 down them.
    m = mesher(),
    n = 24,
    radial = 4,
    ring = Array.from({ length: n }, (_, i) => {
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
        const w = (Math.PI * j) / radial,
          nn = down.clone().multiplyScalar(-Math.cos(w)).addScaledVector(up, Math.sin(w) * 1.4).normalize();
        return { p: mid.clone().addScaledVector(down, -Math.cos(w) * half * 1.1).addScaledVector(up, Math.sin(w) * 0.0095 - 0.001), n: nn, c: tint(L.rib) };
      });
    });
  for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) m.quad(ring[i][j], ring[(i + 1) % n][j], ring[(i + 1) % n][j + 1], ring[i][j + 1]);
  out.push(m.geometry());
  return out;
}
/** The torso as a solid for the canvas to lie on: its profile's own distance (0.86 as deep as it is wide). */
const torsoShape = {
  d(x: number, y: number, z: number) {
    const rho = Math.hypot(x, z / DEPTH);
    let best = 1e9,
      inside = y > PROFILE[0][1] && rho < girth(y);
    for (let i = 1; i < PROFILE.length; i++) {
      const [r0, y0] = PROFILE[i - 1],
        [r1, y1] = PROFILE[i],
        t = T.MathUtils.clamp(((rho - r0) * (r1 - r0) + (y - y0) * (y1 - y0)) / ((r1 - r0) ** 2 + (y1 - y0) ** 2), 0, 1);
      best = Math.min(best, Math.hypot(rho - r0 - (r1 - r0) * t, y - y0 - (y1 - y0) * t));
    }
    return inside ? -best : best;
  },
};
/** A patch pocket on the canvas: a soft pad at azimuth a and height y, w by h, with its flap. */
function pocket(a: number, y: number, w: number, h: number, out: number, colour: string, flap = true) {
  const { p, n } = onTorso(a, y, out),
    turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), n),
    place = (g: T.BufferGeometry) => g.applyQuaternion(turn).translate(p.x, p.y, p.z);
  const pieces = [place(slab(rounded(0, 0, w, h, Math.min(0.014, h * 0.45), 2), -0.012, 0.0085, 0.006, shade(colour, 0.93), 2, false))];
  if (flap) pieces.push(place(slab(rounded(0, h * 0.34, w * 1.1, h * 0.36, 0.01, 2), -0.012, 0.0145, 0.006, shade(colour, 0.84), 2, false)));
  return pieces;
}
/** The waistcoat's front edge from its hem to his neck ([azimuth, height], his left; mirrored), and its thickness. */
const VEST = {
  front: [[0.27, 0.327], [0.215, 0.342], [0.205, 0.385], [0.205, 0.43], [0.22, 0.47], [0.3, 0.512], [0.47, 0.553], [0.72, 0.59], [1.02, 0.616]] as [number, number][],
  back: [0.322, 0.619],
  thick: 0.013,
  arm: { at: [0.17, 0.588, 0.0] as V3, r: 0.07 },
};
/** How far a point of the torso (azimuth, height) is outside the waistcoat's armhole (negative in it). */
const armhole = (a: number, y: number) => {
  const { p } = onTorso(a, y),
    [x0, y0, z0] = VEST.arm.at;
  return Math.hypot(Math.abs(p.x) - x0, p.y - y0, p.z - z0) - VEST.arm.r;
};
/**
 * The keeper's waistcoat: sage canvas, one cloth lying on his torso from one front edge round his back to
 * the other, open down the front over his T-shirt and cut away to his neck, its edges rolled and bound a
 * shade darker; two flapped pockets low on it, a plain one on his chest, and a half belt on its back.
 */
function waistcoat() {
  const L = MATIAS_LOOK,
    V = VEST,
    base = tint(L.canvas),
    edge = tint(L.canvasDark),
    rows = [0, 0.012, 0.04, 0.09, 0.22, 0.36, 0.48, 0.58, 0.68, 0.78, 0.87, 0.94, 0.985, 1],
    half = [0, 0.008, 0.024, 0.055, 0.13, 0.21, 0.29, 0.37, 0.45, 0.53, 0.61, 0.7, 0.84, 1],
    cols = [...half.map((s): [number, number] => [1, s]), ...half.slice(0, -1).reverse().map((s): [number, number] => [-1, s])],
    grid = rows.map((v) =>
      cols.map(([side, s]): Corner => {
        const a0 = along(V.front.map((q) => q[0]), v),
          y0 = along(V.front.map((q) => q[1]), v),
          at = [T.MathUtils.lerp(a0, Math.PI, s), T.MathUtils.lerp(y0, T.MathUtils.lerp(V.back[0], V.back[1], v), smooth(s, 0, 0.35))];
        if (Math.abs(armhole(at[0], at[1])) < 0.0165)
          for (let k = 0; k < 6; k++) {
            const e = 1e-3,
              f = armhole(at[0], at[1]),
              ga = (armhole(at[0] + e, at[1]) - f) / e,
              gy = (armhole(at[0], at[1] + e) - f) / e,
              g = (ga / 0.14) ** 2 + gy ** 2 || 1;
            at[0] -= (f * ga) / 0.0196 / g;
            at[1] -= (f * gy) / g;
          }
        const [a, y] = at,
          hole = armhole(a, y),
          // How far in from the cloth's nearest edge (about, in units).
          d = Math.min(s * 0.42, v * 0.3, (1 - v) * 0.3, Math.abs(hole) < 1e-3 ? 0.0012 : hole),
          roll = d <= 0 ? -0.35 : Math.sin((Math.min(1, d / 0.011) * Math.PI) / 2),
          q = onTorso(side * a, y, V.thick * roll);
        return { ...q, c: base.clone().lerp(edge, 1 - smooth(d, 0.008, 0.017)).multiplyScalar(T.MathUtils.lerp(0.9, 1.03, smooth(y, 0.32, 0.6))) };
      }),
    );
  return [
    patch(formed(grid)),
    ...[-1, 1].flatMap((k) => pocket(k * 0.66, 0.392, 0.082, 0.072, V.thick, L.canvas)),
    ...pocket(0.64, 0.508, 0.052, 0.048, V.thick, L.canvas, false),
    ...pocket(Math.PI, 0.405, 0.12, 0.026, V.thick, L.canvasDark, false),
    // The yoke: a seam across his shoulder blades.
    skin(sweep(Array.from({ length: 9 }, (_, i) => onTorso(2.12 + (2.04 * i) / 8, 0.548 - 0.012 * Math.sin((Math.PI * i) / 8), V.thick - 0.001).p), [0.0072, 0.0072], { radial: 5, steps: 12, cap: 0 }), () => tint(L.canvasDark)),
  ];
}
/**
 * The other garment tried (matiasStill's `garment: 'apron'`): a short canvas apron, its bib on his chest
 * and its skirt to his knees, one cloth with rolled edges, a wide pocket on it, its straps crossed on his
 * back and tied behind at the waist. Standing only: the skirt does not follow his thighs as he sits or kneels.
 */
function apron() {
  const L = MATIAS_LOOK,
    base = tint(L.canvas),
    edge = tint(L.canvasDark),
    out = 0.012,
    waist = 0.375,
    cols = [-1, -0.985, -0.95, -0.88, -0.7, -0.46, -0.22, 0, 0.22, 0.46, 0.7, 0.88, 0.95, 0.985, 1],
    grid = [0.19, 0.194, 0.204, 0.222, 0.26, 0.3, 0.34, 0.372, 0.4, 0.43, 0.47, 0.51, 0.54, 0.551, 0.555].map((y) =>
      cols.map((k): Corner => {
        const half = T.MathUtils.lerp(1.12, 0.6, smooth(y, 0.35, 0.45)),
          a = half * k,
          d = Math.min((1 - Math.abs(k)) * half * 0.15, y - 0.19, 0.555 - y),
          roll = d <= 0 ? -0.2 : Math.sin((Math.min(1, d / 0.011) * Math.PI) / 2),
          c = base.clone().lerp(edge, 1 - smooth(d, 0.008, 0.017)).multiplyScalar(T.MathUtils.lerp(0.88, 1.03, smooth(y, 0.2, 0.5)));
        if (y > 0.35) return { ...onTorso(a, y, out * roll), c };
        const r = girth(0.35) + out * Math.max(0.3, roll) + 0.1 * (0.35 - y),
          n = new T.Vector3(Math.sin(a), 0.1, Math.cos(a)).normalize();
        return { p: new T.Vector3(r * Math.sin(a), y, r * Math.cos(a) * (DEPTH + 0.35 * (0.35 - y))), n, c };
      }),
    ),
    band = (pts: V3[], up: (u: number) => T.Vector3, r = 0.019) => skin(sweep(pts.map(vec), [r, r], { flat: 0.42, radial: 6, steps: 14, cap: 1, up }), () => edge.clone()),
    on = (a: number, y: number, o = 0.007) => onTorso(a, y, o).p.toArray() as V3;
  return [
    patch(formed(grid)),
    // (Its inside, below the waist, where it hangs free.)
    patch(formed(grid.slice(0, 8).map((row) => row.map((q) => ({ p: q.p.clone().addScaledVector(q.n, -0.008), n: q.n.clone().negate(), c: edge }))))),
    paint(lathe([[girth(waist), waist - 0.021], [girth(waist) + 0.0165, waist - 0.017], [girth(waist) + 0.0185, waist], [girth(waist) + 0.0165, waist + 0.017], [girth(waist), waist + 0.021]], 22).scale(1, 1, DEPTH), L.canvasDark),
    // The straps, up over his shoulders and crossed on his back.
    ...[-1, 1].map((k) => {
      const A: [number, number][] = [[0.5, 0.548], [0.72, 0.588], [1.1, 0.619], [2.0, 0.619], [2.5, 0.585], [2.95, 0.52], [3.4, 0.45], [3.75, 0.385]];
      return band(A.map(([a, y]) => on(k * a, y)), (u) => {
        const f = u * (A.length - 1),
          i = Math.min(A.length - 2, Math.floor(f));
        return onTorso(k * A[i][0], A[i][1]).n.lerp(onTorso(k * A[i + 1][0], A[i + 1][1]).n, f - i);
      });
    }),
    // The bow at his back.
    ...[-1, 1].flatMap((k) => [paint(blob([0.036, 0.021, 0.014], [k * 0.034, waist + 0.006, -girth(waist) * DEPTH - 0.024], 9, [0, 0, k * 0.35]), L.canvasDark), paint(blob([0.0135, 0.04, 0.009], [k * 0.02, waist - 0.045, -girth(waist) * DEPTH - 0.021], 7, [0, 0, k * 0.3]), shade(L.canvasDark, 0.94))]),
    paint(blob([0.0165, 0.0165, 0.0165], [0, waist, -girth(waist) * DEPTH - 0.028], 8), shade(L.canvasDark, 0.92)),
    slab(rounded(0, 0.285, 0.15, 0.085, 0.016, 2), 0.13, 0.171, 0.007, shade(L.canvas, 0.92), 2, false),
    ...pocket(0.24, 0.505, 0.05, 0.05, out, L.canvas, false),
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
    // The neck, its board dark, and the strings as two pale bands down it to the bridge.
    slab(rounded((0.09 + B.neck) / 2, 0, B.neck - 0.09, 0.07, 0.012, 2), -0.022, 0.05, 0.016, (p, n) => (n.z > 0.6 ? L.board : L.maple)),
    ...[-0.0145, 0.0145].map((y) => slab(rounded((B.neck + B.tail + 0.05) / 2, y, B.neck - B.tail - 0.05, 0.0155, 0.004, 1), 0.03, 0.0555, 0.004, L.string, 1)),
    slab(rounded(0.018, 0, 0.052, 0.086, 0.01, 2), 0.02, 0.049, 0.008, L.pickup, 1),
    slab(rounded(B.tail + 0.047, 0, 0.044, 0.08, 0.008, 2), 0.02, 0.052, 0.006, L.metal, 1),
    // The headstock, its tuners two and two chunky lugs on its upper edge.
    slab(outline([[B.neck - 0.02, 0.034], [B.neck + 0.03, 0.05], [B.neck + 0.09, 0.056], [B.head, 0.04], [B.head + 0.005, 0.004], [B.neck + 0.09, -0.03], [B.neck + 0.03, -0.038], [B.neck - 0.02, -0.034]], 20), -0.028, 0.042, 0.014, L.maple),
    ...[0.032, 0.08].map((x) => paint(blob([0.021, 0.026, 0.021], [B.neck + x, 0.062, 0.005], 8), L.metal)),
    ...[[-0.062, -0.085], [-0.022, -0.078]].map(([x, y]) => paint(blob([0.015, 0.015, 0.014], [x, y, h + 0.008], 8), L.metal)),
  ];
}
/**
 * The greens: long blades from the stems in his hand, each a leaf with a fold down its middle, widest
 * past its middle and running out to a soft point, arching over at the ends; darker ones behind, tied
 * with twine just ahead of his hand.
 */
function greensPieces() {
  const L = MATIAS_LOOK,
    m = mesher(),
    // Each blade: its bearing across (radians), its rise, its length, how far its tip droops, its half-width, its green.
    blades: [number, number, number, number, number, number][] = [
      [0.02, 0.2, 0.4, 0.13, 0.034, 0], [-0.26, 0.12, 0.38, 0.12, 0.033, 1], [0.3, 0.13, 0.37, 0.11, 0.033, 1], [-0.13, 0.03, 0.36, 0.07, 0.034, 2],
      [0.16, 0.02, 0.35, 0.06, 0.034, 2], [-0.48, 0.05, 0.32, 0.09, 0.032, 0], [0.52, 0.06, 0.31, 0.09, 0.032, 3], [-0.04, -0.12, 0.31, 0.02, 0.033, 0],
    ];
  for (const [turn, rise, long, droop, wide, green] of blades) {
    const n = 9,
      leaf = tint(L.leaf[green]),
      stem = tint(L.stem),
      out = new T.Vector3(Math.sin(turn), 0, Math.cos(turn)),
      side = new T.Vector3(Math.cos(turn), 0, -Math.sin(turn)),
      // Both faces: the upper, and the under a shade deeper, a little below it, meeting at the leaf's edges.
      rows = [1, -1].map((face) =>
        Array.from({ length: n + 1 }, (_, i) => {
          const u = i / n,
            z = -0.02 + (long + 0.02) * u,
            y = rise * long * u * 1.6 - droop * u ** 2.4 * 1.5,
            w = Math.max(0.0008, wide * (u < 0.62 ? T.MathUtils.lerp(0.42, 1, smooth(u, 0.02, 0.62)) : Math.sqrt(Math.max(0, 1 - ((u - 0.62) / 0.38) ** 2)) ** 0.9));
          return [-1, -0.55, 0, 0.55, 1].map((k): Corner => {
            const p = out.clone().multiplyScalar(z).addScaledVector(side, k * w),
              fold = 0.011 * Math.abs(k) * (w / wide),
              thick = 0.0085 * (1 - k * k) * Math.min(1, w / 0.015);
            p.y += y + fold + (face > 0 ? thick : -thick);
            const c = stem.clone().lerp(leaf, smooth(u, 0.08, 0.34)).multiplyScalar((face > 0 ? 1 : 0.78) * (k === 0 ? 1.12 : 1));
            return { p, n: new T.Vector3(0, face, 0), c };
          });
        }),
      );
    for (const face of rows) {
      const grid = formed(face);
      for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) m.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]);
    }
  }
  return [m.geometry(), paint(lathe([[0, -0.055], [0.028, -0.055], [0.036, -0.044], [0.036, 0.02], [0.03, 0.05], [0, 0.05]], 9).rotateX(Math.PI / 2), L.stem, [-0.04, 0.04, 0.9, 1.03]), paint(new T.TorusGeometry(0.035, 0.0115, 6, 12).translate(0, 0, 0.055), L.twine)];
}
/**
 * The camera on its stick: a pale, slim stick (0.07 through) with a dark grip, a collar, and on it a small
 * upright camera, wider than the stick, with a big round lens on its front and its back (it sees all round
 * him), no logo. Its origin the grip, its long axis y.
 */
export const CAMERA = { long: 0.3, body: [0.122, 0.172, 0.082] as V3 };
function cameraPieces() {
  const L = MATIAS_LOOK,
    C = CAMERA,
    [w, h, d] = C.body,
    y = C.long + h / 2;
  return [
    paint(lathe([[0, -0.085], [0.03, -0.085], [0.0385, -0.076], [0.0385, 0.052], [0.0365, 0.056], [0, 0.056]], 12), shade(L.camera, 1.15)),
    paint(lathe([[0, 0.05], [0.0355, 0.05], [0.0355, C.long - 0.03], [0.046, C.long - 0.022], [0.046, C.long + 0.004], [0.036, C.long + 0.014], [0, C.long + 0.014]], 12), (p) => (p.y > C.long - 0.027 ? shade(L.camera, 1.15) : L.stick)),
    slab(rounded(0, y, w, h, 0.042, 5), -d / 2, d / 2, 0.022, L.camera, 3),
    ...[-1, 1].flatMap((s) => [
      paint(new T.CylinderGeometry(0.044, 0.047, 0.014, 18).rotateX((s * Math.PI) / 2).translate(0, y + 0.028, (s * d) / 2), L.lensRing),
      paint(blob([0.036, 0.036, 0.022], [0, y + 0.028, s * (d / 2 + 0.004)], 14), (p) => (Math.hypot(p.x + 0.011, p.y - y - 0.04) < 0.0095 ? shade(L.lensRing, 1.25) : L.lens)),
    ]),
  ];
}
/**
 * A woven band lying along a path ([place, the way its face turns] each), 0.078 wide: a charcoal ground
 * between crimson edges, and up and down it a cream stair with mustard or teal under it by turns, every
 * tread two stitches long (0.013 a stitch: flat cells, so it is a weave and never a print). `settle`
 * lays each corner of it on what is under it, so it bends over his shoulder and round his back.
 */
function strapPieces(path: { p: T.Vector3; n: T.Vector3 }[], settle: (p: T.Vector3, n: T.Vector3) => { p: T.Vector3; n: T.Vector3 }) {
  const W = MATIAS_LOOK.weave,
    curve = new T.CatmullRomCurve3(path.map((q) => q.p), false, 'centripetal'),
    length = curve.getLength(),
    wide = 6,
    cell = 0.013,
    half = (wide * cell) / 2,
    n = Math.round(length / 0.0145),
    m = mesher(),
    stair = [1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 2, 2],
    rows = Array.from({ length: n + 1 }, (_, i) => {
      const u = i / n,
        p = curve.getPointAt(u),
        t = curve.getTangentAt(u),
        f = curve.getUtoTmapping(u, u * length) * (path.length - 1),
        k = Math.min(path.length - 2, Math.floor(f)),
        up = path[k].n.clone().lerp(path[k + 1].n, smooth(f - k, 0, 1));
      up.addScaledVector(t, -up.dot(t)).normalize();
      return { p, up, s: new T.Vector3().crossVectors(t, up) };
    }),
    corner = (R: (typeof rows)[number], x: number, lift: number, c: T.Color): Corner => {
      const q = settle(R.p.clone().addScaledVector(R.s, x), R.up);
      return { p: q.p.addScaledVector(q.n, lift), n: q.n, c };
    };
  for (let i = 0; i < n; i++) {
    const A = rows[i],
      B = rows[i + 1],
      h = stair[i % 12],
      fill = Math.floor(i / 12) % 2 ? W.teal : W.mustard;
    // Cells of one colour across are one quad.
    const cells = Array.from({ length: wide }, (_, j) => (j === 0 || j === wide - 1 ? W.crimson : j === h ? W.cream : j < h ? fill : W.ground));
    for (let j = 0, k = 1; j < wide; j = k++) {
      while (k < wide && cells[k] === cells[j]) k++;
      const c = tint(cells[j]);
      m.quad(corner(A, -half + j * cell, 0.009, c), corner(A, -half + k * cell, 0.009, c), corner(B, -half + k * cell, 0.009, c), corner(B, -half + j * cell, 0.009, c));
    }
    for (const s of [-1, 1]) {
      const q = (R: typeof A, l: number): Corner => ({ ...corner(R, s * half, l, tint(W.crimson, 0.8)), n: R.s.clone().multiplyScalar(s) });
      m.quad(q(A, 0.009), q(B, 0.009), q(B, -0.008), q(A, -0.008));
    }
  }
  return m.geometry();
}
/**
 * A mitten closed round a bar: the fingers one soft band from the palm round the bar's far side, and the
 * thumb over it from the other. `at` the bar's middle there, `bar` the way it runs, `palm` the way from it
 * to the palm, `r` the bar's half-thickness; `way` 1 or -1 which way round the fingers go.
 */
function gripPieces(at: T.Vector3, bar: T.Vector3, palm: T.Vector3, r: number, way = 1) {
  const L = MATIAS_LOOK,
    d = bar.clone().normalize(),
    q = palm.clone().addScaledVector(d, -palm.dot(d)).normalize(),
    s = new T.Vector3().crossVectors(d, q).multiplyScalar(way),
    round = (a: number, out: number, shift: number) => at.clone().addScaledVector(q, Math.cos(a) * out).addScaledVector(s, Math.sin(a) * out).addScaledVector(d, shift),
    arc = (a0: number, a1: number, out: number, shift: number, n = 6) => Array.from({ length: n + 1 }, (_, i) => round(a0 + ((a1 - a0) * i) / n, out, shift)),
    upOf = (a0: number, a1: number) => (u: number) => round(a0 + (a1 - a0) * u, 1, 0).sub(at),
    flesh = tint(L.skin),
    band = (a0: number, a1: number, wide: number[], shift: number, flat: number) => skin(sweep(arc(a0, a1, r + 0.0125, shift), wide, { radial: 8, steps: 8, cap: 1, flat, up: upOf(a0, a1) }), () => flesh.clone());
  return [band(0.35, 3.75, [0.036, 0.038, 0.037, 0.034, 0.027], 0, 0.42), band(-0.4, -2.35, [0.021, 0.022, 0.019], 0.012, 0.72)];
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
  part(body, [...shirtGeometry(garment === 'waistcoat'), ...(garment === 'waistcoat' ? waistcoat() : garment === 'apron' ? apron() : [])], material, 'fabric', 'matias-clothes');
  const hair = hairGeometry(o.curls ?? CURLS);
  part(body, hair.pieces, material, 'fabric', 'matias-hair');
  const nose = onHead(0, 0.7295),
    ears = [-1, 1].map((s) => paint(blob([0.03, 0.042, 0.032], [s * 0.129, 0.744, 0.0], 10, [0, 0, s * -0.1]), (p) => (Math.abs(p.x) > 0.1515 ? shade(L.skin, 0.99) : shade(L.skin, 0.92))));
  part(body, [
    ...headPieces().map((g) => shownOnly(g, (x, y, z) => hair.covers(x, y, z) || (y < 0.64 && torsoShape.d(x, y, z) < -0.012))),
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
    part(hip, [paint(lathe([[0, 0.03], [0.05, 0.025], [THIGH_R, 0.0], [0.061, -0.07], [0.0575, -0.14], [0.034, -0.166], [0, -0.172]], 11), L.trousers, [-0.17, 0.02, 0.93, 1.02])], material, 'fabric');
    const knee = new T.Group();
    knee.name = 'knee';
    knee.position.y = -0.14;
    hip.add(knee);
    const foot = blob([0.058, 0.044, 0.09], [0, 0, 0], 11),
      fp = foot.getAttribute('position');
    for (let i = 0; i < fp.count; i++) if (fp.getY(i) < 0) fp.setY(i, fp.getY(i) * 0.8); // the rig's flatter sole
    foot.computeVertexNormals();
    foot.translate(0, -0.135, 0.025);
    part(knee, [
      paint(lathe([[0, 0.024], [0.034, 0.02], [0.0555, 0.004], [0.0545, -0.036], [0.058, -0.052], [0.0595, -0.062], [0.05, -0.068], [0.04, -0.066]], 11), (p) => (p.y < -0.046 ? shade(L.trousers, 0.84) : L.trousers), [-0.06, 0.02, 0.9, 0.96]),
      paint(lathe([[0.047, -0.056], [0.0505, -0.068], [0.0485, -0.1], [0.05, -0.125]], 11), shade(L.boots, 0.94)),
      paint(foot, (p) => (p.y < -0.153 ? L.sole : L.boots)),
    ], material, 'fabric', 'shoe');
    // The arms: a short T-shirt sleeve with its hem, then his bare arm and hand, its thumb forward and in.
    const arm = new T.Group();
    arm.name = side < 0 ? 'arm-left' : 'arm-right';
    arm.position.set(side * SHOULDER.x, SHOULDER.y, 0);
    arm.rotation.z = side * 0.12;
    root.add(arm);
    part(arm, [
      paint(lathe([[0, 0.047], [0.026, 0.043], [0.044, 0.031], [0.054, 0.013], [0.0565, -0.003], [0.056, -0.04], [0.0575, -0.071], [0.0545, -0.078], [0.04, -0.079]], 13), (p) => (p.y < -0.058 ? shade(L.shirt, 0.9) : L.shirt), [-0.08, 0.03, 0.94, 1.03]),
      paint(lathe([[0.041, -0.068], [0.0425, -UPPER], [0.032, -0.128], [0, -0.139]], 11), shade(L.skin, 0.97)),
    ], material, 'fabric');
    const elbow = new T.Group();
    elbow.name = 'elbow';
    elbow.position.y = -UPPER;
    arm.add(elbow);
    part(elbow, [
      paint(lathe([[0, 0.043], [0.03, 0.032], [0.0425, 0.0], [0.0415, -0.035], [0.037, -0.07], [0.03, -0.084]], 11), shade(L.skin, 0.98)),
      paint(blob([0.042, 0.05, 0.046], [0, -FORE, 0], 10), L.skin),
      paint(blob([0.0185, 0.029, 0.0195], [-side * 0.029, -FORE + 0.01, 0.033], 7, [0.45, 0, side * 0.2]), L.skin),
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
/** Pose him, his props with him: returns his root's lift (the root's frame, before its scale). */
function pose(b: ReturnType<typeof createMatias>, kind: MatiasPose, material: Material, o: StillOptions) {
  const { joints: j, props } = b,
    grips: T.BufferGeometry[] = [],
    /** Hand k closed round a bar (its middle `at`, running along `bar`, `r` thick to its middle), its palm on the side `palm` of it. */
    hold = (k: 0 | 1, at: T.Vector3, bar: T.Vector3, palm: V3, r: number, bend: V3, way: number) => {
      const d = bar.clone().normalize(),
        q = vec(palm);
      q.addScaledVector(d, -q.dot(d)).normalize();
      reach(j, k, at.clone().addScaledVector(q, r + 0.018).toArray() as V3, bend);
      grips.push(...gripPieces(at, d, q, r, way));
    },
    done = (up: number) => {
      if (grips.length) {
        const hands = new T.Group();
        hands.name = 'hands';
        part(hands, grips, material, 'fabric', 'hands');
        b.root.add(hands);
      }
      return up;
    };
  atEase(j);
  if (kind === 'camera') {
    // A slow step, his right arm up in front with the stick, his left swinging a little.
    const up = walking(j, 0.2, 0.62),
      at = new T.Vector3(-0.172, 0.655, 0.2),
      bar = new T.Vector3(-0.05, 1, 0.09);
    lean(j, 0.03, [0, 0.006, 0.02]);
    props.camera.visible = true;
    props.camera.position.copy(at);
    aim(props.camera, [0, 1, 0], bar, [0, 0, 1], new T.Vector3(0.1, 0, 1));
    hold(0, at, bar, [-0.45, 0, -1], 0.037, [-0.9, -0.9, -0.1], -1);
    return done(up);
  }
  if (kind === 'feed') {
    // Down on his right knee, his left foot flat ahead: the hips low, the body leaning to the cuys, his left hand on his knee.
    const down = -0.1135,
      at = new T.Vector3(-0.04, 0.425, 0.226),
      bar = new T.Vector3(0.13, -0.5, 1);
    // (He leans only so far that his face is still seen from the town's camera.)
    lean(j, 0.2, [0.012, -0.004, 0.044]);
    // The kneeling leg: the thigh just off plumb, the knee on the ground, the shin back and up a little to
    // the heel, the toe of his boot tucked under on the ground. The other: its boot flat, its shin upright.
    j.legs[0].rotation.set(0.06, 0, -0.06);
    j.knees[0].rotation.set(1.945, 0, 0);
    j.legs[1].rotation.set(-1.3817, 0, 0.05);
    j.knees[1].rotation.set(1.3817, 0, 0);
    reach(j, 1, [0.095, 0.393, 0.158], [0.9, -0.1, -0.3]);
    props.greens.visible = true;
    props.greens.position.copy(at);
    aim(props.greens, [0, 0, 1], bar, [0, 1, 0], new T.Vector3(0, 1, 0.3));
    hold(0, at, bar, [-0.8, 0.1, -0.35], 0.036, [-0.9, -0.2, -0.3], 1);
    return done(down);
  }
  if (kind === 'bass') {
    const up = seated(j, (o.seat ?? MATIAS_SEAT.height) / MATIAS_SCALE),
      tip = 0.06;
    lean(j, tip, [0.02, 0.002, 0.05]);
    // His boots hang easy, one a little ahead of the other.
    j.knees[0].rotation.x = Math.PI / 2 - 0.02;
    j.knees[1].rotation.x = Math.PI / 2 - 0.34;
    // The bass on his right thigh, against him, its neck up to his left and a little ahead, its face tipped up.
    const g = props.bass;
    g.visible = true;
    g.position.set(-0.045, 0.474, 0.193);
    aim(g, [1, 0, 0], new T.Vector3(1, 0.27, 0.1), [0, 0, 1], new T.Vector3(-0.1, 0.24, 1));
    g.updateMatrix();
    const on = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyMatrix4(g.matrix),
      way = (x: number, y: number, z: number) => new T.Vector3(x, y, z).transformDirection(g.matrix);
    // His right hand over the strings, its fingers down on them; his left round the neck, its fingers up over the board.
    reach(j, 0, on(-0.034, 0.046, 0.086).toArray() as V3, [-0.8, 0.5, -0.3]);
    grips.push(skin(sweep([on(-0.036, 0.05, 0.094), on(-0.03, 0.02, 0.098), on(-0.024, -0.006, 0.078)], [0.034, 0.033, 0.026], { radial: 8, steps: 6, cap: 1, flat: 0.5, up: () => way(0, 0.25, 1) }), () => tint(MATIAS_LOOK.skin)));
    hold(1, on(0.305, 0, 0.014), way(1, 0, 0), way(0, -0.75, -0.65).toArray() as V3, 0.037, [0.5, -0.9, 0], -1);
    // The strap: from the upper horn over his left shoulder, across his back and round his right side to the tail.
    const c = Math.cos(tip),
      n = Math.sin(tip),
      // (A point and a way of the body as it leans, and back.)
      tilt = (v: T.Vector3, k: 1 | -1, y0: number) => new T.Vector3(v.x, y0 + (v.y - y0) * c - k * v.z * n, k * (v.y - y0) * n + v.z * c),
      lay = (a: number, y: number) => {
        const q = onTorso(a, y, VEST.thick + 0.004);
        return { p: tilt(q.p, 1, HIP), n: tilt(q.n, 1, 0) };
      },
      settle = (p: T.Vector3, up: T.Vector3) => {
        const q = tilt(p, -1, HIP),
          d = torsoShape.d(q.x, q.y, q.z),
          e = 2e-3,
          g = new T.Vector3(torsoShape.d(q.x + e, q.y, q.z) - torsoShape.d(q.x - e, q.y, q.z), torsoShape.d(q.x, q.y + e, q.z) - torsoShape.d(q.x, q.y - e, q.z), torsoShape.d(q.x, q.y, q.z + e) - torsoShape.d(q.x, q.y, q.z - e)).normalize(),
          near = 1 - smooth(d, 0.045, 0.085);
        return { p: tilt(q.addScaledVector(g, (VEST.thick + 0.004 - d) * near), 1, HIP), n: up.clone().lerp(tilt(g, 1, 0), near).normalize() };
      },
      strap = new T.Group();
    strap.name = 'strap';
    part(strap, [
      strapPieces([
        { p: on(BASS.tail + 0.9 * BASS.long, 0.29 * BASS.long, 0.034), n: way(0, 0, 1) },
        { p: on(BASS.tail + 0.93 * BASS.long, 0.4 * BASS.long, 0.004), n: way(0, 0.8, 0.6) },
        lay(0.72, 0.588),
        lay(1.2, 0.609),
        lay(1.85, 0.609),
        lay(2.4, 0.588),
        lay(2.95, 0.54),
        lay(3.5, 0.485),
        lay(4.05, 0.44),
        lay(4.55, 0.416),
        { p: new T.Vector3(-0.176, 0.42, 0.07), n: new T.Vector3(-1, 0.1, 0) },
        { p: on(BASS.tail + 0.004, 0, -0.018), n: way(-1, 0, -0.15) },
      ], settle),
    ], material, 'fabric', 'strap');
    b.root.add(strap);
    return done(up);
  }
  return done(0);
}
/**
 * Matias standing still in a pose with its props, the props it does not use left out: a group with
 * its origin on the ground under him, facing +z, 1.02 tall. 'stand' at ease; 'feed' down on his right
 * knee, a bundle of greens held out low ahead (their tips from 0.05 to 0.2 up, at z 0.45 to 0.58);
 * 'bass' seated on MATIAS_SEAT, playing; 'camera' in a slow step, the camera held up over his head.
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
