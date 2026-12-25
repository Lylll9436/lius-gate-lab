import * as T from 'three';
import { hash, mix, sstep } from './town-shared';
import { noise3 } from './town-nature';
import { ellipsoid, roundBox, sculpt } from './town-sculpt';
import type { V3 } from './cuy-shapes';

/* A copy of town-tropic-garden's leafyMass (its helpers are private to it): one closed soft leafy form. */
/** A lobe of a leafy mass: an ellipsoid's middle and radii, turned `rot` (an Euler, XYZ) when given. */
export type Lobe = { c: V3; r: V3; rot?: V3 };
/** A leafy mass's colours: its two body tones, its dark underside and the lime its lit tops lean to. */
export type LeafyLook = { body: string; body2: string; under: string; lit: string };
/**
 * A leafy mass (the rain trees' canopies, the shrub beds): its lobes blended into one another in a
 * distance field of spacing `grid` (town-sculpt, as the sky island's clouds are; the first lobe hard,
 * the rest with a `fillet`), cut level at `floor` with a `round` edge, so it is one closed smooth form
 * with exact normals, never a cluster of balls. Then its surface, but where it faces down, is given the
 * town crowns' florets (town-nature's clumps: soft domes on a seeded grid `pitch` apart, each reaching
 * `reach` of that, joined by a soft maximum so shallow valleys part them): pushed out along its normal
 * by `amp` times how far a point is up its dome past `level`, its normals leant `soften` of the way back
 * to the form's own so the lumps read softly. Painted by which way it faces (lit on top, the sides a shade
 * darker, dark underneath), lighter up its height (`y0` to `y1`), deeper in its valleys (how soon a step
 * out along the normal meets more of it) and between florets, mottled a little between its two tones.
 * Returns the geometry (position, normal, colour), its field (negative inside) and its top.
 */
export function leafyMass(lobes: Lobe[], o: { fillet: number; grid: number; floor: number; round: number; pitch: number; reach: number; amp: number; level: number; soften: number; look: LeafyLook; y0: number; y1: number; seed: number }) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { c, r } of lobes) {
    const e = Math.max(...r);
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], c[i] - e);
      hi[i] = Math.max(hi[i], c[i] + e);
    }
  }
  const { grid, fillet, seed } = o,
    pad = fillet + 3 * grid,
    s = sculpt([lo[0] - pad, o.floor - 3 * grid, lo[2] - pad], [hi[0] + pad, hi[1] + pad, hi[2] + pad], grid);
  lobes.forEach(({ c, r, rot }, i) => s.add(ellipsoid(c, r, rot), i === 0 ? 0 : fillet));
  s.cut(roundBox([(lo[0] + hi[0]) / 2, o.floor - 2, (lo[2] + hi[2]) / 2], [hi[0] - lo[0] + 4, 2, hi[2] - lo[2] + 4], 0), o.round);
  const geometry = s.mesh(),
    p = geometry.getAttribute('position'),
    n = geometry.getAttribute('normal'),
    count = p.count,
    // The form's own normals and each point's floret height (0 in a valley, about 1 on a dome).
    form = Float32Array.from(n.array as Float32Array),
    lump = new Float32Array(count),
    { pitch } = o,
    reach = o.reach * pitch,
    // A floret's middle in each cell of a grid `pitch` apart, jittered by the seed (each worked out once).
    domes = new Map<number, V3>(),
    dome = (i: number, j: number, k: number) => {
      const key = (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512);
      let q = domes.get(key);
      if (!q) {
        const jitter = (d: number) => (hash(seed * 7.7 + i * 12.9898 + j * 78.233 + k * 37.719 + d * 3.1) - 0.5) * 0.7;
        q = [(i + 0.5 + jitter(1)) * pitch, (j + 0.5 + jitter(2)) * pitch, (k + 0.5 + jitter(3)) * pitch];
        domes.set(key, q);
      }
      return q;
    },
    at = new T.Vector3(),
    was = new T.Vector3();
  for (let v = 0; v < count; v++) {
    at.fromBufferAttribute(p, v);
    const gi = Math.floor(at.x / pitch),
      gj = Math.floor(at.y / pitch),
      gk = Math.floor(at.z / pitch);
    let sum = 0;
    for (let i = gi - 1; i <= gi + 1; i++)
      for (let j = gj - 1; j <= gj + 1; j++)
        for (let k = gk - 1; k <= gk + 1; k++) {
          const q = dome(i, j, k),
            t = Math.min(1, 1 - Math.hypot(at.x - q[0], at.y - q[1], at.z - q[2]) / reach);
          if (t > 0) {
            const e = t * t * (3 - 2 * t);
            sum += e * e * e;
          }
        }
    const l = Math.min(1.15, Math.cbrt(sum)),
      // A level underside keeps flat: no florets on faces turned down.
      push = o.amp * (l - o.level) * sstep(form[v * 3 + 1], -0.55, -0.15);
    lump[v] = l;
    p.setXYZ(v, at.x + form[v * 3] * push, at.y + form[v * 3 + 1] * push, at.z + form[v * 3 + 2] * push);
  }
  geometry.computeVertexNormals();
  for (let v = 0; v < count; v++) {
    at.fromBufferAttribute(n, v).lerp(was.fromArray(form, v * 3), o.soften).normalize();
    n.setXYZ(v, at.x, at.y, at.z);
  }
  const colour = new Float32Array(count * 3),
    c = new T.Color(),
    body = new T.Color(),
    under = new T.Color(o.look.under),
    lit = new T.Color(o.look.lit),
    step = 2.2 * grid;
  let top = -Infinity;
  for (let v = 0; v < count; v++) top = Math.max(top, p.getY(v));
  for (let v = 0; v < count; v++) {
    const x = p.getX(v),
      y = p.getY(v),
      z = p.getZ(v),
      ny = n.getY(v),
      // 1 in the open, less in a valley: how far the field has opened a step out along the normal.
      open = sstep(s.exact(x + n.getX(v) * step, y + ny * step, z + n.getZ(v) * step) / step, 0.3, 0.95),
      up = 0.35 * sstep((y - o.y0) / (o.y1 - o.y0), 0.05, 0.85) + 0.65 * sstep(ny, -0.45, 0.85),
      mottle = noise3(x * 0.8 + seed, y * 0.8, z * 0.8 - seed);
    body.set(o.look.body).lerp(c.set(o.look.body2), sstep(mottle, 0.3, 0.7));
    c.copy(body).lerp(under, 0.55 * (1 - up)).lerp(lit, 0.5 * sstep(up, 0.5, 1) * Math.max(0, ny));
    c.multiplyScalar(mix(0.6, 1.05, up) * mix(0.78, 1, open) * mix(0.84, 1.04, sstep(lump[v], 0.25, 0.95)) * (0.97 + 0.06 * noise3(x * 2.4 - seed, y * 2.4, z * 2.4)));
    c.toArray(colour, v * 3);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colour, 3));
  return { geometry, field: s.exact, top };
}

