import * as T from 'three';
import { readsUV, type SurfaceKind } from './city-materials';
import * as C from './cuy-plan';
import type { Field, XZ } from './cuy-plan';
import { FOREST_SHADE, lomaDrift } from './cuy-planting';
import { palette, hash, noise2, WATER, type Steps, type TownContext } from './town-shared';
import { SHORE_COLOUR, SHORE_PROFILE, addShallowsSteps, shoreHeight, type SeaRing } from './town-ground';
import { hullRing, type TropicIsland } from './town-tropic';

/*
 * The cuy island's ground, laid from the plan's own distances (cuy-plan). Edges carry the eye, so they are where
 * the triangles go: every edge that shows is a strip swept along its line (follow), its corners as close as the
 * line bends, and the surfaces between are coarse and end under those strips. The beach is one skin on the
 * island's rays that turns into the channels' mouths and the pool's outlet; the moat and the pool are true holes
 * in the ground, with the town's own sea in them. Walls are fitted stone: each stone one face swelling out of
 * joints it shares with its neighbours, only where it can be seen. Rocks are worn blocks, smooth all round,
 * without the undersides nobody sees.
 *
 * It is laid in steps (cuyGroundSteps), a part at a time, none over a few milliseconds; and it is the island's
 * own: nothing in it reads or changes what the rest of the town is building meanwhile.
 */
export const CUY_LOOK = {
  lawn: ['#a3b862', '#b1c26c'],
  meadow: ['#8fb04c', '#9dbb58'],
  puna: ['#adb36c', '#bdbd78'],
  punaTop: ['#b3b56c', '#c6c180'],
  forest: ['#738f49', '#86a055'],
  forestDeep: '#66763d',
  desert: ['#dfc79c', '#e8d4ad'],
  ripple: ['#f2e4c6', '#cbae82'],
  loma: '#87a34f',
  plaza: '#cfc6b5',
  kerb: '#a9a090',
  shell: '#e8dcc5',
  shellKerb: '#c9b592',
  sett: '#c2baa9',
  settDark: '#aaa294',
  earth: '#dcc6a0',
  square: '#d8cfbb',
  boardUnder: '#5f4c33',
  andesite: ['#a59d90', '#b5ad9e', '#968e82', '#aea698'],
  warm: ['#c9b795', '#bba987', '#d3c3a3', '#b0a083'],
  bar: ['#b9aa8d', '#ab9c81', '#c4b698', '#a09279'],
  clay: '#a95f4c',
  teal: '#4f827e',
  mustard: '#c8964a',
  cream: '#eee3cd',
  bed: '#8fcfcf',
  poolBed: '#3d9cc0',
};
const L = CUY_LOOK;
const { PI, abs, acos, ceil, cos, floor, hypot, max, min, round, sin, sqrt } = Math;
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** A smooth step from a to b. */
const step = (t: number, a: number, b: number) => ((t = clamp01((t - a) / (b - a))), t * t * (3 - 2 * t));

/* ------------------------------------------------------------------ */
/* Colours                                                              */
/* ------------------------------------------------------------------ */
type RGB = readonly [number, number, number];
type Tone = (x: number, z: number) => RGB;
const known = new Map<string, RGB>();
/** A colour as the vertices carry it (linear). */
function rgb(hex: string): RGB {
  let c = known.get(hex);
  if (!c) known.set(hex, (c = new T.Color(hex).toArray() as [number, number, number]));
  return c;
}
const mix = (a: RGB, b: RGB, f: number): RGB => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
/** Broad soft patches between two tones of one ground. */
const mottled = ([a, b]: string[]): Tone => {
  const [p, q] = [rgb(a), rgb(b)];
  return (x, z) => mix(p, q, step(noise2(x * 0.16 + 5, z * 0.16 + 3) * 0.6 + noise2(x * 0.43 + 11, z * 0.43 + 7) * 0.4, 0.3, 0.7));
};
const [lawn, meadow, forest] = [L.lawn, L.meadow, L.forest].map(mottled);
/** The green across the moat from the Sierra, all of it one: the lawn about the house and the plaza, going over by degrees into the forest's floor, which is a little deeper under the crowns. */
const green: Tone = (x, z) => {
  const woods = step(C.hub(x, z), -0.5, 1.1);
  if (!woods) return lawn(x, z);
  let shade = 0;
  for (const t of FOREST_SHADE) shade = max(shade, 1 - step(hypot(x - t.x, z - t.z) / t.r, 0.2, 1));
  return mix(lawn(x, z), mix(forest(x, z), rgb(L.forestDeep), 0.45 * shade), woods);
};
/**
 * The colours of its open grounds, place by place, as they are laid (the lamps' pools lay the same ground once more
 * with their light on it: cuy-built). The cuys' day meadow is the richest green of all inside its low wall, which
 * parts it from the lawn; where the wall is open it goes over softly into the green outside.
 */
export const CUY_GROUND = {
  desert: mottled(L.desert),
  puna: mottled(L.puna),
  punaTop: mottled(L.punaTop),
  green,
  meadow: ((x, z) => {
    const M = C.MEADOW,
      d = hypot(x - M.x, z - M.z) || 1,
      open = 1 - step(C.meadowWall(M.x + ((x - M.x) * M.r) / d, M.z + ((z - M.z) * M.r) / d), 0, 0.35);
    return mix(meadow(x, z), green(x, z), open * step(d / M.r, 0.35, 1));
  }) as Tone,
};

/* ------------------------------------------------------------------ */
/* Surfaces                                                             */
/* ------------------------------------------------------------------ */
/** What is being laid in one material: corners (place, the way they look, colour, width on the shore's profile) and the faces between them. */
class Sheet {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  /** The way a paving's flags lie from here on, if not by the compass: a point's place across and along them. */
  flags: ((x: number, z: number) => XZ) | null = null;
  /** A corner, looking along (nx, ny, nz), `k` times as light as its colour. */
  at(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, k = 1, width = 0) {
    const l = sqrt(nx * nx + ny * ny + nz * nz) || 1;
    this.pos.push(x, y, z);
    this.nor.push(nx / l, ny / l, nz / l);
    this.col.push(c[0] * k, c[1] * k, c[2] * k);
    if (this.flags) {
      const [u, v] = this.flags(x, z);
      this.uv.push(u - 1000, v); // (city-materials' PAVING reads it so)
    } else this.uv.push(width, 0);
    return this.pos.length / 3 - 1;
  }
  /** A face between three corners, which looks the way they do whichever way round they are given (none where they lie on a line). */
  face(a: number, b: number, c: number) {
    const p = this.pos,
      n = this.nor,
      [i, j, k] = [a * 3, b * 3, c * 3],
      ux = p[j] - p[i],
      uy = p[j + 1] - p[i + 1],
      uz = p[j + 2] - p[i + 2],
      vx = p[k] - p[i],
      vy = p[k + 1] - p[i + 1],
      vz = p[k + 2] - p[i + 2],
      cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-10) return;
    if (cx * (n[i] + n[j] + n[k]) + cy * (n[i + 1] + n[j + 1] + n[k + 1]) + cz * (n[i + 2] + n[j + 2] + n[k + 2]) >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.face(a, b, c);
    this.face(a, c, d);
  }
  /** A skin over rows of as many corners each. */
  skin(rows: number[][], closed = false) {
    for (let i = 0; i + (closed ? 0 : 1) < rows.length; i++) {
      const p = rows[i],
        q = rows[(i + 1) % rows.length];
      for (let k = 0; k + 1 < p.length; k++) this.quad(p[k], p[k + 1], q[k + 1], q[k]);
    }
  }
  /** A flat floor inside an outline. */
  floor(line: XZ[], y: Field, c: RGB, k = 1) {
    const at = line.map(([x, z]) => this.at(x, y(x, z), z, 0, 1, 0, c, k));
    for (const [a, b, d] of T.ShapeUtils.triangulateShape(line.map(([x, z]) => new T.Vector2(x, z)), [])) this.face(at[a], at[b], at[d]);
  }
  /** What was laid, for a surface that reads the coordinates (`uv`: the sand its width on the shore's profile) or not: the other grounds are drawn by place. */
  geometry(uv: boolean) {
    const g = new T.BufferGeometry(),
      put = (name: string, list: number[], size: number) => g.setAttribute(name, new T.BufferAttribute(new Float32Array(list), size));
    put('position', this.pos, 3);
    put('normal', this.nor, 3);
    put('color', this.col, 3);
    if (uv) {
      put('uv', this.uv, 2);
      g.userData.longitudinalUV = true;
    }
    g.setIndex(this.idx);
    g.userData.loose = true; // (batch() makes one vertex of the corners that are alike)
    return g;
  }
}

/** A surface's height as a field, and which way it looks at a point (the slope's own, `soft` of it). */
function slope(height: Field, x: number, z: number, h: number, soft = 1): [number, number, number] {
  const e = 0.04;
  return [((h - height(x + e, z)) / e) * soft, 1, ((h - height(x, z + e)) / e) * soft];
}

/* ------------------------------------------------------------------ */
/* Lines                                                                */
/* ------------------------------------------------------------------ */
/** A point of a line, and the way to one side of it (unit): out of the field whose edge it follows, or the way a wall on it looks; `y`, a height its line carries (a coping's). */
type Stop = { x: number; z: number; nx: number; nz: number; y?: number };
/** The point of a field's edge nearest (or nearly) to (x, z), and the way out of the field there. */
function edgeAt(field: Field, x: number, z: number): Stop {
  const e = 1e-3;
  let [nx, nz] = [0, 1];
  for (let k = 0; k < 5; k++) {
    const f = field(x, z),
      gx = (field(x + e, z) - f) / e,
      gz = (field(x, z + e) - f) / e,
      g2 = gx * gx + gz * gz || 1,
      l = sqrt(g2);
    [nx, nz] = [gx / l, gz / l];
    x -= (f * gx) / g2;
    z -= (f * gz) / g2;
    if (abs(f) < 1e-3) break;
  }
  return { x, z, nx, nz };
}
/**
 * A field's edge, followed from near a point: its corners as far apart as its bends allow (no two of them
 * turn by more than `bend`, nor stand further apart than `stride`), until `stop` or until it comes round
 * (`way` picks which of the two ways it goes).
 */
function follow(field: Field, from: XZ, o: { way?: 1 | -1; stride?: number; bend?: number; stop?: (x: number, z: number) => boolean } = {}): Stop[] {
  const { way = 1, stride = 0.7, bend = 0.2 } = o,
    out = [edgeAt(field, ...from)];
  let h = stride / 2;
  for (let k = 0; k < 600; k++) {
    const a = out[out.length - 1];
    let b: Stop, turn: number;
    for (;;) {
      b = edgeAt(field, a.x - way * a.nz * h, a.z + way * a.nx * h);
      turn = acos(max(-1, min(1, a.nx * b.nx + a.nz * b.nz)));
      if (turn <= bend || h <= 0.025) break;
      h = max(0.025, h * max(0.4, (0.85 * bend) / turn));
    }
    if (k > 4 && hypot(b.x - out[0].x, b.z - out[0].z) < h * 0.9) break;
    out.push(b);
    if (o.stop?.(b.x, b.z)) break;
    if (turn < 0.6 * bend) h = min(stride, h * 1.5);
  }
  return out;
}
/** A field's edge both ways from a point, each as far as `stop` lets it. */
const followBoth = (field: Field, from: XZ, o: Parameters<typeof follow>[2]) => [...follow(field, from, { ...o, way: -1 }).reverse(), ...follow(field, from, { ...o, way: 1 }).slice(1)];
/** The smooth curve through a line's stops (each knows the way it looks), `n` parts from one to the next. */
const curved = (line: Stop[], n: number): Stop[] =>
  line.flatMap((a, i) => {
    const b = line[i + 1];
    if (!b) return [a];
    const l = hypot(b.x - a.x, b.z - a.z);
    return Array.from({ length: n }, (_, k): Stop => {
      const f = k / n,
        g = 1 - f,
        [p, q, u, v] = [g * g * (1 + 2 * f), f * f * (3 - 2 * f), f * g * g * l, -f * f * g * l],
        [nx, nz] = [a.nx * g + b.nx * f, a.nz * g + b.nz * f],
        m = hypot(nx, nz) || 1;
      return { x: p * a.x + q * b.x - u * a.nz - v * b.nz, z: p * a.z + q * b.z + u * a.nx + v * b.nx, nx: nx / m, nz: nz / m };
    });
  });
/** The stops of a fine line that hold its shape: each as far on from the last as the straight line between them stays within `off` of it, but no further than `stride`. */
function telling(line: Stop[], off: number, stride: number): number[] {
  const out = [0],
    holds = (a: number, b: number) => {
      const [p, q] = [line[a], line[b]],
        [dx, dz] = [q.x - p.x, q.z - p.z],
        l = hypot(dx, dz);
      for (let i = a + 1; i < b; i++) if (abs((line[i].x - p.x) * dz - (line[i].z - p.z) * dx) > off * l) return false;
      return l <= stride;
    };
  for (let i = 2; i < line.length; i++) if (!holds(out[out.length - 1], i)) out.push(i - 1);
  return [...out, line.length - 1];
}
/** An arc round the plaza's middle, looking back at it. */
const arc = (r: number, a: number, b: number, bend = 0.07): Stop[] =>
  Array.from({ length: ceil(abs(b - a) / bend) + 1 }, (_, k, all = ceil(abs(b - a) / bend)) => {
    const [x, z] = C.polar(a + ((b - a) * k) / all, r);
    return { x, z, nx: (C.PLAZA.x - x) / r, nz: (C.PLAZA.z - z) / r };
  });
const flip = (line: Stop[]): Stop[] => line.map((p) => ({ x: p.x, z: p.z, nx: -p.nx, nz: -p.nz }));
/** A line by the length along it. */
function measured(stops: Stop[]) {
  const along = [0];
  for (let i = 1; i < stops.length; i++) along.push(along[i - 1] + hypot(stops[i].x - stops[i - 1].x, stops[i].z - stops[i - 1].z));
  let k = 0;
  return {
    length: along[along.length - 1],
    at(u: number): Stop {
      while (k > 0 && along[k] > u) k--;
      while (k + 2 < along.length && along[k + 1] < u) k++;
      const a = stops[k],
        b = stops[k + 1],
        f = clamp01((u - along[k]) / (along[k + 1] - along[k] || 1)),
        nx = a.nx + (b.nx - a.nx) * f,
        nz = a.nz + (b.nz - a.nz) * f,
        l = hypot(nx, nz) || 1;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: nx / l, nz: nz / l, y: a.y === undefined || b.y === undefined ? undefined : a.y + (b.y - a.y) * f };
    },
  };
}
/** The line again, its stops evenly `stride` apart. */
function even(line: Stop[], stride: number): Stop[] {
  const way = measured(line),
    n = max(1, round(way.length / stride));
  return Array.from({ length: n + 1 }, (_, k) => way.at((k / n) * way.length));
}
/** A walk's line as stops about `stride` apart, each looking to the walk's right. */
function stopsOf(line: XZ[], stride: number): Stop[] {
  const plain = line.map(([x, z], i): Stop => {
    const [a, b] = [line[max(0, i - 1)], line[min(line.length - 1, i + 1)]],
      l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x, z, nx: -(b[1] - a[1]) / l, nz: (b[0] - a[0]) / l };
  });
  return even(plain, stride);
}

/* ------------------------------------------------------------------ */
/* Floors                                                               */
/* ------------------------------------------------------------------ */
type Corner = { x: number; z: number; d: number[]; id: number[] };
/**
 * A ground over a box, in cells of `cell`, kept where every field of `keep` is negative and cut clean along
 * their edges; `zones` tone it, each inside its own field, the last the rest. Cells wholly inside `under` are
 * left out (something lies on them), and so are pieces whose middle `drop` refuses.
 */
function* ground(s: Sheet, o: { box: [number, number, number, number]; cell: number; keep: Field[]; under?: Field; drop?: (x: number, z: number) => boolean; zones: { inside?: Field; tone: Tone }[]; height: Field }): Steps {
  const { cell, height, zones } = o,
    [x0, z0, x1, z1] = o.box,
    [I, J, K] = [ceil((x1 - x0) / cell), ceil((z1 - z0) / cell), o.keep.length],
    tests = [...o.keep, ...zones.flatMap((q) => (q.inside ? [q.inside] : [])), ...(o.under ? [o.under] : [])],
    hidden = o.under ? tests.length - 1 : -1;
  const node = (i: number, j: number): Corner => {
    const x = x0 + i * cell,
      z = z0 + j * cell,
      d: number[] = [];
    let far = 0;
    for (let k = 0; k < tests.length; k++) {
      const v = far || tests[k](x, z);
      d.push(v);
      if (!far && k < K && v > 3 * cell) far = v;
    }
    return { x, z, d, id: [] };
  };
  const corner = (c: Corner, zone: number) => {
    if (c.id[zone] === undefined) {
      const h = height(c.x, c.z);
      c.id[zone] = s.at(c.x, h, c.z, ...slope(height, c.x, c.z, h), zones[zone].tone(c.x, c.z));
    }
    return c.id[zone];
  };
  const lay = (poly: Corner[], zone: number, odd = false) => {
    const at = poly.map((c) => corner(c, zone)),
      n = at.length;
    for (let k = 1; k + 1 < n; k++) s.face(at[odd ? 1 : 0], at[(k + (odd ? 1 : 0)) % n], at[(k + (odd ? 2 : 1)) % n]);
  };
  /** The parts of a piece inside and outside field k. */
  const cut = (poly: Corner[], k: number): [Corner[], Corner[]] => {
    if (poly.every((c) => c.d[k] <= 0)) return [poly, []];
    if (poly.every((c) => c.d[k] > 0)) return [[], poly];
    const parts: [Corner[], Corner[]] = [[], []];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length],
        side = a.d[k] <= 0 ? 0 : 1;
      parts[side].push(a);
      if (b.d[k] <= 0 === (side === 0)) return;
      const f = a.d[k] / (a.d[k] - b.d[k]),
        c = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, d: a.d.map((v, q) => (q === k ? 0 : v + (b.d[q] - v) * f)) };
      parts[0].push({ ...c, id: [] });
      parts[1].push({ ...c, id: [] });
    });
    return parts;
  };
  let last = Array.from({ length: J + 1 }, (_, j) => node(0, j));
  for (let i = 0; i < I; i++) {
    const next = Array.from({ length: J + 1 }, (_, j) => node(i + 1, j));
    for (let j = 0; j < J; j++) {
      const cellAt = [last[j], last[j + 1], next[j + 1], next[j]];
      if (hidden >= 0 && cellAt.every((c) => c.d[hidden] < 0)) continue;
      let poly = cellAt;
      for (let k = 0; k < K && poly.length; k++) poly = cut(poly, k)[0];
      if (poly.length < 3) continue;
      if (o.drop?.(poly.reduce((t, c) => t + c.x, 0) / poly.length, poly.reduce((t, c) => t + c.z, 0) / poly.length)) continue;
      for (let q = 0, k = K; q < zones.length && poly.length; q++) {
        const [inside, rest] = zones[q].inside ? cut(poly, k++) : [poly, []];
        if (inside.length > 2) lay(inside, q, inside.length === 4 && (i + j) % 2 === 1);
        poly = rest.length > 2 ? rest : [];
      }
    }
    last = next;
    if (i % 5 === 4) yield;
  }
}

/* ------------------------------------------------------------------ */
/* Fitted stone                                                         */
/* ------------------------------------------------------------------ */
type Wall = {
  /** The top of its coping at a stop of its line, and the ground (or the bed) before it. */
  top: (p: Stop) => number;
  foot: (p: Stop) => number;
  /** The ground behind it, where that may be lower than its coping: its back goes down to it. */
  rear?: (p: Stop) => number;
  /** How tall its coping is and about how tall a course under it, how long about a stone. */
  cope: number;
  course: number;
  pitch: number;
  /** How far its coping reaches back from its line. */
  back: number;
  seed: number;
  tones?: string[];
  /** Where it stands at all. */
  keep?: (x: number, z: number) => boolean;
  /** A free wall, `back` thick, seen from behind as well and closed at its ends. */
  free?: boolean;
  /** How far down its hidden heart goes (a wall that turns tight corners or stands in water). */
  heart?: number;
};
/**
 * A wall of fitted stone along a line, which it looks out from (its stops' own way): copings on top, each as
 * long as it likes, courses of swelling stones under them, laid from the top down and none where the ground
 * before the wall hides it. Neighbours share their joints, so nothing shows through.
 */
function fitted(s: Sheet, stops: Stop[], o: Wall) {
  const way = measured(stops),
    tones = (o.tones ?? L.andesite).map(rgb),
    roll = (k: number) => hash(o.seed * 91.7 + k * 3.17),
    joints = (shift: number, salt: number, pitch: number) => {
      const list = [0];
      let u = pitch * (0.4 + 0.6 * shift);
      for (let k = 0; u < way.length - 0.45 * pitch; k++) {
        list.push(u);
        u += pitch * (0.74 + 0.52 * roll(salt + k));
      }
      return [...list, way.length];
    },
    /** Darker near the ground and where the water wets it. */
    light = (y: number, foot: number) => (1 - 0.26 * (1 - step(y - foot, 0, 0.26))) * (1 - 0.3 * (1 - step(y, WATER, WATER + 0.12))),
    place = (u: number) => {
      const p = way.at(u);
      return { ...p, top: o.top(p), foot: o.foot(p), rear: o.rear ? o.rear(p) : Infinity };
    };
  type Joint = ReturnType<typeof place>;
  const between = (a: Joint, b: Joint, f: number): Joint => {
      const nx = a.nx + (b.nx - a.nx) * f,
        nz = a.nz + (b.nz - a.nz) * f,
        l = hypot(nx, nz) || 1;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: nx / l, nz: nz / l, top: a.top + (b.top - a.top) * f, foot: a.foot + (b.foot - a.foot) * f, rear: f < 0.5 ? a.rear : b.rear };
    },
    stands = (a: Joint, b: Joint) => max(a.top - a.foot, b.top - b.foot) > 0.05 && (!o.keep || o.keep((a.x + b.x) / 2, (a.z + b.z) / 2));

  /* ---- copings ---- */
  const swell = 0.05,
    chamfer = 0.034,
    tops = joints(0.6, 1, o.pitch).map(place),
    there = tops.map((a, i) => i + 1 < tops.length && stands(a, tops[i + 1]));
  for (let i = 0; i + 1 < tops.length; i++) {
    if (!there[i]) continue;
    const [a, b] = [tops[i], tops[i + 1]],
      long = hypot(b.x - a.x, b.z - a.z) || 1,
      [tx, tz] = [(b.x - a.x) / long, (b.z - a.z) / long],
      tone = tones[floor(roll(200 + i) * tones.length) % tones.length],
      k = 0.95 + 0.1 * roll(300 + i),
      lift = 0.014 * (roll(400 + i) - 0.5),
      inset = min(0.03, long * 0.2) / long;
    const section = (f: number, end: -1 | 0 | 1) => {
      const p = between(a, b, f),
        q = end ? 1 : 0,
        yt = p.top + lift * (1 - q),
        yb = p.top - o.cope,
        dark = q ? 0.66 : 1,
        at = (out: number, y: number, no: number, nu: number, shade: number) => s.at(p.x + p.nx * out, y, p.z + p.nz * out, p.nx * no + tx * end * 0.8, nu, p.nz * no + tz * end * 0.8, tone, k * dark * shade * light(y, p.foot)),
        rim = [
          at(0, yb, 0.95, -0.3, 0.52),
          at(swell - 0.03 * q, yt - chamfer - 0.02 * q, 0.92, 0.39, 0.96),
          at(swell - chamfer - 0.012 * q, yt - 0.026 * q, 0.34, 0.94, 1.07),
        ];
      return o.free
        ? [...rim, at(-o.back - swell + chamfer + 0.012 * q, yt - 0.026 * q, -0.34, 0.94, 1.07), at(-o.back - swell + 0.03 * q, yt - chamfer - 0.02 * q, -0.92, 0.39, 0.96), at(-o.back, yb, -0.95, -0.3, 0.52)]
        : [...rim, at(-o.back + 0.03 + 0.012 * q, yt - 0.026 * q, -0.55, 0.83, 1.03), at(-o.back, min(yt - 0.08, p.rear - 0.04), -1, 0, 0.82)];
    };
    const rows = [section(0, -1), section(inset, 0), section(1 - inset, 0), section(1, 1)];
    s.skin(rows);
    // (An end that nothing follows is closed.)
    for (const [row, open] of [[rows[0], !there[i - 1]], [rows[3], !there[i + 1]]] as const) if (open) for (let j = 1; j + 1 < row.length; j++) s.face(row[0], row[j], row[j + 1]);
  }

  /* ---- the courses under them ---- */
  const tallest = max(...tops.map((p) => p.top - p.foot)) - o.cope;
  let down = o.cope;
  for (let c = 0; down < tallest + o.cope - 0.03 && c < 8; c++) {
    const tall = o.course * (0.88 + 0.24 * roll(500 + c)),
      list = joints(c % 2 ? 0.05 : 0.95, 20 + c * 60, o.pitch * (1.02 + 0.12 * roll(520 + c))),
      // Each joint leans a little, as fitted ones do: its upper end and its lower.
      ends = list.map((u, i) => {
        const lean = i && i + 1 < list.length ? (roll(540 + c * 60 + i) - 0.5) * 0.16 * o.pitch : 0;
        return [place(u + lean), place(u - lean)] as const;
      });
    for (let i = 0; i + 1 < ends.length; i++) {
      const [[tl, bl], [tr, br]] = [ends[i], ends[i + 1]];
      if (max(tl.top - tl.foot, tr.top - tr.foot) - down < 0.03 || !stands(tl, tr)) continue;
      const tone = tones[floor(roll(700 + c * 60 + i) * tones.length) % tones.length],
        k = 0.92 + 0.12 * roll(800 + c * 60 + i),
        bulge = swell * (0.72 + 0.5 * roll(900 + c * 60 + i));
      for (const side of o.free ? [1, -1] : [1]) {
        const base = side > 0 ? 0 : -o.back,
          long = hypot(tr.x - tl.x, tr.z - tl.z) || 1,
          m = min(0.036, 0.2 * long),
          [tx, tz] = [(tr.x - tl.x) / long, (tr.z - tl.z) / long],
          corner = (p: Joint, e: -1 | 1, v: -1 | 1, whole: boolean) => {
            // (The lowest course goes on into the ground, its dark lower edge with it; every upper edge goes up behind the stone over it: their joints lie on different chords of the wall's bend, and the ground behind showed between them as a light hair.)
            const under = p.top - down - tall,
              y = (v > 0 ? p.top - down + (whole ? 0 : 0.018) : under - p.foot < 0.07 ? min(under, p.foot - 0.05) : under) - (whole ? v * 0.032 : 0),
              out = base + (whole ? side * bulge : 0),
              lean = whole ? 0.26 : 1.3;
            return s.at(p.x + p.nx * out - tx * e * (whole ? m : 0), y, p.z + p.nz * out - tz * e * (whole ? m : 0), p.nx * side + tx * e * lean, v * lean * 0.8, p.nz * side + tz * e * lean, tone, k * (whole ? 0.97 + 0.05 * v : 0.56) * light(y, p.foot));
          },
          face = [corner(tl, -1, 1, true), corner(tr, 1, 1, true), corner(br, 1, -1, true), corner(bl, -1, -1, true)],
          rim = [corner(tl, -1, 1, false), corner(tr, 1, 1, false), corner(br, 1, -1, false), corner(bl, -1, -1, false)];
        s.quad(face[0], face[1], face[2], face[3]);
        for (let e = 0; e < 4; e++) s.quad(rim[e], rim[(e + 1) % 4], face[(e + 1) % 4], face[e]);
      }
    }
    down += tall;
  }

  /* ---- its heart: a plain dark face behind the joints, down into the water ---- */
  if (o.heart === undefined) return;
  const dark = rgb(L.andesite[2]);
  let before: number[] | null = null;
  for (let i = 0; i < stops.length; i++) {
    const p = stops[i];
    if (i % 2 && i + 1 < stops.length) continue;
    if (o.keep && !o.keep(p.x, p.z)) {
      before = null;
      continue;
    }
    const y = o.top(p) - o.cope * 0.4,
      row = [s.at(p.x - p.nx * 0.03, y, p.z - p.nz * 0.03, p.nx, 0.2, p.nz, dark, 0.5), s.at(p.x + p.nx * 0.005, o.heart, p.z + p.nz * 0.005, p.nx, 0.2, p.nz, dark, 0.42)];
    if (before) s.quad(before[0], before[1], row[1], row[0]);
    before = row;
  }
}

/* ------------------------------------------------------------------ */
/* Rocks                                                                */
/* ------------------------------------------------------------------ */
/** A block of an outcrop, let into the ground at (x, z) (or at a height `y`): its half sizes, its turn, how steeply its broad top falls along x and along z (the bed it broke from), its own shape by `seed`. */
type Rock = { x: number; z: number; r: [number, number, number]; turn: number; dip: XZ; seed: number; tones?: string[]; y?: number };
/** How many samples round a rock, and how far apart on the way down it (radians from its top), its corners are laid out by. */
const ROUND = 48,
  DOWN = 0.085;
/** Where `n` corners go on a line of samples (a ring of them, or one with its ends), as places between them: closest together where it turns most, so that no straight piece between two of them stands far off it. */
function corners(line: number[][], n: number, ring: boolean) {
  const m = line.length,
    last = ring ? m : m - 1,
    bends = line.map((b, i) => {
      const a = line[ring ? (i + m - 1) % m : max(0, i - 1)],
        c = line[ring ? (i + 1) % m : min(last, i + 1)],
        [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - b[0], c[1] - b[1], c[2] - b[2]],
        [lu, lv] = [hypot(ux, uy, uz), hypot(vx, vy, vz)];
      return lu && lv ? sqrt(acos(max(-1, min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)))) * (lu + lv)) : 0;
    }),
    mean = bends.reduce((a, b) => a + b) / m,
    along = [0];
  for (let i = 0; i < last; i++) along.push(along[i] + 0.2 + (0.8 * (bends[i] + bends[(i + 1) % m])) / 2 / mean);
  return Array.from({ length: n }, (_, i) => {
    const u = ((ring ? i : i + 1) / n) * along[last];
    let k = 0;
    while (k + 1 < last && along[k + 1] < u) k++;
    return k + (u - along[k]) / (along[k + 1] - along[k]);
  });
}
/**
 * A rock's shape: a few broad planes, the faces it broke along (its top, which lies with the bed, four sides, two
 * corners and an edge knocked off), as the p-norm of their distances, so that every edge between them is worn round
 * and nothing on it is a facet.
 */
function worn(o: Rock) {
  const roll = (n: number) => hash(o.seed * 7.7 + n * 3.3),
    [rx, ry, rz] = o.r,
    [ct, st] = [cos(o.turn), sin(o.turn)],
    floorY = o.y ?? groundAt(o.x, o.z),
    middle = floorY + ry * 0.4,
    // (In a block of half size 1. A side leans by so much on the ground, not in that frame: a low ledge breaks off as steeply as a tall block.)
    planes = [[((o.dip[0] * ct - o.dip[1] * st) * rx) / ry / 0.9, 1 / 0.9, ((o.dip[0] * st + o.dip[1] * ct) * rz) / ry / 0.9]],
    side = (a: number, lean: number, d: number) => planes.push([cos(a) / d, (lean * ry * hypot(cos(a) / rx, sin(a) / rz)) / d, sin(a) / d]);
  for (let i = 0; i < 4; i++) side((i * PI) / 2 + 0.55 * (roll(10 + i) - 0.5), 0.08 + 0.3 * roll(30 + i), 0.88 + 0.12 * roll(70 + i));
  for (let i = 0; i < 2; i++) side((floor(2 * roll(50 + i)) + 2 * i + 0.5) * (PI / 2) + 0.5 * (roll(54 + i) - 0.5), 0.2 + 0.4 * roll(58 + i), 1.02 + 0.12 * roll(62 + i));
  side(6.28 * roll(66), 1.1 + 0.7 * roll(67), 1.12 + 0.3 * roll(68));
  /** How far out the point (x, y, z) of a block of half size 1 lies from its heart: 1 on its skin. */
  const out = (x: number, y: number, z: number) => {
    let sum = 0;
    for (const [a, b, c] of planes) {
      const t = max(0, x * a + y * b + z * c),
        t3 = t * t * t;
      sum += t3 * t3 * t3 * t;
    }
    return sum ** 0.1;
  };
  /** Its skin on the way (theta from the top, a round it) out of its heart, in its own frame, and that way there. */
  const skin = (theta: number, a: number) => {
    const d = [sin(theta) * cos(a), cos(theta), sin(theta) * sin(a)],
      r = 1 / out(d[0], d[1], d[2]);
    return { d, p: [d[0] * r * rx, d[1] * r * ry, d[2] * r * rz] };
  };
  return {
    roll,
    floorY,
    /** Its skin there, on the island, and the way it looks: on a softer norm than it is cut by, so that few corners do not crease it. */
    at(theta: number, a: number) {
      const { d, p } = skin(theta, a);
      let [gx, gy, gz] = [0, 0, 0];
      for (const [x, y, z] of planes) {
        const t = max(0, d[0] * x + d[1] * y + d[2] * z) ** 5;
        gx += t * x;
        gy += t * y;
        gz += t * z;
      }
      const [nx, ny, nz] = [gx / rx, gy / ry, gz / rz];
      return { x: o.x + p[0] * ct + p[2] * st, y: middle + p[1], z: o.z - p[0] * st + p[2] * ct, n: [nx * ct + nz * st, ny, -nx * st + nz * ct] as const, up: ny / (hypot(nx, ny, nz) || 1) };
    },
    /** `n` ways round it for its corners, by its outline a little over its foot. */
    round: (n: number) => corners(Array.from({ length: ROUND }, (_, i) => skin(1.25, (i / ROUND) * 2 * PI).p), n, true).map((k) => (k / ROUND) * 2 * PI),
    /** `rows` ways down its side `a`, from its top to where it goes into the ground. */
    down(a: number, rows: number) {
      const line: number[][] = [];
      do line.push(skin(line.length * DOWN, a).p);
      while (line.length * DOWN < 2.05 && (line.length < 3 || line[line.length - 1][1] > floorY - 0.04 - middle));
      return corners(line, rows, false).map((k) => k * DOWN);
    },
    /** How far out from its heart a place on the island lies: 1 on its skin. */
    within(x: number, y: number, z: number) {
      const [dx, dz] = [x - o.x, z - o.z];
      return out((dx * ct - dz * st) / rx, (y - middle) / ry, (dx * st + dz * ct) / rz);
    },
  };
}
type Worn = ReturnType<typeof worn>;
/** One rock, only what stands above the ground, its lowest row let into it, and nothing of it that lies in another (`by`). As many corners round as its size asks, one under another down its edges, and their rows close together over the rim of its top. */
function boulder(s: Sheet, o: Rock, shape: Worn, by: Worn[]) {
  const { roll, floorY } = shape,
    [rx, ry, rz] = o.r,
    n = round(8 + 14 * max(rx, rz)),
    rows = max(rx, rz) > 0.4 ? 5 : 4,
    tones = (o.tones ?? L.andesite).map(rgb),
    tone = tones[floor(roll(2) * tones.length) % tones.length],
    k = 0.93 + 0.12 * roll(3);
  const corner = (theta: number, a: number, last: boolean) => {
      const { x, z, n: way, up, ...p } = shape.at(theta, a),
        y = last ? min(p.y, groundAt(x, z) - 0.03) : p.y,
        wet = 1 - 0.18 * (1 - step(y, WATER, WATER + 0.14));
      return s.at(x, y, z, ...way, tone, k * (0.9 + 0.14 * step(up, -0.1, 0.8)) * (0.82 + 0.18 * step(y - floorY, -0.02, 0.3 * ry + 0.06)) * wet);
    },
    hidden = (r: Worn) => (i: number) => r.within(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]) < 0.92,
    face = (...at: [number, number, number]) => {
      if (!by.some((r) => at.every(hidden(r)))) s.face(...at);
    };
  const top = corner(0, 0, false),
    sides = shape.round(n).map((a) => shape.down(a, rows).map((theta, j) => corner(theta, a, j === rows - 1)));
  sides.forEach((p, i) => {
    const q = sides[(i + 1) % n];
    face(top, p[0], q[0]);
    for (let j = 0; j + 1 < rows; j++) {
      face(p[j], q[j], q[j + 1]);
      face(p[j], q[j + 1], p[j + 1]);
    }
  });
}

/* ------------------------------------------------------------------ */
/* The island                                                           */
/* ------------------------------------------------------------------ */
/** Its shallows on the sea (as town-ground's TROPIC_SHALLOWS): how strong at the waterline and how far out, on the sand and by the rocks. */
export const CUY_SHALLOWS = { strength: 1, width: 3, rocky: { strength: 0.6, width: 1.8 } };

export function createCuyLand(ctx: TownContext) {
  const { material } = ctx;
  /** What has been laid in one material, as a mesh of the island's ground. */
  function put(g: T.Object3D, sheet: Sheet, kind: SurfaceKind, name: string, shadow = false) {
    if (!sheet.idx.length) return undefined;
    const surface = material('#ffffff', kind),
      m = new T.Mesh(sheet.geometry(readsUV(kind, surface)), surface);
    m.name = name;
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (!shadow) m.userData.noShadow = true;
    // (Its shades are in its colours: batch()'s contact band is a building's, 0.7 tall, and would grey a low wall whole.)
    m.userData.ground = true;
    g.add(m);
    return m;
  }

  /* ---- the grounds ---- */
  // (They end a little inside the coast's own edge: the lip there is the beach's, one line all round.)
  const inland: Field = (x, z) => 0.04 - C.coast(x, z).inland,
    offWater = (d: number): Field => (x, z) => d - C.channels(x, z),
    /** How far a point is down the arrival's axis from the plaza's middle. */
    ahead: Field = (x, z) => (x - C.PLAZA.x) * sin(C.AXIS) + (z - C.PLAZA.z) * cos(C.AXIS),
    /** Which side of that axis: negative to its west. */
    axisSide: Field = (x, z) => (x - C.PLAZA.x) * cos(C.AXIS) - (z - C.PLAZA.z) * sin(C.AXIS),
    /** The desert: outside the hub, west of the arrival. */
    desert: Field = (x, z) => max(-C.hub(x, z), axisSide(x, z)),
    /** What the house and the stone floors cover (but the arrival's last steps, which are laid square). */
    covered: Field = (x, z) => min(C.house(x, z) + 0.15, max(C.paving(x, z) + 0.12, ahead(x, z) - 6.7)),
    /** The hub's, the Costa's and the Selva's ground: the plan's, a little lower along the stone floors (whose kerbs stand proud of it) and under the boardwalk, so that nothing of it stands up through them. */
    earth: Field = (x, z) => C.dome(x, z) - C.FLOOR.dip * (1 - step(C.paving(x, z), -0.05, 0.25)) - (x > 2 ? 0.07 * (1 - step(C.selvaWalk(x, z), -0.25, -0.05)) : 0);
  function* costaGround(sand: Sheet): Steps {
    yield* ground(sand, { box: [-13.2, -4.6, 5.0, 10.4], cell: 0.55, keep: [inland, desert, offWater(0.06), (x, z) => 0.98 - C.pool(x, z)], under: covered, drop: C.inSierra, zones: [{ tone: CUY_GROUND.desert }], height: earth });
  }
  function* greenGround(grass: Sheet): Steps {
    yield* ground(grass, {
      box: [-9.0, -7.9, 13.3, 9.9],
      cell: 0.55,
      keep: [inland, (x, z) => -desert(x, z), offWater(0.06)],
      under: covered,
      drop: C.inSierra,
      zones: [{ inside: C.disc(C.MEADOW.x, C.MEADOW.z, C.MEADOW.r), tone: CUY_GROUND.meadow }, { tone: CUY_GROUND.green }],
      height: earth,
    });
  }
  /** The pool's bed a distance d under its edge: pale on the shelf, deep on the floor. */
  const poolTone = (d: number): RGB => mix(rgb(SHORE_COLOUR.shelf), mix(rgb(L.bed), rgb(L.poolBed), 0.66), step(-d, 0.1, 0.45));
  /** The sand a distance d from the pool's edge: wet by the water, then damp, then as the sand there is. */
  const poolSand = (d: number, dry: RGB): RGB => mix(mix(rgb(palette.sandWet), rgb(SHORE_COLOUR.damp), step(d, 0.05, 0.3)), dry, step(d, 0.3, 0.75));
  /** The penguins' pool: the desert going down to the water and on under it, in strips along the water's edge, and its bed. */
  function* pool(sand: Sheet, stone: Sheet): Steps {
    const gone = (x: number, z: number) => C.coast(x, z).inland < -1.3,
      // (Off the coast it runs on under the beach, and well under it out in the outlet, where the beach's rows stand far apart.)
      under = (x: number, z: number, h: number) => {
        const k = C.coast(x, z);
        return k.inland < 0 ? min(h, shoreHeight(max(0, C.shoreWidth(x, z))) - 0.04 - 0.25 * step(k.shore, 2.5, 3.1)) : h;
      },
      line = followBoth(C.pool, C.poolPoint(-0.45, -1.25), { stride: 0.7, bend: 0.18, stop: gone }),
      desertTone = CUY_GROUND.desert,
      depths = [1.1, 0.8, 0.52, 0.27, 0.07, -0.1, -0.45];
    yield;
    const rows = line.map((p) => {
      // (On its seaward side it ends where the beach takes over.)
      let room = 1.1;
      while (room > 0.1 && C.coast(p.x + p.nx * room, p.z + p.nz * room).inland < -0.3) room -= 0.12;
      return depths.map((full, k) => {
        const d = full > 0 ? min(full, room * (1 - k * 0.16)) : full,
          x = p.x + p.nx * d,
          z = p.z + p.nz * d,
          // (It comes up to the desert as that is laid: lower along the forecourt's kerb, and turned to it.)
          top = earth(x, z),
          h = under(x, z, C.poolShore(d, top) - (k ? 0 : 0.005)),
          e = 0.05,
          rise = d > 0 ? (C.poolShore(d + e, top) - C.poolShore(d - e, top)) / (2 * e) : d > -0.2 ? 0.4 : 0,
          [gx, gz] = d > 0.7 && C.paving(x, z) < 0.3 ? [(earth(x + e, z) - top) / e, (earth(x, z + e) - top) / e] : [0, 0],
          tone = d > 0 ? poolSand(d, desertTone(x, z)) : poolTone(d);
        return sand.at(x, h, z, -p.nx * rise - gx, 1, -p.nz * rise - gz, tone, 1, d > 0 ? max(0, 2.89 - 1.6 * d, C.shoreWidth(x, z)) : 3);
      });
    });
    sand.skin(rows);
    yield;
    stone.floor(line.filter((_, i) => i % 2 === 0).map((p): XZ => [p.x - p.nx * 0.36, p.z - p.nz * 0.36]), (x, z) => under(x, z, -0.336), poolTone(-1));
  }

  /* ---- the Sierra ---- */
  /**
   * The Sierra's ground, level by level, as rows round the plaza from bank to bank: the cuys' two terraces, the
   * crest walk from wall to wall in broad flags, and the meadow over it, whose rows run with the shore where its
   * bank comes down. A shade lies at every wall's foot.
   */
  function* sierra(grass: Sheet, stone: Sheet, sand: Sheet): Steps {
    const S = C.SIERRA;
    /** Where the bank's edge is at r, on a side. */
    const bank = (side: 1 | -1, r: number) => {
      let [a, b] = [0.2, 0.2];
      for (;;) {
        const d = C.channels(...C.polar(b, r));
        if (d < 0.05 || abs(b) > 1.5) break;
        [a, b] = [b, b + (side * max(d, 0.16)) / r];
      }
      for (let k = 0; k < 7; k++) {
        const m = (a + b) / 2;
        if (C.channels(...C.polar(m, r)) > 0.05) a = m;
        else b = m;
      }
      return a;
    };
    /** One level: rows at radii `rs`, over n columns, each `shade` as light where the next level's wall stands over it; its front row goes down to the level before it. */
    const level = (s: Sheet, k: number, rs: [number, number][], n: number, tone: Tone) => {
      const rows = rs.map(([r, shade], row) => {
        const [a, b] = [bank(-1, r), bank(1, r)];
        return Array.from({ length: n + 1 }, (_, i) => {
          const [x, z] = C.polar(a + ((b - a) * i) / n, r),
            h = C.terrace(k, x, z),
            over = shade < 1 ? step(C.terrace(k + 1, x, z) - h, 0, 0.25) : 0;
          return s.at(x, h - (k < 2 && row === rs.length - 1 ? 0.03 : 0), z, ...slope((u, v) => C.terrace(k, u, v), x, z, h), tone(x, z), 1 - (1 - shade) * over);
        });
      });
      s.skin(k ? [riser(s, k, rs[0][0], n, tone), ...rows] : rows);
    };
    /** The foot of a level's front edge, on the level before it: grass where no wall stands. */
    const riser = (s: Sheet, k: number, r: number, n: number, tone: Tone) => {
      const [a, b] = [bank(-1, r), bank(1, r)];
      return Array.from({ length: n + 1 }, (_, i) => {
        const [x, z] = C.polar(a + ((b - a) * i) / n, r),
          below = C.terrace(k - 1, x, z),
          f = step(C.terrace(k, x, z) - below, 0, 0.12);
        return s.at(x, below - 0.03, z, (f * (C.PLAZA.x - x)) / r, 1 - 0.4 * f, (f * (C.PLAZA.z - z)) / r, tone(x, z), 1 - 0.15 * f);
      });
    };
    const { puna } = CUY_GROUND;
    level(grass, 0, [[4.84, 1], [5.4, 1], [6.02, 0.97], [6.24, 0.74], [6.42, 0.62]], 14, puna);
    level(grass, 1, [[6.34, 1], [6.95, 1], [7.44, 0.97], [7.66, 0.74], [7.84, 0.62]], 16, puna);
    yield;

    /* the crest walk: two rows of broad flags between flush kerbs, each flag a shade of its own, their joints a hand's width of the bed (the kerbs' stones lie close: in an open joint the dark foot of the wall behind them would show) */
    const F = C.FLOOR,
      joint = 0.016,
      [sett, kerb] = [rgb(L.sett), rgb(L.settDark)],
      flag = (r0: number, r1: number, n: number, shift: number, c: RGB, spread: number, up: number, gap = joint) => {
        const lo = [bank(-1, r0), bank(-1, r1)],
          hi = [bank(1, r0), bank(1, r1)],
          at = (e: number, i: number) => lo[e] + ((hi[e] - lo[e]) * max(0, min(n, i + shift))) / n;
        for (let i = shift ? -1 : 0; i < n; i++) {
          const k = 1 - spread / 2 + spread * hash(i * 7.31 + r0 * 13.7),
            q = ([[0, r0, i, 1], [1, r1, i, 1], [1, r1, i + 1, -1], [0, r0, i + 1, -1]] as const).map(([e, r, j, in_]) => {
              const [x, z] = C.polar(at(e, j) + (in_ * gap) / r, r),
                h = C.terrace(2, x, z);
              return stone.at(x, h + up, z, ...slope(C.hill, x, z, h), c, k * (r > 8.85 ? 1 - 0.24 * step(C.terrace(3, x, z) - h, 0, 0.25) : 1));
            });
          stone.quad(q[0], q[1], q[2], q[3]);
        }
      };
    // (Under them one dark bed, so their joints are joints.)
    level(stone, 2, [[7.75, 1], [9.02, 1]], 24, () => mix(kerb, sett, 0.3));
    flag(7.76, 7.95, 24, 0, kerb, 0.12, F.setts[1] + 0.004, 0);
    flag(7.95 + joint, 8.38 - joint, 22, 0, sett, 0.085, F.setts[0]);
    flag(8.38 + joint, 8.79 - joint, 22, 0.5, sett, 0.085, F.setts[1]);
    flag(8.79, 9.0, 24, 0, kerb, 0.12, F.setts[1] + 0.004, 0);
    yield;

    /* the meadow */
    const from = S.r3 + 0.02,
      edges = Array.from({ length: 16 }, (_, k) => [bank(-1, from + k * 0.25), bank(1, from + k * 0.25)]),
      side = (e: 0 | 1, r: number) => {
        const u = max(0, min(14.999, (r - from) / 0.25)),
          k = floor(u);
        return edges[k][e] + (edges[k + 1][e] - edges[k][e]) * (u - k);
      },
      /** Out from the plaza to the turf's edge. */
      turf = (phi: number) => {
        let r: number = S.r3;
        for (let k = 0; k < 8; k++) r += C.coast(...C.polar(phi, r)).inland * 0.96;
        return max(S.r3 + 0.05, r);
      },
      // (Its rows: two on the level, then down the bank, closest together over its brow; its columns closest at the two mouths.)
      shares = [0, 0.12, 0.6, -1, -0.84, -0.67, -0.47, -0.22, 0],
      n = 25,
      across = (i: number) => i / n - 0.05 * sin((2 * PI * i) / n),
      top = CUY_GROUND.punaTop,
      height: Field = (x, z) => C.terrace(3, x, z);
    yield;
    const rows = shares.map((share, k) =>
      Array.from({ length: n + 1 }, (_, i) => {
        let r = from,
          phi = side(0, r) + (side(1, r) - side(0, r)) * across(i);
        if (k)
          for (let turn = 0; turn < 3; turn++) {
            const far = turf(phi) - 0.04,
              wide = far - from,
              fall = min(1.35, wide * 0.8);
            r = k === shares.length - 1 ? far : k > 2 ? far + fall * share : from + (wide - fall) * (k === 1 ? min(0.5, 0.3 / (wide - fall || 1)) : share);
            phi = side(0, r) + (side(1, r) - side(0, r)) * across(i);
          }
        // (Where no wall holds it up, it comes out from under the walk's kerb: near the bridges it falls away from that, and one saw through under the kerb.)
        const tuck = k ? 0 : 1 - step(height(...C.polar(phi, r)) - C.hill(...C.polar(phi, r)), 0, 0.05),
          [x, z] = C.polar(phi, r - 0.09 * tuck),
          own = height(x, z),
          h = own + (min(own, C.hill(x, z)) - 0.012 - own) * tuck;
        return grass.at(x, h, z, ...slope(height, x, z, own, 0.55), mix(top(x, z), rgb('#a3a85f'), 0.3 * step(k, 3, 8)));
      }),
    );
    grass.skin([riser(grass, 3, from, n, top), ...rows]);
    yield;

    /* the cuys' streets: earth on both their terraces, and the square's pale stone */
    const street = (k: number, { r, half: h, from: a, to: b }: C.CuyStreet, n: number) => {
      const earth = rgb(L.earth),
        cap = h / r,
        ends = [0, 0.07, 0.29, 0.62, 1].map((t) => t * cap),
        list = [...ends.map((t) => a + t), ...Array.from({ length: n - 1 }, (_, i) => a + cap + ((b - a - 2 * cap) * (i + 1)) / n), ...ends.map((t) => b - t).reverse()];
      sand.skin(
        list.map((phi) => {
          const e = clamp01(min(phi - a, b - phi) / cap),
            w = h * sqrt(1 - (1 - e) ** 2) + 0.004;
          return [r - w, r + w].map((q) => {
            const [x, z] = C.polar(phi, q);
            return sand.at(x, C.terrace(k, x, z) + F.street, z, 0, 1, 0, earth);
          });
        }),
      );
    };
    const T0 = C.TOWN;
    street(0, T0.streets[0], 12);
    street(1, T0.streets[1], 10);
    // The square: one slab, its edge a soft step off the earth.
    const [sx, sz] = C.polar(T0.square.phi, T0.square.r),
      turn = C.inward(T0.square.phi),
      outline = (grow: number): XZ[] =>
        Array.from({ length: 16 }, (_, i) => {
          const q = floor(i / 4),
            a = ((i % 4) / 3 + q) * (PI / 2),
            [cx, cz] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][q],
            lx = cx * (0.75 - 0.14) + (0.14 + grow) * cos(a),
            lz = cz * (0.6 - 0.14) + (0.14 + grow) * sin(a);
          return [sx + lx * cos(turn) + lz * sin(turn), sz - lx * sin(turn) + lz * cos(turn)];
        }),
      pale = rgb(L.square),
      y = S.lower + F.square;
    stone.floor(outline(-0.03), () => y, pale);
    const rim = outline(0),
      face = outline(-0.03);
    stone.skin(
      rim.map((p, i) => {
        const [ox, oz] = [p[0] - face[i][0], p[1] - face[i][1]];
        return [stone.at(face[i][0], y, face[i][1], ox * 6, 1, oz * 6, pale, 1.04), stone.at(p[0], y - 0.03, p[1], ox * 30, 0.6, oz * 30, pale, 0.8)];
      }),
      true,
    );
  }

  /* ---- the beach ---- */
  /**
   * The beach on the island's rays, from just under the ground's edge out to the shelf's foot, one skin: at each
   * corner its height, its colour and its place on the shore's profile are the plan's own (shoreWidth), so it
   * turns into the channels' mouths and the pool's outlet and goes down into them. Its rays stand closer there and
   * wherever the shore bends, and only every other one of them goes on out under the sea.
   */
  function* beach(sand: Sheet): Steps {
    const widths = [0, 0.2, 0.32, 1.1, 2.0, 2.5, 2.87, 3.3, 4.6, 7.2],
      near = 8,
      // (Each ray's bearing, and where in the shore's faint bands of light and dark it lies: they are as wide wherever the rays stand close.)
      rays: [bearing: number, band: number][] = [];
    for (let b = 0, band = 0; b < 2 * PI; ) {
      const r = C.cuy.reach(b),
        lean = (C.cuy.reach(b + 0.01) - C.cuy.reach(b - 0.01)) / 0.02,
        open = step(min(...[0.9, 0.2].map((back) => C.water(sin(b) * (r - back), cos(b) * (r - back)))), 0.25, 1.1),
        // (How far the waterline turns over the next 0.6 of it.)
        [p, q, s] = [0, 0.3, 0.6].map((u) => C.cuy.shorePoint(b + u / hypot(r, lean), 2.87)),
        turn = abs(Math.atan2((q[0] - p[0]) * (s[1] - q[1]) - (q[1] - p[1]) * (s[0] - q[0]), (q[0] - p[0]) * (s[0] - q[0]) + (q[1] - p[1]) * (s[1] - q[1]))),
        gap = 0.24 + open * (0.43 - 0.3 * step(turn, 0.02, 0.08));
      rays.push([b, band]);
      b += gap / hypot(r, lean);
      band += (0.47 * gap) / (0.24 + 0.37 * open);
    }
    yield;
    // Its colours by width, on the open shore and by the rocks (damp all over: little of it is ever dry).
    const profile = SHORE_PROFILE.map((p) => [p.width, rgb(p.color)] as const),
      [wet, bed, lip] = [rgb(palette.sandWet), rgb(L.bed), rgb(SHORE_COLOUR.lip)],
      byWidth = (w: number): RGB => {
        let k = 1;
        while (k < profile.length - 1 && profile[k][0] < w) k++;
        return mix(profile[k - 1][1], profile[k][1], clamp01((w - profile[k - 1][0]) / (profile[k][0] - profile[k - 1][0])));
      },
      turfs: Record<C.Region, { ground: Tone; edge: RGB }> = {
        costa: { ground: CUY_GROUND.desert, edge: rgb('#e0c897') },
        hub: { ground: CUY_GROUND.green, edge: rgb('#66803f') },
        selva: { ground: CUY_GROUND.green, edge: rgb('#66803f') },
        sierra: { ground: CUY_GROUND.punaTop, edge: rgb('#97995a') },
      },
      rows: number[][] = [];
    for (const [j, [b, band]] of rays.entries()) {
      const rocky = C.cuy.rockiness(b),
        [ex, ez] = C.cuy.shorePoint(b, -0.3),
        region = C.region(ex - C.CUY.x, ez - C.CUY.z);
      // It begins 0.3 in from the turf's edge, under the ground's own; on the bar between the pool and the sea, narrower than that, at the pool's edge.
      const dry = (w: number) => {
        const [x, z] = C.cuy.shorePoint(b, w);
        return C.pool(x - C.CUY.x, z - C.CUY.z) > 0.04;
      };
      let first = (-0.3 * C.CUY.beach) / C.cuy.beach(b);
      if (dry(widths[1])) while (!dry(first)) first += 0.05;
      // (Whether it goes on over the land beside a mouth, past the end of the wall there.)
      const ashore = () => {
        const [x, z] = C.cuy.shorePoint(b, widths[3]);
        return C.channels(x - C.CUY.x, z - C.CUY.z) > 0;
      };
      rows.push(
        [first, ...widths.slice(1, j % 2 ? near : undefined)].map((w) => {
          const [wx, wz] = C.cuy.shorePoint(b, w),
            [ix, iz] = [wx - C.CUY.x, wz - C.CUY.z],
            // In the moat's mouths, as far as its walls and its bed go, it lies under the bed and in its colour: the bed
            // runs out onto it, and no edge of it shows across the water. It goes down there inside the walls: the corners
            // nearest to one stand in it, those on the land under its back and those in the water just before that (but
            // up again in the last row before the wall's end where the ray goes on over the land, or one saw down behind
            // the wall; not where it goes on in the water: there it stood up through the bed, a pale wedge).
            moat = w < 0.5 ? C.channels(ix, iz) : 1,
            wall = moat > -0.22 && moat < 0.28 ? edgeAt(C.channels, ix, iz) : null,
            low = moat < 0.06,
            sunk = low && !(wall && w > 0.3 && ashore()),
            [x, z] = wall ? [wall.x + wall.nx * (low ? 0.1 : 0.16), wall.z + wall.nz * (low ? 0.1 : 0.16)] : [ix, iz],
            width = C.shoreWidth(x, z),
            d = C.water(x, z),
            // (By the pool, on dry land.)
            atPool = d > 0 && w < 2.2 && C.pool(x, z) < C.channels(x, z),
            // (How far it is in a trough: from the water's edge at the shore, over a wider and wider band off it.)
            trough = sunk ? 1 : w > 2 ? step(-d, -0.6 * step(w, 2.9, 4), 0.3 + 0.5 * step(w, 2.9, 4)) : step(-d, 0, 0.3),
            // (The bar between the pool and the sea stands just clear of the water.)
            shelf = width < 0 ? -0.02 : max(shoreHeight(width), d > 0.03 && w < 2.6 ? -0.02 : -1),
            y = sunk ? min(shelf, -0.39) : shelf;
          let c: RGB;
          // (The turf's rim runs on to the walls' ends, where the shore already turns into the mouth.)
          if (w < 0.3 && width < 2.7) c = w < 0.1 ? turfs[region].ground(x, z) : turfs[region].edge;
          else {
            c = byWidth(max(width, 0.32));
            if (width < 0.4) c = lip;
            if (width < 2.86) c = mix(c, wet, 0.5 * rocky);
            // (The desert runs on into the beach: no lip, no line between them.)
            if (region === 'costa') c = mix(turfs.costa.ground(x, z), c, step(w, 0.1, 1.7));
          }
          // (There it is as damp and as plain as the pool's own strips: on the bar between the pool and the sea the two lie in one plane.)
          if (atPool) c = poolSand(d, c);
          if (trough > 0) c = mix(c, C.pool(x, z) < C.channels(x, z) ? poolTone(d) : bed, trough * (1 - step(w, 3.4, 5.6)));
          let n: [number, number, number] = [0, 1, 0];
          if (!sunk && abs(width - max(0, w)) > 0.05 && w < 6) {
            // (Under the sea its flanks are only hinted at: lit in full, the troughs' brows show through as lines.)
            const e = 0.06,
              tilt = 0.7 - 0.5 * step(w, 2.6, 3.3),
              h = (u: number, v: number) => shoreHeight(max(0, C.shoreWidth(u, v)));
            n = [((y - h(x + e, z)) / e) * tilt, 1, ((y - h(x, z + e)) / e) * tilt];
          }
          return sand.at(x, y, z, ...n, c, 1 - 0.03 * (1 - sin(band + w * 2.1)) * (atPool ? step(d, 0.5, 1.6) : 1), min(7.2, max(0, width)));
        }),
      );
      if (j % 24 === 23) yield;
    }
    sand.skin(rows.map((row) => row.slice(0, near)), true);
    for (let j = 0; j < rows.length; j += 2) {
      const [a, m] = [rows[j], rows[j + 1]],
        b = m ? (rows[j + 2] ?? rows[0]) : rows[0];
      if (m) {
        sand.face(a[near - 1], m[near - 1], a[near]);
        sand.quad(m[near - 1], b[near - 1], b[near], a[near]);
      } else sand.quad(a[near - 1], b[near - 1], b[near], a[near]);
      sand.skin([a, b].map((row) => row.slice(near)));
    }
  }

  /* ---- the moat's bed ---- */
  const LAND_END = -0.62;
  /** The moat's two banks as lines, from the west mouth to the east one, looking to the water. */
  function* banks(): Steps<{ north: Stop[]; south: Stop[] }> {
    const o = { stride: 0.6, bend: 0.16, stop: (x: number, z: number) => C.coast(x, z).inland < LAND_END },
      line = (r: number) => {
        const a = followBoth(C.channels, C.polar(0.2, r), o);
        return flip(a[0].x < a[a.length - 1].x ? a : a.reverse());
      },
      north = line(C.BASIN.r1);
    yield;
    const south = line(C.BASIN.r0);
    return { north, south };
  }

  /* ---- the walks ---- */
  /** A flush kerb along an edge: a rounded nose that goes down into the ground, and a flat band `wide` in from it. */
  function kerb(s: Sheet, line: Stop[], y: Field, wide: number, c: RGB, drop = 0.05) {
    s.skin(
      line.map((p, i) => {
        const h = y(p.x - p.nx * 0.05, p.z - p.nz * 0.05),
          k = 0.97 + 0.06 * hash(i * 3.7);
        return [s.at(p.x + p.nx * 0.012, h - drop, p.z + p.nz * 0.012, p.nx, 0.25, p.nz, c, 0.72 * k), s.at(p.x, h + 0.004, p.z, p.nx * 0.7, 0.8, p.nz * 0.7, c, 1.04 * k), s.at(p.x - p.nx * wide, h + 0.001, p.z - p.nz * wide, 0, 1, 0, c, k)];
      }),
    );
  }
  /**
   * A kerb's line, its sharp corners mitred: the stops whose inner end lies nearer to the line past the corner than to
   * their own go (the band would fold there and its ends stick out), and one stands at the corner, its inner end where
   * the two inner lines meet.
   */
  const mitred = (line: Stop[], wide: number): Stop[] => {
    const folds = line.map((p, i) => line.some((q, j) => abs(j - i) < 16 && hypot(q.x - p.x + p.nx * wide, q.z - p.z + p.nz * wide) < wide - 0.004)),
      out: Stop[] = [];
    for (let i = 0; i < line.length; i++) {
      if (!folds[i]) {
        out.push(line[i]);
        continue;
      }
      const from = i;
      while (folds[i + 1]) i++;
      const [a, b] = [line[from - 1], line[i + 1]],
        /** Where the two lines meet, `off` in from the edge. */
        meet = (off: number): XZ => {
          const [ax, az] = [a.x - a.nx * off, a.z - a.nz * off],
            s = ((b.x - b.nx * off - ax) * b.nx + (b.z - b.nz * off - az) * b.nz) / (a.nx * b.nz - a.nz * b.nx);
          return [ax - a.nz * s, az + a.nx * s];
        },
        [x, z] = meet(0),
        [u, v] = meet(wide),
        tip = line.slice(from, i + 1).reduce((p, q) => (hypot(q.x - x, q.z - z) < hypot(p.x - x, p.z - z) ? q : p));
      out.push({ x: tip.x, z: tip.z, nx: (tip.x - u) / wide, nz: (tip.z - v) / wide });
    }
    return out;
  };
  /** A walk's stops up to a bridge: the last of them on the land. */
  const toBridge = (line: Stop[]) => line.filter((p) => C.channels(p.x, p.z) > 0.3);
  /** A corner of a walk's last stop, on along it to the wall of the bank (whose coping lies over its end, whatever its angle). */
  const trimmed = (q: Stop, before: Stop, p: Stop, off = 0.1): Stop => {
    const l = hypot(p.x - before.x, p.z - before.z) || 1,
      [dx, dz] = [(p.x - before.x) / l, (p.z - before.z) / l];
    let { x, z } = q;
    for (let k = 0; k < 12; k++) {
      const d = C.channels(x, z) - off;
      if (abs(d) < 0.01) break;
      x += dx * d;
      z += dz * d;
    }
    return { ...q, x, z };
  };
  /** The Costa's walk as its shell lies: to the forecourt the lookout's round alone. (The fillet between the two would come out past the forecourt's kerb there.) */
  const shellEdge: Field = (x, z) => (x > C.LOOKOUTS.pool.at[0] && z > C.LOOKOUTS.pool.at[1] ? C.poolRound : C.costaWalk)(x, z);
  function* walks(stone: Sheet, paving: Sheet, sand: Sheet): Steps {
    /* the hub's stone floor: the plaza, the forecourt and the arrival, in one kerb */
    const F = C.FLOOR,
      level: Field = (x, z) => C.dome(x, z) + F.ring - 0.004,
      end = C.ARRIVAL.deck0 + 0.02,
      fine = { stride: 0.75, bend: 0.13, stop: (x: number, z: number) => ahead(x, z) > end },
      edge = follow(C.paving, C.onAxis(end, C.WALK.main), { way: -1, ...fine }),
      round = ahead(edge[1].x, edge[1].z) < end ? edge : follow(C.paving, C.onAxis(end, C.WALK.main), { way: 1, ...fine }),
      wide = 0.1,
      outline = mitred(round, wide),
      // (Its last lengths are straight, but the ground turns down to the jetty there: two stops more in each.)
      line = outline.flatMap((p, i) => {
        const q = outline[i + 1];
        return q && min(ahead(p.x, p.z), ahead(q.x, q.z)) > 5.9 ? [0, 0.6, 0.85].map((f) => (ahead(p.x, p.z) < ahead(q.x, q.z) ? f : f && 1 - (f === 0.6 ? 0.85 : 0.6))).map((f): Stop => ({ x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f, nx: p.nx + (q.nx - p.nx) * f, nz: p.nz + (q.nz - p.nz) * f })) : [p];
      });
    kerb(stone, line, level, wide, rgb(L.kerb), 0.14);
    yield;
    // Its flags lie by the gate's axis down the path and inside the ring, and by the house's walls before the house: the
    // ring lies over the seam, and the path's flags meet the forecourt's where the stone between ring and kerb is narrowest.
    const flat = 5.0,
      half = C.WALK.main - wide + 0.02,
      throat = 0.56,
      off = ([x, z]: XZ) => Math.atan2(axisSide(x, z), ahead(x, z)),
      arc = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i): XZ => C.onAxis(2 * cos(from + ((to - from) * i) / n), 2 * sin(from + ((to - from) * i) / n))),
      body = line.map((p): XZ => [p.x - p.nx * (wide - 0.02), p.z - p.nz * (wide - 0.02)]).filter(([x, z]) => ahead(x, z) < flat),
      side = body.length && off(body[0]) > 0 ? 1 : -1,
      [out, back] = [body.findIndex((p) => abs(off(p)) > throat), body.findLastIndex((p) => abs(off(p)) > throat) + 1],
      cut = (i: number, b: number): XZ => {
        const [p, q] = [body[i - 1], body[i]],
          f = (b - off(p)) / (off(q) - off(p));
        return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      },
      [first, last] = [cut(out, side * throat), cut(back, -side * throat)],
      [mouth, rest] = [arc(side * throat, -side * throat, 5), arc(-side * throat, side * (throat - 2 * PI), 22)],
      laid = (outline: XZ[]) => paving.floor(outline, () => C.PLAZA.y + F.flags, rgb(L.plaza)),
      byGate = (s: number, t: number) => (x: number, z: number): XZ => [axisSide(x, z) - s, ahead(x, z) - t];
    laid([first, ...body.slice(out, back), last, ...rest]);
    // (About the plaza's middle a course's middle flag; down the path joints a quarter flag off the axis, by turns to either side, and a whole course at the jetty.)
    paving.flags = byGate(-0.45, -0.45);
    laid([...mouth, ...rest.slice(1, -1)]);
    paving.flags = byGate(0.225, end - 6.3);
    laid([C.onAxis(flat, side * half), ...body.slice(0, out), first, ...mouth, last, ...body.slice(back), C.onAxis(flat, -side * half)]);
    paving.skin(
      [flat - 0.02, 5.4, 5.8, 6.2, 6.6, 6.9, end, end + 0.06].map((t) =>
        [-half, half].map((side) => {
          const [x, z] = C.onAxis(t, side);
          return paving.at(x, C.dome(...C.onAxis(min(t, end), side)) + F.flags - (t > end ? 0.092 : 0.004), z, 0, 1, 0, rgb(L.plaza));
        }),
      ),
    );
    // One darker ring of stone inside the plaza's rim.
    stone.skin(
      Array.from({ length: 56 }, (_, i) => {
        const a = (i / 56) * 2 * PI;
        return [1.94, 2.06].map((r) => stone.at(C.PLAZA.x + r * cos(a), C.PLAZA.y + F.ring, C.PLAZA.z + r * sin(a), 0, 1, 0, rgb(L.kerb)));
      }),
      true,
    );
    yield;

    /* the Costa's: broad flags in crushed shell between light stone kerbs, wide where it looks over the pool */
    const shell = rgb(L.shell),
      kerbTone = rgb(L.shellKerb),
      floorY: Field = (x, z) => C.low(x, z) + F.shell,
      way = toBridge(stopsOf(C.LOOP.costa, 0.34).filter((p) => p.x < -5.9)),
      reach = (p: Stop, side: 1 | -1) => {
        let d = C.WALK.half - 0.02;
        for (let k = 0; k < 10; k++) {
          const f = shellEdge(p.x + p.nx * side * d, p.z + p.nz * side * d);
          if (f > -0.006) break;
          d -= f;
        }
        return d;
      },
      sides = ([1, -1] as const).map((side) =>
        way.map((p, i): Stop => {
          const d = reach(p, side),
            q = { x: p.x + p.nx * side * d, z: p.z + p.nz * side * d, nx: p.nx * side, nz: p.nz * side };
          return i === way.length - 1 ? trimmed(q, way[i - 1], p) : q;
        }),
      );
    for (const s of sides) kerb(stone, s, floorY, 0.1, kerbTone, 0.06);
    sand.skin(
      way.map((_, i) =>
        [0, 0.5, 1].map((f) => {
          const [a, b] = [sides[0][i], sides[1][i]],
            [ax, az, bx, bz] = [a.x - a.nx * 0.08, a.z - a.nz * 0.08, b.x - b.nx * 0.08, b.z - b.nz * 0.08],
            [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
          return sand.at(x, floorY(x, z), z, 0, 1, 0, shell, f === 0.5 ? 1 : 0.965);
        }),
      ),
    );
    yield;
    costaFlags(stone, way, sides);
    yield;

    /* the forest's boardwalk stands on a dark strip (its planks are the zoo's) */
    const under = rgb(L.boardUnder),
      board = toBridge(stopsOf([...C.LOOP.selva].reverse(), 0.5).filter((p) => hypot(p.x - C.PLAZA.x, p.z - C.PLAZA.z) > C.PLAZA.r - 0.1));
    stone.skin(
      board.map((p, i) => {
        const w = C.boardHalf(p.x, p.z) - 0.03;
        return ([-1, 1] as const).flatMap((side) => {
          const at = { x: p.x + p.nx * w * side, z: p.z + p.nz * w * side, nx: 0, nz: 0 },
            { x, z } = i === board.length - 1 ? trimmed(at, board[i - 1], p, 0.17) : at,
            y = C.dome(p.x, p.z) + 0.024,
            edge = [stone.at(x + p.nx * 0.02 * side, y - 0.12, z + p.nz * 0.02 * side, p.nx * side, 0.4, p.nz * side, under, 0.7), stone.at(x, y, z, 0, 1, 0, under)];
          return side < 0 ? edge : edge.reverse();
        });
      }),
    );
  }
  /**
   * The flags of the Costa's walk, between its two edges: two rows that go round with it and fan out to the lookout's
   * rim, their joints broken, each stone a shade of its own. A hand of the shell stays open round them, a finger of it
   * between them.
   */
  function costaFlags(stone: Sheet, way: Stop[], sides: Stop[][]) {
    const [open, joint, stride] = [0.17, 0.045, 0.62],
      last = way.length - 1,
      /** How far a place lies out over the shell that stays open, along the walk's own kerbs (0.1 wide) and the forecourt's. */
      over: Field = (x, z) => max(shellEdge(x, z) + open, open - 0.1 - C.paving(x, z)),
      long = way.reduce<number[]>((l, p, i) => [...l, i ? l[i - 1] + hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) : 0], []),
      // How far its two edges stand off its line, and off that line the joint between the rows: midway between them, eased where the round begins.
      [near, far] = sides.map((s) => s.map((q, i) => abs((q.x - way[i].x) * way[i].nx + (q.z - way[i].z) * way[i].nz)));
    let middle = near.map((d, i) => (far[i] - d) / 2);
    for (let k = 0; k < 8; k++) middle = middle.map((m, i) => (middle[max(0, i - 1)] + 2 * m + middle[min(last, i + 1)]) / 4);
    /** A corner of a flag: `d` along the walk, on the outer (`e` 0) or the inner edge of row `row`. */
    const corner = (d: number, row: number, e: number, c: RGB, k: number) => {
        const i = max(0, min(last - 1, long.findIndex((l) => l > d) - 1)),
          t = clamp01((d - long[i]) / (long[i + 1] - long[i])),
          along = (l: number[]) => l[i] + (l[i + 1] - l[i]) * t,
          [[ax, az], [bx, bz]] = sides.map((s): XZ => [s[i].x + (s[i + 1].x - s[i].x) * t, s[i].z + (s[i + 1].z - s[i].z) * t]),
          wide = along(near) + along(far),
          split = along(near) + along(middle),
          f = (row ? (e ? split + joint / 2 : wide - open) : e ? split - joint / 2 : open) / wide;
        let [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
        // (Where they begin, on the round, that alone would bring them out on the forecourt's kerb.)
        for (let n = 0; n < 4 && over(x, z) > 0; n++) {
          const out = over(x, z),
            [u, v] = [over(x + 0.01, z) - over(x - 0.01, z), over(x, z + 0.01) - over(x, z - 0.01)];
          x -= (u / hypot(u, v)) * out;
          z -= (v / hypot(u, v)) * out;
        }
        return stone.at(x, C.low(x, z) + C.FLOOR.flagged, z, 0, 1, 0, c, k);
      },
      // (From where the round is wide enough for them to the bank's wall.)
      from = long[way.findIndex((_, i) => near[i] + far[i] > 0.75)],
      run = long[last] - 0.03 - from,
      n = round(run / stride),
      cuts = Array.from({ length: n + 1 }, (_, k) => from + (run * (k + (k && k < n ? 0.3 * (hash(k * 5.3) - 0.5) : 0))) / n),
      // (The other row's joints lie about the middles of these.)
      between = [cuts[0], ...cuts.slice(1).map((d, k) => cuts[k] + (d - cuts[k]) * (0.5 + 0.16 * (hash(k * 9.1) - 0.5))), cuts[n]];
    for (const [row, at] of [cuts, between].entries())
      for (let k = 0; k + 1 < at.length; k++) {
        const c = mix(rgb(L.sett), rgb(L.plaza), 0.6 * hash(k * 3.1 + row)),
          light = 0.965 + 0.07 * hash(k * 7.7 + row * 4.3),
          [a, b] = [at[k] + joint / 2, at[k + 1] - joint / 2];
        stone.skin([a, (a + b) / 2, b].map((d) => [corner(d, row, 0, c, light), corner(d, row, 1, c, light)]));
      }
  }
  /** The slabs from the Costa's walk to the foot of the house's outside stair: each a flat stone in the grass with its edges worn round. */
  function stairSlabs(stone: Sheet) {
    const { z, x } = C.STAIR_SLABS,
      /** Where the walk's kerb begins at that z. */
      kerbAt = (at: number) => {
        let to = x[2][0];
        for (let k = 0; k < 12; k++) to -= C.costaWalk(to, at) + 0.025;
        return to;
      };
    for (const [i, [near, far]] of x.entries()) {
      // (The first runs on under the house's foot.)
      const south = z[1] + (i ? 0 : 0.09),
        line: XZ[] = [[near, z[0]], [near, south], [far ?? kerbAt(south), south], [far ?? kerbAt(z[0]), z[0]]],
        c = mix(rgb(L.sett), rgb(L.plaza), 0.25 + 0.3 * hash(i * 5.7)),
        way = (a: XZ, b: XZ): XZ => [(b[0] - a[0]) / hypot(b[0] - a[0], b[1] - a[1]), (b[1] - a[1]) / hypot(b[0] - a[0], b[1] - a[1])],
        rows = line.map((p, k) => {
          const [u, v] = [way(line[(k + 3) % 4], p), way(p, line[(k + 1) % 4])],
            // (Out of a corner: along its two sides' normals together.)
            f = 1 / (1 + u[0] * v[0] + u[1] * v[1]),
            [nx, nz] = [(u[1] + v[1]) * f, -(u[0] + v[0]) * f],
            y = C.low(...p) + C.FLOOR.slabs,
            at = (out: number, down: number, up: number, k: number) => stone.at(p[0] + nx * out, y - down, p[1] + nz * out, nx, up, nz, c, k);
          return [at(0.006, 0.09, 0.3, 0.66), at(0, 0.014, 0.9, 1.0), at(-0.024, 0, 6, 1.0)];
        });
      stone.skin(rows, true);
      stone.quad(rows[0][2], rows[1][2], rows[2][2], rows[3][2]);
    }
  }
  /** The plaza's inlay: stepped diamonds, one in another, on the arrival's axis. */
  function inlay(stone: Sheet) {
    const s = 0.168;
    for (const [n, inner, hex] of [[9, 7, L.clay], [6, 4, L.teal], [2, -1, L.mustard]] as const) {
      const c = mix(rgb(hex), rgb(L.plaza), 0.06),
        there = (i: number, j: number) => abs(i) + abs(j) <= n && abs(i) + abs(j) > inner;
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) {
          if (!there(i, j)) continue;
          // (A run of squares down its column is one.)
          const j0 = j;
          while (j < n && there(i, j + 1)) j++;
          const q = [[i - 0.5, j0 - 0.5], [i + 0.5, j0 - 0.5], [i + 0.5, j + 0.5], [i - 0.5, j + 0.5]].map(([a, b]) => {
            const [x, z] = C.axial(a * s, b * s);
            return stone.at(x, C.PLAZA.y + C.FLOOR.inlay, z, 0, 1, 0, c);
          });
          stone.quad(q[0], q[1], q[2], q[3]);
        }
    }
  }
  /** Wind ripples on the desert: low crescents in one long drift, their crests catching the light and their lee sides in the shade, dying out at their ends. (Little paler than the sand themselves, or they shine out of a cactus's shadow; their lee sides neither steep nor dark, or they are scratches at night and whiskers behind the tower's roof; and none west of the pool or behind the gate's wing, where there was room for three or four short strokes only, which read as scratches.) */
  function* ripples(sand: Sheet): Steps {
    const base = CUY_GROUND.desert,
      [crest, lee] = [rgb(L.ripple[0]), rgb(L.ripple[1])],
      clear = (x: number, z: number) => C.coast(x, z).inland > 0.2 && C.pool(x, z) > 1.0 && C.costaWalk(x, z) > 0.12 && C.paving(x, z) > 0.12 && C.channels(x, z) > 0.4 && C.hub(x, z) > 0.05 && axisSide(x, z) < -0.85;
    // The drift: its middle, how long its ripples run, how many, and their turn.
    const [cx, cz, long, count, turn] = [-2.7, 6.0, 2.5, 6, 0.3];
    for (let k = 0; k < count; k++) {
      const v0 = (k - (count - 1) / 2) * 0.33,
        half = (long / 2) * (1 - 0.32 * abs((k - (count - 1) / 2) / count) - 0.2 * hash(k * 3.1 + cx)),
        off = (hash(k * 7.7 + cz) - 0.5) * 0.5,
        n = 7;
      let run: number[][] = [];
      for (let i = 0; i <= n; i++) {
        const u = -half + (2 * half * i) / n,
          v = v0 + 0.11 * cos(u * 1.7 + cx + k * 0.35) + 0.04 * sin(u * 3.9 + cz + k * 0.6),
          swell = sin((PI * i) / n) ** 0.7,
          at = (d: number): XZ => [cx + (u + off) * cos(turn) - (v + d) * sin(turn), cz + (u + off) * sin(turn) + (v + d) * cos(turn)],
          [mx, mz] = at(0);
        if (!clear(mx, mz)) {
          sand.skin(run);
          run = [];
          continue;
        }
        run.push(
          ([[-0.13, 0.004, -0.3, 0], [0, 0.036, 0, 1], [0.06, 0.022, 0.65, 2], [0.14, 0.004, 0.35, 3]] as const).map(([d, h, lean, part]) => {
            const [x, z] = at(d * swell),
              ground = base(x, z),
              c = part === 1 ? mix(ground, crest, 0.45 * swell) : part === 2 ? mix(ground, lee, 0.45 * swell) : ground;
            return sand.at(x, C.dome(x, z) + 0.004 + (h - 0.004) * swell, z, -sin(turn) * lean, 1, cos(turn) * lean, c);
          }),
        );
      }
      sand.skin(run);
    }
    yield;
  }
  /** The green of the lomas under their flowers: the desert greened along the drift, fading to its own tone all round. */
  function lomas(sand: Sheet) {
    const base = CUY_GROUND.desert,
      leaf = rgb(L.loma),
      rows = 14,
      e = 0.2;
    sand.skin(
      Array.from({ length: rows + 1 }, (_, i) => {
        const { q, full } = lomaDrift(i / rows),
          [a, b] = [lomaDrift((i - 0.5) / rows).q, lomaDrift((i + 0.5) / rows).q],
          l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return ([[-1, 0], [-0.5, 0.9], [0.45, 0.9], [1, 0]] as const).map(([side, lush]) => {
          const d = side * (0.05 + 0.62 * full * (0.8 + 0.4 * hash(i * 7.3 + side * 3.1))),
            x = q[0] - ((b[1] - a[1]) / l) * d,
            z = q[1] + ((b[0] - a[0]) / l) * d;
          return sand.at(x, C.dome(x, z) + (lush ? 0.016 : 0.004), z, (C.dome(x - e, z) - C.dome(x + e, z)) / (2 * e), 1, (C.dome(x, z - e) - C.dome(x, z + e)) / (2 * e), mix(base(x, z), leaf, lush * full));
        });
      }),
    );
  }

  /* ---- walls and rocks ---- */
  function* walls(stone: Sheet, line: { north: Stop[]; south: Stop[] }): Steps {
    const S = C.SIERRA,
      onLand = (x: number, z: number) => C.coast(x, z).inland > LAND_END,
      BED = -0.36,
      // The ground a step behind the wall's line.
      behind = (p: Stop) => max(0.05, groundAt(p.x - p.nx * 0.2, p.z - p.nz * 0.2) + C.FLOOR.coping);
    // The moat's banks, from under the water to a coping flush with the ground; where the ground falls away to the beach their tops come down 1 in 3 at most, the Sierra's (which stands high over it) on a wing of wall that stands free.
    const crowned = (stops: Stop[]): Stop[] => {
        const list = even(stops, 0.2),
          y = list.map(behind),
          least = (i: number, j: number) => (y[i] = max(y[i], y[j] - hypot(list[i].x - list[j].x, list[i].z - list[j].z) / 3));
        for (let i = 1; i < list.length; i++) least(i, i - 1);
        for (let i = list.length - 2; i >= 0; i--) least(i, i + 1);
        return list.map((p, i) => ({ ...p, y: y[i] }));
      },
      bank = { top: (p: Stop) => p.y ?? 0, foot: () => BED + 0.16, rear: (p: Stop) => groundAt(p.x - p.nx * 0.22, p.z - p.nz * 0.22), keep: onLand, heart: BED },
      north = crowned(line.north),
      [from, to] = [north.findIndex((p) => C.coast(p.x, p.z).inland > 0.12), north.findLastIndex((p) => C.coast(p.x, p.z).inland > 0.12)],
      N = { ...bank, cope: 0.15, course: 0.2, pitch: 0.5, back: 0.2 };
    fitted(stone, north.slice(from, to + 1), { ...N, seed: 3 });
    fitted(stone, north.slice(0, from + 1), { ...N, seed: 4, free: true });
    fitted(stone, north.slice(to), { ...N, seed: 6, free: true });
    yield;
    fitted(stone, crowned(line.south), { ...bank, cope: 0.13, course: 0.22, pitch: 0.54, back: 0.2, seed: 7 });
    yield;
    // The terraces' walls, dying out where the hill comes down to them; the upper terrace's stands a parapet's height over the crest walk.
    const terrace = (r: number, k: number, seed: number, over: number, cope: number, keep?: (phi: number) => boolean) => {
      const height = (p: Stop) => C.terrace(k + 1, p.x, p.z) - C.terrace(k, p.x, p.z);
      fitted(stone, arc(r, -0.62, 1.04), {
        top: (p) => C.terrace(k + 1, p.x, p.z) + over * step(height(p), 0.02, 0.12),
        foot: (p) => C.terrace(k, p.x, p.z),
        rear: (p) => C.terrace(k + 1, p.x, p.z),
        cope,
        course: 0.17,
        pitch: 0.44,
        back: 0.17,
        seed,
        keep: (x, z) => {
          const { phi } = C.toPolar(x, z);
          return C.channels(x, z) > 0.1 && C.terrace(k + 1, x, z) - C.terrace(k, x, z) > 0.035 && (!keep || keep(phi));
        },
      });
    };
    terrace(S.r1, 0, 11, 0.03, 0.13, (phi) => abs(phi - C.TOWN.ramp.phi) * S.r1 > C.TOWN.ramp.w / 2 + 0.1);
    yield;
    terrace(S.r2, 1, 17, 0.16, 0.15);
    yield;
    terrace(S.r3, 2, 23, 0.05, 0.14);
    yield;
    // The lookout's: a low round wall on the walk's own edge where it stands over the pool's beach, from the forecourt's kerb to the boulder that ends it.
    const [ax, az] = C.LOOKOUTS.pool.at,
      over = (x: number, z: number) => C.dome(x, z) - C.poolShore(C.pool(x, z), C.dome(x, z)),
      edge: Field = (x, z) => shellEdge(x, z) - 0.02,
      round = followBoth(edge, [ax, az + C.LOOKOUTS.pool.r], { stride: 0.12, stop: (x, z) => C.paving(x, z) < -0.015 || (x < ax - 0.9 && over(x, z) < 0.12) }),
      // (Its last stone ends on the forecourt's kerb, over its corner: the kerb goes on in the wall's own round.)
      [last, before] = round,
      [out, on] = [C.paving(before.x, before.z), C.paving(last.x, last.z)],
      f = (out + 0.015) / (out - on);
    round[0] = edgeAt(edge, before.x + (last.x - before.x) * f, before.z + (last.z - before.z) * f);
    fitted(stone, round, { top: (p) => C.dome(p.x, p.z) + 0.045, foot: (p) => C.poolShore(C.pool(p.x + p.nx * 0.1, p.z + p.nz * 0.1), C.dome(p.x, p.z)), cope: 0.12, course: 0.16, pitch: 0.4, back: 0.14, seed: 29, tones: L.warm });
  }
  // Two kinds of rock come up on the island, and each lies one way, falling to its own sea: the Sierra's grey one and the Costa's warm one.
  const GREY: XZ = [0.07, -0.16],
    WARM: XZ = [-0.17, 0.12];
  /** Every rock of the island, each where it does something: outcrops on the headland's shore, a foot for each end of the moat's walls, the bar between the pool and the sea, a few alone. */
  function rockList(): Rock[] {
    const list: Rock[] = [],
      lay = ([x, z]: XZ, rx: number, ry: number, rz: number, turn: number, seed: number, more: Partial<Rock> = {}) => list.push({ x, z, r: [rx, ry, rz], turn, seed, dip: GREY, ...more }),
      shore = (bearing: number, width: number): XZ => {
        const [x, z] = C.cuy.shorePoint(bearing, width);
        return [x - C.CUY.x, z - C.CUY.z];
      };
    // The headland: three outcrops of different size and make with open shore between them: a tall block with a ledge at its foot, a long low ledge alone, a block and one half gone in the sand.
    lay(shore(-2.79, 1.0), 0.9, 0.66, 0.64, 0.5, 5);
    lay(shore(-2.7, 1.5), 0.66, 0.24, 0.42, 0.75, 3);
    lay(shore(-2.84, 2.3), 0.3, 0.2, 0.26, 0.2, 9);
    lay(shore(3.04, 1.2), 0.76, 0.26, 0.4, 0.4, 19);
    lay(shore(-2.33, 1.3), 0.46, 0.42, 0.4, 0.95, 13);
    lay(shore(-2.25, 1.9), 0.36, 0.14, 0.28, 0.4, 15);
    // One behind the forest, where its tall trees come down to the shore; and two on the long beach.
    lay(shore(1.95, 1.6), 0.54, 0.34, 0.42, 1.2, 43);
    lay(shore(1.12, 1.9), 0.4, 0.16, 0.28, 2.0, 47);
    lay(shore(0.02, 1.7), 0.32, 0.24, 0.27, 0.6, 49, { dip: WARM, tones: L.bar });
    // The pool: the warm rock comes up three times round it, sand between: along the bar, where that is narrowest, with a shelf at its foot in the water; at the pool's far end; and across the outlet. And a block of it stands in the water, flat enough for the penguins.
    for (const [a, o, rx, ry, rz, turn, seed, y] of [
      [-0.72, 1.98, 0.86, 0.58, 0.56, -0.62, 51], [0.42, 1.74, 0.64, 0.33, 0.48, -0.8, 53], [1.1, 1.64, 0.46, 0.17, 0.36, -0.45, 55], [-0.15, 2.4, 0.66, 0.19, 0.3, -0.6, 58], [-1.52, 1.78, 0.52, 0.16, 0.4, -0.95, 59], [0.12, 1.2, 0.56, 0.32, 0.36, -0.7, 57, -0.3],
      [-3.02, 0.62, 0.68, 0.2, 0.44, 0.35, 119], [-3.5, 0.86, 0.42, 0.4, 0.36, 0.1, 150],
      [2.95, 0.6, 0.46, 0.35, 0.4, -0.15, 67], [2.72, 1.16, 0.46, 0.13, 0.28, -0.5, 103],
      [-0.7, 0.6, 0.62, 0.3, 0.46, -0.83, 73, -0.01],
      // (And the one the lookout's wall ends on.)
      [-2.35, -1.45, 0.3, 0.17, 0.25, 0.4, 76],
    ] as const) lay(C.poolPoint(a, o), rx, ry, rz, turn, seed, { dip: WARM, tones: L.bar, y });
    // Two on the desert, and one in the meadow, clear of the trees (a stone at a tree's foot looked as if it carried that).
    lay([-4.1, 7.85], 0.34, 0.2, 0.28, 0.9, 85, { dip: WARM, tones: L.bar });
    lay([-11.2, 2.6], 0.3, 0.13, 0.24, 2.2, 89, { dip: WARM, tones: L.bar });
    lay(C.polar(0.7, 10.6), 0.42, 0.17, 0.32, 1.4, 95);
    return list;
  }
  /** The rocks that close the four ends of the moat's walls, where the banks run out on the beach: each wall dies into its own (its half sizes, how far on it stands), and two of them have a low one on their seaward side. */
  const wallEnds = (line: { north: Stop[]; south: Stop[] }): Rock[] =>
    ([
      [line.north, 0, 0.46, 0.34, 0.38, 0.18, 31, 0.36, 0.13, 0.26], [line.north, 1, 0.58, 0.24, 0.4, 0.24, 35], [line.south, 0, 0.5, 0.2, 0.42, 0.2, 37], [line.south, 1, 0.36, 0.32, 0.32, 0.12, 41, 0.3, 0.1, 0.22],
    ] as const).flatMap(([l, e, rx, ry, rz, on, seed, sx, sy, sz]) => {
      const p = l[e ? l.length - 1 : 0],
        q = l[e ? l.length - 4 : 3],
        d = hypot(p.x - q.x, p.z - q.z) || 1,
        [tx, tz] = [(p.x - q.x) / d, (p.z - q.z) / d],
        at = (along: number, back: number) => ({ x: p.x + tx * along - p.nx * back, z: p.z + tz * along - p.nz * back, turn: Math.atan2(-tz, tx) + 0.5 * (hash(seed) - 0.5), dip: GREY });
      return [{ ...at(on, 0.24), r: [rx, ry, rz] as Rock['r'], seed }, ...(sx ? [{ ...at(on + rx + 0.12, 0.42), r: [sx, sy, sz] as Rock['r'], seed: seed + 1 }] : [])];
    });
  function* rocks(stone: Sheet, list: Rock[]): Steps {
    const shapes = list.map(worn);
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      boulder(stone, o, shapes[i], shapes.filter((_, k) => k !== i && hypot(list[k].x - o.x, list[k].z - o.z) < max(o.r[0], o.r[2]) + max(list[k].r[0], list[k].r[2])));
      if (i % 3 === 2) yield;
    }
  }

  /* ---- the sea at its shore ---- */
  let surf: T.Material | undefined;
  /**
   * The tide line and the faint band beyond it, as the town's shores have them, but along the shore's own
   * line: three runs that turn into each mouth with the beach and thin out there, none left loose.
   */
  function* foam(land: T.Group): Steps {
    if (!surf) return;
    const [p, c, idx]: [number[], number[], number[]] = [[], [], []],
      tide: Field = (x, z) => C.shoreWidth(x, z) - 2.9,
      up = (x: number, z: number) => C.water(x, z) < 0.25 && C.coast(x, z).shore < 0.9,
      white = rgb(SHORE_COLOUR.foam),
      from = (b: number): XZ => {
        const [x, z] = C.cuy.shorePoint(b, 2.9);
        return [x - C.CUY.x, z - C.CUY.z];
      };
    for (const [bearing, salt] of [[PI, 3.1], [1.2, 7.7], [-1.3, 5.3]] as const) {
      const run = curved(followBoth(tide, from(bearing), { stride: 0.5, bend: 0.2, stop: up }), 6),
        way = [0];
      for (let i = 1; i < run.length; i++) way.push(way[i - 1] + hypot(run[i].x - run[i - 1].x, run[i].z - run[i - 1].z));
      const long = way[way.length - 1];
      for (const [near, far, wobble, alpha, taper] of [[-0.08, 0.11, 1, 0.9, 1.5], [0.4, 0.55, 0, 0.45, 2.6]] as const) {
        const start = p.length / 3,
          fade = way.map((u) => step(min(u, long - u), 0, taper)),
          // Its middle: along the tide line, swaying a little.
          middle = run.map((q, i): Stop => {
            const u = way[i],
              d = (near + far) / 2 + wobble * fade[i] * (0.055 * sin((u * 2 * PI) / 3.5 + salt) - 0.035 * sin((u * 2 * PI) / 2.9 + salt));
            return { ...q, x: q.x + q.nx * d, z: q.z + q.nz * d };
          });
        // (As round as the closest view shows: the pieces it is laid in stand a pixel off it at the most.)
        let drawn = false;
        for (const i of telling(middle, 0.003, 0.8)) {
          const [q, m] = [run[i], middle[i]],
            // (The band beyond it stays outside the mouths, where the two shores' would cross.)
            open = wobble ? 1 : step(C.water(q.x + q.nx * 0.5, q.z + q.nz * 0.5), -0.2, 2.3),
            rocky = C.cuy.rockiness(Math.atan2(q.x, q.z)),
            broken = noise2(way[i] * 0.9 + salt, 2.3),
            a = alpha * fade[i] * open * (1 - 0.6 * rocky * (1 - step(broken, 0.2, 0.7))),
            // (Nothing is laid where there is nothing to see: far up a mouth, or off its corners.)
            shows = a > 0.004,
            half = ((far - near) / 2) * (0.35 + 0.65 * fade[i]);
          for (const d of [-half, half]) {
            p.push(m.x + m.nx * d + C.CUY.x, WATER + 0.006, m.z + m.nz * d + C.CUY.z);
            c.push(white[0], white[1], white[2], shows ? a : 0);
          }
          const b = p.length / 3 - 2;
          if (b > start && (shows || drawn)) idx.push(b - 2, b, b + 1, b - 2, b + 1, b - 1);
          drawn = shows;
        }
      }
      yield;
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(c, 4));
    geometry.setIndex(idx);
    const m = new T.Mesh(geometry, surf);
    m.name = 'cuy-foam';
    m.renderOrder = 3;
    // (Drawn over the sea with the sea's own rules, in the world's frame: never batched.)
    m.userData.keepSeparate = true;
    land.add(m);
  }

  /** The island's ground into its own group (the world's frame), a part at a time; then its shallows into the masks. */
  function* cuyGroundSteps(island: TropicIsland): Steps {
    const g = new T.Group();
    g.position.set(C.CUY.x, 0, C.CUY.z);
    island.land.add(g);
    const [grass, sand, stone, paving, built] = [new Sheet(), new Sheet(), new Sheet(), new Sheet(), new Sheet()];
    // (The coast's own tables, worked out the first time they are asked.)
    C.cuy.reach(0);
    yield;
    C.cuy.beach(0);
    yield;
    yield* costaGround(sand);
    yield;
    yield* greenGround(grass);
    yield;
    yield* sierra(grass, stone, sand);
    yield;
    yield* pool(sand, stone);
    yield;
    yield* beach(sand);
    yield;
    const line = yield* banks();
    yield;
    // The moat's bed, under the feet of its walls and out into its mouths.
    stone.floor([...line.north.filter((_, i) => i % 2 === 0), ...line.south.filter((_, i) => i % 2 === 0).reverse()].map((p): XZ => [p.x - p.nx * 0.1, p.z - p.nz * 0.1]), () => -0.352, rgb(L.bed));
    yield* walks(stone, paving, sand);
    stairSlabs(stone);
    inlay(stone);
    yield;
    yield* ripples(sand);
    lomas(sand);
    yield* walls(built, line);
    yield;
    yield* rocks(built, [...rockList(), ...wallEnds(line)]);
    yield;
    put(g, grass, 'grass', 'cuy-green');
    put(g, sand, 'sand', 'cuy-sand');
    yield;
    put(g, stone, 'stone', 'cuy-floors');
    put(g, paving, 'paving', 'cuy-paving');
    put(g, built, 'stone', 'cuy-stone', true);
    yield;
    yield* foam(island.land);
    yield;
    yield* island.flood();
  }

  /**
   * The island in the town, shown, before anything of it is built: its ground's group `land`, the ground masks
   * its shallows go into, and the town's foam mesh, whose material its own tide line is drawn in. Hidden
   * (setShown), it may be built later, out of sight, and nothing of it shows on the sea meanwhile.
   */
  function cuyHandle(land: T.Group, sea: { foam: T.Mesh; masks: T.DataTexture }): TropicIsland {
    const groups: T.Object3D[] = [land];
    let shown = true,
      shallows: SeaRing | undefined;
    surf = sea.foam.material as T.Material;
    return {
      land,
      *flood() {
        // Its own shallows: the sandy beach's ring round the coast; inland by the water's own depth, a shade deeper in the basin and the pool.
        shallows = yield* addShallowsSteps(sea.masks, C.cuy, CUY_SHALLOWS, (x, z, strength) => {
          const [lx, lz] = [x - C.CUY.x, z - C.CUY.z],
            d = C.water(lx, lz),
            deep = C.pool(lx, lz) < C.channels(lx, lz) ? 0.62 : 0.8,
            here = d < 0 ? 1 - step(C.coast(lx, lz).shore, 1.2, 3.4) : 0;
          return 1 + (((1 + (deep - 1) * step(-d, 0.25, 1.0)) / strength) - 1) * here;
        }, () => shown);
      },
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
        shallows?.show(on);
      },
      shown: () => shown,
    };
  }

  return { cuyHandle, cuyGroundSteps, rocks: rockList };
}

/** The ground a thing stands on (the island's frame): the land, or the beach and the shelf off it; `off` samples a little inland of a bank. */
export function groundAt(x: number, z: number, off = 0): number {
  if (off) {
    // Step away from the water along its own slope.
    const e = 0.02,
      gx = C.channels(x + e, z) - C.channels(x - e, z),
      gz = C.channels(x, z + e) - C.channels(x, z - e),
      l = hypot(gx, gz) || 1;
    return groundAt(x + (gx / l) * off, z + (gz / l) * off);
  }
  const k = C.coast(x, z);
  if (k.inland >= 0) return C.top(x, z);
  return shoreHeight(max(0, k.shore > 6 ? k.shore : C.shoreWidth(x, z)));
}
/** The same at a world point (batch()'s contact shade). */
export const worldGround = (x: number, z: number) => groundAt(x - C.CUY.x, z - C.CUY.z);

/** The island as the camera frames it, the jetty's head and the forest's one tall crown with it, and as it can show on screen (as TROPIC_EXTENT and TROPIC_SEEN). */
const ring = (o: number, y: number) => hullRing(C.cuy, o).map((p) => new T.Vector3(p.x, y, p.z)),
  // (The ceiba by the forest's east shore: all else stays under the crowns' ring at 4.6.)
  giant = [
    [2.9, 5.1],
    [1.7, 6.35],
  ].flatMap(([r, y]) => Array.from({ length: 8 }, (_, k) => new T.Vector3(C.CUY.x + 10.55 + (r / cos(PI / 8)) * sin((k * PI) / 4), y, C.CUY.z - 0.9 + (r / cos(PI / 8)) * cos((k * PI) / 4)))),
  head = [-1, 1].flatMap((side) => {
    const [x, z] = C.onAxis(C.ARRIVAL.deck1 + 0.1, side * (C.ARRIVAL.half + 0.1));
    return [WATER, 0.9].map((y) => new T.Vector3(C.CUY.x + x, y, C.CUY.z + z));
  });
export const CUY_EXTENT = [...ring(0, WATER), ...ring(0, 4.6), ...giant, ...head];
export const CUY_SEEN = [...CUY_EXTENT.map((p) => p.clone()), ...ring(4.6, WATER), ...ring(4.6, -0.48), ...ring(0.7, 4.6)];
