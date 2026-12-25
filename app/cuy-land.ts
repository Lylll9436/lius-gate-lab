import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SurfaceKind } from './city-materials';
import * as C from './cuy-plan';
import type { Field, XZ } from './cuy-plan';
import { palette, hash, noise2, WATER, type TownContext } from './town-shared';
import { SHORE_PROFILE, addShallows, shoreHeight, tideRows } from './town-ground';
import { boulder } from './town-sky-garden';
import { chisel } from './town-sky';
import type { Kit, Piece } from './town-kit';
import { hullRing, type TropicIsland } from './town-tropic';

/*
 * CUY island, concept B: its ground, built from the plan's own distances (cuy-plan). Every edge is cut
 * geometry (surfaces clipped where a distance crosses nought), so desert, terraces, forest, walks and water meet
 * along clean lines; the moat and the pool are true holes in the ground, with the town's own sea in them.
 */
export const CUY_LOOK = {
  lawn: ['#a3b862', '#b1c26c'],
  puna: ['#adb36c', '#bdbd78'],
  punaTop: ['#b3b56c', '#c6c180'],
  forest: ['#738f49', '#86a055'],
  desert: ['#dfc79c', '#e8d4ad'],
  plaza: '#cfc6b5',
  kerb: '#a9a090',
  shell: '#f3eadb',
  sett: '#c2baa9',
  settDark: '#aaa294',
  andesite: ['#a59d90', '#b5ad9e', '#968e82', '#aea698'],
  clay: '#a95f4c',
  teal: '#4f827e',
  mustard: '#c8964a',
  cream: '#eee3cd',
  bed: '#8fcfcf',
  poolBed: '#3d9cc0',
};
const L = CUY_LOOK;
const step = T.MathUtils.smoothstep;
const colour = (a: string, b: string) => {
  const p = new T.Color(a),
    q = new T.Color(b),
    c = new T.Color();
  return (x: number, z: number) => c.copy(p).lerp(q, step(noise2(x * 0.16 + 5, z * 0.16 + 3) * 0.6 + noise2(x * 0.43 + 11, z * 0.43 + 7) * 0.4, 0.3, 0.7));
};

/** The forest's floor: its green, browner and deeper under the tall crowns. */
const forestFloor = () => {
  const base = colour(L.forest[0], L.forest[1]),
    deep = new T.Color('#5f6a38');
  return (x: number, z: number) => {
    let shade = 0;
    for (const t of C.PLANTS.canopy) shade = Math.max(shade, 1 - step(Math.hypot(x - t.x, z - t.z) / (1.9 * t.s), 0.45, 1.15));
    return base(x, z).lerp(deep, 0.75 * shade);
  };
};

/** A surface over `box`, kept where every field is negative, `lift` over `height`, toned by place. */
export function tile(o: { fields: Field[]; height: Field; tone: (x: number, z: number) => T.Color; cell?: number; lift?: number; box?: [number, number, number, number]; flat?: boolean }) {
  const cell = o.cell ?? 0.36,
    lift = o.lift ?? 0,
    [x0, z0, x1, z1] = o.box ?? [-14.4, -12.4, 14.4, 12.4],
    n = o.fields.length,
    known = new Map<number, number[]>(),
    pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const at = (i: number, j: number) => {
    const key = i * 4096 + j;
    let v = known.get(key);
    if (!v) {
      const x = x0 + i * cell,
        z = z0 + j * cell;
      v = [x, z];
      let out = 0;
      for (const f of o.fields) {
        if (!out) {
          const d = f(x, z);
          v.push(d);
          if (d > 2 * cell) out = d;
        } else v.push(out);
      }
      known.set(key, v);
    }
    return v;
  };
  const clip = (poly: number[][], k: number) => {
    const out: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        ina = a[k] <= 0,
        inb = b[k] <= 0;
      if (ina) out.push(a);
      if (ina !== inb) {
        const f = a[k] / (a[k] - b[k]);
        out.push(a.map((v, q) => v + (b[q] - v) * f));
      }
    }
    return out;
  };
  const e = 0.06,
    done = new Map<number, number[]>(),
    normal = new T.Vector3();
  const put = (v: number[]) => {
    const [x, z] = v,
      key = Math.round((x + 50) * 1e5) * 1e8 + Math.round((z + 50) * 1e5);
    let q = done.get(key);
    if (!q || q[0] !== x || q[1] !== z) {
      if (o.flat) normal.set(0, 1, 0);
      else normal.set(o.height(x - e, z) - o.height(x + e, z), 2 * e, o.height(x, z - e) - o.height(x, z + e)).normalize();
      const t = o.tone(x, z);
      done.set(key, (q = [x, z, o.height(x, z) + lift, normal.x, normal.y, normal.z, t.r, t.g, t.b]));
    }
    pos.push(x, q[2], z);
    nor.push(q[3], q[4], q[5]);
    col.push(q[6], q[7], q[8]);
  };
  const I = Math.ceil((x1 - x0) / cell),
    J = Math.ceil((z1 - z0) / cell);
  const B = 8,
    far = 1.5 * (B / Math.SQRT2 + 1) * cell,
    skip = new Map<number, boolean>(),
    outside = (i: number, j: number) => {
      const bi = Math.floor(i / B),
        bj = Math.floor(j / B),
        key = bi * 4096 + bj;
      let s = skip.get(key);
      if (s === undefined) skip.set(key, (s = o.fields[0](x0 + (bi + 0.5) * B * cell, z0 + (bj + 0.5) * B * cell) > far));
      return s;
    };
  for (let i = 0; i < I; i++)
    for (let j = 0; j < J; j++) {
      if (outside(i, j)) continue;
      const q = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      if (o.fields.some((_, k) => q.every((v) => v[k + 2] > 0))) continue;
      for (const tri of (i + j) % 2 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]) {
        let poly: number[][] = tri;
        for (let k = 2; k < n + 2 && poly.length; k++) poly = clip(poly, k);
        for (let k = 1; k + 1 < poly.length; k++) {
          put(poly[0]);
          put(poly[k]);
          put(poly[k + 1]);
        }
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}
/** A field's nought line over a box, as chained runs of points (the field's inside on the run's left). */
export function contour(field: Field, box: [number, number, number, number], cell = 0.2): XZ[][] {
  const [x0, z0, x1, z1] = box,
    segs: [XZ, XZ][] = [],
    I = Math.ceil((x1 - x0) / cell),
    J = Math.ceil((z1 - z0) / cell),
    v = Array.from({ length: (I + 1) * (J + 1) }, (_, k) => field(x0 + (k % (I + 1)) * cell, z0 + Math.floor(k / (I + 1)) * cell)),
    at = (i: number, j: number) => v[j * (I + 1) + i];
  const cross = (i0: number, j0: number, i1: number, j1: number): XZ => {
    const a = at(i0, j0),
      b = at(i1, j1),
      f = a / (a - b);
    return [x0 + (i0 + (i1 - i0) * f) * cell, z0 + (j0 + (j1 - j0) * f) * cell];
  };
  for (let i = 0; i < I; i++)
    for (let j = 0; j < J; j++)
      for (const [p, q, r] of [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]] as [XZ, XZ, XZ][]) {
        const s = [p, q, r].map((c) => at(c[0], c[1]) <= 0);
        if (s[0] === s[1] && s[1] === s[2]) continue;
        const lone = s[0] !== s[1] && s[0] !== s[2] ? 0 : s[1] !== s[0] && s[1] !== s[2] ? 1 : 2,
          c = [p, q, r],
          a = c[lone],
          b = c[(lone + 1) % 3],
          d = c[(lone + 2) % 3],
          m = cross(a[0], a[1], b[0], b[1]),
          o = cross(a[0], a[1], d[0], d[1]);
        segs.push(s[lone] ? [m, o] : [o, m]);
      }
  const key = (p: XZ) => Math.round(p[0] * 2e3) + ',' + Math.round(p[1] * 2e3),
    next = new Map<string, number>();
  segs.forEach((s, k) => next.set(key(s[0]), k));
  const used = new Uint8Array(segs.length),
    prev = new Set(segs.map((s) => key(s[1]))),
    runs: XZ[][] = [],
    walk = (k: number) => {
      const run: XZ[] = [segs[k][0]];
      while (k !== undefined && !used[k]) {
        used[k] = 1;
        run.push(segs[k][1]);
        k = next.get(key(segs[k][1]))!;
      }
      return run;
    };
  segs.forEach((s, k) => !used[k] && !prev.has(key(s[0])) && runs.push(walk(k)));
  segs.forEach((_, k) => !used[k] && runs.push(walk(k)));
  return runs.filter((r) => C.lengthOf(r) > cell);
}
/** Points about `pitch` apart along a line, each with the way it runs there. */
export function along(line: XZ[], pitch: number) {
  const L0 = C.lengthOf(line),
    n = Math.max(1, Math.round(L0 / pitch)),
    out: { x: number; z: number; dx: number; dz: number; len: number }[] = [];
  let k = 0,
    past = 0;
  for (let i = 0; i < n; i++) {
    const want = ((i + 0.5) / n) * L0;
    while (k + 2 < line.length && past + Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]) < want) {
      past += Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      k++;
    }
    const a = line[k],
      b = line[k + 1],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      f = (want - past) / d;
    // The way it runs, over a stone's length, so stones follow the curve and not one short segment.
    const ahead = (t: number) => {
      let r = want + t,
        q = 0;
      if (r < 0) return line[0];
      while (q + 1 < line.length) {
        const s = Math.hypot(line[q + 1][0] - line[q][0], line[q + 1][1] - line[q][1]);
        if (r <= s) return [line[q][0] + ((line[q + 1][0] - line[q][0]) * r) / (s || 1), line[q][1] + ((line[q + 1][1] - line[q][1]) * r) / (s || 1)] as XZ;
        r -= s;
        q++;
      }
      return line[line.length - 1];
    };
    const p = ahead(-pitch / 2),
      q = ahead(pitch / 2),
      l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    out.push({ x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, dx: (q[0] - p[0]) / l, dz: (q[1] - p[1]) / l, len: L0 / n });
  }
  return out;
}

export function createCuyLand(ctx: TownContext, kit: Kit) {
  const { material } = ctx,
    { prism } = kit;
  function put(g: T.Object3D, geometry: T.BufferGeometry, kind: SurfaceKind, o: { shadow?: boolean; ground?: boolean; name?: string; dry?: boolean } = {}) {
    if (o.dry) {
      geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
      geometry.userData.longitudinalUV = true;
    }
    const m = new T.Mesh(geometry, material('#ffffff', kind));
    m.castShadow = o.shadow ?? false;
    m.receiveShadow = true;
    if (!o.shadow) m.userData.noShadow = true;
    if (o.ground ?? !o.shadow) m.userData.ground = true;
    if (o.name) m.name = o.name;
    g.add(m);
    return m;
  }
  /** A soft fitted stone w by h by d about its middle (28 triangles, a wide chamfer). */
  const stoneBlock = (w: number, h: number, d: number) => prism([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, Math.min(0.045, 0.3 * Math.min(w, h, d)), -d / 2);
  /** Stones along a line: each stands from `low` to `high` there, in courses, its outer face `face` off the line toward its left. */
  function wall(g: T.Object3D, line: XZ[], o: { low: Field; high: Field; thick: number; out: number; pitch?: number; course?: number; seed: number; keep?: (x: number, z: number) => boolean; tones?: string[] }) {
    const tones = o.tones ?? L.andesite,
      piles: Piece[][] = tones.map(() => []);
    const pitch = o.pitch ?? 0.46;
    // Uneven courses: each course is laid at a pitch of its own, so its joints break the course's under it.
    for (let c = 0; c < 3; c++) {
      along(line, pitch * [1, 0.86, 1.1][c]).forEach((p, i) => {
        if (o.keep && !o.keep(p.x, p.z)) return;
        const lo = o.low(p.x, p.z),
          hi = o.high(p.x, p.z),
          tall = hi - lo;
        if (tall < 0.05) return;
        const n = tall > (o.course ?? 0.24) * 2.4 ? 3 : tall > (o.course ?? 0.24) * 1.25 ? 2 : 1;
        if (c >= n) return;
        const h0 = lo + (tall * c) / n,
          h1 = lo + (tall * (c + 1)) / n,
          j = (k: number) => hash(o.seed * 91.7 + c * 17.3 + i * 3.1 + k),
          d = o.thick * (0.94 + 0.14 * j(1)),
          w = p.len * (1.0 + 0.02 * j(2)),
          // The line's left is the field's inside: `out` moves the stone's middle off the line that way.
          nx = p.dz,
          nz = -p.dx,
          off = o.out + 0.022 * (j(3) - 0.5) - 0.012 * c;
        piles[Math.floor(j(4) * tones.length) % tones.length].push({ geometry: stoneBlock(Math.round(w * 50) / 50, Math.round((h1 - h0) * 50) / 50 + 0.005, Math.round(d * 50) / 50), at: [p.x + nx * off, (h0 + h1) / 2, p.z + nz * off], rotation: [0, Math.atan2(-p.dz, p.dx) + (j(5) - 0.5) * 0.05, 0] });
      });
    }
    piles.forEach((list, k) => kit.cluster(g, list, tones[k], 'stone'));
  }
  /** A plain upright face along a line, seen from both sides: the wall's heart behind its stones, so no gap ever shows through. */
  function heart(g: T.Object3D, line: XZ[], low: Field, high: Field, back: number, hex: string) {
    const pos: number[] = [],
      nor: number[] = [],
      col: number[] = [],
      c = new T.Color(hex);
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        nx = (b[1] - a[1]) / l,
        nz = -(b[0] - a[0]) / l,
        P = (q: XZ, y: number) => [q[0] - nx * back, y, q[1] - nz * back],
        [la, lb, ha, hb] = [low(...a), low(...b), high(...a), high(...b)];
      if (ha - la < 0.02 && hb - lb < 0.02) continue;
      const q = [P(a, la), P(b, lb), P(b, hb), P(a, ha)];
      for (const [tri, s] of [[[0, 1, 2], -1], [[0, 2, 3], -1], [[0, 2, 1], 1], [[0, 3, 2], 1]] as [number[], number][])
        for (const k of tri) {
          pos.push(...q[k]);
          nor.push(nx * -s * 0.35, 1, nz * -s * 0.35);
          col.push(c.r, c.g, c.b);
        }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    put(g, geo, 'stone', { shadow: false, ground: true });
  }
  /** Boulders fused in one mesh: each [x, z, half sizes, seed, sunk]. */
  function rocks(g: T.Object3D, list: { x: number; z: number; r: [number, number, number]; seed: number; y?: number; tones?: string[]; detail?: number }[], name: string) {
    const parts = list.map((s) => {
      const tones = (s.tones ?? L.andesite).map((t) => new T.Color(t)),
        ground = s.y ?? groundAt(s.x, s.z),
        h = (n: number) => hash(s.seed * 7.7 + n * 3.3),
        shape = chisel(boulder(s.seed, 0.4 + 0.3 * h(1), s.detail ?? (Math.max(...s.r) > 0.52 ? 2 : 1)), [[h(2) - 0.5, 0.9, h(3) - 0.5, 0.66], [h(4) - 0.5, 0.2, h(5) - 0.5, 0.74]]),
        m = new T.Matrix4().compose(new T.Vector3(s.x, ground + s.r[1] * 0.42, s.z), new T.Quaternion().setFromEuler(new T.Euler(0.2 * (h(6) - 0.5), h(7) * 6.28, 0.2 * (h(8) - 0.5), 'YXZ')), new T.Vector3(...s.r)),
        plain = shape.applyMatrix4(m).toNonIndexed(),
        p = plain.getAttribute('position'),
        n = plain.getAttribute('normal'),
        out = new Float32Array(p.count * 3),
        tint = tones[Math.floor(h(9) * tones.length) % tones.length],
        c = new T.Color();
      for (let i = 0; i < p.count; i++) c.copy(tint).multiplyScalar((0.93 + 0.12 * h(10)) * (0.88 + 0.17 * step(n.getY(i), -0.1, 0.7)) * (1 - 0.2 * (1 - step(p.getY(i), WATER - 0.05, WATER + 0.12)))).toArray(out, i * 3);
      plain.setAttribute('color', new T.BufferAttribute(out, 3));
      return plain;
    });
    if (!parts.length) return;
    put(g, mergeGeometries(parts)!, 'stone', { shadow: true, ground: false, name });
  }
  const hubPaving = C.union(0.8, C.plaza, C.forecourt, C.arrival);
  const axisSide: Field = (x, z) => (x - C.PLAZA.x) * Math.cos(C.AXIS) - (z - C.PLAZA.z) * Math.sin(C.AXIS),
    inland: Field = (x, z) => -C.coast(x, z).inland,
    notWater: Field = (x, z) => -C.water(x, z) - 0.02,
    // Which side of the moat: a jump, but only ever inside the water, where nothing is drawn.
    sierra: Field = (x, z) => (C.inSierra(x, z) ? -1 : 1),
    notSierra: Field = (x, z) => (C.inSierra(x, z) ? 1 : -1),
    radius: Field = (x, z) => Math.hypot(x - C.PLAZA.x, z - C.PLAZA.z);

  /* ---- the grounds ---- */
  function grounds(g: T.Object3D) {
    const base = { height: C.low, cell: 0.42 };
    put(g, tile({ ...base, fields: [inland, notWater, notSierra, C.hub], tone: colour(L.lawn[0], L.lawn[1]) }), 'grass', { name: 'cuy-hub' });
    put(g, tile({ ...base, fields: [inland, notWater, notSierra, (x, z) => -C.hub(x, z), axisSide], tone: colour(L.desert[0], L.desert[1]) }), 'sand', { name: 'cuy-costa', dry: true });
    put(g, tile({ ...base, fields: [inland, notWater, notSierra, (x, z) => -C.hub(x, z), (x, z) => -axisSide(x, z)], tone: forestFloor() }), 'grass', { name: 'cuy-selva' });
    // Wind ripples on the desert: a few crescents, lighter where they face the sun and darker in their lee, dying out at their ends.
    const strips = (hex: string, lift: number, shift: number) => {
      const pos: number[] = [],
        col: number[] = [],
        c = new T.Color(hex);
      // Each dune: its middle, how long its ripples run, how many, and their turn.
      for (const [cx, cz, long, count, turn] of [[-2.7, 6.0, 2.5, 6, 0.3], [-5.35, 6.75, 1.7, 5, 0.55], [-10.35, -1.5, 1.5, 5, -0.95], [-9.9, 3.25, 1.2, 4, 0.7], [0.75, 6.75, 1.5, 4, 0.5]] as const)
        for (let k = 0; k < count; k++) {
          const v0 = (k - (count - 1) / 2) * 0.31 + shift,
            half = (long / 2) * (1 - 0.32 * Math.abs((k - (count - 1) / 2) / count) - 0.2 * hash(k * 3.1 + cx)),
            off = (hash(k * 7.7 + cz) - 0.5) * 0.5,
            n = 14,
            row = Array.from({ length: n + 1 }, (_, i) => {
              const u = -half + (2 * half * i) / n,
                v = v0 + 0.11 * Math.cos(u * 1.7 + cx + k * 0.35) + 0.04 * Math.sin(u * 3.9 + cz + k * 0.6),
                w = 0.062 * Math.sin((Math.PI * i) / n) ** 0.7,
                at = (d: number): XZ => [cx + (u + off) * Math.cos(turn) - (v + d) * Math.sin(turn), cz + (u + off) * Math.sin(turn) + (v + d) * Math.cos(turn)];
              return [at(-w), at(w)];
            });
          for (let i = 0; i < n; i++) {
            const q = [row[i][0], row[i][1], row[i + 1][1], row[i + 1][0]];
            if (q.some(([x, z]) => C.coast(x, z).inland < 0.05 || C.pool(x, z) < 0.15 || C.costaWalk(x, z) < 0.08 || hubPaving(x, z) < 0.08 || C.channels(x, z) < 0.3 || C.hub(x, z) < 0.05 || axisSide(x, z) > -0.8)) continue;
            for (const [x, z] of [q[0], q[1], q[2], q[0], q[2], q[3]]) {
              pos.push(x, C.low(x, z) + lift, z);
              col.push(c.r, c.g, c.b);
            }
          }
        }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      put(g, geo, 'sand', { dry: true });
    };
    strips('#cdb084', 0.007, 0.075);
    strips('#f2e4c6', 0.01, 0);
    const S = C.SIERRA,
      rings: [number, number][] = [[0, S.r1], [S.r1, S.r2], [S.r2, S.r3], [S.r3, 99]];
    rings.forEach(([a, b], k) =>
      put(g, tile({ height: (x, z) => C.terrace(k, x, z), cell: k === 3 ? 0.26 : 0.36, fields: [inland, notWater, sierra, (x, z) => a - radius(x, z), (x, z) => radius(x, z) - b], tone: k === 3 ? colour(L.punaTop[0], L.punaTop[1]) : colour(L.puna[0], L.puna[1]) }), 'grass', { name: 'cuy-sierra-' + k }),
    );
    // The beds of the moat and the pool: pale and shallow, and the penguins' deeper blue.
    const flat = (y: number) => () => y,
      bed = new T.Color(L.bed),
      deep = new T.Color(L.poolBed),
      c = new T.Color();
    put(g, tile({ height: flat(-0.34), flat: true, cell: 0.6, fields: [(x, z) => C.channels(x, z) - 0.25, (x, z) => C.coast(x, z).out - C.coast(x, z).reach - 0.6], tone: () => bed }), 'paint', { name: 'cuy-moat-bed' });
    put(g, tile({ height: flat(-0.36), flat: true, cell: 0.5, fields: [(x, z) => C.pool(x, z) - 0.25, (x, z) => C.coast(x, z).out - C.coast(x, z).reach - 0.6], tone: (x, z) => c.copy(bed).lerp(deep, step(-C.pool(x, z), 0.1, 0.8)) }), 'paint', { name: 'cuy-pool-bed' });
  }
  /** The beach on every ray (the town's profile), its lip in the region's own ground, cut open where water runs out. */
  function shore(g: T.Object3D) {
    const m = 168,
      widths = [0, 0.22, 0.32, 0.9, 1.4, 1.9, 2.2, 2.5, 2.85, 3.3, 3.9, 4.6, 5.3, 6.03, 7.2],
      bedTone = new T.Color(L.bed),
      bearing = (j: number) => C.cuy.bearingAround(j / m),
      wet = new T.Color(palette.sandWet),
      grid: number[][][] = [];
    const tone = (w: number, j: number, r: C.Region, rocky: number) => {
      let k = 1;
      while (k < SHORE_PROFILE.length - 1 && SHORE_PROFILE[k].width < w) k++;
      const a = SHORE_PROFILE[k - 1],
        b = SHORE_PROFILE[k],
        c = new T.Color(a.color).lerp(new T.Color(b.color), T.MathUtils.clamp((w - a.width) / (b.width - a.width || 1), 0, 1));
      if (w < 0.3) c.set(r === 'costa' ? (w ? '#e0c897' : L.desert[0]) : r === 'selva' ? (w ? '#66803f' : L.forest[0]) : w ? '#97995a' : L.puna[0]);
      if (w > 0.25 && w < 2.86) c.lerp(wet, 0.5 * rocky);
      return c.multiplyScalar(0.97 + 0.03 * Math.sin(j * 0.47 + w * 2.1));
    };
    for (let j = 0; j < m; j++) {
      const b = bearing(j),
        rocky = C.cuy.rockiness(b);
      grid.push(
        widths.map((w) => {
          const [wx, wz] = C.cuy.shorePoint(b, w),
            x = wx - C.CUY.x,
            z = wz - C.CUY.z,
            c = tone(w, j, C.region(x * 0.97, z * 0.97), rocky);
          // (Past the waterline the shelf dips into a trough where the channels and the pool run out to sea.)
          if (w >= 2.85 && w < 6.1) {
            const dip = step(-C.water(x, z), -0.35, 0.3);
            c.lerp(bedTone, dip * (1 - step(w, 3.8, 5.3)));
            return [x, Math.min(shoreHeight(w), shoreHeight(w) + (-0.35 - shoreHeight(w)) * dip), z, c.r, c.g, c.b, w, -C.water(x, z)];
          }
          return [x, w === 0 ? 0 : shoreHeight(w), z, c.r, c.g, c.b, w, -C.water(x, z)];
        }),
      );
    }
    const pos: number[] = [],
      col: number[] = [],
      uv: number[] = [],
      emit = (poly: number[][]) => {
        const out: number[][] = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i],
            b = poly[(i + 1) % poly.length];
          if (a[7] <= 0) out.push(a);
          if (a[7] <= 0 !== b[7] <= 0) out.push(a.map((v, q) => v + ((b[q] - v) * a[7]) / (a[7] - b[7])));
        }
        for (let k = 1; k + 1 < out.length; k++)
          for (const v of [out[0], out[k], out[k + 1]]) {
            pos.push(v[0], v[1], v[2]);
            col.push(v[3], v[4], v[5]);
            uv.push(v[6], 0);
          }
      };
    for (let j = 0; j < m; j++)
      for (let k = 0; k + 1 < widths.length; k++) {
        // (Past the waterline the shelf runs on under the channels' mouths.)
        const [a, b, c, d] = [grid[j][k], grid[(j + 1) % m][k], grid[(j + 1) % m][k + 1], grid[j][k + 1]].map((v) => (widths[k] >= 2.85 ? [...v.slice(0, 7), -1] : v));
        emit([a, b, c]);
        emit([a, c, d]);
      }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geometry.userData.longitudinalUV = true;
    geometry.computeVertexNormals();
    const n = geometry.getAttribute('normal');
    for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.2, 1, n.getZ(i) * 0.2);
    geometry.normalizeNormals();
    put(g, geometry, 'sand', { name: 'cuy-beach' });
  }

  /* ---- the walks ---- */
  function walks(g: T.Object3D) {
    const flat = (hex: string) => {
      const c = new T.Color(hex);
      return () => c;
    };
    const out = (f: Field): Field => (x, z) => -f(x, z);
    const banded = (field: Field, others: Field[], height: Field, body: string, kerb: string, k: number, kind: SurfaceKind, lift: number, dry = false) => {
      put(g, tile({ fields: [(x, z) => field(x, z) + k, ...others], height, tone: flat(body), cell: 0.3, lift }), kind, { dry });
      put(g, tile({ fields: [field, (x, z) => -field(x, z) - k, ...others], height, tone: flat(kerb), cell: 0.3, lift }), 'stone', {});
    };
    // The plaza, the house's forecourt and the arrival: one pale stone floor with a flush kerb.
    banded(hubPaving, [notWater, C.house, inlandBy(-0.15)].map((f, i) => (i === 1 ? out(f) : f)), C.low, L.plaza, L.kerb, 0.1, 'paving', 0.03);
    // One darker ring of stone round the plaza, inside its rim.
    {
      const ring = new T.RingGeometry(1.94, 2.06, 72).rotateX(-Math.PI / 2).translate(C.PLAZA.x, C.PLAZA.y + 0.036, C.PLAZA.z).toNonIndexed(),
        c = new T.Color(L.kerb);
      ring.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: ring.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
      put(g, ring, 'stone', {});
    }
    // The Costa's: crushed shell between light stone kerbs.
    banded(C.costaWalk, [notWater, notSierra, out(hubPaving)], C.low, L.shell, '#c9b592', 0.1, 'sand', 0.022, true);
    // The Sierra's: grey setts.
    banded(C.sierraWalk, [notWater, sierra], (x, z) => C.terrace(2, x, z), L.sett, L.settDark, 0.1, 'stone', 0.025);
    // The forest floor's boardwalk stands on a dark strip (its planks are laid by the zoo).
    put(g, tile({ fields: [(x, z) => C.selvaWalk(x, z) - 0.02, notWater, notSierra, out(hubPaving)], height: C.low, tone: flat('#5f4c33'), cell: 0.3, lift: 0.014 }), 'soil', {});
    // The cuys' streets: earth, on both their terraces, and their square's pale stone.
    const T0 = C.TOWN;
    const street = (k: number, r0: number, r1: number, a: number, b: number): Field => (x, z) => {
      const { phi, r } = C.toPolar(x, z),
        dr = Math.abs(r - (r0 + r1) / 2) - (r1 - r0) / 2 + 0.2,
        da = (Math.abs(phi - (a + b) / 2) - (b - a) / 2) * r + 0.2;
      return Math.hypot(Math.max(dr, 0), Math.max(da, 0)) + Math.min(Math.max(dr, da), 0) - 0.2 + 0 * k;
    };
    const lower = C.union(0.25, street(0, T0.street[0] + 0.06, T0.street[1], -0.44, 0.8), street(0, 5.2, 6.4, T0.square.phi - 0.13, T0.square.phi + 0.16)),
      upper = street(1, 6.42, 6.84, -0.28, 0.66);
    put(g, tile({ fields: [lower, notWater, (x, z) => radius(x, z) - C.SIERRA.r1 + 0.02], height: (x, z) => C.terrace(0, x, z), tone: flat('#dcc6a0'), cell: 0.22, lift: 0.016, box: [-6, -7.5, 6, 0] }), 'sand', { dry: true });
    put(g, tile({ fields: [upper, (x, z) => C.SIERRA.r1 + 0.02 - radius(x, z)], height: (x, z) => C.terrace(1, x, z), tone: flat('#dcc6a0'), cell: 0.22, lift: 0.016, box: [-6, -7.5, 6, 0] }), 'sand', { dry: true });
    put(g, tile({ fields: [C.cuySquare, notWater], height: (x, z) => C.terrace(0, x, z), tone: flat('#d8cfbb'), cell: 0.2, lift: 0.026, box: [-6, -7.5, 6, 0] }), 'stone', {});
    // The cuys' day meadow: a lusher green inside its low wall.
    put(g, tile({ fields: [C.disc(C.MEADOW.x, C.MEADOW.z, C.MEADOW.r - 0.05), notWater, out(C.selvaWalk), out(hubPaving)], height: C.low, tone: colour('#8fb04c', '#9dbb58'), cell: 0.3, lift: 0.01 }), 'grass', {});
  }
  const inlandBy = (d: number): Field => (x, z) => d - C.coast(x, z).inland;
  /** The plaza's inlay: stepped diamonds, one in another, on the arrival's axis. */
  function inlay(g: T.Object3D) {
    const s = 0.168,
      rings: [number, number, string][] = [[9, 7, L.clay], [6, 4, L.teal], [2, -1, L.mustard]],
      parts: T.BufferGeometry[] = [];
    const c = new T.Color();
    for (const [n, inner, hex] of rings) {
      const pos: number[] = [],
        col: number[] = [];
      c.set(hex).lerp(new T.Color(L.plaza), 0.06);
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) {
          const d = Math.abs(i) + Math.abs(j);
          if (d > n || d <= inner) continue;
          // Merge the run of cells down the column.
          let j1 = j;
          while (j1 + 1 <= n && Math.abs(i) + Math.abs(j1 + 1) <= n && Math.abs(i) + Math.abs(j1 + 1) > inner) j1++;
          const q = [[i - 0.5, j - 0.5], [i + 0.5, j - 0.5], [i + 0.5, j1 + 0.5], [i - 0.5, j1 + 0.5]].map(([a, b]) => C.axial(a * s, b * s));
          for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) {
            pos.push(v[0], C.low(v[0], v[1]) + 0.042, v[1]);
            c.toArray(col, col.length);
          }
          j = j1;
        }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      parts.push(geo);
    }
    const m = put(g, mergeGeometries(parts)!, 'stone', { name: 'cuy-inlay' });
    // Wound either way by the turn: make every face look up.
    const p = m.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i += 3) {
      const [ax, az, bx, bz, cx, cz] = [p.getX(i), p.getZ(i), p.getX(i + 1), p.getZ(i + 1), p.getX(i + 2), p.getZ(i + 2)];
      if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
        p.setXYZ(i + 1, cx, p.getY(i + 1), cz);
        p.setXYZ(i + 2, bx, p.getY(i + 2), bz);
      }
    }
  }

  /* ---- walls and rocks ---- */
  function walls(g: T.Object3D) {
    const S = C.SIERRA,
      box: [number, number, number, number] = [-13.4, -12, 9.4, 3.6],
      onLand = (x: number, z: number) => C.coast(x, z).inland > -0.55;
    // The moat's banks: fitted stone from under the water to the ground's edge (the field's inside, the water, on the run's left).
    for (const run of contour(C.channels, box, 0.24)) {
      const kept = run.filter(([x, z]) => onLand(x, z));
      heart(g, kept, () => -0.34, (x, z) => groundAt(x, z, 0.12) - 0.005, 0.03, '#8b8275');
      wall(g, run, { low: () => -0.3, high: (x, z) => Math.max(0.05, groundAt(x, z, 0.16) + 0.035), thick: 0.24, out: -0.1, seed: 3, keep: onLand, pitch: 0.5 });
    }
    // The terraces' walls, dying out where the hill comes down to them.
    const arc = (r: number, a: number, b: number): XZ[] => Array.from({ length: 40 }, (_, k) => C.polar(a + ((b - a) * k) / 39, r));
    const gap = (phi: number, w: number, r: number) => (x: number, z: number) => Math.abs(C.toPolar(x, z).phi - phi) * r > w;
    const [w0, w1] = [-0.56, 0.98];
    const terraceWall = (r: number, k: number, seed: number, cope: number, keep?: (x: number, z: number) => boolean) => {
      heart(g, arc(r, w0 - 0.1, w1 + 0.1).filter(([x, z]) => C.channels(x, z) > 0), (x, z) => C.terrace(k, x, z) - 0.04, (x, z) => C.terrace(k + 1, x, z) + 0.001, 0.0, '#a5a868');
      wall(g, arc(r, w0, w1), {
        low: (x, z) => C.terrace(k, x, z) - 0.04,
        high: (x, z) => (C.terrace(k + 1, x, z) - C.terrace(k, x, z) > 0.04 ? C.terrace(k + 1, x, z) + cope : -1),
        thick: 0.22,
        out: 0,
        seed,
        pitch: 0.42,
        course: 0.2,
        keep: (x, z) => onLand(x, z) && (!keep || keep(x, z)),
      });
    };
    terraceWall(S.r1, 0, 11, 0.03, gap(C.TOWN.ramp.phi, C.TOWN.ramp.w / 2 + 0.06, S.r1));
    terraceWall(S.r2, 1, 17, 0.16);
    terraceWall(S.r3, 2, 23, 0.05);
  }
  function stones(g: T.Object3D) {
    const list: Parameters<typeof rocks>[1] = [];
    const shoreRock = (bearing: number, width: number, r: [number, number, number], seed: number) => {
      const [wx, wz] = C.cuy.shorePoint(bearing, width),
        x = wx - C.CUY.x,
        z = wz - C.CUY.z;
      list.push({ x, z, r, seed, y: shoreHeight(Math.max(0, width)) });
    };
    // The Sierra's headland: big worn andesite, in three outcrops of different size.
    for (const [b, w, s, seed] of [[-2.95, 1.2, 1, 3], [-2.86, 0.4, 1.35, 5], [-2.76, 1.3, 0.8, 7], [-2.68, 2.2, 0.45, 9], [-3.05, 2.3, 0.5, 11], [-2.42, 1.0, 0.9, 13], [-2.33, 1.9, 0.6, 15], [-2.52, 1.9, 0.4, 17], [-2.6, 0.2, 0.5, 18], [-3.12, 0.5, 0.62, 27], [3.1, 0.3, 0.42, 28], [2.95, 1.1, 0.95, 19], [3.04, 1.9, 0.55, 21], [2.86, 1.9, 0.5, 23], [2.78, 0.9, 0.5, 25]] as const)
      shoreRock(b, w, [0.72 * s, 0.56 * s, 0.6 * s], seed);
    // Either side of the channels' mouths, and lone ones on the sand.
    for (const [b, w, s, seed] of [[-1.78, 1.5, 0.5, 31], [-1.72, 2.3, 0.32, 33], [-2.13, 1.3, 0.62, 35], [2.4, 1.6, 0.55, 37], [2.33, 2.4, 0.3, 39], [2.67, 1.6, 0.5, 41], [1.15, 1.7, 0.42, 43], [1.06, 2.5, 0.28, 45], [0.05, 1.5, 0.36, 47], [2.0, 1.6, 0.4, 49]] as const)
      shoreRock(b, w, [0.74 * s, 0.5 * s, 0.6 * s], seed);
    // The pool: warm pale rocks round its seaward side and its two ends, and one in the water for the penguins.
    const warm = ['#c9b795', '#bba987', '#d3c3a3', '#b0a083'];
    const P = C.poolPoint;
    for (const [a, o, s, seed, sq] of [
      [-3.05, 0.5, 1.15, 51, 0.8], [-2.55, 1.35, 0.8, 53, 0.55], [-3.45, -0.35, 0.7, 55, 0.5], [-2.1, 1.75, 0.5, 57, 0.5], [-3.0, -0.85, 0.42, 58, 0.5],
      [-0.95, 2.0, 1.1, 59, 0.62], [-0.2, 1.85, 0.62, 61, 0.45], [0.55, 1.9, 0.85, 63, 0.66], [1.05, 1.5, 0.42, 65, 0.5],
      [2.75, 0.45, 1.0, 67, 0.7], [2.55, -0.45, 0.6, 69, 0.5], [3.1, 1.15, 0.5, 71, 0.5],
      [-1.1, -1.42, 0.5, 76, 0.3], [-0.55, -1.5, 0.36, 77, 0.3], [1.3, -1.3, 0.55, 78, 0.32], [1.75, -1.55, 0.4, 79, 0.36], [-0.7, 0.6, 0.95, 73, 0.46], [-1.2, 0.95, 0.5, 74, 0.4], [-0.25, 0.25, 0.42, 75, 0.36],
    ] as const) {
      const [x, z] = P(a, o);
      list.push({ x, z, r: [0.66 * s, 0.6 * s * sq, 0.54 * s], seed, tones: warm, y: C.pool(x, z) < 0 ? -0.16 : Math.max(-0.02, groundAt(x, z) - 0.03) });
    }
    // A few on the desert and the meadow.
    for (const [x, z, s, seed] of [[-10.1, 3.35, 0.5, 81], [-9.65, 3.7, 0.3, 83], [-4.1, 7.85, 0.46, 85], [-1.7, 7.0, 0.3, 87], [-11.2, 2.6, 0.42, 89]] as const) list.push({ x, z, r: [0.7 * s, 0.5 * s, 0.6 * s], seed, tones: warm });
    for (const [p, r, s, seed] of [[0.24, 10.6, 0.55, 91], [-0.34, 10.45, 0.5, 93], [0.7, 10.75, 0.6, 95]] as const) {
      const [x, z] = C.polar(p, r);
      list.push({ x, z, r: [0.7 * s, 0.55 * s, 0.6 * s], seed });
    }
    rocks(g, list, 'cuy-rocks');
  }

  /**
   * The island's ground into `land` (its own group, the world's frame), its shallows into the masks, its foam
   * already in the town's; returns what the scene shows and hides as one (as the tropic island's did).
   */
  function cuyGround(land: T.Group, sea: { foam: T.Mesh; masks: T.DataTexture }): TropicIsland {
    const g = new T.Group();
    g.position.set(C.CUY.x, 0, C.CUY.z);
    land.add(g);
    grounds(g);
    shore(g);
    walks(g);
    inlay(g);
    walls(g);
    stones(g);
    const out = { p: [] as number[], c: [] as number[], i: [] as number[] },
      wet = (x: number, z: number) => C.water(x - C.CUY.x, z - C.CUY.z);
    tideRows(C.cuy, { waves: [[0.12, 21], [-0.08, 25]] }, out, (x, z) => step(wet(x, z), -0.05, 0.5));
    const foamGeometry = new T.BufferGeometry();
    foamGeometry.setAttribute('position', new T.Float32BufferAttribute(out.p, 3));
    foamGeometry.setAttribute('color', new T.Float32BufferAttribute(out.c, 4));
    foamGeometry.setIndex(out.i);
    foamGeometry.computeVertexNormals();
    const foam = new T.Mesh(foamGeometry, sea.foam.material);
    foam.name = 'cuy-foam';
    foam.renderOrder = 3;
    foam.userData.keepSeparate = true;
    land.add(foam);
    const shallows = addShallows(sea.masks, C.cuy, { strength: 1, width: 3, rocky: { strength: 0.6, width: 1.8 } }, (x, z) => 1 - 0.3 * step(-C.pool(x - C.CUY.x, z - C.CUY.z), 0, 0.7)),
      groups: T.Object3D[] = [land];
    let shown = true;
    return {
      land,
      join: (...more) => {
        for (const m of more) {
          if (!groups.includes(m)) groups.push(m);
          m.visible = shown;
        }
      },
      groups: () => groups,
      setShown(on) {
        if (on === shown) return;
        shown = on;
        for (const m of groups) m.visible = on;
        shallows.show(on);
      },
      shown: () => shown,
    };
  }
  return { cuyGround, wall, rocks, put, stoneBlock };
}
export type CuyLand = ReturnType<typeof createCuyLand>;

/** The ground a thing stands on (the island's frame): the land, or the beach off it; `off` samples a little inland of a bank. */
export function groundAt(x: number, z: number, off = 0): number {
  if (off) {
    // Step away from the water along its own slope.
    const e = 0.02,
      gx = C.channels(x + e, z) - C.channels(x - e, z),
      gz = C.channels(x, z + e) - C.channels(x, z - e),
      l = Math.hypot(gx, gz) || 1;
    return groundAt(x + (gx / l) * off, z + (gz / l) * off);
  }
  const k = C.coast(x, z);
  return k.inland >= 0 ? C.top(x, z) : shoreHeight(k.shore);
}
/** The same at a world point (batch()'s contact shade). */
export const worldGround = (x: number, z: number) => groundAt(x - C.CUY.x, z - C.CUY.z);

/** The island as the camera frames it and as it can show on screen (as TROPIC_EXTENT and TROPIC_SEEN). */
const ring = (o: number, y: number) => hullRing(C.cuy, o).map((p) => new T.Vector3(p.x, y, p.z));
export const CUY_EXTENT = [...ring(0, WATER), ...ring(0, 4.6)];
export const CUY_SEEN = [...CUY_EXTENT.map((p) => p.clone()), ...ring(4.6, WATER), ...ring(4.6, -0.48), ...ring(0.7, 4.6)];
