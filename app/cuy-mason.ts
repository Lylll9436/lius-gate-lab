import * as T from 'three';
import { readsUV, type SurfaceKind } from './city-materials';
import type { TownContext } from './town-shared';
import { hash } from './town-shared';

/*
 * The zoo's mason: soft solids for few triangles, written straight into one buffer a finish (a Stock).
 * What makes them read as rounded forms, never as facets:
 * - a block's edges are one chamfer each, whose corners take the normals of the two faces they join, so
 *   the light turns round the edge as it does round a fillet; and only the faces that can be seen are
 *   made (a block on the ground against a wall takes 20 triangles, the kit's rounded box 108);
 * - a fitted stone is one face swelling out of its joints, as the highlands' fitted walls do (10);
 * - a clay tile is two faces leaning apart from one crest, light at its butt and in the shade of the
 *   next course at its head (4); only the tiles along the eaves have a round section and an end;
 * - thatch is laid in courses of combed straw, each plump, its ends ragged, over the shade of the last;
 * - what floats (a deck, a seat, a cap) has one plain face underneath (under()): three draws shadows from
 *   the faces turned away from the light, and without it only its edges would throw any.
 * Everything is drawn in a Pen's frame: on a wall x runs along it, y up it and z out of it.
 */
export type V3 = [number, number, number];
export type P2 = [number, number];
export type RGB = readonly [number, number, number];

const { PI, cos, sin, hypot, min, max, abs } = Math;
const tones = new Map<string, RGB>();
/** A colour (linear, as vertex colours are), `k` times as light. */
export function tone(hex: string, k = 1): RGB {
  let c = tones.get(hex);
  if (!c) tones.set(hex, (c = new T.Color(hex).toArray() as unknown as RGB));
  return k === 1 ? c : [c[0] * k, c[1] * k, c[2] * k];
}
export const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const blend = (a: RGB, b: RGB, f: number): RGB => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
export const unit = (v: V3): V3 => {
  const l = hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The triangles of one finish: as many as are drawn into it, made one mesh at the end. */
export class Stock {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];
  /** The lamps' light on what is drawn (batch()'s aWash, four values a corner), where any of it is given: see Pen.lit. */
  readonly wash: number[] = [];
  constructor(readonly kind: SurfaceKind) {}
  get count() {
    return this.pos.length / 3;
  }
  pen() {
    return new Pen(this);
  }
  /**
   * What has been drawn, as one white mesh for batch() (its colours are the vertices' own), or nothing.
   * It is a `band` unless `roof` says at what height its eaves shade the walls under them. `own`: small
   * things near the ground carry their own shade (batch()'s contact shade is a building's, 0.7 tall,
   * and would grey a whole house of the cuys').
   */
  mesh(material: TownContext['material'], name: string, o: { shadow?: boolean; roof?: number; own?: boolean } = {}) {
    if (!this.index.length) return undefined;
    const g = new T.BufferGeometry(),
      put = (key: string, list: number[], size: number) => g.setAttribute(key, new T.BufferAttribute(new Float32Array(list), size));
    const surface = material('#ffffff', this.kind);
    put('position', this.pos, 3);
    put('normal', this.nor, 3);
    put('color', this.col, 3);
    // The surface coordinates, where the finish reads any, are ours (timber's grain runs along each piece).
    if (readsUV(this.kind, surface)) {
      put('uv', this.uv, 2);
      g.userData.longitudinalUV = true;
    }
    if (this.wash.length) {
      while (this.wash.length < this.count * 4) this.wash.push(0);
      put('aWash', this.wash, 4);
    }
    g.setIndex(this.index);
    // Each face has corners of its own here; batch() makes one vertex of those that are alike.
    g.userData.loose = true;
    const m = new T.Mesh(g, surface),
      cast = o.shadow ?? true;
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    if (!cast) m.userData.noShadow = true;
    if (o.own) m.userData.ground = true;
    if (o.roof === undefined) m.userData.band = true;
    else Object.assign(m.userData, { roof: true, eaveY: o.roof });
    return m;
  }
}

/** Where a piece is drawn: a frame in the Stock's own (its three axes and its origin), and how timber is cut from the plank (its grain). */
export class Pen {
  constructor(
    readonly to: Stock,
    private readonly m: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    private readonly axis = 0,
    private readonly cut = 0,
    /** The night's light on what is drawn, by the place it is drawn at and the way it looks there (the Stock's frame): aWash's four values. */
    private readonly light?: (x: number, y: number, z: number, look: V3) => readonly number[],
  ) {}
  /** A frame at (x, y, z) in this one, turned ry about its upright, then rx about its x, then rz about its z. */
  at(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Pen {
    const m = this.m,
      [a, b, c, d, e, f] = [cos(rx), sin(rx), cos(ry), sin(ry), cos(rz), sin(rz)],
      // Ry Rx Rz, by columns.
      r = [c * e + d * b * f, a * f, -d * e + c * b * f, -c * f + d * b * e, a * e, d * f + c * b * e, d * a, -b, c * a],
      out: number[] = [];
    for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) out.push(m[i] * r[k * 3] + m[i + 3] * r[k * 3 + 1] + m[i + 6] * r[k * 3 + 2]);
    for (let i = 0; i < 3; i++) out.push(m[i] * x + m[i + 3] * y + m[i + 6] * z + m[i + 9]);
    return new Pen(this.to, out, this.axis, this.cut, this.light);
  }
  /** The same frame for timber whose grain runs along its `axis` (0 x, 1 y, 2 z), cut at `cut` along the grain's noise, so no two boards match. */
  grain(axis: 0 | 1 | 2, cut = 0) {
    return new Pen(this.to, this.m, axis, cut, this.light);
  }
  /** The same frame with a lamp's light on whatever is drawn in it. */
  lit(light: (x: number, y: number, z: number, look: V3) => readonly number[]) {
    return new Pen(this.to, this.m, this.axis, this.cut, light);
  }
  /** A point of this frame in the Stock's. */
  place([x, y, z]: V3): V3 {
    const m = this.m;
    return [m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11]];
  }
  /** This frame as a matrix, for a mesh of its own (a pane). */
  matrix() {
    const m = this.m;
    return new T.Matrix4().set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1);
  }
  put(p: V3, n: V3, c: RGB) {
    const s = this.to,
      m = this.m,
      k = s.count;
    s.pos.push(m[0] * p[0] + m[3] * p[1] + m[6] * p[2] + m[9], m[1] * p[0] + m[4] * p[1] + m[7] * p[2] + m[10], m[2] * p[0] + m[5] * p[1] + m[8] * p[2] + m[11]);
    s.nor.push(m[0] * n[0] + m[3] * n[1] + m[6] * n[2], m[1] * n[0] + m[4] * n[1] + m[7] * n[2], m[2] * n[0] + m[5] * n[1] + m[8] * n[2]);
    s.col.push(c[0], c[1], c[2]);
    const g = this.axis;
    s.uv.push(p[g] + this.cut, 1000 + p[(g + 1) % 3] + p[(g + 2) % 3]);
    if (this.light) {
      while (s.wash.length < k * 4) s.wash.push(0);
      const [x, y, z, a, b, d] = [...s.pos.slice(k * 3), ...s.nor.slice(k * 3)];
      s.wash.push(...this.light(x, y, z, [a, b, d]));
    }
    return k;
  }
  /** A face of three or four corners, in order round it, each with its normal and its colour (or one for all): it looks the way its normals do, whichever way its corners run. */
  face(p: V3[], n: V3 | V3[], c: RGB | RGB[]) {
    const [a, b, d, e] = p,
      u: V3 = e ? [d[0] - a[0], d[1] - a[1], d[2] - a[2]] : [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v: V3 = e ? [e[0] - b[0], e[1] - b[1], e[2] - b[2]] : [d[0] - a[0], d[1] - a[1], d[2] - a[2]],
      f = cross(u, v);
    if (dot(f, f) < 1e-13) return;
    const many = typeof n[0] !== 'number',
      each = many ? (n as V3[]) : null,
      tint = typeof c[0] === 'number' ? null : (c as RGB[]);
    let way = 0;
    for (let i = 0; i < p.length; i++) way += dot(f, each ? each[i] : (n as V3));
    const at = p.map((q, i) => this.put(q, each ? each[i] : (n as V3), tint ? tint[i] : (c as RGB))),
      out = this.to.index;
    if (way >= 0) out.push(at[0], at[1], at[2]);
    else out.push(at[0], at[2], at[1]);
    if (e) {
      if (way >= 0) out.push(at[0], at[2], at[3]);
      else out.push(at[0], at[3], at[2]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Blocks                                                               */
/* ------------------------------------------------------------------ */
/**
 * How much wider than deep an upright edge's chamfer is cut on the left hand of a front (and of a back,
 * each as one looks at it), and how much narrower on its right: all of a block's are turned a little one
 * way round. Cut evenly they looked half a right angle off its sides, a degree short of edge-on to the
 * camera where the page has swayed its furthest, from any stop; and along a face it sees edge-on the
 * ring round a place shows through whoever stands before it (city-ink), the more the coarser the picture
 * is. Cut so, they stay fifteen degrees off it, which holds on a phone too.
 */
const ASKEW = 1.7;
const SIDE: Record<string, [number, number]> = { l: [0, 0], r: [0, 1], d: [1, 0], u: [1, 1], b: [2, 0], f: [2, 1] };
const AXES: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/**
 * A block between two corners. `hide`: the sides nobody sees, by letter (l left, r right, d down, u up,
 * b back, f front; the bottom unless told): they are not made, and the sides beside them run out to
 * their edge. `bevel`: its chamfers' width (at most a third of its thinnest side; 0 for none), a little
 * lighter along the top edges and darker underneath. `drop`: how far those along its top come down, as
 * a share of their width (1 unless told: half a right angle). `lean`: how much narrower its top is than
 * its foot (a share, across and deep).
 */
export function block(pen: Pen, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: RGB, o: { bevel?: number; drop?: number; hide?: string; lean?: P2; top?: number } = {}) {
  const ext = [[x0, x1], [y0, y1], [z0, z1]],
    seen = [[true, true], [true, true], [true, true]];
  for (const k of o.hide ?? 'd') seen[SIDE[k][0]][SIDE[k][1]] = false;
  const e = min(o.bevel ?? 0.025, 0.33 * min(x1 - x0, y1 - y0, z1 - z0)),
    /** Along axis `a`, where the face on side `t` of axis `f` ends toward `s`: short of the edge by its chamfer, or on it. */
    ins = (a: number, s: number, f: number, t: number) => {
      const w = !seen[a][s] ? 0 : a === 0 && f === 2 ? (s === t ? e / ASKEW : e * ASKEW) : a === 1 && s ? e * (o.drop ?? 1) : e;
      return ext[a][s] + (s ? -w : w);
    },
    [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2],
    at = (a: number, va: number, b: number, vb: number, d: number, vd: number): V3 => {
      const p: V3 = [0, 0, 0];
      p[a] = va;
      p[b] = vb;
      p[d] = vd;
      if (o.lean) {
        const t = (p[1] - y0) / (y1 - y0);
        p[0] = mx + (p[0] - mx) * (1 - o.lean[0] * t);
        p[2] = mz + (p[2] - mz) * (1 - o.lean[1] * t);
      }
      return p;
    },
    way = (a: number, s: number): V3 => (s ? AXES[a] : [-AXES[a][0], -AXES[a][1], -AXES[a][2]]);
  for (let a = 0; a < 3; a++)
    for (let s = 0; s < 2; s++) {
      if (!seen[a][s]) continue;
      const b = (a + 1) % 3,
        d = (a + 2) % 3,
        v = ext[a][s],
        [b0, b1, d0, d1] = [ins(b, 0, a, s), ins(b, 1, a, s), ins(d, 0, a, s), ins(d, 1, a, s)];
      pen.face([at(a, v, b, b0, d, d0), at(a, v, b, b1, d, d0), at(a, v, b, b1, d, d1), at(a, v, b, b0, d, d1)], way(a, s), a === 1 && s ? shade(c, o.top ?? 1) : c);
    }
  if (e <= 0) return;
  for (let a = 0; a < 2; a++)
    for (let b = a + 1; b < 3; b++)
      for (let s = 0; s < 2; s++)
        for (let t = 0; t < 2; t++) {
          if (!seen[a][s] || !seen[b][t]) continue;
          const d = 3 - a - b,
            up = a === 1 ? s : b === 1 ? t : -1,
            [p, q] = [way(a, s), way(b, t)],
            [u, v] = [ins(b, t, a, s), ins(a, s, b, t)];
          pen.face([at(a, ext[a][s], b, u, d, ins(d, 0, a, s)), at(a, ext[a][s], b, u, d, ins(d, 1, a, s)), at(a, v, b, ext[b][t], d, ins(d, 1, b, t)), at(a, v, b, ext[b][t], d, ins(d, 0, b, t))], [p, p, q, q], shade(c, up === 1 ? 1.1 : up === 0 ? 0.82 : 1.05));
        }
  for (let s = 0; s < 2; s++)
    for (let t = 0; t < 2; t++)
      for (let u = 0; u < 2; u++)
        if (seen[0][s] && seen[1][t] && seen[2][u])
          pen.face([at(0, ext[0][s], 1, ins(1, t, 0, s), 2, ins(2, u, 0, s)), at(0, ins(0, s, 1, t), 1, ext[1][t], 2, ins(2, u, 1, t)), at(0, ins(0, s, 2, u), 1, ins(1, t, 2, u), 2, ext[2][u])], [way(0, s), way(1, t), way(2, u)], shade(c, t ? 1.1 : 0.85));
}

/** The underside of what floats, one plain face through these corners: nobody sees it, but the shadow is drawn from it. */
export const under = (pen: Pen, line: V3[], c: RGB) => pen.face(line, [0, -1, 0], c);
/** The same under a level rectangle. */
export const underside = (pen: Pen, x0: number, x1: number, y: number, z0: number, z1: number, c: RGB) => under(pen, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], c);

/** An outline's points moved in from its edges (a miter at each corner), by `e` or by each edge's own (by its first corner's number); it runs anticlockwise. */
function inset(line: P2[], e: number | readonly number[]): P2[] {
  const n = line.length;
  return line.map((p, i) => {
    const a = line[(i + n - 1) % n],
      b = line[(i + 1) % n],
      la = hypot(p[0] - a[0], p[1] - a[1]) || 1,
      lb = hypot(b[0] - p[0], b[1] - p[1]) || 1,
      [ax, ay, bx, by] = [(p[1] - a[1]) / la, -(p[0] - a[0]) / la, (b[1] - p[1]) / lb, -(b[0] - p[0]) / lb],
      [u, v] = typeof e === 'number' ? [e, e] : [e[(i + n - 1) % n], e[i]],
      turn = ax * bx + ay * by,
      k = (u + v) / 2 / max(0.35, 1 + turn),
      q = (u - v) / 2 / max(0.35, 1 - turn);
    return [p[0] - (ax + bx) * k - (ax - bx) * q, p[1] - (ay + by) * k - (ay - by) * q];
  });
}
/**
 * A plate: an outline (x, y, anticlockwise) from z0 out to its face at z1, the face's rim chamfered.
 * `open`: the outline's edges (by their first corner's number) that nobody sees, or that lie on
 * something. `back`: its back face too.
 */
export function plate(pen: Pen, line: P2[], z0: number, z1: number, c: RGB, o: { bevel?: number; open?: number[]; back?: boolean; side?: number } = {}) {
  const e = o.bevel ?? 0.02,
    n = line.length,
    face = e > 0 ? inset(line, e) : line,
    tris = n < 4 ? [[0, 1, 2]] : T.ShapeUtils.triangulateShape(face.map(([x, y]) => new T.Vector2(x, y)), []);
  for (const t of tris) {
    pen.face(t.map((i): V3 => [face[i][0], face[i][1], z1]), AXES[2], c);
    if (o.back) pen.face(t.map((i): V3 => [line[i][0], line[i][1], z0]), [0, 0, -1], c);
  }
  for (let i = 0; i < n; i++) {
    if (o.open?.includes(i)) continue;
    const j = (i + 1) % n,
      [a, b, p, q] = [line[i], line[j], face[i], face[j]],
      w: V3 = unit([b[1] - a[1], a[0] - b[0], 0]),
      k = w[1] > 0.5 ? 1.1 : w[1] < -0.5 ? 0.82 : 1.04;
    if (e > 0) pen.face([[p[0], p[1], z1], [q[0], q[1], z1], [b[0], b[1], z1 - e], [a[0], a[1], z1 - e]], [AXES[2], AXES[2], w, w], shade(c, k));
    pen.face([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1 - e], [a[0], a[1], z1 - e]], w, shade(c, o.side ?? 1));
  }
}
/** A trapezoid opening's outline: `w` wide at its foot, narrower at its head by `lean` of its height on each side (as the highlands' old stone doorways are), grown by `grow`; from its lower left, anticlockwise. */
export const trapezoid = (w: number, h: number, grow = 0, lean = 0.06): P2[] => {
  const a = w / 2 + grow,
    b = w / 2 - lean * h + grow;
  return [[-a, -grow], [a, -grow], [b, h + grow], [-b, h + grow]];
};
/**
 * A frame round an opening: from its outer outline to its inner one (both from the lower left,
 * four corners each, anticlockwise), out to z1 from z0, its reveal running back to `back`. `open`: a
 * doorway's, with no foot.
 */
export function frame(pen: Pen, outer: P2[], inner: P2[], z0: number, z1: number, c: RGB, o: { bevel?: number; open?: boolean; back?: number } = {}) {
  const e = o.bevel ?? 0.02,
    // (Its two jambs' chamfers askew, as a block's are.)
    out = inset(outer, [e, e / ASKEW, e, e * ASKEW]),
    n = outer.length;
  for (let i = o.open ? 1 : 0; i < n; i++) {
    const j = (i + 1) % n,
      [a, b, p, q, u, v] = [outer[i], outer[j], out[i], out[j], inner[i], inner[j]],
      w = unit([b[1] - a[1], a[0] - b[0], 0]),
      k = w[1] > 0.5 ? 1.1 : w[1] < -0.5 ? 0.82 : 1.04;
    pen.face([[p[0], p[1], z1], [q[0], q[1], z1], [v[0], v[1], z1], [u[0], u[1], z1]], AXES[2], c);
    pen.face([[p[0], p[1], z1], [q[0], q[1], z1], [b[0], b[1], z1 - e], [a[0], a[1], z1 - e]], [AXES[2], AXES[2], w, w], shade(c, k));
    pen.face([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1 - e], [a[0], a[1], z1 - e]], w, c);
    // The reveal, in the shade of the frame's own depth.
    pen.face([[u[0], u[1], z1], [v[0], v[1], z1], [v[0], v[1], o.back ?? z0], [u[0], u[1], o.back ?? z0]], [-w[0], -w[1], 0], [shade(c, 0.92), shade(c, 0.92), shade(c, 0.7), shade(c, 0.7)]);
  }
}
/** Four upright faces between two level rectangles about the frame's upright (w across, d deep, at y0 and y1), and the upper one's top when `top`: a cap, a pot, a pyramid (its upper one nought). */
export function frustum(pen: Pen, y0: number, w0: number, d0: number, y1: number, w1: number, d1: number, c: RGB, o: { top?: boolean; foot?: number } = {}) {
  const ring = (y: number, w: number, d: number): V3[] => [[-w / 2, y, d / 2], [w / 2, y, d / 2], [w / 2, y, -d / 2], [-w / 2, y, -d / 2]],
    [a, b] = [ring(y0, w0, d0), ring(y1, w1, d1)],
    low = shade(c, o.foot ?? 1);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      out = i % 2 ? (w0 - w1) / 2 : (d0 - d1) / 2,
      tall = i < 2 ? y1 - y0 : y0 - y1,
      n = unit(i % 2 ? [tall, out, 0] : [0, out, tall]);
    if (w1 < 1e-6 && d1 < 1e-6) pen.face([a[i], a[j], b[0]], n, [low, low, c]);
    else pen.face([a[i], a[j], b[j], b[i]], n, [low, low, c, c]);
  }
  if (o.top) pen.face(b, [0, 1, 0], c);
}
/**
 * One stone of a fitted wall: a face between four corners (from its lower left, anticlockwise as seen
 * from outside, all in one plane that looks along `n`), swelling `swell` out of joints `joint` wide,
 * dark in them. `edge`: how dark each of its four joints is (below, right, above, left), 1 where its
 * edge is a free one, a corner of the wall or its top.
 */
export function stone(pen: Pen, [a, b, d, e]: [V3, V3, V3, V3], n: V3, joint: number, swell: number, c: RGB, edge: [number, number, number, number] = [0.6, 0.62, 0.72, 0.62]) {
  const to = (p: V3, q: V3) => unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]),
    [r, u, l, w] = [to(a, b), to(a, e), to(b, d), to(e, d)],
    inner = (p: V3, x: V3, sx: number, y: V3, sy: number): V3 => [p[0] + joint * (sx * x[0] + sy * y[0]) + swell * n[0], p[1] + joint * (sx * x[1] + sy * y[1]) + swell * n[1], p[2] + joint * (sx * x[2] + sy * y[2]) + swell * n[2]],
    P = [inner(a, r, 1, u, 1), inner(b, r, -1, l, 1), inner(d, w, -1, l, -1), inner(e, w, 1, u, -1)],
    Q = [a, b, d, e],
    lean = (sx: number, sy: number, k: number): V3 => unit([n[0] + k * (sx * r[0] + sy * u[0]), n[1] + k * (sx * r[1] + sy * u[1]), n[2] + k * (sx * r[2] + sy * u[2])]),
    soft = 0.16,
    N = [lean(-1, -1, soft), lean(1, -1, soft), lean(1, 1, soft), lean(-1, 1, soft)],
    sides: P2[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  pen.face(P, N, [shade(c, 0.97), shade(c, 0.97), shade(c, 1.04), shade(c, 1.04)]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      o = lean(sides[i][0], sides[i][1], 1.3),
      dark = shade(c, edge[i]);
    pen.face([P[i], P[j], Q[j], Q[i]], [N[i], N[j], o, o], [shade(c, i === 2 ? 1.06 : 0.96), shade(c, i === 2 ? 1.06 : 0.96), dark, dark]);
  }
}
/** Where a course of `run` is cut into stones about `pitch` long: uneven, never lining up with the course under it (`seed`). */
export function cuts(run: number, pitch: number, seed: number): number[] {
  const n = max(1, Math.round(run / pitch));
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? run : (run * (i + (hash(seed * 13.7 + i * 5.3) - 0.5) * 0.4)) / n));
}

/* ------------------------------------------------------------------ */
/* Round things                                                         */
/* ------------------------------------------------------------------ */
/**
 * A round rail or limb through points: its radius (one, or one a point), `sides` round, smooth; its
 * colour one or by how far along it and how far round. `arc`: only the part of its round between two
 * angles from `up` (a ridge tile's upper half). `caps`: closed ends.
 */
export function tube(pen: Pen, line: V3[], radius: number | number[], sides: number, c: RGB | ((i: number, a: number) => RGB), o: { arc?: P2; up?: V3; caps?: boolean } = {}) {
  const n = line.length,
    at = (i: number) => line[max(0, min(n - 1, i))],
    [a0, a1] = o.arc ?? [0, 2 * PI],
    whole = !o.arc,
    rows: V3[][] = [],
    normals: V3[][] = [],
    // As far along as the timber's grain counts it.
    far = [0];
  let up = o.up ?? ([0, 1, 0] as V3);
  for (let i = 0; i < n; i++) {
    const p = at(i - 1),
      q = at(i + 1),
      t = unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
    if (i) far.push(far[i - 1] + hypot(at(i)[0] - p[0], at(i)[1] - p[1], at(i)[2] - p[2]));
    if (abs(dot(up, t)) > 0.98) up = abs(t[0]) > 0.7 ? [0, 0, 1] : [1, 0, 0];
    const k = dot(up, t);
    up = unit([up[0] - t[0] * k, up[1] - t[1] * k, up[2] - t[2] * k]);
    const side = cross(t, up),
      r = typeof radius === 'number' ? radius : radius[i],
      ring: V3[] = [],
      out: V3[] = [];
    for (let j = 0; j <= sides; j++) {
      const a = a0 + ((a1 - a0) * j) / sides,
        w: V3 = [up[0] * cos(a) + side[0] * sin(a), up[1] * cos(a) + side[1] * sin(a), up[2] * cos(a) + side[2] * sin(a)];
      out.push(w);
      ring.push([line[i][0] + w[0] * r, line[i][1] + w[1] * r, line[i][2] + w[2] * r]);
    }
    rows.push(ring);
    normals.push(out);
  }
  const s = pen.to,
    first = s.count,
    w = sides + 1;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < w; j++) {
      const k = pen.put(rows[i][j], normals[i][j], typeof c === 'function' ? c(i, a0 + ((a1 - a0) * j) / sides) : c);
      s.uv[k * 2] = far[i];
      s.uv[k * 2 + 1] = 1000 + j * 0.05;
    }
  for (let i = 0; i + 1 < n; i++)
    for (let j = 0; j < sides; j++) {
      const a = first + i * w + j;
      s.index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  if (!o.caps) return;
  for (const [i, k] of [[0, -1], [n - 1, 1]]) {
    const p = at(i - 1),
      q = at(i + 1),
      t = unit([(q[0] - p[0]) * k, (q[1] - p[1]) * k, (q[2] - p[2]) * k]),
      tint = typeof c === 'function' ? c(i, 0) : c,
      m = whole ? sides : sides + 1;
    for (let j = 1; j + 1 < m; j++) pen.face([rows[i][0], rows[i][j], rows[i][j + 1]], t, tint);
  }
}
/** A turned piece about the frame's upright: its profile (radius, height, and `true` where an edge is crisp), `sides` round; its colour one, or one a point of the profile. */
export function turned(pen: Pen, profile: [number, number, boolean?][], sides: number, c: RGB | RGB[]) {
  const n = profile.length,
    slope = profile.slice(1).map((p, i): P2 => {
      const [dr, dy] = [p[0] - profile[i][0], p[1] - profile[i][1]],
        l = hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    }),
    tint = (i: number) => (typeof c[0] === 'number' ? (c as RGB) : (c as RGB[])[i]),
    normal = (i: number, k: number): P2 => {
      if (profile[i][2] || !slope[i - 1] || !slope[i]) return slope[k];
      const x = slope[i - 1][0] + slope[i][0],
        y = slope[i - 1][1] + slope[i][1],
        l = hypot(x, y) || 1;
      return [x / l, y / l];
    },
    s = pen.to;
  for (let k = 0; k + 1 < n; k++) {
    const first = s.count,
      ends: [number, P2][] = [[k, normal(k, k)], [k + 1, normal(k + 1, k)]];
    for (const [i, [out, up]] of ends)
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * 2 * PI;
        pen.put([profile[i][0] * sin(a), profile[i][1], profile[i][0] * cos(a)], [out * sin(a), up, out * cos(a)], tint(i));
      }
    const w = sides + 1;
    for (let j = 0; j < sides; j++) {
      const a = first + j;
      if (profile[k][0] > 1e-6) s.index.push(a, a + 1, a + w + 1);
      if (profile[k + 1][0] > 1e-6) s.index.push(a, a + w + 1, a + w);
    }
  }
}
/**
 * A closed round body lying along the frame's z, `sides` round, smooth: its rows, each where it is along z, half its
 * width and half its height there, and how high its middle is (a row given twice is a crisp change of colour); its
 * colour by the row and by how far up its round (-1 to 1).
 */
export function loaf(pen: Pen, sides: number, rows: readonly (readonly [number, number, number, number])[], c: (i: number, up: number) => RGB) {
  const s = pen.to,
    first = s.count;
  rows.forEach(([z, w, h, y], i) => {
    const near = (d: number) => rows[rows[i + d]?.[0] === z ? i + 2 * d : i + d] ?? rows[i],
      [a, b] = [near(-1), near(1)],
      [dz, dw, dh, dy] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]];
    for (let j = 0; j <= sides; j++) {
      const t = (j / sides) * 2 * PI,
        [u, v] = [sin(t), cos(t)];
      pen.put([w * u, y + h * v, z], unit(w ? [dz * h * u, dz * w * v, -dw * u * h * u - (dy + dh * v) * w * v] : [0, 0, i ? 1 : -1]), c(i, v));
    }
  });
  for (let i = 0; i + 1 < rows.length; i++)
    for (let j = 0; j < sides && rows[i][0] !== rows[i + 1][0]; j++) {
      const a = first + i * (sides + 1) + j,
        b = a + sides + 1;
      if (rows[i][1]) s.index.push(a, b, a + 1);
      if (rows[i + 1][1]) s.index.push(a + 1, b, b + 1);
    }
}
/** A cloth: a grid of points (u, v from 0 to 1) in smooth light, its upper side only. What is to throw its shadow wants an underside, well below it: the shadow is drawn from that, and one in the cloth's own place hatches the cloth (0.05 below it still does so faintly in a phone's coarser shadow map: the house's awning has 0.14 inside its edges). */
export function cloth(pen: Pen, nu: number, nv: number, at: (u: number, v: number) => V3, c: (u: number, v: number) => RGB) {
  const s = pen.to,
    e = 1e-3,
    first = s.count,
    w = nv + 1;
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const [u, v] = [i / nu, j / nv],
        [a, b, p, q] = [at(max(0, u - e), v), at(min(1, u + e), v), at(u, max(0, v - e)), at(u, min(1, v + e))];
      pen.put(at(u, v), unit(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [q[0] - p[0], q[1] - p[1], q[2] - p[2]])), c(u, v));
    }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = first + i * w + j;
      s.index.push(a, a + w, a + w + 1, a, a + w + 1, a + 1);
    }
}

/** A long leaf with a body: from its foot through its stations (a place, its half width) to its tip, a broad face over a keel, soft across; `c` its colour, deeper at the foot. */
export function blade(pen: Pen, line: [V3, number][], tip: V3, c: RGB) {
  const n = line.length,
    all = [...line.map(([p]) => p), tip],
    [x, z] = [tip[0] - all[0][0], tip[2] - all[0][2]],
    // Across the plane it bends in.
    side = unit(hypot(x, z) > 1e-6 ? [-z, 0, x] : [1, 0, 0]),
    rows = line.map(([p, w], i) => {
      const [a, b] = [all[max(0, i - 1)], all[i + 1]],
        t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]),
        up = cross(side, t),
        off = (s: number, u: number): V3 => [p[0] + side[0] * s + up[0] * u, p[1] + side[1] * s + up[1] * u, p[2] + side[2] * s + up[2] * u],
        lean = (s: number, u: number): V3 => unit([side[0] * s + up[0] * u, side[1] * s + up[1] * u, side[2] * s + up[2] * u]);
      return { p: [off(-w, 0), off(w, 0), off(0, -0.7 * w)], n: [lean(-0.45, 1), lean(0.45, 1), lean(-1, -0.7), lean(1, -0.7)], c: shade(c, 0.66 + (0.4 * i) / n) };
    }),
    end = shade(c, 1.16);
  for (let i = 0; i < n; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    for (const [q, r, nq, nr] of [[0, 1, 0, 1], [0, 2, 2, 2], [1, 2, 3, 3]]) {
      if (b) pen.face([a.p[q], a.p[r], b.p[r], b.p[q]], [a.n[nq], a.n[nr], b.n[nr], b.n[nq]], [a.c, a.c, b.c, b.c]);
      else pen.face([a.p[q], a.p[r], tip], [a.n[nq], a.n[nr], a.n[nq]], [a.c, a.c, end]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Roofs                                                                */
/* ------------------------------------------------------------------ */
/** The frame of a roof slope: its origin the middle of its eaves, x along them (to the right as one looks at the slope), y up it and z out of it. `pitch` its angle; the pen's own z looks out over the eaves. */
export const slope = (pen: Pen, y: number, z: number, pitch: number) => pen.at(0, y, z, 0, pitch - PI / 2);
/**
 * Clay barrel tiles on a slope (slope()'s frame): `w0` wide at the eaves, `w1` at the top `len` up (a
 * hip's slope narrows to its ridge), in rolls about `pitch` across, `rise` high, in `rows` courses,
 * each butt `step` over the head of the course below. Each tile is a shade of its own; along the eaves
 * the rolls show their dark hollow ends (`ends`: not on a slope that is only seen from over its
 * ridge). The lowest `soft` courses are rounder than those far up.
 */
export function tiles(pen: Pen, o: { w0: number; w1?: number; len: number; pitch: number; rows: number; rise: number; step: number; clay: string; seed: number; ends?: boolean; soft?: number }) {
  const { w0, len, rows, rise, step } = o,
    w1 = o.w1 ?? w0,
    n = max(1, Math.round(w0 / o.pitch)),
    p = w0 / n,
    L = len / rows,
    lap = 0.12 * L,
    reach = (x: number) => (w1 < w0 ? len * max(0, min(1, (w0 / 2 - abs(x)) / ((w0 - w1) / 2))) : len),
    // A roll's section: across it (of its pitch), its height (of its rise) and the lean of its normal.
    plain = [[-0.5, 0, -1.05], [0, 1, 0], [0.5, 0, 1.05]],
    round = [[-0.5, 0, -1.15], [-0.33, 0.68, -0.72], [0, 1, 0], [0.33, 0.68, 0.72], [0.5, 0, 1.15]];
  for (let i = 0; i < n; i++)
    for (let r = 0; r < rows; r++) {
      const x = -w0 / 2 + (i + 0.5) * p,
        [v0, v1] = [r * L, min(len, (r + 1) * L + lap)],
        // (The lowest even on a far slope: its ends are the roof's outline over the ridge.)
        section = r < (o.soft ?? 1) ? round : plain,
        k = 0.9 + 0.2 * hash(o.seed * 7.9 + i * 3.7 + r * 11.3),
        clay = tone(o.clay, k * (hash(o.seed + i * 5.1 + r * 2.3) < 0.12 ? 1.12 : 1)),
        rowsOf = section.map(([dx, h, a]) => {
          const xx = x + dx * p,
            top = reach(xx),
            [lo, hi] = [min(v0, top), min(v1, top)],
            // Laid by hand, each course's heads lie a step lower than its butts; the last ones flatten under the ridge.
            z = (v: number) => h * rise * (r === rows - 1 && w1 >= w0 ? 1 - 0.6 * ((v - v0) / (v1 - v0)) : 1) + step * (1 - (v - v0) / (v1 - v0)),
            normal: V3 = [sin(a), -0.08, cos(a)];
          return { lo: [xx, lo, z(lo)] as V3, hi: [xx, hi, z(hi)] as V3, normal, deep: 0.8 + 0.2 * h };
        });
      if (rowsOf.every((q) => q.hi[1] - q.lo[1] < 1e-4)) continue;
      for (let j = 0; j + 1 < section.length; j++) {
        const [a, b] = [rowsOf[j], rowsOf[j + 1]],
          head = r === rows - 1 ? 0.9 : 0.7,
          c = [shade(clay, 1.03 * a.deep), shade(clay, 1.03 * b.deep), shade(clay, head * b.deep), shade(clay, head * a.deep)];
        // Up a hip the head slants, and a corner may be gone: two triangles, either of them empty.
        pen.face([a.lo, b.lo, b.hi], [a.normal, b.normal, b.normal], [c[0], c[1], c[2]]);
        pen.face([a.lo, b.hi, a.hi], [a.normal, b.normal, a.normal], [c[0], c[2], c[3]]);
      }
      if (r || o.ends === false) continue;
      // The hollow under the roll, dark, set in its clay rim.
      const dark = tone(o.clay, 0.36);
      for (let j = 1; j + 2 < section.length; j++) pen.face([rowsOf[0].lo, rowsOf[j].lo, rowsOf[j + 1].lo], [0, -1, 0], dark);
      pen.face([rowsOf[0].lo, rowsOf[section.length - 2].lo, rowsOf[section.length - 1].lo], [0, -1, 0], dark);
    }
}
/** Ridge tiles from a to b, each lapping the last: the upper round of a stepped roll, `n` tiles, `r` thick. */
export function ridge(pen: Pen, a: V3, b: V3, r: number, n: number, clay: string, seed: number, o: { up?: V3; sides?: number; caps?: boolean } = {}) {
  const line: V3[] = [],
    radii: number[] = [],
    at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let i = 0; i < n; i++) {
    line.push(at(i / n), at((i + 1) / n - 1e-4));
    radii.push(r * 1.12, r * 0.92);
  }
  tube(pen, line, radii, o.sides ?? 4, (i, w) => tone(clay, (0.92 + 0.18 * hash(seed * 3.1 + (i >> 1) * 7.3)) * (i % 2 ? 0.86 : 1.06) * (0.84 + 0.16 * cos(w))), { arc: [-1.75, 1.75], up: o.up, caps: o.caps });
}
/** Ichu straw: at the roots (in the shade of the course over it), its body, its lit shoulder and its ends. */
export type Straw = { root: RGB; body: RGB; lit: RGB; tip: RGB };
/**
 * An ichu thatch, its frame's origin the middle of the roof's ridge (x along it, y up, z out over the
 * front), over boards that fall at `pitch` for `front` and `back` (slope lengths): straw combed down
 * both slopes in overlapping courses (`rows` on the front, one on the back), each plump, its strands
 * uneven in width, length and shade, its ragged ends hanging over the shade at the roots of the course
 * below; a plump cap of straw saddles the ridge, tied down by `ties` cords. `strands` across the front.
 */
export function thatch(pen: Pen, o: { w: number; pitch: number; front: number; back: number; rows: number; strands: number; thick: number; ties: number; seed: number; straw: Straw; cord: RGB }) {
  const { w, pitch, thick, straw: S } = o,
    s = pen.to,
    [c, d] = [cos(pitch), sin(pitch)],
    /** A place `down` a side's slope from the ridge and `out` of it, and the way a normal leaning `lean` down the slope and `turn` along it looks. */
    at = (x: number, side: number, down: number, out: number): V3 => [x, -down * d + out * c, side * (down * c + out * d)],
    way = (turn: number, side: number, lean: number): V3 => unit([turn, c - lean * d, side * (d + lean * c)]);
  type Row = { side: number; down: number; out: number; lean: number; tone: RGB; rag: number };
  /** One layer: its strands across, each drawn down the same rows; `rag` how ragged a row is. */
  const layer = (n: number, seed: number, rows: Row[]) => {
    const h = (i: number, q: number) => hash(o.seed * 17.3 + seed * 41.7 + i * 7.9 + q * 3.1),
      list: { x: number; rag: number; k: number; turn: number; edge: number }[] = [];
    for (let i = 0; i <= n; i++)
      list.push({
        x: -w / 2 + (w * (i + (i && i < n ? 0.75 * (h(i, 1) - 0.5) : 0))) / n,
        rag: i && i < n ? (i % 2 ? 0.018 : -0.018) + 0.058 * (h(i, 2) - 0.5) : -0.01,
        k: (i % 2 ? 0.92 : 1.04) + 0.2 * (h(i, 3) - 0.5),
        turn: (i % 2 ? 0.34 : -0.34) * (0.5 + h(i, 4)),
        edge: i === 0 ? -1 : i === n ? 1 : 0,
      });
    // The straw rounds over the gables.
    list.unshift({ ...list[0], x: -w / 2 - 0.026, edge: -2, k: 0.78 });
    list.push({ ...list[list.length - 1], x: w / 2 + 0.026, edge: 2, k: 0.78 });
    const first = s.count,
      m = rows.length;
    for (const q of list)
      for (const r of rows) {
        const far = abs(q.edge) === 2,
          p = at(q.x, r.side, r.down + r.rag * q.rag, far ? r.out - 1.25 * thick : r.out * (q.edge ? 0.86 : 1)),
          k = pen.put(p, way(q.edge ? Math.sign(q.edge) * (far ? 1.7 : 0.7) : q.turn, r.side, r.lean), shade(r.tone, q.k));
        // The grain of the straw runs down the slope.
        s.uv[k * 2] = r.down * r.side + seed;
        s.uv[k * 2 + 1] = 1000 + q.x * 1.6;
      }
    for (let i = 0; i + 1 < list.length; i++)
      for (let j = 0; j + 1 < m; j++) {
        const a = first + i * m + j;
        s.index.push(a, a + m + 1, a + m, a, a + 1, a + m + 1);
      }
  };
  const course = (side: number, from: number, to: number, eave: boolean): Row[] => {
    const L = to - from,
      row = (t: number, out: number, lean: number, tint: RGB, rag: number): Row => ({ side, down: from + L * t, out: out * thick, lean, tone: tint, rag }),
      rows = [row(0, 0.3, -0.1, S.root, 0), row(0.36, 0.72, 0.05, S.body, 0), row(0.76, 1, 0.4, S.lit, 0.4), row(1, 0.5, 1.1, S.tip, 1)];
    if (eave) rows.push(row(0.95, -0.5, 1.5, shade(S.root, 0.7), 0.6));
    return side > 0 ? rows : rows.reverse();
  };
  const caps = [0.27 * o.front, 0.27 * o.back + 0.03],
    each = (o.front - 0.6 * caps[0]) / o.rows;
  for (let k = 0; k < o.rows; k++) layer(o.strands, k + 1, course(1, max(0.02, 0.6 * caps[0] + k * each - 0.05), 0.6 * caps[0] + (k + 1) * each + (k + 1 === o.rows ? 0.045 : 0.012), k + 1 === o.rows));
  layer(max(6, Math.round(o.strands * 0.7)), 7, course(-1, 0.05, o.back + 0.03, true));
  // The cap: from its back ends over the crown to its front ones.
  const cap = (side: number, down: number, out: number, lean: number, tint: RGB, rag: number): Row => ({ side, down, out: out * thick, lean, tone: tint, rag }),
    // (The crown stands straight up from the ridge.)
    over = [cap(-1, caps[1], 0.75, 0.9, S.tip, 1), cap(-1, 0.6 * caps[1], 1.5, 0.3, S.body, 0), cap(1, -1.95 * thick * d, 1.95 * c, -d / c, S.lit, 0), cap(1, 0.6 * caps[0], 1.55, 0.35, S.lit, 0.3), cap(1, caps[0], 0.8, 1.0, S.tip, 1)];
  layer(o.strands, 9, over);
  // The gables: the straw's cut ends, from the boards up under its rounded edge.
  for (const g of [-1, 1]) {
    const x = g * (w / 2 + 0.014),
      rim: [number, number, number][] = [[1, o.front + 0.02, -0.3], [1, 0.6 * o.front, -0.05], [1, 0.85 * caps[0], 0.15], [1, -1.1 * thick * d, 1.1 * c], [-1, 0.85 * caps[1], 0.15], [-1, o.back, -0.3]],
      upper = rim.map(([side, down, out]) => at(x, side, down, out * thick)),
      lower = rim.map(([side, down], i) => at(x, side, i === 3 ? 0 : down, -0.75 * thick));
    for (let i = 0; i + 1 < rim.length; i++) pen.face([upper[i], upper[i + 1], lower[i + 1], lower[i]], [g, 0, 0], [shade(S.body, 0.8), shade(S.body, 0.8), S.root, S.root]);
  }
  for (let t = 0; t < o.ties; t++) {
    const x = -w / 2 + (w * (t + 0.5)) / o.ties;
    for (let j = 0; j + 1 < over.length; j++) {
      const [a, b] = [over[j], over[j + 1]],
        [n0, n1] = [way(0, a.side, a.lean), way(0, b.side, b.lean)],
        p = (r: Row, dx: number) => at(x + dx, r.side, r.down * (r.rag === 1 ? 0.93 : 1), r.out + 0.008);
      pen.face([p(a, -0.017), p(b, -0.017), p(b, 0.017), p(a, 0.017)], [n0, n1, n1, n0], o.cord);
    }
  }
}
