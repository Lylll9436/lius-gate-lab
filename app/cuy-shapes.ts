import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { taper } from './city-people';

/* Small shape helpers of the CUY sketch: leaves as closed keeled solids, tubes, paint and merging (after town-tropic-garden's). */
export type V3 = [number, number, number];
const UP = new T.Vector3(0, 1, 0);
export type Station = { at: T.Vector3; along: T.Vector3; up: T.Vector3; w: number; v: number; t: number };
/** A closed leaf along a midrib: half-width w, edges v over the midrib, keel t under it; `soften` leans its normals to its own up. */
export function blade(stations: Station[], colour: (u: number, side: number, across: number) => T.Color, soften = 0) {
  const pos: number[] = [],
    col: number[] = [],
    index: number[] = [],
    n = stations.length,
    across = new T.Vector3(),
    p = new T.Vector3(),
    ids: number[][] = [];
  const push = (q: T.Vector3, c: T.Color) => {
    pos.push(q.x, q.y, q.z);
    col.push(c.r, c.g, c.b);
    return pos.length / 3 - 1;
  };
  stations.forEach((s, i) => {
    const u = i / (n - 1);
    across.crossVectors(s.along, s.up).normalize();
    const edge = (side: number) => p.copy(s.at).addScaledVector(across, side * s.w).addScaledVector(s.up, s.v);
    ids.push([push(edge(-1), colour(u, 1, 1)), push(p.copy(s.at), colour(u, 1, 0)), push(edge(1), colour(u, 1, 1)), push(edge(-1), colour(u, -1, 1)), push(p.copy(s.at).addScaledVector(s.up, -s.t), colour(u, -1, 0)), push(edge(1), colour(u, -1, 1))]);
  });
  for (let i = 0; i + 1 < n; i++) {
    const [a0, a1, a2, b0, b1, b2] = ids[i],
      [c0, c1, c2, d0, d1, d2] = ids[i + 1];
    index.push(a0, a1, c0, a1, c1, c0, a1, a2, c1, a2, c2, c1, b0, d0, b1, b1, d0, d1, b1, d1, b2, b2, d1, d2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (soften) {
    const normal = g.getAttribute('normal'),
      q = new T.Vector3(),
      down = new T.Vector3();
    stations.forEach((s, i) =>
      ids[i].forEach((id, k) => {
        q.fromBufferAttribute(normal, id).lerp(k < 3 ? s.up : down.copy(s.up).negate(), soften).normalize();
        normal.setXYZ(id, q.x, q.y, q.z);
      }),
    );
  }
  return g;
}
/** A midrib arching out from `from` along `heading` (from +x toward +z), leaving at `rise` and bending down by `droop`, its stations at the shares `us`. */
export function arch(from: T.Vector3, heading: number, rise: number, droop: number, length: number, us: number[]) {
  const out = new T.Vector3(Math.cos(heading), 0, Math.sin(heading)),
    stations: { at: T.Vector3; along: T.Vector3; up: T.Vector3 }[] = [],
    steps = 40;
  let x = 0,
    y = 0,
    k = 0;
  for (let s = 0; s <= steps; s++) {
    const u = s / steps,
      a = rise - droop * u * u * (1.6 - 0.6 * u);
    while (k < us.length && us[k] <= u + 1e-9) {
      stations.push({
        at: from.clone().addScaledVector(out, x).addScaledVector(UP, y),
        along: out.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a)).normalize(),
        up: out.clone().multiplyScalar(-Math.sin(a)).addScaledVector(UP, Math.cos(a)).normalize(),
      });
      k++;
    }
    x += (Math.cos(a) * length) / steps;
    y += (Math.sin(a) * length) / steps;
  }
  return stations;
}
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
