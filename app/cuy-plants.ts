import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, mix, sstep, type TownContext } from './town-shared';
import type { SurfaceKind } from './city-materials';
import { crown, mergeCrown, noise3, paintCrown, trunkTube } from './town-nature';
import * as C from './cuy-plan';
import type { Spot } from './cuy-plan';
import { leafyMass, type Lobe } from './cuy-leafy';
import { arch, between, blade, merged, painted, tube, type Station, type V3 } from './cuy-shapes';

/* The three regions' plants, each in its real form: columnar cactus and agave; ichu, quenua and small flowering
 * cushions; kapok-like canopy trees, cecropias and big-leaved understorey. Colours on the vertices, one mesh a kind. */
export const PLANT_LOOK = {
  cactus: '#7d9a6a', cactusLit: '#a3b886', cactusDark: '#55734f', cactusFlower: '#f1e6d2',
  agave: '#8fa68c', agaveLit: '#b9c8a8', agaveEdge: '#d3cfa0',
  ichu: '#c4a75c', ichuTip: '#e2d09a', ichuFoot: '#94854a',
  quenuaBark: '#9c5f45', quenuaPale: '#c08a68', quenuaLeaf: ['#8a9a66', '#95a56f'], quenuaTop: '#b7c08e', quenuaUnder: '#56643f',
  kapokBark: '#a9a08d', kapokLimb: '#bdb5a2', kapokLeaf: ['#56823f', '#648f47'], kapokTop: '#8fb35f', kapokUnder: '#2f4f2b',
  cecropiaBark: '#b7ad9a', cecropiaLeaf: '#5f8f49', cecropiaLit: '#84ab5e', cecropiaUnder: '#a9b79a', cecropiaBud: '#a8564c',
  leaf: '#4f8142', leafLit: '#7eaa58', leafUnder: '#355f33', bract: '#b9604c', bractTip: '#d9a857',
};
const P = PLANT_LOOK;
const TAU = Math.PI * 2;

/** A columnar cactus: ribbed columns with round heads branching from a stout foot and turning up, pale flowers on their crowns. */
export function cactus(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 19.3 + n * 2.7),
    tall = 2.0 * s.s,
    out: T.BufferGeometry[] = [];
  const column = (points: V3[], r: number, ribs = 8) => {
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), false, 'centripetal'),
      L = curve.getLength(),
      rows = Math.max(4, Math.round(L / 0.27)),
      seg = ribs * 2,
      frames = curve.computeFrenetFrames(rows, false),
      pos: number[] = [],
      col: number[] = [],
      idx: number[] = [],
      ts = [...Array.from({ length: rows }, (_, i) => [i / rows, 1]), [0.965, 0.94], [0.99, 0.66], [1, 0.2]];
    ts.forEach(([t, k]) => {
      const c = curve.getPointAt(Math.min(1, t * (1 - 0.04 / 1))),
        i = Math.min(rows, Math.round(t * rows)),
        lift = t > 0.96 ? (t - 0.96) * r * 12 : 0;
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU,
          rib = j % 2 ? 0.8 : 1.06,
          q = frames.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).multiplyScalar(r * rib * k * mix(0.92, 1.04, Math.sin(Math.min(1, t) * Math.PI)));
        pos.push(c.x + q.x, c.y + q.y + lift, c.z + q.z);
        const f = j % 2 ? 0.72 : 1;
        between(j % 2 ? P.cactusDark : P.cactus, P.cactusLit, 0.55 * sstep(t, 0.3, 1) * f, 0.9 + 0.12 * t).toArray(col, col.length);
      }
    });
    for (let i = 0; i + 1 < ts.length; i++)
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j,
          b = i * seg + ((j + 1) % seg);
        idx.push(a, b, a + seg, b, b + seg, a + seg);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Wound either way by the curve's frame: turn it out if its first face looks in.
    const n = g.getAttribute('normal'),
      c0 = curve.getPointAt(0),
      dot = n.getX(0) * (pos[0] - c0.x) + n.getZ(0) * (pos[2] - c0.z);
    if (dot < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    out.push(g);
    const top = curve.getPointAt(0.97);
    if (h(points.length + points[1][1] * 9) > 0.62)
      for (let k = 0; k < 2; k++) {
        const a = k * 2.6 + h(k) * 6;
        out.push(painted(new T.SphereGeometry(1, 8, 5).scale(0.05, 0.034, 0.05).translate(top.x + Math.cos(a) * r * 0.5, top.y + r * 0.6, top.z + Math.sin(a) * r * 0.5), (p) => between(P.cactusFlower, '#d9a857', p.y < top.y + r * 0.6 ? 0.6 : 0)));
      }
  };
  const R = 0.17 * Math.sqrt(s.s);
  column([[0, -0.1, 0], [0.01, tall * 0.5, 0], [0.02, tall, 0.01]], R * 1.08);
  const arms = s.s > 1 ? 4 : s.s > 0.78 ? 3 : 2;
  for (let k = 0; k < arms; k++) {
    const a = h(1) * TAU + (k / arms) * TAU + (h(5 + k) - 0.5) * 0.5,
      y0 = tall * (0.16 + 0.2 * h(10 + k)),
      reach = 0.34 + 0.1 * h(15 + k),
      up = tall * (0.62 + 0.3 * h(20 + k)),
      c = Math.cos(a),
      q = Math.sin(a);
    column([[c * 0.05, y0, q * 0.05], [c * reach * 0.75, y0 + 0.06, q * reach * 0.75], [c * reach, y0 + 0.26, q * reach], [c * (reach + 0.02), up, q * (reach + 0.02)]], R * (0.8 + 0.12 * h(25 + k)), 7);
  }
  return merged(out).translate(s.x, y, s.z);
}
/** An agave: a rosette of thick pointed leaves, pale at their edges. */
export function agave(s: Spot, y: number, count = 15) {
  const h = (n: number) => hash(s.seed * 7.7 + n * 1.9),
    list: T.BufferGeometry[] = [];
  for (let k = 0; k < count; k++) {
    const tier = k / count,
      a = k * 2.39996 + h(1) * 6,
      long = (0.44 - 0.12 * tier) * s.s,
      us = [0, 0.3, 0.65, 1],
      st = arch(new T.Vector3(Math.cos(a) * 0.03, 0.02, Math.sin(a) * 0.03), a, 0.32 + 1.05 * tier, 0.32 * (1 - tier), long, us).map((q, i): Station => ({ ...q, w: [0.055, 0.075, 0.052, 0][i] * s.s, v: 0.026 * s.s, t: 0.05 * s.s * (1 - 0.6 * us[i]) + 0.012 }));
    list.push(blade(st, (u, side, ac) => (side > 0 ? between(P.agave, ac ? P.agaveEdge : P.agaveLit, ac ? 0.45 : 0.55 * u, 0.94 + 0.1 * h(k + 9)) : between(P.agave, P.agave, 0, 0.78)), 0.3));
  }
  return merged(list).translate(s.x, y, s.z);
}
/** A tuft of ichu, the highlands' bunch grass: a fountain of thin arching blades, golden at the tips. */
export function ichu(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 11.1 + n * 1.3),
    list: T.BufferGeometry[] = [],
    n = Math.round(13 + 3 * s.s);
  for (let k = 0; k < n; k++) {
    const inner = k < n * 0.35,
      a = k * 2.39996 + h(k) * 0.5,
      long = (inner ? 0.52 : 0.46) * s.s * (0.85 + 0.3 * h(k + 20)),
      us = [0, 0.5, 1],
      st = arch(new T.Vector3(Math.cos(a) * 0.045 * s.s, 0, Math.sin(a) * 0.045 * s.s), a, inner ? 1.4 : 1.02 + 0.2 * h(k + 40), inner ? 0.55 : 1.05, long, us).map((q, i): Station => ({ ...q, w: [0.035, 0.036, 0.006][i], v: 0.004, t: [0.03, 0.022, 0.006][i] }));
    list.push(blade(st, (u, side) => between(u < 0.4 ? P.ichuFoot : P.ichu, u < 0.4 ? P.ichu : P.ichuTip, u < 0.4 ? u / 0.4 : (u - 0.4) / 0.6, (side > 0 ? 1 : 0.84) * (0.93 + 0.13 * h(k + 60))), 0.75));
  }
  return merged(list).translate(s.x, y - 0.01, s.z);
}
/** A quenua: a low gnarled tree of several twisting red-brown stems, flaking pale, under small flat grey-green clouds of leaf. */
export function quenua(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 23.7 + n * 3.1),
    wood: T.BufferGeometry[] = [],
    clumps: Lobe[] = [],
    stems = 3;
  for (let k = 0; k < stems; k++) {
    const a = h(1) * TAU + (k / stems) * TAU + (h(3 + k) - 0.5) * 0.7,
      lean = 0.42 + 0.16 * h(6 + k),
      top = (1.12 + 0.26 * h(9 + k)) * s.s,
      c = Math.cos(a),
      q = Math.sin(a),
      w = (n: number) => (h(12 + k * 5 + n) - 0.5) * 0.3 * s.s,
      pts: V3[] = [[c * 0.04, -0.08, q * 0.04], [c * 0.16 * s.s + w(1), top * 0.32, q * 0.16 * s.s + w(2)], [c * 0.2 * s.s - w(1), top * 0.6, q * 0.2 * s.s - w(3)], [c * lean * s.s, top, q * lean * s.s]];
    wood.push(painted(tube(pts, [0.11 * s.s, 0.085 * s.s, 0.07 * s.s, 0.042 * s.s], 10, 7), (p) => between(P.quenuaBark, P.quenuaPale, sstep(noise3(p.x * 9 + s.seed, p.y * 5, p.z * 9), 0.5, 0.68), mix(0.86, 1.04, sstep(p.y, 0, 0.9)))));
    {
      const r = (0.42 + 0.08 * h(30 + k)) * s.s;
      clumps.push({ c: [c * lean * s.s, top + 0.1 * s.s, q * lean * s.s], r: [r, r * 0.46, r] });
    }
    // A side branch with a smaller cloud, lower.
    const b = a + (h(33 + k) < 0.5 ? 0.9 : -0.9),
      sx = pts[2][0] + Math.cos(b) * 0.42 * s.s,
      sz = pts[2][2] + Math.sin(b) * 0.42 * s.s,
      sy = top * 0.78;
    wood.push(painted(tube([pts[2], [(pts[2][0] + sx) / 2, sy - 0.06, (pts[2][2] + sz) / 2], [sx, sy, sz]], [0.055 * s.s, 0.045 * s.s, 0.036 * s.s], 5, 6), () => between(P.quenuaBark, P.quenuaPale, 0.3)));
    {
      const r = (0.3 + 0.05 * h(36 + k)) * s.s;
      clumps.push({ c: [sx, sy + 0.06 * s.s, sz], r: [r, r * 0.5, r] });
    }
  }
  clumps.push({ c: [0.02, 1.44 * s.s, 0.02], r: [0.38 * s.s, 0.18 * s.s, 0.38 * s.s] });
  const leaf = leafyMass(clumps, { fillet: 0.05 * s.s, grid: 0.125, floor: 0.5 * s.s, round: 0.02, pitch: 0.17 * s.s, reach: 0.95, amp: 0.085 * s.s, level: 0.6, soften: 0.3, look: { body: P.quenuaLeaf[0], body2: P.quenuaLeaf[1], under: P.quenuaUnder, lit: P.quenuaTop }, y0: 0.7 * s.s, y1: 1.65 * s.s, seed: s.seed + 3 }).geometry;
  return { wood: merged(wood).translate(s.x, y, s.z), leaf: leaf.translate(s.x, y, s.z) };
}
/** A kapok-like giant (lupuna): a pale trunk on buttresses, level limbs, a broad layered crown well above the forest floor. */
export function kapok(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 31.3 + n * 2.3),
    H = 3.75 * s.s,
    fork = 2.15 * s.s,
    R = 1.5 * s.s,
    spin = h(1) * TAU,
    wood: T.BufferGeometry[] = [];
  wood.push(
    painted(
      trunkTube([-0.1, 0, 0.08, 0.2, 0.38, 0.62, 0.95, 1.4, fork, fork + 0.2], 20, (yy, a) => {
        const t = Math.max(0, yy),
          foot = Math.max(0, 1 - t / 0.85) ** 1.6;
        return s.s * (0.19 - 0.03 * (t / fork)) + 0.52 * s.s * foot * (0.12 + 0.88 * Math.max(0, Math.cos(2.5 * (a + spin))) ** 6);
      }, (yy) => [0.05 * Math.sin(yy * 1.3 + spin), 0.05 * Math.cos(yy * 1.1 + spin)]),
      (p) => between(P.kapokBark, P.kapokLimb, sstep(p.y, 0.2, 1.8), mix(0.86, 1.03, sstep(p.y, 0, 0.8)) * mix(1, 0.8, sstep(p.y, fork - 0.5, fork))),
    ),
  );
  // Two loose layers of leaf over level limbs (every other tree one round dome), blended into one soft crown.
  const round = s.seed % 2 === 0,
    lobes: Lobe[] = [{ c: [0, H - (round ? 0.85 : 0.62) * s.s, 0], r: [0.86 * s.s, (round ? 0.62 : 0.4) * s.s, 0.86 * s.s] }],
    rim = round ? 6 : 7;
  for (let k = 0; k < rim; k++) {
    const a = spin + (k / rim) * TAU + (h(5 + k) - 0.5) * 0.5,
      d = R * (0.66 + 0.1 * h(10 + k)),
      yy = H - (round ? 0.95 + 0.3 * h(15 + k) : 0.98 + 0.3 * h(15 + k)) * s.s,
      r = (0.5 + 0.13 * h(20 + k)) * s.s;
    lobes.push({ c: [Math.cos(a) * d, yy, Math.sin(a) * d], r: [r * 1.12, r * (round ? 0.72 : 0.44), r * 1.12] });
    if (k % 2 === 0) wood.push(painted(tube([[0, fork - 0.05, 0], [Math.cos(a) * d * 0.45, fork + 0.3 * s.s, Math.sin(a) * d * 0.45], [Math.cos(a) * d * 0.85, yy - 0.04, Math.sin(a) * d * 0.85]], [0.1 * s.s, 0.075 * s.s, 0.045 * s.s], 6, 6), () => between(P.kapokBark, P.kapokLimb, 0.6, 0.8)));
  }
  for (let k = 0; k < 4; k++) {
    const a = spin + 0.6 + (k / 4) * TAU + (h(40 + k) - 0.5) * 0.5,
      r = (0.44 + 0.1 * h(45 + k)) * s.s;
    lobes.push({ c: [Math.cos(a) * R * 0.36, H - (0.34 + 0.12 * h(50 + k)) * s.s, Math.sin(a) * R * 0.36], r: [r, r * 0.58, r] });
  }
  const leaf = leafyMass(lobes, { fillet: 0.1 * s.s, grid: 0.135, floor: H - (round ? 1.6 : 1.42) * s.s, round: 0.06, pitch: 0.31, reach: 0.9, amp: 0.15, level: 0.58, soften: 0.18, look: { body: P.kapokLeaf[0], body2: P.kapokLeaf[1], under: P.kapokUnder, lit: P.kapokTop }, y0: H - 1.5 * s.s, y1: H, seed: s.seed + 11 }).geometry;
  return { wood: merged(wood).translate(s.x, y, s.z), leaf: leaf.translate(s.x, y, s.z) };
}
/** A big hand-shaped leaf: a shallow umbrella of rounded lobes, green above, silvery below. */
function palmate(at: T.Vector3, up: T.Vector3, R: number, seed: number, lobes = 7) {
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), up),
    pos: number[] = [],
    col: number[] = [],
    idx: number[] = [],
    v = new T.Vector3(),
    tint = 0.92 + 0.14 * hash(seed * 3.3);
  const push = (x: number, y: number, z: number, c: T.Color) => {
    v.set(x, y, z).applyQuaternion(q).add(at);
    pos.push(v.x, v.y, v.z);
    c.toArray(col, col.length);
    return pos.length / 3 - 1;
  };
  const n = lobes * 3,
    ring = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU + seed,
        k = [0.46, 0.98, 0.98][i % 3],
        r = R * k;
      return [Math.cos(a) * r, -0.32 * R * k * k + (i % 3 ? 0.02 : -0.01), Math.sin(a) * r];
    }),
    top = push(0, 0.02, 0, between(P.cecropiaLeaf, P.cecropiaLit, 0.25, tint)),
    T1 = ring.map(([x, y, z], i) => push(x, y, z, between(P.cecropiaLeaf, P.cecropiaLit, i % 3 ? 0.75 : 0.1, tint * (i % 3 ? 1.03 : 0.85)))),
    under = push(0, -0.035, 0, between(P.cecropiaUnder, P.cecropiaLeaf, 0.3, 0.8)),
    B1 = ring.map(([x, y, z]) => push(x, y - 0.012, z, between(P.cecropiaUnder, P.cecropiaLeaf, 0.3, 0.86)));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(top, T1[j], T1[i], under, B1[i], B1[j]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** A cecropia: a slim pale ringed stem, a few candelabra arms, and at each tip an umbrella of big hand-shaped leaves. */
export function cecropia(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 17.9 + n * 2.9),
    H = 2.9 * s.s,
    wood: T.BufferGeometry[] = [],
    leaf: T.BufferGeometry[] = [],
    tips: { p: V3; a: number }[] = [];
  const bark = (p: T.Vector3) => between(P.cecropiaBark, '#8f8573', Math.abs(((p.y * 5) % 1) - 0.5) < 0.12 ? 0.4 : 0, mix(0.88, 1.04, sstep(p.y, 0, 1)));
  const fork = 0.62 * H,
    bend = (h(1) - 0.5) * 0.3;
  wood.push(painted(tube([[0, -0.08, 0], [bend * 0.5, fork * 0.5, 0.03], [bend, fork, 0], [bend * 1.1, H * 0.94, 0.02]], [0.1 * s.s, 0.08 * s.s, 0.07 * s.s, 0.05 * s.s], 12, 8), bark));
  tips.push({ p: [bend * 1.1, H * 0.95, 0.02], a: 0 });
  for (let k = 0; k < 4; k++) {
    const a = h(2) * TAU + (k / 4) * TAU + (h(3 + k) - 0.5) * 0.4,
      d = (0.52 + 0.16 * h(8 + k)) * s.s,
      yy = H * (0.72 + 0.13 * h(12 + k)),
      base: V3 = [bend * 0.95, fork * (0.86 + 0.1 * (k % 2)), 0],
      tip: V3 = [bend + Math.cos(a) * d, yy, Math.sin(a) * d];
    wood.push(painted(tube([base, [bend + Math.cos(a) * d * 0.7, base[1] + 0.1 * s.s, Math.sin(a) * d * 0.7], tip], [0.06 * s.s, 0.052 * s.s, 0.045 * s.s], 7, 6), bark));
    tips.push({ p: tip, a });
  }
  tips.forEach((t, i) => {
    const n = i ? 5 : 6,
      R = (0.33 + 0.04 * h(20 + i)) * s.s,
      up = new T.Vector3();
    leaf.push(palmate(new T.Vector3(t.p[0], t.p[1] + 0.13 * s.s, t.p[2]), up.set(0, 1, 0).clone(), R * 0.82, s.seed * 9 + i));
    for (let k = 0; k < n; k++) {
      const a = t.a + (k / n) * TAU + h(30 + i) * 2,
        c = Math.cos(a),
        q = Math.sin(a);
      leaf.push(palmate(new T.Vector3(t.p[0] + c * R * 0.95, t.p[1] + (0.02 - 0.05 * h(40 + i * 6 + k)) * s.s, t.p[2] + q * R * 0.95), up.set(c * 0.5, 1, q * 0.5).normalize().clone(), R, s.seed * 9 + i * 7 + k));
    }
    wood.push(painted(tube([[t.p[0], t.p[1] - 0.02, t.p[2]], [t.p[0], t.p[1] + 0.1 * s.s, t.p[2]]], [0.05 * s.s, 0.03 * s.s], 2, 6), () => between(P.cecropiaBud, P.cecropiaBark, 0.35)));
  });
  return { wood: merged(wood).translate(s.x, y, s.z), leaf: merged(leaf).translate(s.x, y, s.z) };
}
/** The forest floor's big leaves: a clump of broad heart-shaped or paddle leaves on arching stalks, some with a hanging crimson bract. */
export function bigLeaves(s: Spot, y: number) {
  const h = (n: number) => hash(s.seed * 13.9 + n * 2.1),
    list: T.BufferGeometry[] = [],
    paddle = s.seed % 3 === 0,
    n = paddle ? 7 : 9;
  for (let k = 0; k < n; k++) {
    const a = k * 2.39996 + h(1) * 6,
      tier = k / n,
      long = (paddle ? 1.05 : 0.72) * s.s * (0.82 + 0.3 * h(k + 5)),
      us = [0, 0.34, 0.5, 0.76, 1],
      W = (paddle ? 0.1 : 0.17) * s.s,
      st = arch(new T.Vector3(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), a, (paddle ? 1.2 : 0.75) + 0.45 * tier, (paddle ? 0.95 : 1.25) - 0.3 * tier, long, us).map((q, i): Station => ({ ...q, w: [0.024, 0.03, W * 0.95, W * 0.8, 0][i], v: [0, 0, 0.02, 0.015, 0][i] * s.s, t: [0.04, 0.035, 0.03, 0.024, 0.01][i] }));
    list.push(blade(st, (u, side, ac) => (side > 0 ? between(P.leaf, P.leafLit, u < 0.4 ? 0.1 : ac ? 0.35 + 0.4 * u : 0.8, 0.92 + 0.14 * h(k + 15)) : between(P.leafUnder, P.leaf, 0.35, 0.92)), 0.62));
  }
  if (paddle)
    for (let k = 0; k < 2; k++) {
      const a = h(50 + k) * TAU,
        base = new T.Vector3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08),
        stalk = arch(base, a, 1.35, 1.5, 0.95 * s.s, [0, 0.5, 1]);
      list.push(painted(tube(stalk.map((q) => q.at.toArray() as V3), [0.032, 0.03, 0.026], 5, 5), () => between(P.leaf, P.leafLit, 0.4)));
      const tip = stalk[2].at;
      for (let j = 0; j < 4; j++) {
        const side = j % 2 ? 1 : -1,
          heading = a + side * 1.35,
          st = arch(tip.clone().add(new T.Vector3(0, -0.075 * j * s.s, 0)), heading, 0.35, 0.7, 0.2 * s.s, [0, 0.45, 1]).map((q, i): Station => ({ ...q, w: [0.035, 0.04, 0][i] * s.s, v: 0.02 * s.s, t: 0.035 * s.s }));
        list.push(blade(st, (u) => between(P.bract, P.bractTip, sstep(u, 0.5, 1), 1), 0.3));
      }
    }
  return merged(list).translate(s.x, y - 0.01, s.z);
}
/** A small smooth bloom (20 triangles, round normals). */
const bloom0 = () => {
  const g = new T.IcosahedronGeometry(1, 0);
  g.setAttribute('normal', g.getAttribute('position').clone());
  return g.scale(0.05, 0.042, 0.05);
};
/** A low flowering cushion (the highlands' and the desert's small colour): a leafy mound under a scatter of soft blooms. */
export function cushion(x: number, y: number, z: number, r: number, bloom: string, leaf: string, seed: number) {
  const { built } = crown([{ x: 0, y: r * 0.35, z: 0, r, sy: 0.55, detail: 2, florets: 12, amp: 0.16, seed }]);
  paintCrown(built, { tones: [leaf, leaf], top: '#c3cc93', under: '#5b6b3f' }, 0, r, new T.Vector3(0, 0, 0), seed, { floor: 0.7 });
  const list = [mergeCrown(built)];
  for (let k = 0; k < 11; k++) {
    const a = k * 2.39996 + hash(seed + k),
      e = 0.35 + (0.95 * (k + 0.5)) / 11,
      d = Math.cos(e) * r * 0.98;
    list.push(painted(bloom0().translate(Math.cos(a) * d, r * 0.35 + Math.sin(e) * r * 0.58, Math.sin(a) * d), () => between(bloom, '#f5efe0', 0.2 * hash(seed * 3 + k))));
  }
  for (const g of list) if (!g.getAttribute('normal')) g.computeVertexNormals();
  return merged(list).translate(x, y, z);
}

/** Totora: the coast's tall rushes at the pool's edge, a stand of upright round stems with brown heads. */
export function totora(s: Spot, y: number) {
  const list: T.BufferGeometry[] = [];
  for (let k = 0; k < 15; k++) {
    const h = (n: number) => hash(s.seed * 5.3 + k * 2.9 + n),
      a = k * 2.39996,
      d = 0.085 * Math.sqrt(k) * s.s,
      tall = (0.62 + 0.36 * h(1)) * s.s,
      lean = 0.1 + 0.1 * h(2),
      x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    list.push(painted(tube([[x, -0.12, z], [x + Math.cos(a) * lean * 0.3, tall * 0.55, z + Math.sin(a) * lean * 0.3], [x + Math.cos(a) * lean, tall, z + Math.sin(a) * lean]], [0.036, 0.034, 0.018], 4, 5), (p) => between('#7d9450', '#b7b56e', sstep(p.y, 0.2 * s.s, tall), 0.92 + 0.12 * h(3))));
    if (k % 3 === 0) list.push(painted(new T.SphereGeometry(1, 6, 5).scale(0.045, 0.085, 0.045).translate(x + Math.cos(a) * lean * 0.96, tall * 0.98, z + Math.sin(a) * lean * 0.96), () => between('#8a6543', '#a97f52', h(4))));
  }
  return merged(list).translate(s.x, y, s.z);
}

export function plantAll(ctx: TownContext, g: T.Object3D, ground: (x: number, z: number) => number, pots: { x: number; y: number; z: number }[]) {
  const put = (list: T.BufferGeometry[], kind: SurfaceKind, name: string, shadow = true) => {
    if (!list.length) return;
    const m = new T.Mesh(mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q)).map((q) => { for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'color'].includes(n)) q.deleteAttribute(n); return q; }))!, ctx.material('#ffffff', kind));
    m.name = name;
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (!shadow) m.userData.noShadow = true;
    g.add(m);
  };
  const L = C.PLANTS,
    y = (s: Spot) => ground(s.x, s.z);
  const wood: T.BufferGeometry[] = [],
    leaf: T.BufferGeometry[] = [];
  for (const [list, make] of [[L.quenua, quenua], [L.canopy, kapok], [L.cecropia, cecropia]] as const)
    for (const s of list) {
      const t = make(s, y(s) - 0.02);
      wood.push(t.wood);
      leaf.push(t.leaf);
    }
  put(wood, 'bark', 'cuy-wood');
  put(leaf, 'foliage', 'cuy-crowns');
  put([...L.cactus.map((s) => cactus(s, y(s) - 0.02)), ...L.agave.map((s) => agave(s, y(s))), ...pots.map((p, k) => agave({ x: p.x, z: p.z, s: 0.72, seed: k + 40 }, p.y, 11))], 'foliage', 'cuy-dry');
  put(L.totora.map((s) => totora(s, Math.min(y(s), 0.05))), 'foliage', 'cuy-totora');
  put(L.leaves.map((s) => bigLeaves(s, y(s))), 'foliage', 'cuy-understorey');
  put(L.ichu.map((s) => ichu(s, y(s))), 'foliage', 'cuy-ichu');
  put(L.cushions.map((s, k) => cushion(s.x, y(s), s.z, 0.24 * s.s, ['#c98a86', '#d9b867', '#b98aa6'][k % 3], '#8d9c62', k + 3)), 'foliage', 'cuy-cushions');
}
