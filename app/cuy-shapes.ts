import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { taper } from './city-people';

/* The zoo's small shape helpers: tubes, paint and merging for its built things; sheets, blades and limbs for its plants. */
export type V3 = [number, number, number];

const tone = new T.Color(),
  toneB = new T.Color();
export const between = (a: string, b: string, f: number, k = 1) => tone.set(a).lerp(toneB.set(b), T.MathUtils.clamp(f, 0, 1)).multiplyScalar(k).clone();
/** A smooth tube through points with round ends. */
export function tube(points: V3[], radii: number[], seg: number, radial: number) {
  const g = taper(points, radii, seg, radial),
    index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return g;
}
export function painted(g: T.BufferGeometry, colour: (p: T.Vector3, n: T.Vector3) => T.Color) {
  const q = g.getAttribute('position'),
    m = g.getAttribute('normal'),
    out = new Float32Array(q.count * 3),
    p = new T.Vector3(),
    n = new T.Vector3();
  for (let i = 0; i < q.count; i++) colour(p.fromBufferAttribute(q, i), n.fromBufferAttribute(m, i)).toArray(out, i * 3);
  g.setAttribute('color', new T.BufferAttribute(out, 3));
  return g;
}
export function merged(list: T.BufferGeometry[]) {
  const plain = list.map((g) => {
    const f = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(f.attributes)) if (!['position', 'normal', 'color'].includes(name)) f.deleteAttribute(name);
    return f;
  });
  const out = mergeGeometries(plain)!;
  for (const g of new Set([...list, ...plain])) g.dispose();
  return out;
}

/* ------------------------------------------------------------------ */
/* The plants' own: one sheet of corners a mesh, blades and limbs in it */
/* ------------------------------------------------------------------ */
/** A colour in the numbers the corners carry (linear red, green, blue). */
export type Tone = readonly [number, number, number];
const tones = new Map<string, Tone>();
/** A palette colour in those numbers, worked out once. */
export function toneOf(hex: string): Tone {
  let t = tones.get(hex);
  if (!t) tones.set(hex, (t = new T.Color(hex).toArray() as V3));
  return t;
}
/** `f` of the way from one to the other (0 to 1), `k` as bright. */
export function blend(a: Tone, b: Tone, f: number, k = 1): Tone {
  const q = f < 0 ? 0 : f > 1 ? 1 : f;
  return [(a[0] + (b[0] - a[0]) * q) * k, (a[1] + (b[1] - a[1]) * q) * k, (a[2] + (b[2] - a[2]) * q) * k];
}
export const unit = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
/**
 * The corners and faces of one mesh, gathered plant by plant into plain lists: no geometry a leaf, and
 * the corners shared (an index), so whatever is later worked out for each corner is worked out once.
 */
export function createSheet() {
  const at: number[] = [],
    normal: number[] = [],
    colour: number[] = [],
    index: number[] = [];
  return {
    at,
    index,
    corner(p: V3, n: V3, c: Tone) {
      at.push(p[0], p[1], p[2]);
      normal.push(n[0], n[1], n[2]);
      colour.push(c[0], c[1], c[2]);
      return at.length / 3 - 1;
    },
    /** A face, turned to look the way its corners' normals do. */
    face: (a: number, b: number, c: number) => {
      const [A, B, C] = [a * 3, b * 3, c * 3],
        ux = at[B] - at[A],
        uy = at[B + 1] - at[A + 1],
        uz = at[B + 2] - at[A + 2],
        vx = at[C] - at[A],
        vy = at[C + 1] - at[A + 1],
        vz = at[C + 2] - at[A + 2],
        looks =
          (uy * vz - uz * vy) * (normal[A] + normal[B] + normal[C]) +
          (uz * vx - ux * vz) * (normal[A + 1] + normal[B + 1] + normal[C + 1]) +
          (ux * vy - uy * vx) * (normal[A + 2] + normal[B + 2] + normal[C + 2]);
      if (looks >= 0) index.push(a, b, c);
      else index.push(a, c, b);
    },
    /** A face seen from both sides, lit alike on either. */
    both: (a: number, b: number, c: number) => {
      index.push(a, b, c, a, c, b);
    },
    faces: () => index.length / 3,
    geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(colour, 3));
      g.setIndex(index);
      return g;
    },
  };
}
export type Sheet = ReturnType<typeof createSheet>;
/** Joins two rows of corners (each one corner, or as many as the other) by faces. */
export function joinRows(S: Sheet, a: number[], b: number[], twoSided = false) {
  const put = twoSided ? S.both : S.face;
  for (let i = 0; i + 1 < Math.max(a.length, b.length); i++) {
    if (a.length > 1) put(a[i], a[i + 1], b.length > 1 ? b[i] : b[0]);
    if (b.length > 1) put(b[i], b[i + 1], a.length > 1 ? a[i + 1] : a[0]);
  }
}
/** Joins two level rings of corners of whatever counts, each corner to the nearest one round: a fluted foot into a plain round trunk. */
export function joinRings(S: Sheet, a: readonly number[], b: readonly number[]) {
  const [p, q] = [a, b].map((ring) => {
    const x = ring.reduce((s, i) => s + S.at[i * 3], 0) / ring.length,
      z = ring.reduce((s, i) => s + S.at[i * 3 + 2], 0) / ring.length;
    return ring.map((i) => ({ i, a: Math.atan2(S.at[i * 3 + 2] - z, S.at[i * 3] - x) })).sort((u, v) => u.a - v.a);
  });
  const next = (ring: typeof p, k: number) => (k < ring.length ? ring[(k + 1) % ring.length].a + (k + 1 < ring.length ? 0 : Math.PI * 2) : Infinity);
  for (let i = 0, j = 0; i < p.length || j < q.length; ) {
    const u = p[i % p.length].i,
      v = q[j % q.length].i;
    if (next(p, i) <= next(q, j)) S.face(u, p[++i % p.length].i, v);
    else S.face(v, q[++j % q.length].i, u);
  }
}
/** A blade's cross rows: how far along it each is, and its half-width there (0 brings the blade to a point). */
export type Row = readonly [along: number, half: number];
/**
 * A blade of leaf or grass from `from` out along the bearing `heading` (from +x toward +z), leaving at
 * `rise` over the level and bending down by `droop` over its length. Each row is its two edges; their
 * normals lean out to either side by `pillow`, so two flat faces shade as one plump leaf, and then
 * `soften` hands them on (a crown leans them to its own round). Returns its rows' corners' places.
 */
export function blade(S: Sheet, o: { from: V3; heading: number; rise: number; droop: number; long: number; rows: readonly Row[]; paint: (u: number) => Tone; pillow?: number; soften?: (n: V3, p: V3) => V3; twoSided?: boolean }) {
  const c = Math.cos(o.heading),
    s = Math.sin(o.heading),
    pillow = o.pillow ?? 0.45,
    places: V3[] = [];
  let d = 0,
    y = 0,
    u0 = 0,
    last: number[] = [];
  o.rows.forEach(([u, half], i) => {
    const mid = o.rise - (o.droop * (u0 + u)) / 2,
      e = o.rise - o.droop * u;
    d += (u - u0) * o.long * Math.cos(mid);
    y += (u - u0) * o.long * Math.sin(mid);
    u0 = u;
    const p: V3 = [o.from[0] + c * d, o.from[1] + y, o.from[2] + s * d],
      up: V3 = [-Math.sin(e) * c, Math.cos(e), -Math.sin(e) * s],
      tint = o.paint(u),
      row = (half ? [-1, 1] : [0]).map((q) => {
        const at: V3 = [p[0] - s * half * q, p[1], p[2] + c * half * q],
          n = unit([up[0] - s * pillow * q, up[1], up[2] + c * pillow * q]);
        return S.corner(at, o.soften ? o.soften(n, at) : n, tint);
      });
    places.push(p);
    if (i) joinRows(S, last, row, o.twoSided);
    last = row;
  });
  return places;
}
/** A straight blade of grass, one long face from its two feet to its point, or seen from both sides. */
export function spike(S: Sheet, from: V3, heading: number, rise: number, long: number, half: number, foot: Tone, tip: Tone, soften: (p: V3, u: number) => V3, twoSided = false) {
  const c = Math.cos(heading),
    s = Math.sin(heading),
    end: V3 = [from[0] + c * long * Math.cos(rise), from[1] + long * Math.sin(rise), from[2] + s * long * Math.cos(rise)],
    l: V3 = [from[0] + s * half, from[1], from[2] - c * half],
    r: V3 = [from[0] - s * half, from[1], from[2] + c * half],
    put = twoSided ? S.both : S.face;
  put(S.corner(l, soften(l, 0), foot), S.corner(r, soften(r, 0), foot), S.corner(end, soften(end, 1), tip));
  return end;
}
/**
 * A limb through `points` (a smooth curve, `steps` along it), `n` corners round, its radius running
 * through `radii`; `rib` lifts every other corner out by that share and `twist` winds them round it
 * (radians over its length): a gnarled, twisted bark for a few corners. Its far end closes to a point;
 * its near one is open, or grows out of the level ring of corners `onto`.
 */
export function limb(S: Sheet, points: V3[], radii: number[], n: number, steps: number, paint: (t: number, ridge: boolean, p: V3) => Tone, o: { rib?: number; twist?: number; onto?: readonly number[] } = {}) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), false, 'centripetal'),
    at = Array.from({ length: steps + 1 }, (_, i) => curve.getPoint(i / steps)),
    along = new T.Vector3(),
    side = new T.Vector3(1, 0, 0),
    other = new T.Vector3();
  let last: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      f = t * (radii.length - 1),
      k = Math.min(radii.length - 2, Math.floor(f)),
      r = radii[k] + (radii[k + 1] - radii[k]) * (f - k),
      p = at[i];
    along.subVectors(at[Math.min(steps, i + 1)], at[Math.max(0, i - 1)]).normalize();
    // The ring's own axes, carried along the curve so that it never spins.
    side.addScaledVector(along, -side.dot(along)).normalize();
    other.crossVectors(along, side);
    const ring = Array.from({ length: n }, (_, j) => {
      const a = (j / n) * Math.PI * 2 + (o.twist ?? 0) * t,
        c = Math.cos(a),
        s = Math.sin(a),
        ridge = j % 2 === 0,
        q = r * (1 + (o.rib ?? 0) * (ridge ? 1 : -1)),
        m: V3 = [side.x * c + other.x * s, side.y * c + other.y * s, side.z * c + other.z * s],
        v: V3 = [p.x + m[0] * q, p.y + m[1] * q, p.z + m[2] * q];
      return S.corner(v, m, paint(t, ridge, v));
    });
    if (!i && o.onto) joinRings(S, o.onto, ring);
    ring.push(ring[0]);
    if (i) joinRows(S, last, ring);
    last = ring;
  }
  const end = at[steps];
  joinRows(S, last, [S.corner([end.x + along.x * radii[radii.length - 1], end.y + along.y * radii[radii.length - 1], end.z + along.z * radii[radii.length - 1]], [along.x, along.y, along.z], paint(1, true, [end.x, end.y, end.z]))]);
}
/** A skin over rows of points, each row a ring: its corners' normals are the surface's own, so it is smooth whatever its rings do. Returns the last ring's corners. */
export function skin(S: Sheet, rows: V3[][], paint: (p: V3, j: number) => Tone) {
  const m = rows[0].length;
  let last: number[] = [];
  rows.forEach((row, i) => {
    const mid = row.reduce((s, p) => [s[0] + p[0] / m, s[1] + p[1] / m, s[2] + p[2] / m] as V3, [0, 0, 0] as V3),
      below = rows[Math.max(0, i - 1)],
      above = rows[Math.min(rows.length - 1, i + 1)];
    const ring = row.map((p, j) => {
      const a = row[(j + 1) % m],
        b = row[(j + m - 1) % m],
        c = above[j],
        d = below[j],
        [ux, uy, uz] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
        [vx, vy, vz] = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      let n = unit([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
      if (n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) + n[2] * (p[2] - mid[2]) < 0) n = [-n[0], -n[1], -n[2]];
      return S.corner(p, n, paint(p, j));
    });
    ring.push(ring[0]);
    if (i) joinRows(S, last, ring);
    last = ring;
  });
  return last.slice(0, m);
}
