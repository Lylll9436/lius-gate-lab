import * as T from 'three';
import { weldedApart } from './town-batch';
import { hash, sstep, mix, type TownContext } from './town-shared';

/* ------------------------------------------------------------------ */
/* The CUY zoo's animals: cuys, alpacas, Humboldt penguins, macaws     */
/* ------------------------------------------------------------------ */
/*
 * Every animal is one run of triangles for a 'fabric' mesh, its colours on the vertices, its origin on the
 * ground (the macaw's on its perch) and its nose along +z. Those that go about are a mesh each, those that
 * stay one for all (cuy-company.ts); what of either turns by itself is a Joint. A coat is ONE smooth skin whose
 * rows step out and in again under each tier of locks, not drapes laid over a core: nothing is drawn
 * twice, no plate has an edge of its own, and the shading runs on from lock to lock.
 *
 * They carry their own foot shade: batch()'s contact shade is scaled for buildings (it darkens
 * everything under 0.7), so a cuy 0.25 tall would lose a third of its colour. Each mesh is therefore
 * marked `userData.ground`, which batch() leaves as it is.
 */
type V3 = [number, number, number];
const TAU = Math.PI * 2;

export type CuyCoat = 'caramel' | 'chocolate' | 'cream' | 'silver' | 'tricolour';
/** The poses of a cuy that stays where it is (the ones that move stand, and app/cuy-herd.ts moves them). */
export type CuyPose = 'stand' | 'nibble' | 'upright' | 'sleep';
export type CuyPoncho = 'crimson' | 'teal' | 'mustard' | 'charcoal';
type CuyOptions = { coat?: CuyCoat; pose?: CuyPose; poncho?: CuyPoncho | false; seed?: number; scale?: number };

/* ------------------------------------------------------------------ */
/* One mesh out of skins                                               */
/* ------------------------------------------------------------------ */
/** The triangles of one mesh, un-indexed: positions, normals, colours. */
type Soup = { p: number[]; n: number[]; c: number[] };
const soup = (): Soup => ({ p: [], n: [], c: [] });
/** Something of an animal that turns by itself: about `at` (in the animal's own frame), each corner as far as `goes` says, from not at all (0) to wholly (1). */
export type Joint = { at: V3; goes: Float32Array };
const spin = new T.Matrix4(),
  own = new T.Matrix4(),
  euler = new T.Euler();
/**
 * Moves corners (`p` where they are, `n` what they face) with a joint held so: nodded down, turned to its left,
 * tilted (radians) and lifted, each corner as far as it goes; the animal itself turned `facing` where they are.
 */
export function bend(p: Float32Array, n: Float32Array, { at, goes }: Joint, [nod, way, tilt, lift]: readonly number[], facing = 0) {
  if (!nod && !way && !tilt && !lift) return;
  const e = spin.makeRotationFromEuler(euler.set(nod, facing + way, tilt, 'YXZ')).multiply(own.makeRotationY(-facing)).elements;
  for (let v = 0, k = 0; v < goes.length; v++, k += 3) {
    const w = goes[v];
    if (!w) continue;
    const [x, y, z] = [p[k] - at[0], p[k + 1] - at[1], p[k + 2] - at[2]],
      [a, b, c] = [n[k], n[k + 1], n[k + 2]];
    p[k] += w * (e[0] * x + e[4] * y + e[8] * z - x);
    p[k + 1] += w * (e[1] * x + e[5] * y + e[9] * z - y + lift);
    p[k + 2] += w * (e[2] * x + e[6] * y + e[10] * z - z);
    n[k] += w * (e[0] * a + e[4] * b + e[8] * c - a);
    n[k + 1] += w * (e[1] * a + e[5] * b + e[9] * c - b);
    n[k + 2] += w * (e[2] * a + e[6] * b + e[10] * c - c);
  }
}
/** An animal built to be moved: its soup, and its joints from the outermost in (a head turns on its neck before the neck does). */
type Jointed = { soup: Soup; joints: Record<string, Joint> };
/** How many corners a soup has: where its next part begins. */
const corners = (s: Soup) => s.p.length / 3;
/** Some of a soup's corners, from one to another, and how far each goes with a joint by its place (none said: wholly). */
type Run = readonly [from: number, to: number, how?: (x: number, y: number, z: number) => number];
function joint({ p }: Soup, at: V3, ...runs: Run[]): Joint {
  const goes = new Float32Array(p.length / 3);
  for (const [from, to, how] of runs) for (let i = from; i < to; i++) goes[i] = how ? how(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) : 1;
  return { at: [...at], goes };
}
const place = (at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: number | V3 = 1) =>
  new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(new T.Euler(turn[0], turn[1], turn[2], 'YXZ')), typeof size === 'number' ? new T.Vector3(size, size, size) : new T.Vector3(...size));
const linear = new Map<string, T.Color>();
/** A hex colour in linear light (kept). */
const lin = (hex: string) => {
  let c = linear.get(hex);
  if (!c) linear.set(hex, (c = new T.Color(hex)));
  return c;
};

type SkinOptions = {
  /** The last column joins the first. */
  wrap?: boolean;
  /** A point the skin faces away from (its triangles are wound so). */
  from?: V3;
  /** The column whose normal the point (r, c) shares, where points coincide (a pole's all 0, a parting's two sides). */
  weld?: (r: number, c: number) => number;
  /** Leave a cell out. */
  skip?: (row: number, col: number) => boolean;
  /** Lean a normal toward the form under the hair, so relief shades softly. */
  lean?: (r: number, c: number, n: T.Vector3) => void;
  /** Colour cell by cell (a weave) instead of point by point. */
  cell?: (row: number, col: number, into: T.Color) => void;
  /** Every other row stands half a column on: the diagonals go by the row, so every triangle is a round one. */
  brick?: boolean;
};
const v0 = new T.Vector3(), v1 = new T.Vector3(), colour = new T.Color(), nm = new T.Matrix3();
/**
 * A grid of (rows + 1) by cols points (one more without `wrap`), shaded smoothly all over: `at` gives a
 * point, `tone` its colour. The cells' diagonals fall to the odd columns, so a ridge there comes to a
 * point between two valleys and both its sides are alike.
 */
function skin(out: Soup, m: T.Matrix4 | null, rows: number, cols: number, at: (r: number, c: number, v: T.Vector3) => unknown, tone: ((r: number, c: number, into: T.Color) => unknown) | string, o: SkinOptions = {}) {
  const across = o.wrap ? cols : cols + 1,
    count = (rows + 1) * across,
    p = new Float64Array(count * 3),
    s = new Float64Array(count * 3),
    tri: number[] = [],
    key = (i: number) => (o.weld ? i - (i % across) + o.weld(Math.floor(i / across), i % across) : i);
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c < across; c++) {
      at(r, c, v0);
      v0.toArray(p, (r * across + c) * 3);
    }
  let facing = 0;
  const add = (a: number, b: number, c: number, cell: number) => {
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2],
      ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az,
      vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az,
      nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-16) return; // a pole's empty half
    if (o.from) facing += nx * (ax - o.from[0]) + ny * (ay - o.from[1]) + nz * (az - o.from[2]);
    for (const i of [a, b, c]) {
      const k = key(i) * 3;
      s[k] += nx;
      s[k + 1] += ny;
      s[k + 2] += nz;
    }
    tri.push(a, b, c, cell);
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (o.skip?.(r, c)) continue;
      const a = r * across + c, b = r * across + ((c + 1) % across), d = a + across, e = b + across, cell = r * cols + c;
      if (o.brick ? r % 2 === 0 : c % 2) {
        add(a, d, b, cell);
        add(b, d, e, cell);
      } else {
        add(a, d, e, cell);
        add(a, e, b, cell);
      }
    }
  // Each point as it is drawn: placed, its normal unit (and leant), its colour.
  const flip = facing < 0 ? -1 : 1,
    q = new Float32Array(count * 9);
  if (m) nm.getNormalMatrix(m);
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / across), c = i % across, k = key(i) * 3;
    v0.fromArray(p, i * 3);
    v1.set(s[k], s[k + 1], s[k + 2]).multiplyScalar(flip).normalize();
    o.lean?.(r, c, v1);
    if (m) {
      v0.applyMatrix4(m);
      v1.applyMatrix3(nm);
    }
    v0.toArray(q, i * 9);
    v1.normalize().toArray(q, i * 9 + 3);
    if (typeof tone === 'string') colour.copy(lin(tone));
    else tone(r, c, colour);
    colour.toArray(q, i * 9 + 6);
  }
  for (let t = 0; t < tri.length; t += 4) {
    if (o.cell) {
      const cell = tri[t + 3];
      o.cell(Math.floor(cell / cols), cell % cols, colour);
    }
    for (const j of flip > 0 ? [0, 1, 2] : [0, 2, 1]) {
      const k = tri[t + j] * 9;
      out.p.push(q[k], q[k + 1], q[k + 2]);
      out.n.push(q[k + 3], q[k + 4], q[k + 5]);
      if (o.cell) out.c.push(colour.r, colour.g, colour.b);
      else out.c.push(q[k + 6], q[k + 7], q[k + 8]);
    }
  }
}
/** The weld of a skin whose first row (and last, unless `open`) is one point. */
const poles = (rows: number, open = false) => (r: number, c: number) => (r === 0 || (r === rows && !open) ? 0 : c);
type Paint = string | ((x: number, y: number, z: number, into: T.Color) => unknown);
/** An ellipsoid of radii r at `at`, turned by `turn`: `cols` round and `rows` from its top (+y) down; `paint` sees unit coordinates. */
function blob(out: Soup, m: T.Matrix4 | null, at: V3, r: V3, paint: Paint, turn: V3 = [0, 0, 0], cols = 8, rows = 4, shape?: (v: T.Vector3) => unknown) {
  const local = place(at, turn);
  if (m) local.premultiply(m);
  const unit = (row: number, col: number, v: T.Vector3) => {
    const th = (Math.PI * row) / rows, ph = (TAU * col) / cols;
    return v.set(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
  };
  skin(out, local, rows, cols, (row, col, v) => {
    unit(row, col, v);
    shape?.(v);
    v.set(v.x * r[0], v.y * r[1], v.z * r[2]);
  }, typeof paint === 'string' ? paint : (row, col, into) => {
    unit(row, col, v1);
    paint(v1.x, v1.y, v1.z, into);
  }, { wrap: true, from: [0, 0, 0], weld: poles(rows) });
}
/** The ground an animal stands on, in its own frame: how it climbs ahead, and to its left (+x). */
export type Slope = readonly [ahead: number, across: number];
/** A soup's own foot shade: darker toward the ground, from `low` at y 0 to full at `reach`. */
function footShade(s: Soup, low: number, reach: number) {
  for (let i = 0; i < s.p.length; i += 3) {
    const k = mix(low, 1, sstep(s.p[i + 1], 0, reach));
    s.c[i] *= k;
    s.c[i + 1] *= k;
    s.c[i + 2] *= k;
  }
}

/* ------------------------------------------------------------------ */
/* The cuy                                                             */
/* ------------------------------------------------------------------ */
/** The furs, judged after the town's 0.72 grade: none more saturated than the Highland coats (HSV s 0.61). Each with its tips' tone. */
const FUR = {
  white: ['#f3ead9', '#f7f0e2'], caramel: ['#b5814a', '#cfa76f'], caramelDark: ['#9a6b45', '#b5814a'], chocolate: ['#644a3b', '#8a6a54'], cream: ['#ead8b3', '#f3ead9'], honey: ['#cfa76f', '#ead8b3'],
  silver: ['#a5a5a3', '#d2cec4'], slate: ['#73747a', '#8f9094'], dark: ['#4b403a', '#6e5e54'], ginger: ['#b47640', '#cf9c64'], pale: ['#d2cec4', '#e2ded4'],
} as const;
type Fur = keyof typeof FUR;
const SKIN = { pink: '#d7a596', paw: '#e0bca6', pawDark: '#8d6a5c', eye: '#2a221e', glint: '#fbf4e6', nose: '#a8786c', noseDark: '#4a3a35', leaf: '#5f8a3e', leafTip: '#86a853' };
/** Which of a fur's two tones: 0 its own, 1 its tips'. */
type Tone = 0 | 1;
const furTone = (f: Fur, tone: Tone) => lin(FUR[f][tone]);
/** From one fur to another where `v` passes `edge`, over a soft hand's breadth. */
const patch = (into: T.Color, to: Fur, v: number, edge: number, tone: Tone, soft = 0.08) => into.lerp(furTone(to, tone), sstep(v, edge - soft, edge + soft));
/**
 * A coat. `body` paints a place on the body: `along` the back (1 at the shoulders, -1 at the rump),
 * `side` (-1 left to 1 right), either strayed a little by each lock, so patches end raggedly between
 * locks and softly along them. The face: its blaze (or none), its muzzle, and each cheek by its side.
 * `tuft` is the crown's: a crest (a crested guinea pig's one pale mop), a fringe over the brow, or the
 * ruff alone. `long` hangs the coat lower.
 */
type CoatLook = {
  body: (into: T.Color, along: number, side: number, tone: Tone) => void;
  blaze: Fur | null;
  muzzle: Fur;
  cheek: (side: number, from: number) => Fur;
  belly: Fur;
  ear: Fur;
  lid: string;
  nose: string;
  paw: string;
  ruff: Fur | null;
  tuft: 'crest' | 'fringe' | null;
  long?: boolean;
};
const LOOKS: Record<CuyCoat, CoatLook> = {
  // Caramel and white: a white collar and blaze between caramel cheeks and a caramel saddle.
  caramel: { body: (c, a, s, t) => patch(c.copy(furTone('caramel', t)), 'white', a + 0.12 * s, 0.3, t), blaze: 'white', muzzle: 'white', cheek: () => 'caramel', belly: 'white', ear: 'caramelDark', lid: '#9a6b45', nose: SKIN.nose, paw: SKIN.paw, ruff: 'white', tuft: null },
  // Dark chocolate all over, with the crested guinea pig's one pale mop on its crown.
  chocolate: { body: (c, _a, _s, t) => c.copy(furTone('chocolate', t)), blaze: null, muzzle: 'chocolate', cheek: () => 'chocolate', belly: 'chocolate', ear: 'chocolate', lid: '#8a6a54', nose: SKIN.noseDark, paw: SKIN.pawDark, ruff: null, tuft: 'crest' },
  // Cream, long-haired: a fringe, honey at the ears, the crown and the rump.
  cream: { body: (c, a, _s, t) => patch(c.copy(furTone('honey', t)), 'cream', a, -0.5, t, 0.2), blaze: null, muzzle: 'cream', cheek: (_s, f) => (f > 0.55 ? 'honey' : 'cream'), belly: 'cream', ear: 'honey', lid: '#cfa76f', nose: SKIN.nose, paw: SKIN.paw, ruff: null, tuft: 'fringe', long: true },
  // Silver grey: a silver saddle, slate shoulders and head and a pale muzzle.
  silver: { body: (c, a, _s, t) => patch(c.copy(furTone('silver', t)), 'slate', a, 0.45, t), blaze: null, muzzle: 'pale', cheek: () => 'slate', belly: 'pale', ear: 'slate', lid: '#a5a4a0', nose: SKIN.nose, paw: SKIN.paw, ruff: null, tuft: null },
  // Tricolour: one ginger and one dark cheek either side of a blaze, white shoulders, two patches behind.
  tricolour: {
    body: (c, a, s, t) => {
      patch(c.copy(furTone('ginger', t)), 'dark', -a - 0.75 * s, 0.32, t, 0.1);
      patch(c, 'white', a - 0.1 * s, 0.34, t);
    },
    blaze: 'white', muzzle: 'white', cheek: (s) => (s > 0 ? 'ginger' : 'dark'), belly: 'white', ear: 'dark', lid: '#6e5e54', nose: SKIN.nose, paw: SKIN.paw, ruff: 'white', tuft: null,
  },
};
/** The ponchos' cloths: the field's stepped diamond, the ground it stands on and the hem; the fringe is always cream. */
const WOVEN: Record<CuyPoncho, { field: string; ground: string; hem: string }> = {
  crimson: { field: '#a8564c', ground: '#eee3cd', hem: '#cf9f52' },
  teal: { field: '#5c8f8a', ground: '#eee3cd', hem: '#a8564c' },
  mustard: { field: '#cf9f52', ground: '#a8564c', hem: '#eee3cd' },
  charcoal: { field: '#5a5450', ground: '#cf9f52', hem: '#a8564c' },
};

/**
 * The body, in its own frame (y up, +z the shoulders, its middle over the origin at z LOAF.z): a
 * loaf, widest behind, whose top is a spine line and not a pole, so a coat laid round it parts along
 * the back (town-country's coatAt, with squarer shoulders and a high rump). `theta` runs from the
 * spine (0) round to the belly (pi) and `phi` round the plan from the shoulders (0) by the +x side.
 */
const LOAF = { z: -0.062, y: 0.112, ax: 0.108, ay: 0.112, under: 0.08, az: 0.158, spine: 0.7 };
/** Past this angle from the spine a coat hangs instead of following the body. */
const HANG = 1.42;
const pow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
function loafAt(theta: number, phi: number, out: T.Vector3) {
  const h = Math.sin(theta) ** 0.86,
    c = Math.cos(phi),
    z = LOAF.az * pow(c, 0.94) * (LOAF.spine + (1 - LOAF.spine) * h),
    k = z / LOAF.az,
    lift = 1 + 0.07 * Math.exp(-(((k + 0.42) / 0.5) ** 2)) - 0.08 * sstep(k, 0.25, 1),
    up = pow(Math.cos(theta), 0.9);
  return out.set(LOAF.ax * (1 - 0.13 * c) * pow(Math.sin(phi), 0.86) * h, LOAF.y + (up > 0 ? LOAF.ay * lift : LOAF.under) * up, LOAF.z + z);
}
const probe = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
function loafNormal(theta: number, phi: number, out: T.Vector3) {
  const e = 2e-3,
    t = Math.max(e * 2, theta);
  probe[0].copy(loafAt(t + e, phi, probe[0])).sub(loafAt(t - e, phi, probe[1]));
  probe[2].copy(loafAt(t, phi + e, probe[2])).sub(loafAt(t, phi - e, probe[1]));
  out.crossVectors(probe[0], probe[2]);
  if (out.lengthSq() < 1e-14) return out.set(0, 1, 0);
  out.normalize();
  loafAt(t, phi, probe[1]);
  if (out.x * probe[1].x + out.y * (probe[1].y - LOAF.y) + out.z * (probe[1].z - LOAF.z) < 0) out.negate();
  return out;
}
/** A point `puff` off the loaf; past HANG it hangs along `down` (the body's own way down) by (theta - HANG) x ay, splaying out a little. */
const outward = new T.Vector3();
function coatPoint(theta: number, phi: number, puff: number, down: T.Vector3, out: T.Vector3) {
  const th = Math.min(theta, HANG);
  loafNormal(th, phi, outward);
  loafAt(th, phi, out).addScaledVector(outward, puff);
  if (theta > HANG) {
    const drop = (theta - HANG) * LOAF.ay;
    out.addScaledVector(down, drop).addScaledVector(outward, 0.12 * drop);
  }
  return out;
}
/**
 * The coat's rows, from the parting down: how far round the body a row lies in its valleys and on its
 * ridges, how far each stands off the body, how much of the comb's sweep toward the rump it has, and its
 * tone in either. Two tiers of locks: the upper's (its ridges on the odd columns) runs out in tips at
 * `lip`, the skin tucks in under them, and the lower's ridges come out between them, on the even ones.
 */
type Row = { at: [number, number]; puff: [number, number]; sweep: number; tone: [number, number]; stray: number };
const COAT: Row[] = [
  { at: [0, 0], puff: [0.003, 0.003], sweep: 0, tone: [0.98, 0.98], stray: 0 },
  { at: [0.4, 0.44], puff: [0.007, 0.012], sweep: 0.1, tone: [0.96, 1.02], stray: 0 },
  { at: [0.74, 1.02], puff: [0.011, 0.016], sweep: 0.3, tone: [0.95, 1.04], stray: 0.26 },
  { at: [0.79, 1.03], puff: [0.011, 0.004], sweep: 0.3, tone: [0.92, 0.83], stray: 0.26 },
  { at: [1.34, 1.34], puff: [0.018, 0.011], sweep: 0.34, tone: [1.0, 0.92], stray: 0 },
  { at: [HANG + 0.64, HANG + 0.36], puff: [0.018, 0.012], sweep: 0.46, tone: [0.98, 0.86], stray: 0.24 },
];
function coat(out: Soup, m: T.Matrix4, look: CoatLook, seed: number, down: T.Vector3, locks: number, bare?: (theta: number, phi: number) => boolean) {
  const N = locks * 2,
    jitter = (c: number) => hash(seed + c * 7) - 0.5,
    // Locks of uneven width: a column strays from its even place, more the further down it is.
    phiOf = (r: number, c: number) => {
      const even = (TAU * c) / N,
        t = Math.min(1, r / 3),
        ph = even + (c % locks ? 0.3 * jitter(c) * (TAU / N) * t : 0),
        k = c % 2 ? 1 : 0;
      return ph + COAT[r].sweep * Math.sin(ph) * (r > 3 ? 1 - 0.3 * k : 0.7 + 0.3 * k);
    },
    rough = new T.Color(),
    tip = new T.Color();
  skin(out, m, COAT.length - 1, N, (r, c, v) => {
    const R = COAT[r], k = c % 2,
      stray = R.stray * (hash(seed + (r > 3 ? 40 : 0) + c * 13) - 0.5),
      long = look.long ? (r > 4 ? 0.12 : r > 1 && r < 4 ? 0.1 * k : 0) : 0,
      th = R.at[k] + stray + long;
    coatPoint(th, phiOf(r, c), R.puff[k] * (look.long ? 1.25 : 1), down, v);
  }, (r, c, into) => {
    const R = COAT[r], k = c % 2,
      ph = phiOf(r, c),
      a = Math.cos(ph) + 0.14 * jitter(c + 50),
      s = Math.sin(ph) + 0.1 * jitter(c + 80),
      own = 0.97 + 0.06 * hash(seed + c * 17 + 2);
    look.body(rough, a, s, 0);
    look.body(tip, a, s, 1);
    into.copy(rough).lerp(tip, (r === 2 && k) || (r === 5 && !k) ? 0.55 : r === 1 || r === 4 ? 0.2 : 0).multiplyScalar(R.tone[k] * own);
  }, {
    wrap: true,
    from: [0, LOAF.y * 0.6, LOAF.z],
    weld: (r, c) => (r ? c : Math.min(c, N - c)),
    skip: bare && ((row, col) => [0, 1].every((r) => [0, 1].every((c) => bare(COAT[row + r].at[(col + c) % 2], phiOf(row + r, (col + c) % N))))),
    lean: (r, c, n) => n.addScaledVector(loafNormal(Math.min(HANG, COAT[r].at[c % 2]), phiOf(r, c), outward), 0.55),
  });
}

/**
 * The head, in its own frame (its pivot in the neck, +z the nose): rings from the blunt nose to the
 * nape as [z, middle y, up, down, half width]. No neck: the last rings sit in the body.
 */
const HEAD: number[][] = [
  [0.1835, -0.001, 0, 0, 0],
  [0.177, 0.0, 0.032, 0.03, 0.041],
  [0.157, 0.006, 0.055, 0.046, 0.064],
  [0.12, 0.013, 0.075, 0.057, 0.082],
  [0.076, 0.017, 0.088, 0.064, 0.095],
  [0.032, 0.018, 0.092, 0.065, 0.099],
  [-0.03, 0.018, 0.071, 0.052, 0.077],
  [-0.06, 0.018, 0, 0, 0],
];
/** The head's surface at ring position u (0 the nose to 7 the nape) and angle v from its top. */
function headAt(u: number, v: number, out: T.Vector3) {
  const i = Math.min(HEAD.length - 2, Math.max(0, Math.floor(u))),
    f = u - i,
    ring = HEAD[i].map((p1, k) => {
      // Catmull-Rom through the rings, so features may sit between them.
      const p0 = HEAD[Math.max(0, i - 1)][k], p2 = HEAD[i + 1][k], p3 = HEAD[Math.min(HEAD.length - 1, i + 2)][k];
      return f === 0 ? p1 : 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
    }),
    s = Math.sin(v),
    c = Math.cos(v);
  return out.set(ring[4] * pow(s, 0.88), ring[1] + (c > 0 ? ring[2] : ring[3]) * pow(c, 0.9), ring[0]);
}
function headNormal(u: number, v: number, out: T.Vector3) {
  const e = 0.02;
  probe[0].copy(headAt(u + e, v, probe[0])).sub(headAt(u - e, v, probe[1]));
  probe[2].copy(headAt(u, v + e, probe[2])).sub(headAt(u, v - e, probe[1]));
  out.crossVectors(probe[0], probe[2]).normalize();
  headAt(u, v, probe[1]);
  if (out.x * probe[1].x + out.y * (probe[1].y - 0.01) + out.z * (probe[1].z - 0.06) < 0) out.negate();
  return out;
}
/** The face's rings (places in HEAD) and, at each, half the blaze's angle: wide at the nose, narrow at the crown. */
const RINGS = [0, 1, 2, 3.1, 4.5, 6],
  BLAZE = [1.4, 1.3, 0.85, 0.46, 0.35, 0.36];
/** The head's columns: the top's middle, the blaze's soft edge (two of them, close), two down the cheek, the jowl, the chin. */
const headColumn = (r: number, c: number) => {
  const k = c <= 6 ? c : 12 - c, b = BLAZE[r];
  return (c <= 6 ? 1 : -1) * [0, b - 0.06, b + 0.07, Math.max(b + 0.2, 1.0), Math.max(b + 0.35, 1.6), 2.25, Math.PI][k];
};
function headOf(out: Soup, m: T.Matrix4, look: CoatLook, seed: number, shut: boolean) {
  skin(out, m, RINGS.length - 1, 12, (r, c, v) => headAt(RINGS[r], headColumn(r, c), v), (r, c, into) => {
    const k = c <= 6 ? c : 12 - c, from = r / 5;
    if (r === 5 && look.ruff) into.copy(furTone(look.ruff, 0));
    else if (r < 2 && (k > 2 || look.blaze)) into.copy(furTone(look.muzzle, 0));
    else if (r < 1 || k > 4) into.copy(furTone(look.muzzle, 0));
    else into.copy(furTone(k < 2 && look.blaze ? look.blaze : look.cheek(c <= 6 ? 1 : -1, from), 0));
    into.multiplyScalar((k > 4 ? 0.84 : 1) * mix(1.03, 0.94, from));
  }, { wrap: true, from: [0, 0.01, 0.06], weld: (r, c) => (r ? c : 0) });
  // The nose: a small soft triangle at the tip.
  skin(out, m, 1, 6, (r, c, v) => {
    const a = (TAU * c) / 6;
    if (r) v.set(Math.sin(a) * 0.018 * (1 + 0.3 * Math.cos(a)), 0.014 + Math.cos(a) * 0.012, 0.177 - 0.006 * Math.cos(a));
    else v.set(0, 0.016, 0.1885);
  }, look.nose, { wrap: true, from: [0, 0.013, 0.16], weld: poles(1, true) });
  const at = new T.Vector3(), n = new T.Vector3(), x = new T.Vector3(), y = new T.Vector3(), frame = new T.Matrix4();
  for (const s of [-1, 1]) {
    // The eye: a dark dome in a soft lid with one glint, looking out and a little up and forward; shut, a curved lash on the lid.
    headAt(2.9, s * 1.04, at);
    headNormal(2.9, s * 1.04, n);
    x.set(0, 1, 0).cross(n).normalize();
    y.crossVectors(n, x);
    const eye = m.clone().multiply(frame.makeBasis(x, y, n).setPosition(at));
    skin(out, eye, 2, 8, (r, c, v) => {
      const a = (TAU * (c + 0.5)) / 8, q = [0.0225, 0.0172, 0][r];
      v.set(Math.sin(a) * q, Math.cos(a) * q * 0.96, [-0.003, 0.0045, 0.0112][r]);
    }, '#000000', {
      wrap: true, from: [0, 0, -0.03], weld: (r, c) => (r === 2 ? 0 : c),
      lean: (r, c, k) => r === 1 && k.lerp(v1.set(Math.sin((TAU * (c + 0.5)) / 8), Math.cos((TAU * (c + 0.5)) / 8), 0.9).normalize(), 0.5),
      cell: (row, _col, into) => {
        into.copy(lin(row && !shut ? SKIN.eye : look.lid));
        // (Shut, the lid is nearly the cheek's own colour: a pale one on a dark face looks like a blank eye.)
        if (shut) into.lerp(furTone(look.cheek(s, 0.5), 0), 0.65);
      },
    });
    if (shut)
      skin(out, eye, 1, 4, (r, c, v) => {
        const u = c / 2 - 1;
        v.set(u * 0.0175, -0.002 - 0.006 * (1 - u * u) - r * 0.0062 * (1.25 - u * u), 0.0135 - 0.006 * u * u - r * 0.0015);
      }, SKIN.eye, { from: [0, 0, -0.03] });
    else
      skin(out, eye, 1, 2, (r, c, v) => v.set(0.0005 + (c === 1 ? (r ? 0.003 : 0.0038) : c * 0.0034), 0.0038 + r * 0.0068 - (c === 1 ? (r ? -0.0012 : 0.0012) : 0), 0.0122), SKIN.glint, { from: [0, 0, -0.03], lean: (_r, _c, k) => k.set(0, 0.4, 1) });
    // The ear: a soft rose petal set low behind the eye, its back up, drooping out and a little forward.
    headAt(4.25, s * 1.12, at);
    const long = new T.Vector3(s * 0.76, shut ? -0.7 : -0.56, 0.16).normalize(),
      under = new T.Vector3(s * -0.45, -0.5, 0.72);
    under.addScaledVector(long, -under.dot(long)).normalize();
    skin(out, m.clone().multiply(frame.makeBasis(x.crossVectors(long, under), long, under).setPosition(at)), 2, 8, (r, c, v) => {
      const a = (TAU * c) / 8, up = -Math.cos(a), px = Math.sin(a) * 0.031 * (1 - 0.3 * Math.max(0, -up)), py = 0.021 + up * (up > 0 ? 0.036 : 0.033);
      if (r === 1) v.set(px, py, 9 * px * px + 0.011 * Math.max(0, up) ** 2);
      else v.set(0, 0.023, r ? -0.0085 : 0.0);
    }, (r, c, into) => into.copy(r ? furTone(look.ear, r === 2 ? 0 : 1) : lin(SKIN.pink)).multiplyScalar(r === 1 ? (c > 1 && c < 7 ? 1.0 : 0.84) : 0.95), { wrap: true, from: [0, 0.023, -0.004], weld: (r, c) => (r === 1 ? c : 0) });
  }
  // The crown's tuft: a crest's pale mop, its locks falling all round and long over the brow, or a fringe over it.
  if (look.tuft === 'crest')
    skin(out, m, 2, 18, (r, c, v) => {
      const a = (TAU * (c + (r > 1 ? 0.5 * (hash(seed + c) - 0.5) : 0))) / 18, ahead = 0.5 + 0.5 * Math.cos(a), h = hash(seed + c * 3),
        reach = r === 0 ? 0 : r === 1 ? 0.024 : (c % 2 ? 0.05 + 0.02 * h : 0.032) * mix(0.72, 1.3, ahead ** 1.5),
        u = 4.05 - (Math.cos(a) * reach) / 0.045,
        w = (Math.sin(a) * reach) / 0.1;
      headAt(u, w, v).addScaledVector(headNormal(u, w, n), [0.017, 0.0135, 0.003][r]);
    }, (r, c, into) => into.copy(furTone('cream', r === 2 ? 1 : 0)).multiplyScalar(r === 1 ? 0.99 : r === 2 && c % 2 === 0 ? 0.92 : 1.05), { wrap: true, from: [0, 0.03, 0.03], weld: (r, c) => (r ? c : 0) });
  else if (look.tuft === 'fringe')
    skin(out, m, 2, 12, (r, c, v) => {
      const e = c / 6 - 1, k = c % 2, h = hash(seed + c * 5), // e: -1 .. 1 across the brow
        u = r === 0 ? 4.9 - 1.5 * e * e + (k ? 0.25 : -0.1) : r === 1 ? 3.75 - 0.45 * e * e : 2.95 + 0.25 * e * e - (k ? 0.45 + 0.35 * h : -0.15),
        w = (e + (r === 2 ? 0.12 * (h - 0.5) : 0)) * [0.62, 0.8, 0.95][r];
      headAt(u, w, v).addScaledVector(headNormal(u, w, n), [0.001, 0.012, 0.005][r] * (r === 1 ? 1 - 0.7 * e * e : 1));
    }, (r, c, into) => into.copy(furTone(r ? 'cream' : 'honey', r === 2 ? 1 : 0)).multiplyScalar([1, 1.03, c % 2 ? 1.05 : 0.93][r]), { from: [0, 0, 0] });
}
/** The ruff: a cape of locks from the crown and the cheeks back over the shoulders, where the head meets the coat. */
function ruff(out: Soup, m: T.Matrix4, look: CoatLook, seed: number) {
  const C = 16, span = 2.2,
    vOf = (c: number) => -span + (2 * span * (c + (c % 2 ? (hash(seed + c * 3) - 0.5) * 0.5 : 0))) / C;
  skin(out, m, 1, C, (r, c, v) => {
    const a = vOf(c), k = c % 2;
    headAt(r ? 4.7 : 4.62 + (k ? 0.36 : -0.1) + 0.3 * (hash(seed + c * 19) - 0.5), a, v);
    const f = r ? 1.09 + 0.02 * k : 1.006;
    v.set(v.x * f, 0.018 + (v.y - 0.018) * (r ? f + 0.03 - 0.02 * k : f), v.z - (r ? 0.05 + (k ? 0.03 + 0.03 * hash(seed + c * 11) : 0) : 0));
  }, (r, c, into) => {
    const a = vOf(c), f: Fur = look.ruff ?? (Math.abs(a) < 0.36 && look.blaze ? look.blaze : look.cheek(Math.sign(a) || 1, 1));
    into.copy(furTone(f, 0)).lerp(furTone(f, 1), r * (c % 2) * 0.6).multiplyScalar(r && c % 2 === 0 ? 0.9 : 0.99);
  }, { from: [0, 0.01, 0.03] });
}

/** The poncho on the back: how far along the spine its front and rear corners reach, where its side corners hang, and how many squares each way it is woven in. */
const CLOTH = { front: 0.98, rear: -0.86, across: -0.12, side: HANG + 0.12, puff: 0.026, cells: 8 };
/** Whether the cloth covers a place on the coat. */
const covered = (theta: number, phi: number) => {
  const a = Math.cos(phi), x = a > CLOTH.across ? (a - CLOTH.across) / (CLOTH.front - CLOTH.across) : (CLOTH.across - a) / (CLOTH.across - CLOTH.rear);
  return x + theta / CLOTH.side < (a > CLOTH.across ? 0.86 : 0.98);
};
/**
 * The poncho: a square of cloth laid as a soft diamond over the back, its corners at the nape, the
 * rump and either flank, woven square by square: a plain hem, a ground, and on it one stepped diamond
 * (the plaza's own figure) round a small one. A cream fringe finishes it and a rolled collar holds it.
 */
function poncho(out: Soup, m: T.Matrix4, neck: T.Matrix4, cloth: CuyPoncho, down: T.Vector3, seed: number, on?: (x: number, y: number, proud: number, v: T.Vector3) => unknown) {
  const W = WOVEN[cloth], N = CLOTH.cells, mid = (N - 1) / 2;
  /** The cloth at (p, q), each -1..1 along its own two edges: (1, 1) the front corner, (-1, -1) the rear. */
  const at = (p: number, q: number, proud: number, v: T.Vector3) => {
    const x = (p + q) / 2, y = (p - q) / 2, fold = 0.004 * Math.sin(5.5 * x + seed) * Math.abs(y) * 2;
    if (on) return on(x, y, proud + fold, v);
    const along = Math.min(0.995, Math.max(-0.995, CLOTH.across + x * (x > 0 ? CLOTH.front - CLOTH.across : CLOTH.across - CLOTH.rear)));
    return coatPoint(Math.abs(y) * CLOTH.side, (y < 0 ? -1 : 1) * Math.acos(along), CLOTH.puff + proud + fold, down, v);
  };
  const from: V3 = [0, LOAF.y * 0.5, LOAF.z], course = (i: number) => (2 * i) / N - 1;
  skin(out, m, N, N, (r, c, v) => at(course(r), course(c), 0, v), '#000000', {
    from,
    cell: (row, col, into) => {
      const hem = row === 0 || col === 0 || row === N - 1 || col === N - 1, d = Math.abs(row - mid) + Math.abs(col - mid);
      into.copy(lin(hem || d < 1.5 ? W.hem : d < 3.5 ? W.field : W.ground));
    },
  });
  // The fringe: short fat tassels all round, hanging a little below the hem.
  const T4 = 4 * N, rim = (k: number, o: number): [number, number] => {
    const i = ((k % T4) + T4) % T4, e = Math.floor(i / N), f = -1 + (2 * (i % N)) / N;
    return e === 0 ? [o, -f] : e === 1 ? [-f, -o] : e === 2 ? [-o, f] : [f, o];
  };
  skin(out, m, 1, T4, (r, c, v) => at(...rim(c, r ? (c % 2 ? 1.2 : 1.03) : 0.99), r ? -0.01 : -0.001, v), (r, c, into) => into.copy(lin('#eadfc8')).multiplyScalar(r ? (c % 2 ? 1 : 0.88) : 0.86), { wrap: true, from });
  // The collar: a rolled band round the neck.
  const S = 10, ring = new T.Vector3();
  skin(out, neck, 2, S, (r, c, v) => {
    const t = -1.5 + r * 1.55, a = (TAU * c) / S;
    headAt(5.35, a, ring);
    v.set(ring.x * (1.02 + 0.075 * Math.cos(t)), 0.018 + (ring.y - 0.018) * (1.02 + 0.09 * Math.cos(t)), ring.z - 0.014 + 0.0145 * Math.sin(t));
  }, W.hem, { wrap: true, from: [0, 0.018, -0.03] });
}

/** A paw: where it stands and how it is turned, the hind ones longer; `hip`, where its leg leaves the coat (none where no leg shows). */
type Foot = { at: V3; turn: V3; hind: boolean; hip?: V3 };
const feetAt = (front: V3, hind: V3, yaw = 0.18): Foot[] =>
  [-1, 1].flatMap((s) => [
    { at: [s * front[0], front[1], front[2]] as V3, turn: [0, s * yaw, 0] as V3, hind: false, hip: [s * (front[0] - 0.004), 0.075, front[2] - 0.028] as V3 },
    { at: [s * hind[0], hind[1], hind[2]] as V3, turn: [0, s * (yaw + 0.12), 0] as V3, hind: true, hip: [s * (hind[0] - 0.014), 0.075, hind[2] - 0.006] as V3 },
  ]);
/** A small soft paw, its sole at its own origin. */
function paw(out: Soup, m: T.Matrix4, hind: boolean, tone: string) {
  const [w, h, l] = hind ? [0.021, 0.026, 0.037] : [0.0195, 0.026, 0.028];
  skin(out, m, 2, 5, (r, c, v) => {
    const a = (TAU * c) / 5, k = [0, 1, 0.86][r];
    v.set(Math.sin(a) * w * 1.05 * k, [h, h * 0.44, 0.001][r], 0.012 + Math.cos(a) * l * k);
  }, (r, _c, into) => into.copy(lin(tone)).multiplyScalar([1.02, 1, 0.82][r]), { wrap: true, from: [0, h * 0.4, 0.012], weld: poles(2, true) });
}
/** A short furry leg from the hip to the paw. */
function leg(out: Soup, hip: V3, foot: T.Vector3, hind: boolean, paint: (into: T.Color) => unknown) {
  const a = new T.Vector3(...hip), d = foot.clone().sub(a), side = new T.Vector3(1, 0, 0), front = new T.Vector3().crossVectors(side, d).normalize();
  skin(out, null, 1, 5, (r, c, v) => {
    const g = (TAU * c) / 5, rad = r ? 0.0192 : hind ? 0.037 : 0.03;
    v.copy(a).addScaledVector(d, r).addScaledVector(side, Math.sin(g) * rad).addScaledVector(front, Math.cos(g) * rad);
  }, (r, _c, into) => (paint(into), into.multiplyScalar(0.84 + 0.1 * r)), { wrap: true, from: a.clone().addScaledVector(d, 0.5).toArray() as V3 });
}
/** A few broad blades of green on the ground round `at`, their ends in a mouth. */
function greens(out: Soup, at: T.Vector3, seed: number) {
  for (let i = 0; i < 4; i++) {
    const a = -1.2 + i * 0.78 + 0.3 * hash(seed + i), l = 0.1 + 0.02 * hash(seed + i * 5);
    skin(out, place([at.x, 0.013 + 0.005 * (i % 2), at.z], [0, a, 0]), 2, 2, (r, c, v) => v.set((c - 1) * [0.007, 0.0165, 0.0][r], (c === 1 ? 0.007 : 0) * (r < 2 ? 1 : 0), (r / 2) * l), (r, _c, into) => into.copy(lin(SKIN.leaf)).lerp(lin(SKIN.leafTip), r * 0.42), { from: [0, -1, 0.05] });
  }
}

/** A cuy's own coat: which side its patches fall on, how far back its collar runs. */
function lookOf(name: CuyCoat, seed: number): CoatLook {
  const kind = LOOKS[name], sided = hash(seed * 11 + 3) < 0.5 ? -1 : 1, shift = (hash(seed * 13 + 5) - 0.5) * 0.26;
  return { ...kind, body: (into, a, s, t) => kind.body(into, a + shift, s * sided, t), cheek: (s, f) => kind.cheek(s * sided, f) };
}
/** What every cuy ends with: nothing through the ground, its foot shade, and a tone of its own. */
function finish(out: Soup, seed: number) {
  for (let i = 1; i < out.p.length; i += 3) if (out.p[i] < 0.003) out.p[i] = 0.003;
  footShade(out, 0.74, 0.085);
  const own = 0.95 + 0.08 * hash(seed * 17 + 9);
  for (let i = 0; i < out.c.length; i++) out.c[i] *= own;
  return out;
}
/**
 * A cuy on its four feet, standing, nibbling with its head down or asleep. The legs are the last of its
 * triangles, so a herd can move them (`legs`, what app/cuy-herd.ts steps with).
 */
function buildCuy(name: CuyCoat, pose: Exclude<CuyPose, 'upright'>, cloth: CuyPoncho | null, seed: number, locks: number) {
  const out = soup(), look = lookOf(name, seed),
    j = (n: number) => hash(seed * 7 + n) - 0.5, // the animal's own small differences
    [at, turn, size, neck, nod, feet]: [V3, V3, V3 | number, V3, V3, Foot[]] =
      pose === 'nibble' ? [[0, -0.004, 0], [0.07, 0, 0], 1, [0, 0.092, 0.07], [0.42, 0.25 * j(1), 0.1 * j(2)], feetAt([0.064, 0, 0.08], [0.09, 0, -0.108])]
      : pose === 'sleep' ? [[0, -0.012, 0], [0.02, 0, 0], [1.07, 0.84, 1], [0.004, 0.062, 0.076], [0.1, 0.42 * (hash(seed) < 0.5 ? -1 : 1), 0.12 * j(2)], feetAt([0.05, 0, 0.12], [0.1, 0, -0.1], 0.3).map((f) => ({ ...f, hip: undefined }))]
      : [[0, 0, 0], [0, 0, 0], 1, [0, 0.124, 0.064], [0.04 + 0.12 * j(1), 0.3 * j(2), 0], feetAt([0.062, 0, 0.088], [0.09, 0, -0.108])],
    body = place(at, turn, size),
    head = place(neck, nod),
    down = new T.Vector3(0, -1, 0).applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...turn, 'YXZ')).invert());
  coat(out, body, look, seed * 101, down, locks, cloth ? covered : undefined);
  // Its underside, in the coat's shade: nobody sees it, but without it its shadow would have a hole in it.
  skin(out, body, 1, 7, (r, c, v) => {
    const a = (TAU * c) / 7;
    v.set(Math.sin(a) * 0.134 * r, 0.112, LOAF.z + Math.cos(a) * 0.194 * r);
  }, (_r, _c, into) => into.copy(furTone(look.belly, 0)).multiplyScalar(0.5), { wrap: true, from: [0, 0.2, LOAF.z], weld: poles(1, true) });
  const skull = corners(out);
  headOf(out, head, look, seed * 53 + 7, pose === 'sleep');
  const cape = corners(out);
  if (cloth) poncho(out, body, head, cloth, down, seed);
  else ruff(out, head, look, seed * 53 + 7);
  const all = corners(out);
  if (pose === 'nibble') greens(out, new T.Vector3(0, -0.02, 0.17).applyMatrix4(head), seed);
  const legs = feet.map((f) => {
    const m = place(f.at, f.turn), from = out.p.length / 3;
    if (f.hip) leg(out, f.hip, new T.Vector3(0, 0.014, 0).applyMatrix4(m), f.hind, (into) => look.body(into, f.hind ? -0.7 : 0.8, Math.sign(f.at[0]), 0));
    const foot = out.p.length / 3;
    paw(out, m, f.hind, look.paw);
    return { at: f.at, hip: f.hip ?? f.at, from, foot, to: out.p.length / 3 };
  });
  finish(out, seed);
  // Its head turns on its neck, what lies over the neck going along less and less toward the shoulders; and its body rolls over its paws.
  const own = head.clone().invert(),
    along = (x: number, y: number, z: number) => v0.set(x, y, z).applyMatrix4(own).z;
  return {
    soup: out,
    legs,
    joints: {
      head: joint(out, neck, [skull, cape], [cape, all, (x, y, z) => (cloth ? 0.75 * sstep(along(x, y, z), -0.05, 0) : sstep(along(x, y, z), -0.075, 0.03))]),
      body: joint(out, [0, 0.03, LOAF.z], [0, all, (_x, y) => sstep(y, 0.02, 0.1)]),
    },
  };
}
/**
 * One that stays, to be moved in the mesh it is drawn in (app/cuy-company.ts): its geometry, every corner a
 * vertex once but none shared by two that go differently far with one of its joints; and its joints, by vertex.
 */
export type Stayer = { name: 'cuy' | 'alpaca' | 'penguin' | 'macaw'; geometry: T.BufferGeometry; joints: Record<string, Joint>; scale: number };
/**
 * A leg of a cuy that walks: where its paw stands (in the cuy's own frame), and its vertices in the
 * mesh from the `from`th on: where each is at rest (`rest`, x y z) and whether it goes with the paw
 * (`goes`, 1) or stays at the hip (0).
 */
export type CuyLeg = { at: V3; from: number; rest: Float32Array; goes: Uint8Array };
/** Its head, on its neck: its vertices from the `from`th on, where each is at rest and what it faces there (`lit`). */
export type CuyHead = Joint & { from: number; rest: Float32Array; lit: Float32Array };
/** A walking cuy's geometry, its legs and its head in it: every corner a vertex once, but none shared by two legs, by a leg and the body, by what goes with a paw and what stays at its hip, or by two that go differently far with its head. */
function onLegs({ soup: s, legs, joints: { head } }: ReturnType<typeof buildCuy>, geometryOf: (s: Soup) => T.BufferGeometry) {
  const part = Uint8Array.from(head.goes, (w) => (w ? 32 + Math.round(200 * w) : 0));
  legs.forEach(({ at, hip, from, foot, to }, k) => {
    const d = [at[0] - hip[0], 0.014 - hip[1], at[2] - hip[2]], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    for (let i = from; i < to; i++) part[i] = 2 + 2 * k + (i >= foot || ((s.p[i * 3] - hip[0]) * d[0] + (s.p[i * 3 + 1] - hip[1]) * d[1] + (s.p[i * 3 + 2] - hip[2]) * d[2]) / l > 0.5 ? 1 : 0);
  });
  const { geometry, first } = weldedApart(geometryOf(s), part),
    [rest, lit] = ['position', 'normal'].map((key) => geometry.getAttribute(key).array as Float32Array),
    turns = Array.from(first, (c, v) => (head.goes[c] ? v : -1)).filter((v) => v >= 0),
    [a, b] = [turns[0], turns[turns.length - 1] + 1];
  return {
    geometry,
    // (All that turns lies together too, just before the legs.)
    head: { at: head.at, from: a, rest: rest.slice(a * 3, b * 3), lit: lit.slice(a * 3, b * 3), goes: Float32Array.from(first.subarray(a, b), (c) => head.goes[c]) } as CuyHead,
    // (The legs are the last of its corners, one after the other, and so are their vertices.)
    legs: legs.map(({ at }, k): CuyLeg => {
      const mine = first.map((c) => part[c] >> 1).reduce((all: number[], of, v) => (of === k + 1 ? [...all, v] : all), []),
        [from, to] = [mine[0], mine[0] + mine.length];
      return { at, from, rest: rest.slice(from * 3, to * 3), goes: Uint8Array.from(first.subarray(from, to), (c) => part[c] & 1) };
    }),
  };
}
/**
 * A cuy sat up on its haunches, 0.41 tall: a pear of a body, its belly pale and smooth before and its
 * coat combed down its back and sides in the same two tiers, soft thighs, and its paws at its chest.
 */
function buildUpright(name: CuyCoat, seed: number): Jointed {
  const out = soup(), look = lookOf(name, seed), s0 = seed * 101,
    j = (n: number) => hash(seed * 7 + n) - 0.5,
    N = 20,
    // From the neck down: its height, its middle's z, its half width, its depth before and behind, and the coat's tone.
    B: [number, number, number, number, number, number][] = [[0.3, 0.03, 0.06, 0.055, 0.06, 0.94], [0.235, 0.02, 0.096, 0.08, 0.09, 1], [0.15, 0.008, 0.11, 0.094, 0.114, 1.03], [0.147, 0.008, 0.107, 0.094, 0.11, 0.86], [0.085, 0.0, 0.112, 0.092, 0.132, 0.98], [0.02, -0.01, 0.1, 0.06, 0.142, 0.95]];
  skin(out, null, 5, N, (r, c, v) => {
    const a = (TAU * c) / N, back = sstep(-Math.cos(a), -0.55, 0), k = c % 2, [y, z, w, f, b] = B[r],
      upper = r === 2 || r === 3, ridge = r > 3 ? 1 - k : k,
      out_ = back * (r === 3 ? (k ? 0 : 0.009) : 0.004 + 0.009 * ridge) + (r === 5 ? 0.006 * back * ridge : 0),
      drop = back * (upper ? (k ? -0.045 - 0.03 * hash(s0 + c * 13) : 0.02) : r === 5 ? (ridge ? -0.012 : 0.022) : 0);
    v.set(Math.sin(a) * (w + out_), Math.max(0.004, y + drop), z + Math.cos(a) * ((Math.cos(a) > 0 ? f : b) + out_));
  }, (r, c, into) => {
    const a = (TAU * c) / N, along = mix(0.95, -0.7, (0.3 - B[r][0]) / 0.29) + 0.12 * (hash(s0 + c * 7) - 0.5);
    look.body(into, along, Math.sin(a), r === 2 && c % 2 ? 1 : 0);
    into.lerp(furTone(look.belly, 1), 0.94 * sstep(Math.cos(a), 0.25, 0.7)).multiplyScalar(mix(1, B[r][5], sstep(-Math.cos(a), -0.4, 0.2)) * (r === 5 ? 0.9 : 1));
  }, { wrap: true, from: [0, 0.15, 0] });
  const neck: V3 = [0, 0.292, 0.034], skull = corners(out);
  headOf(out, place(neck, [-0.04 + 0.1 * j(1), 0.35 * j(2), 0]), look, seed * 53 + 7, false);
  const hips = corners(out), arms: Run[] = [];
  for (const s of [-1, 1]) {
    // The thigh, the long foot under it, and the arm with its paw drawn up.
    blob(out, null, [s * 0.078, 0.06, 0.03], [0.051, 0.06, 0.066], (_x, y, z, into) => {
      look.body(into, -0.75, s, 0);
      into.multiplyScalar(mix(0.86, 1.02, sstep(y, -0.6, 0.4)) * (z > 0.6 ? 1.03 : 1));
    }, [-0.3, s * 0.3, 0], 7, 3);
    paw(out, place([s * 0.08, 0, 0.064], [0, s * 0.3, 0]), true, look.paw);
    const m = place([s * 0.031, 0.18, 0.115], [0.75, -s * 0.35, 0]), arm = corners(out);
    leg(out, [s * 0.068, 0.222, 0.06], new T.Vector3(0, 0.012, 0).applyMatrix4(m), false, (into) => look.body(into, 0.8, s, 0));
    paw(out, m, false, look.paw);
    arms.push([arm, corners(out)]);
  }
  finish(out, seed);
  // Its paws, up to its face and down again; its head; and it all from its haunches up.
  return { soup: out, joints: { paws: joint(out, [0, 0.222, 0.06], ...arms), head: joint(out, neck, [skull, hips]), body: joint(out, [0, 0.05, 0], [0, corners(out), (_x, y) => sstep(y, 0.05, 0.22)]) } };
}

/* ------------------------------------------------------------------ */
/* The supporting cast                                                 */
/* ------------------------------------------------------------------ */
const UP = new T.Vector3(0, 1, 0);
/**
 * A smooth bright eye lying on a head: its middle at `at` on the skin, looking along `look`, `r` round.
 * The dome's sides run on under the skin, so on an uneven cheek it is still round and none of it
 * stands off; one glint lies on it.
 */
function bead(out: Soup, m: T.Matrix4 | null, at: V3, look: V3, r: number, tone: string, glint = 0.3) {
  const n = new T.Vector3(...look).normalize(), x = new T.Vector3(0, 1, 0).cross(n).normalize(), y = new T.Vector3().crossVectors(n, x),
    f = new T.Matrix4().makeBasis(x, y, n).setPosition(...at);
  if (m) f.premultiply(m);
  const on = (px: number, py: number, over: number, v: T.Vector3) => v.set(px * r, py * r, r * (0.75 * (1 - Math.hypot(px, py)) + over));
  skin(out, f, 1, 7, (row, c, v) => {
    const a = (TAU * c) / 7, q = row ? 0 : 1.15;
    on(Math.sin(a) * q, Math.cos(a) * q, 0, v);
  }, tone, { wrap: true, from: [0, 0, -r], weld: (row, c) => (row ? 0 : c), lean: (row, c, k) => !row && k.set(Math.sin((TAU * c) / 7), Math.cos((TAU * c) / 7), 0.4) });
  if (glint) skin(out, f, 1, 1, (row, c, v) => on(0.08 + c * glint, 0.2 + row * glint, 0.06, v), SKIN.glint, { from: [0, 0, -r] });
}
/** A petal two-sided leaf (an ear, a flipper): a rim of `rim` points round a middle before and one behind, `inside` the tone of its front. */
function petal(out: Soup, m: T.Matrix4, rim: V3[], front: V3, back: V3, inside: string, tone: string) {
  const n = rim.length;
  skin(out, m, 2, n, (r, c, v) => v.set(...(r === 1 ? rim[c] : r ? back : front)), (r, _c, into) => into.copy(lin(r ? tone : inside)), { wrap: true, from: [(front[0] + back[0]) / 2, (front[1] + back[1]) / 2, (front[2] + back[2]) / 2], weld: (r, c) => (r === 1 ? c : 0) });
}
/**
 * One ring of a body or a limb: its middle's height and place along z, the way the body runs there
 * (radians up from +z; a leg's runs down), its half width, and how far it reaches over (toward the
 * back, or before, for a leg) and under its middle.
 */
type Ring = [number, number, number, number, number, number];
/** Fleece over a body: soft swellings, `rows` of them along it and `round` to a ring, standing out by `amp`. */
type Wool = { round: number; rows: number; amp: number; seed: number };
/**
 * A body through rings, closed at an end whose ring has no width and open at one that has; `x` is its
 * middle's place across. With `wool` it swells here and there as fleece does: few, broad, low swellings
 * that run into one another, never a crease between two. They are several corners wide, and its corners
 * are lit as the smooth form they lie on is, not as the triangles between them.
 */
function through(out: Soup, m: T.Matrix4 | null, rings: Ring[], cols: number, tone: (r: number, c: number, into: T.Color) => unknown, o: { wool?: Wool; x?: number } = {}) {
  const R = rings.length - 1, w = o.wool,
    shut = (r: number) => rings[r][3] === 0,
    /** Column `u` of a ring: how far round it from its top (a woolly one's columns are closer there, and every other row's half a column on). */
    angle = (u: number) => (TAU * u) / cols - (w ? 0.32 * Math.sin((TAU * u) / cols) : 0),
    on = (r: number, c: number) => c + (w ? 0.5 * (r % 2) : 0),
    /** A place on the body (`r` rings along it, on a smooth line through them, `u` columns round), `l` off its skin. */
    spot = (r: number, u: number, l: number, v: T.Vector3) => {
      const i = Math.min(R - 1, Math.max(0, Math.floor(r))), f = r - i,
        [cy, cz, run, hw, over, under] = rings[i].map((p1, k) => {
          const p2 = rings[i + 1][k];
          if (!w || f === 0) return mix(p1, p2, f);
          const p0 = i ? rings[i - 1][k] : 2 * p1 - p2, p3 = i + 2 > R ? 2 * p2 - p1 : rings[i + 2][k];
          return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
        }),
        a = angle(u), n = Math.cos(a) * (Math.max(0, Math.cos(a) > 0 ? over : under) + l);
      return v.set((o.x ?? 0) + Math.sin(a) * (Math.max(0, hw) + l), cy + n * Math.cos(run), cz - n * Math.sin(run));
    },
    // The swellings' middles, each ring of them between those before it, all strayed; and how wide each is: as far as to the next.
    middles = Array.from({ length: w ? w.round * w.rows : 0 }, (_, i) => {
      const j = Math.floor(i / w!.round), h = (n: number) => 0.5 * (hash(w!.seed * 3.7 + i * 5.3 + n) - 0.5),
        r = ((j + 0.5 + h(1)) * R) / w!.rows, u = ((i % w!.round + 0.5 * (j % 2) + h(2)) * cols) / w!.round,
        at = spot(r, u, 0, new T.Vector3()),
        along = spot(Math.min(R, r + 0.5), u, 0, v0).distanceTo(spot(Math.max(0, r - 0.5), u, 0, v1)) * (R / w!.rows),
        across = spot(r, u + 0.5, 0, v0).distanceTo(spot(r, u - 0.5, 0, v1)) * (cols / w!.round);
      return { at, wide: SWELL.wide * along * across, tall: 0.75 + 0.5 * hash(w!.seed * 5.1 + i * 3.3) };
    }),
    /** How far the fleece stands out at a place of the body: 1 on a swelling, about 0 between them. */
    swell = (v: T.Vector3) => middles.reduce((s, q) => s + q.tall * Math.exp(-q.at.distanceToSquared(v) / q.wide), 0) - SWELL.low,
    /** The woolly body's own surface. */
    fleece = (r: number, u: number, v: T.Vector3) => {
      const s = swell(spot(r, u, 0, v));
      spot(r, u, w!.amp * s, v);
      return s;
    },
    high: number[] = [];
  // Wound outward from its own middle line, ring by ring: a bent body's outside is not away from any one point.
  const part = soup();
  skin(part, null, R, cols, (r, c, v) => {
    if (!w || shut(r)) return spot(r, on(r, c), 0, v);
    high[r * cols + c] = fleece(r, on(r, c), v);
  }, (r, c, into) => {
    tone(r, c, into);
    if (w) into.multiplyScalar(mix(0.955, 1.02, sstep(high[r * cols + c] ?? 0.4, -0.1, 0.9)));
  }, {
    wrap: true,
    brick: !!w,
    weld: (r, c) => (shut(r) ? 0 : c),
    lean: (r, c, n) => {
      if (!w || shut(r)) return;
      // The surface's own normal, read a little less than a cell each way (finer than that the mesh cannot show).
      const u = on(r, c), [across, along, by] = probe;
      fleece(r, u + 0.4, across);
      fleece(r, u - 0.4, by);
      across.sub(by);
      fleece(Math.min(R, r + 0.4), u, along);
      fleece(Math.max(0, r - 0.4), u, by);
      by.crossVectors(across, along.sub(by)).normalize();
      n.copy(by.dot(n) < 0 ? by.negate() : by);
    },
  });
  let facing = 0;
  for (let i = 0; i < part.p.length; i += 9) {
    // The nearest ring's middle.
    let best = Infinity, by = 0, bz = 0;
    for (const k of rings) {
      const d = (part.p[i + 1] - k[0]) ** 2 + (part.p[i + 2] - k[1]) ** 2;
      if (d < best) { best = d; by = k[0]; bz = k[1]; }
    }
    facing += part.n[i] * (part.p[i] - (o.x ?? 0)) + part.n[i + 1] * (part.p[i + 1] - by) + part.n[i + 2] * (part.p[i + 2] - bz);
  }
  const order = facing < 0 ? [0, 2, 1] : [0, 1, 2], sign = facing < 0 ? -1 : 1;
  if (m) nm.getNormalMatrix(m);
  for (let i = 0; i < part.p.length; i += 9)
    for (const k of order) {
      const q = i + k * 3;
      v0.set(part.p[q], part.p[q + 1], part.p[q + 2]);
      v1.set(part.n[q] * sign, part.n[q + 1] * sign, part.n[q + 2] * sign);
      if (m) {
        v0.applyMatrix4(m);
        v1.applyMatrix3(nm).normalize();
      }
      out.p.push(v0.x, v0.y, v0.z);
      out.n.push(v1.x, v1.y, v1.z);
      out.c.push(part.c[q], part.c[q + 1], part.c[q + 2]);
    }
}
/** How broad a swelling of fleece is (squared, of the way to the next), and how much of them all is the fleece's own thickness. */
const SWELL = { wide: 0.2, low: 0.45 };
/** Fleece from `from` on in the soup, lit as fleece is: paler where it faces up, in soft shade beneath. */
function fleeceLight(s: Soup, from: number, top: string) {
  for (let i = from; i < s.c.length; i += 3) {
    const up = s.n[i + 1];
    colour.setRGB(s.c[i], s.c[i + 1], s.c[i + 2]).lerp(lin(top), 0.55 * sstep(up, 0.1, 0.9)).multiplyScalar(mix(0.82, 1, sstep(up, -0.9, 0.15))).toArray(s.c, i);
  }
}

export type AlpacaTone = 'cream' | 'fawn' | 'brown';
const ALPACA: Record<AlpacaTone, { wool: string; top: string; face: string; ear: string }> = {
  cream: { wool: '#e6dac1', top: '#f6eedd', face: '#e9dcc3', ear: '#d9c7a8' },
  fawn: { wool: '#ab855f', top: '#cbab84', face: '#bd9670', ear: '#987353' },
  brown: { wool: '#6a4f3f', top: '#8b6b55', face: '#5b4539', ear: '#4f3c33' },
};
/** Where an alpaca's head sits on its neck, standing and grazing (at scale 1, on level ground), and how far its nose is down. */
const ALPACA_HEAD: Record<'standing' | 'grazing', { at: V3; pitch: number }> = { standing: { at: [0, 1.0, 0.345], pitch: 0.1 }, grazing: { at: [0, 0.166, 0.575], pitch: 1.02 } };
/** The trunk, from the rump to the shoulders; and the neck, on from them up to the head, thick with wool: one coat. */
const TRUNK: Ring[] = [[0.565, -0.432, 0, 0, 0, 0], [0.565, -0.404, 0, 0.092, 0.09, 0.1], [0.562, -0.343, 0, 0.152, 0.146, 0.155], [0.556, -0.25, 0, 0.192, 0.18, 0.186], [0.552, -0.14, 0, 0.204, 0.188, 0.196], [0.552, -0.045, 0, 0.202, 0.182, 0.2], [0.556, 0.035, 0.04, 0.202, 0.178, 0.206]],
  NECK: Record<'standing' | 'grazing', Ring[]> = {
    standing: [[0.568, 0.112, 0.18, 0.2, 0.174, 0.208], [0.616, 0.194, 0.6, 0.178, 0.152, 0.186], [0.69, 0.246, 1.02, 0.154, 0.134, 0.156], [0.77, 0.279, 1.2, 0.137, 0.123, 0.134], [0.85, 0.304, 1.28, 0.127, 0.116, 0.122], [0.915, 0.321, 1.34, 0.111, 0.103, 0.104], [0.985, 0.336, 1.36, 0.08, 0.074, 0.074]],
    grazing: [[0.565, 0.112, 0.04, 0.198, 0.17, 0.205], [0.562, 0.192, -0.1, 0.178, 0.156, 0.184], [0.546, 0.288, -0.38, 0.153, 0.138, 0.152], [0.484, 0.38, -0.75, 0.136, 0.126, 0.132], [0.4, 0.457, -0.98, 0.126, 0.118, 0.12], [0.315, 0.51, -1.1, 0.108, 0.102, 0.102], [0.231, 0.549, -1.16, 0.08, 0.075, 0.075]],
  };
const LEGS = [[-0.096, 0.14], [0.096, 0.14], [-0.102, -0.25], [0.102, -0.25]] as const;
/** Its body; returns where in the soup its coat ends (the trunk and the neck in one) and its tail does. */
function alpacaBody(out: Soup, tone: AlpacaTone, grazing: boolean, seed: number) {
  const A = ALPACA[tone], wool = lin(A.wool), down = -Math.PI / 2,
    plain = (_r: number, _c: number, into: T.Color) => into.copy(wool);
  through(out, null, [...TRUNK, ...NECK[grazing ? 'grazing' : 'standing']], 16, plain, { wool: { round: 3, rows: 5, amp: 0.05, seed } });
  const coat = corners(out);
  through(out, null, [[0.62, -0.4, -1.1, 0.04, 0.034, 0.034], [0.555, -0.437, -1.35, 0.06, 0.05, 0.05], [0.47, -0.455, -1.5, 0.044, 0.04, 0.04], [0.43, -0.457, -1.5, 0, 0, 0]], 6, plain, { wool: { round: 1, rows: 1, amp: 0.016, seed: seed + 1 } });
  const tail = corners(out);
  // Legs in wool to just above the hoof: full at the thigh, a cuff over the foot.
  for (const [x, z] of LEGS) {
    const h = z < 0 ? 1 : 0;
    through(out, null, [[0.5, z, down, 0.068, 0.084, 0.078], [0.385, z - 0.004 * h, down, 0.09, 0.093, 0.095 + 0.016 * h], [0.275, z - 0.008 * h, down, 0.077, 0.077, 0.079 + 0.008 * h], [0.17, z - 0.01 * h, down, 0.061, 0.062, 0.063], [0.085, z - 0.004 * h, down, 0.062, 0.066, 0.064], [0.052, z, down, 0.034, 0.038, 0.034]], 8, plain, { wool: { round: 2, rows: 2, amp: 0.02, seed: seed + 9 * x + 5 * z }, x });
  }
  fleeceLight(out, 0, A.top);
  // Its feet, each with two dark toes: a dent between them before.
  const TOES = [[0, 0.72], [0.21, 1.12], [0.62, 1], [1, 0.9], [1.38, 1], [1.79, 1.12]] as const;
  for (const [x, z] of LEGS)
    skin(out, null, 2, 6, (r, c, v) => {
      const [a, k] = TOES[c], f = [0.7, 0.92, 1][r];
      v.set(x + Math.sin(a * Math.PI) * k * 0.046 * f, [0.08, 0.036, 0.001][r], z + 0.012 * r * 0.5 + Math.cos(a * Math.PI) * k * 0.054 * f);
    }, (r, _c, into) => into.copy(lin(r ? '#3a302b' : A.ear)), { wrap: true, from: [x, 0.03, z] });
  return { coat, tail };
}
/** An alpaca's head, in its own frame (the pivot on its neck at the origin, its nose along +z); returns its ears: each one's corners, and its root. */
function alpacaHead(out: Soup, m: T.Matrix4, tone: AlpacaTone, seed: number) {
  const A = ALPACA[tone], from = out.c.length, face = lin(A.face), up = Math.PI / 2, ears: { run: Run; at: V3 }[] = [];
  // The woolly cap in one: the cheeks, a soft waist and the round topknot over the brow.
  through(out, m, [[-0.094, -0.014, up, 0, 0, 0], [-0.062, -0.014, up, 0.086, 0.084, 0.07], [-0.004, -0.012, up, 0.104, 0.097, 0.081], [0.052, -0.006, up, 0.088, 0.085, 0.072], [0.1, 0.004, up, 0.094, 0.086, 0.09], [0.15, 0.01, up, 0.074, 0.07, 0.074], [0.182, 0.012, up, 0, 0, 0]], 10, (r, _c, into) => into.copy(lin(A.wool)).lerp(lin(A.top), r > 3 ? 0.7 : 0), { wool: { round: 3, rows: 2, amp: 0.024, seed: seed + 4 } });
  fleeceLight(out, from, A.top);
  // The clean face: a short blunt wedge with a soft muzzle, dark nostrils and a gentle mouth.
  through(out, m, [[0.02, 0.03, 0, 0.068, 0.054, 0.064], [0.012, 0.086, 0, 0.059, 0.049, 0.055], [0.0, 0.126, 0, 0.051, 0.043, 0.046], [-0.005, 0.152, 0, 0.044, 0.036, 0.038], [-0.005, 0.166, 0, 0, 0, 0]], 8, (r, c, into) => into.copy(face).multiplyScalar(r > 2 ? (c > 2 && c < 6 ? 0.78 : 1.03) : 1));
  skin(out, m, 1, 5, (r, c, v) => {
    const a = (TAU * c) / 5;
    if (r) v.set(0, 0.008, 0.1715);
    else v.set(Math.sin(a) * 0.025, 0.009 + Math.cos(a) * 0.014, 0.1605);
  }, tone === 'brown' ? '#2f2420' : '#6d5449', { wrap: true, from: [0, 0, 0.1], weld: (r, c) => (r ? 0 : c) });
  for (const s of [-1, 1]) {
    bead(out, m, [s * 0.0484, 0.0295, 0.0877], [s, 0.6, 0.3], 0.0185, SKIN.eye);
    // Spear-shaped ears, upright and a little apart, the topknot between them.
    const ear = place([s * 0.074, 0.078, -0.03], [-0.12, s * 0.35, s * -0.4]).premultiply(m), root = corners(out);
    petal(out, ear, [[0, -0.01, 0], [0.024, 0.035, 0.004], [0.021, 0.088, 0.004], [0, 0.14, 0.0], [-0.021, 0.088, 0.004], [-0.024, 0.035, 0.004]], [0, 0.056, -0.002], [0, 0.056, -0.016], '#caa596', A.ear);
    ears.push({ run: [root, corners(out)], at: new T.Vector3().setFromMatrixPosition(ear).toArray() });
  }
  return ears;
}
/**
 * An alpaca, 1.2 to its ears. On a slope it stands along it, and its legs alone take up what is across
 * it. Its neck bends in two places, all along it: from the shoulders, and again halfway up.
 */
function buildAlpaca(tone: AlpacaTone, grazing: boolean, seed: number, [ahead, across]: Slope): Jointed {
  const out = soup(), { coat, tail } = alpacaBody(out, tone, grazing, seed), skull = corners(out),
    H = ALPACA_HEAD[grazing ? 'grazing' : 'standing'],
    [right, left] = alpacaHead(out, place(H.at, [H.pitch, grazing ? 0 : 0.3 * (hash(seed) - 0.5), 0]), tone, seed),
    rings = NECK[grazing ? 'grazing' : 'standing'],
    // Along the neck, from its root (0) to the head (1).
    [root, up] = [new T.Vector3(0, rings[1][0], rings[1][1]), new T.Vector3(0, H.at[1] - rings[1][0], H.at[2] - rings[1][1])],
    along = (x: number, y: number, z: number) => v0.set(x, y, z).sub(root).dot(up) / up.lengthSq(),
    bend = (at: number, from: number, to: number) => joint(out, [0, root.y + at * up.y, root.z + at * up.z], [0, coat, (x, y, z) => sstep(along(x, y, z), from, to)], [skull, corners(out)]),
    joints = {
      left: joint(out, left.at, left.run),
      right: joint(out, right.at, right.run),
      head: joint(out, H.at, [skull, corners(out)]),
      nape: bend(0.5, 0.1, 0.95),
      neck: bend(0, -0.1, 0.6),
      tail: joint(out, [0, 0.62, -0.38], [coat, tail, (_x, y) => sstep(y, 0.63, 0.55)]),
    };
  footShade(out, 0.8, 0.22);
  for (let i = 0; i < out.p.length; i += 3) out.p[i + 1] += ahead * out.p[i + 2] + across * out.p[i] * (1 - sstep(out.p[i + 1], 0.08, 0.4));
  for (const { at } of Object.values(joints)) at[1] += ahead * at[2];
  return { soup: out, joints };
}

export type PenguinPose = 'stand' | 'turn' | 'flap';
/**
 * A Humboldt penguin, 0.41 tall: a dark grey-brown back, a white front with the one black band that
 * loops over the breast and down each flank, a black head with a white line from the bill over the
 * eye and round to the throat, and bare pink skin at the foot of its heavy bill. Body and head are one
 * skin, its markings cut along its columns. On a slope it stands upright, and its feet lie along it.
 */
function buildPenguin(pose: PenguinPose, seed: number, [ahead, across]: Slope): Jointed {
  const out = soup(), DARK = lin('#3f3f44'), WHITE = lin('#efe9dc'),
    // From the feet up: [y, half width, half depth, middle z]; the neck is the seventh, the head the last four.
    B = [[0.02, 0.05, 0.048, -0.006], [0.06, 0.083, 0.078, -0.002], [0.135, 0.098, 0.095, 0.006], [0.205, 0.092, 0.089, 0.005], [0.243, 0.08, 0.077, 0.003], [0.272, 0.065, 0.063, 0.002], [0.304, 0.052, 0.052, 0.002], [0.338, 0.0555, 0.057, 0.008], [0.368, 0.055, 0.059, 0.01], [0.394, 0.041, 0.045, 0.007], [0.409, 0, 0, 0.004]],
    // By the angle from the breast: the band's two edges are columns of their own.
    cols = [0, 0.45, 0.82, 1.08, 1.42, 2.2, Math.PI],
    turn = pose === 'turn' ? 0.95 : pose === 'flap' ? -0.2 : 0.35 * (hash(seed) - 0.5);
  skin(out, null, 10, 12, (r, c, v) => {
    // (The head turns as one, about the neck: its eyes and its bill lie on it the same whichever way it looks.)
    const [y, w, d, z] = B[r], a = c <= 6 ? cols[c] : -cols[12 - c];
    v.set(Math.sin(a) * w, y, z - 0.002 + Math.cos(a) * d).applyAxisAngle(UP, turn * sstep(r, 5.4, 7)).z += 0.002;
  }, '#000000', {
    wrap: true, from: [0, 0.2, 0], weld: (r, c) => (r === 10 ? 0 : c),
    cell: (row, col, into) => {
      const k = col < 6 ? col : 11 - col,
        band = (k === 2 && row >= 1 && row <= 4) || (row === 4 && k < 3),
        white = row < 6 ? !band && k <= 3 : (k === 2 && row <= 8) || (row === 6 && k < 3) || (row === 8 && k === 1);
      into.copy(white ? WHITE : DARK).multiplyScalar(row < 1 ? 0.9 : 1);
    },
  });
  const nape: V3 = [0, 0.304, 0.002], head = place(nape, [0, turn, 0]), beak = corners(out), face: Run[] = [], wings: Run[] = [];
  // The bill: heavy, hooked at its tip, on bare pink skin.
  through(out, head, [[0.039, 0.0515, -0.04, 0.026, 0.022, 0.022], [0.037, 0.0725, -0.09, 0.0165, 0.016, 0.016], [0.033, 0.0955, -0.29, 0.013, 0.013, 0.012], [0.0215, 0.114, -0.84, 0, 0, 0]], 6, (r, _c, into) => into.copy(lin(r < 1 ? '#d8a093' : r === 2 ? '#6f675f' : '#35322f')));
  face.push([beak, corners(out)]);
  for (const s of [-1, 1]) {
    const eye = corners(out);
    bead(out, head, [s * 0.0463, 0.0579, 0.0352], [s, 0.081, 0.506], 0.0112, '#241f1d', 0.36);
    const arm = corners(out);
    face.push([eye, arm]);
    // The flipper: a flat paddle, dark outside and pale within, held in or out; the foot under it.
    const open = pose === 'flap' ? 1.15 : 0.16 + 0.1 * hash(seed + s);
    const wing = place([s * 0.086, 0.236, -0.004], [0.12, 0, s * open]).multiply(new T.Matrix4().makeBasis(new T.Vector3(0, 0, s), new T.Vector3(0, 1, 0), new T.Vector3(-s, 0, 0)));
    petal(out, wing, ([[0, 0.014, 0], [0.028, -0.025, 0], [0.035, -0.085, 0], [0.024, -0.142, 0], [-0.002, -0.162, 0], [-0.023, -0.115, 0], [-0.03, -0.04, 0]] as V3[]).map(([x, y, z]): V3 => [s * x, y, z]), [0, -0.07, 0.006], [0, -0.07, -0.014], '#d8d1c4', '#3f3f44');
    wings.push([arm, corners(out)]);
    skin(out, place([s * 0.042, 0, 0.034], [0, s * 0.22, 0]), 1, 6, (r, c, v) => {
      const a = (TAU * c) / 6;
      if (r) v.set(0, 0.03, -0.012);
      else v.set(Math.sin(a) * 0.031, 0.002, Math.cos(a) * 0.046);
    }, '#6e5a55', { wrap: true, from: [0, 0.005, 0], weld: (r, c) => (r ? 0 : c) });
  }
  skin(out, null, 1, 4, (r, c, v) => { // the tail
    const a = (TAU * c) / 4;
    if (r) v.set(0, 0.03, -0.125);
    else v.set(Math.sin(a) * 0.036, 0.06 + Math.cos(a) * 0.026, -0.06);
  }, '#3f3f44', { wrap: true, from: [0, 0.05, -0.07], weld: (r, c) => (r ? 0 : c) });
  footShade(out, 0.8, 0.12);
  for (let i = 0; i < out.p.length; i += 3) out.p[i + 1] += (ahead * (out.p[i + 2] - 0.034) + across * out.p[i]) * (1 - sstep(out.p[i + 1], 0.02, 0.12));
  // Either flipper from its shoulder, the head on the neck, and all of the bird as it shuffles round.
  const [right, left] = wings.map((run, i) => joint(out, [i ? 0.086 : -0.086, 0.236, -0.004], run));
  return { soup: out, joints: { left, right, head: joint(out, nape, [0, beak, (_x, y) => sstep(y, 0.266, 0.338)], ...face), whole: joint(out, [0, 0, 0], [0, corners(out)]) } };
}

export type MacawKind = 'blue' | 'scarlet';
const MACAW = {
  blue: { back: '#4f86a8', chest: '#d9a648', crown: '#7f9d5c', throat: '#3f3a36', mid: '#5b93ad', flight: '#3f6a8c', tail: '#4b7fa0', bill: '#3b3632' },
  scarlet: { back: '#b1483d', chest: '#b1483d', crown: '#b1483d', throat: '#b1483d', mid: '#d9a648', flight: '#4b7fa0', tail: '#a8443a', bill: '#e2d5bd' },
};
/**
 * A macaw on its perch (the origin, the top of the bar it grips), 0.24 above it and its tail 0.15
 * below: head and body one sleek form leaning forward, a bare white cheek, a great hooked bill, the
 * wings folded flat along its sides in broad bands of feathers, and a long tapering tail.
 */
function buildMacaw(kind: MacawKind, seed: number): Jointed {
  const out = soup(), M = MACAW[kind],
    // From the tail's root to the crown: [y, middle z, half width, front, back].
    B = [[-0.014, -0.036, 0, 0, 0], [0.012, -0.03, 0.038, 0.036, 0.028], [0.066, -0.008, 0.057, 0.053, 0.038], [0.122, 0.012, 0.057, 0.05, 0.043], [0.16, 0.026, 0.048, 0.041, 0.043], [0.192, 0.035, 0.0495, 0.044, 0.047], [0.222, 0.037, 0.041, 0.039, 0.041], [0.241, 0.033, 0, 0, 0]],
    cols = [0, 0.5, 1.15, 1.85, 2.5, Math.PI],
    turn = 0.55 * (hash(seed + 3) - 0.5);
  skin(out, null, 7, 10, (r, c, v) => {
    const a = c <= 5 ? cols[c] : -cols[10 - c], [y, z, w, f, b] = B[r], ca = Math.cos(a);
    v.set(Math.sin(a) * w, y, z - 0.036 + ca * (ca > 0 ? f : b)).applyAxisAngle(UP, turn * sstep(r, 3.4, 5)).z += 0.036;
  }, '#000000', {
    wrap: true, from: [0, 0.1, 0], weld: (r, c) => (r === 0 || r === 7 ? 0 : c),
    cell: (row, col, into) => {
      const k = col < 5 ? col : 9 - col;
      into.copy(lin((row === 4 || row === 5) && k === 1 ? '#efe7d8' : row >= 5 && k < 2 ? M.crown : row === 4 && k < 2 ? M.throat : row < 4 && k < 2 ? M.chest : M.back)).multiplyScalar(row < 1 ? 0.86 : 1);
    },
  });
  const nape: V3 = [0, 0.196, 0.036], head = place(nape, [0, turn, 0]), beak = corners(out), face: Run[] = [];
  // The bill: a deep hook over a short dark lower half.
  through(out, head, [[0.006, 0.03, 0.1, 0.0255, 0.026, 0.026], [0.007, 0.057, -0.25, 0.021, 0.0225, 0.022], [-0.01, 0.077, -1.0, 0.0145, 0.0155, 0.015], [-0.042, 0.077, -1.6, 0, 0, 0]], 6, (_r, _c, into) => into.copy(lin(M.bill)));
  blob(out, head, [0, -0.024, 0.047], [0.016, 0.0135, 0.019], '#3b3632', [0.35, 0, 0], 5, 2);
  face.push([beak, corners(out)]);
  for (const s of [-1, 1]) {
    const eye = corners(out);
    bead(out, head, [s * 0.0358, 0.0075, 0.0223], [s, 0.242, 0.939], 0.0097, '#241f1d', 0.4);
    face.push([eye, corners(out)]);
    // The wing, shoulder to tip, lying on the flank: small feathers, a middle band, the long flights.
    const S = new T.Vector3(s * 0.043, 0.168, 0.008), E = new T.Vector3(s * 0.018, -0.066, -0.078), L = E.clone().sub(S), dir = L.clone().normalize(),
      O = new T.Vector3(s, 0.12, -0.3);
    O.addScaledVector(dir, -O.dot(dir)).normalize();
    const W = new T.Vector3().crossVectors(dir, O), width = [0.004, 0.038, 0.043, 0.032, 0.002], along = [0, 0.18, 0.44, 0.76, 1];
    skin(out, null, 4, 4, (r, c, v) => {
      const e = c / 2 - 1; // -1 .. 1 across the wing, its middle standing out
      v.copy(S).addScaledVector(L, along[r]).addScaledVector(W, e * width[r]).addScaledVector(O, 0.02 * (1 - e * e) * Math.min(1, width[r] / 0.03) - 0.004 * Math.abs(e));
    }, '#000000', { from: [0, 0.08, 0], cell: (row, _col, into) => into.copy(lin(row < 1 ? M.back : row === 1 ? M.mid : M.flight)).multiplyScalar(row > 2 ? 0.92 : 1), lean: (_r, _c, n) => n.addScaledVector(O, 0.35) });
    skin(out, place([s * 0.024, 0, 0.004], [0, s * 0.12, 0]), 1, 5, (r, c, v) => { // the foot round its perch
      const a = (TAU * c) / 5;
      if (r) v.set(0, 0.02, 0);
      else v.set(Math.sin(a) * 0.0135, -0.004, Math.cos(a) * 0.024);
    }, '#6a625c', { wrap: true, from: [0, 0, 0], weld: (r, c) => (r ? 0 : c) });
  }
  // The long tail: tapering feathers hanging below the perch.
  const tail = corners(out);
  for (const [x, len, w, tone] of [[-0.015, 0.12, 0.0165, M.flight], [0.015, 0.12, 0.0165, M.flight], [0, 0.165, 0.018, M.tail]] as const)
    through(out, place([x, 0.004, -0.04], [0.36, 0, x * 4]), [[0, 0, -Math.PI / 2, w * 0.8, 0.0085, 0.0085], [-len * 0.6, 0, -Math.PI / 2, w, 0.0085, 0.0085], [-len, 0, -Math.PI / 2, 0, 0, 0]], 4, (r, _c, into) => into.copy(lin(tone)).multiplyScalar(r === 2 ? 0.9 : 1));
  // Its head, its tail, and all of it on its perch.
  return { soup: out, joints: { head: joint(out, nape, [0, beak, (_x, y) => sstep(y, 0.146, 0.192)], ...face), tail: joint(out, [0, 0.004, -0.04], [tail, corners(out)]), whole: joint(out, [0, 0, 0], [0, corners(out)]) } };
}

/* ------------------------------------------------------------------ */
/* The builders                                                        */
/* ------------------------------------------------------------------ */
export function createCuyAnimals(ctx: Pick<TownContext, 'material'>) {
  const { material } = ctx;
  function geometryOf(s: Soup) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(s.p, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(s.n, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(s.c, 3));
    return geometry;
  }
  function stayer(name: Stayer['name'], { soup: s, joints }: Jointed, scale: number): Stayer {
    const all = Object.entries(joints),
      apart = Uint32Array.from({ length: corners(s) }, (_, i) => all.reduce((n, [, { goes }]) => n * 16 + Math.round(15 * goes[i]), 0)),
      { geometry, first } = weldedApart(geometryOf(s), apart);
    return { name, geometry, joints: Object.fromEntries(all.map(([key, { at, goes }]) => [key, { at, goes: Float32Array.from(first, (c) => goes[c]) }])), scale };
  }
  return {
    /** What an animal is drawn with: its colours on its corners, and a foot shade of its own, not the buildings' (see the head of this file). */
    mesh(geometry: T.BufferGeometry) {
      const m = new T.Mesh(geometry, material('#ffffff', 'fabric'));
      m.castShadow = m.receiveShadow = true;
      m.userData.ground = true;
      return m;
    },
    /** A guinea pig: 0.47 nose to rump and 0.25 high at scale 1 (upright 0.4). `seed` varies its locks, its patches' edges and its head's turn. */
    cuy({ coat: fur = 'caramel', pose = 'stand', poncho: cloth = false, seed = 1, scale = 1 }: CuyOptions = {}) {
      return stayer('cuy', pose === 'upright' ? buildUpright(fur, seed) : buildCuy(fur, pose, cloth || null, seed, 12), scale);
    },
    /** A guinea pig that walks (app/cuy-herd.ts): standing, its coat two locks fuller, in a mesh of its own whose `legs` can step and whose `head` can turn (indexed, so that the batched mesh that takes its place has its vertices in the same order). */
    walker({ coat: fur = 'caramel', poncho: cloth = false, seed = 1, scale = 1 }: Omit<CuyOptions, 'pose'> = {}) {
      const { geometry, legs, head } = onLegs(buildCuy(fur, 'stand', cloth || null, seed, 14), geometryOf),
        root = new T.Group();
      root.scale.setScalar(scale);
      root.add(this.mesh(geometry));
      return { root, legs, head };
    },
    /** An alpaca, its back 0.74 high at scale 1, on ground that climbs by `slope`. */
    alpaca({ tone = 'cream', grazing = false, seed = 1, scale = 1, slope = [0, 0] }: { tone?: AlpacaTone; grazing?: boolean; seed?: number; scale?: number; slope?: Slope } = {}) {
      return stayer('alpaca', buildAlpaca(tone, grazing, seed, slope), scale);
    },
    /** A penguin, on ground that climbs by `slope` (its height that of the ground between its feet). */
    penguin({ seed = 1, pose = 'stand', scale = 1, slope = [0, 0] }: { seed?: number; pose?: PenguinPose; scale?: number; slope?: Slope } = {}) {
      return stayer('penguin', buildPenguin(pose, seed, slope), scale);
    },
    macaw({ kind = 'blue', seed = 1, scale = 1 }: { kind?: MacawKind; seed?: number; scale?: number } = {}) {
      return stayer('macaw', buildMacaw(kind, seed), scale);
    },
  };
}
