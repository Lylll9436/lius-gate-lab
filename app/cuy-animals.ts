import * as T from 'three';
import { hash, sstep, mix, type TownContext } from './town-shared';
import type { Kit } from './town-kit';

/* ------------------------------------------------------------------ */
/* The CUY zoo's animals: cuys, alpacas, Humboldt penguins, macaws     */
/* ------------------------------------------------------------------ */
/*
 * Every animal is one 'fabric' mesh with its colours on the vertices, in a group whose origin is on
 * the ground (the macaw's on its perch) and whose nose points along +z. Their coats are made the way
 * the Highland cows' are (town-country): smooth, overlapping drapes of hair with ragged edges over a
 * plain core, never loose cards or flat-shaded chips.
 *
 * They carry their own foot shade: batch()'s contact shade is scaled for buildings (it darkens
 * everything under 0.7), so a cuy 0.25 tall would lose a third of its colour. Each mesh is therefore
 * marked `userData.ground`, which batch() leaves as it is.
 */
type V3 = [number, number, number];
const TAU = Math.PI * 2;

export type CuyCoat = 'caramel' | 'chocolate' | 'cream' | 'silver' | 'tricolour';
export type CuyPose = 'stand' | 'nibble' | 'trot' | 'upright' | 'sleep' | 'popcorn';
export type CuyPoncho = 'crimson' | 'teal' | 'mustard' | 'charcoal';
export type CuyOptions = { coat?: CuyCoat; pose?: CuyPose; poncho?: boolean | CuyPoncho; seed?: number; scale?: number };
export const CUY_COATS: CuyCoat[] = ['caramel', 'chocolate', 'cream', 'silver', 'tricolour'];
export const CUY_POSES: CuyPose[] = ['stand', 'nibble', 'trot', 'upright', 'sleep', 'popcorn'];

/* ------------------------------------------------------------------ */
/* Building one mesh out of sheets, blobs and locks                    */
/* ------------------------------------------------------------------ */
/** The triangles of one mesh, un-indexed: positions, normals, colours. */
type Soup = { p: number[]; n: number[]; c: number[] };
const soup = (): Soup => ({ p: [], n: [], c: [] });
const tmp = { a: new T.Vector3(), b: new T.Vector3(), c: new T.Vector3(), col: new T.Color(), nm: new T.Matrix3() };
const place = (at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: number | V3 = 1, order: T.EulerOrder = 'YXZ') =>
  new T.Matrix4().compose(
    new T.Vector3(...at),
    new T.Quaternion().setFromEuler(new T.Euler(turn[0], turn[1], turn[2], order)),
    typeof size === 'number' ? new T.Vector3(size, size, size) : new T.Vector3(...size),
  );

type SheetOptions = {
  /** The last column joins the first. */
  wrap?: boolean;
  /** A point the sheet faces away from: its triangles are wound so its outside is away from it. */
  from?: V3;
  /** Lean every normal toward this direction by this much (a lock shades with the coat it lies on). */
  lean?: (r: number, c: number, n: T.Vector3) => void;
  /** Leave a cell out. */
  skip?: (r: number, c: number) => boolean;
};
/**
 * A sheet of (rows + 1) by cols points, smooth-shaded across all of it (points that coincide share a
 * normal, so poles and seams are smooth), coloured cell by cell: `tone(r, c, row, col)` gives the
 * colour of the corner (r, c) of the cell (row, col), so a marking can end crisply at a cell's edge
 * while the shading runs on.
 */
function sheet(out: Soup, m: T.Matrix4, rows: number, cols: number, at: (r: number, c: number, v: T.Vector3) => unknown, tone: (r: number, c: number, row: number, col: number, into: T.Color) => unknown, o: SheetOptions = {}) {
  const across = o.wrap ? cols : cols + 1,
    pts: T.Vector3[] = [];
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c < across; c++) {
      const v = new T.Vector3();
      at(r, c, v);
      pts.push(v);
    }
  // Corners as [grid r, grid c, point index].
  const corner = (r: number, c: number): [number, number, number] => [r, c, r * across + (c % across)];
  const tris: { k: [number, number, number][]; row: number; col: number }[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (o.skip?.(r, c)) continue;
      const a = corner(r, c), b = corner(r, c + 1), d = corner(r + 1, c), e = corner(r + 1, c + 1);
      tris.push({ k: [a, d, b], row: r, col: c }, { k: [b, d, e], row: r, col: c });
    }
  const face = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3(),
    normalOf = (t: (typeof tris)[number]) => {
      const [p, q, s] = t.k.map((k) => pts[k[2]]);
      return face.crossVectors(e1.subVectors(q, p), e2.subVectors(s, p));
    };
  // Which way round: outward from `from`.
  let facing = 0;
  if (o.from) {
    const f = new T.Vector3(...o.from);
    for (const t of tris) {
      const n = normalOf(t);
      for (const k of t.k) facing += n.dot(tmp.a.copy(pts[k[2]]).sub(f));
    }
  }
  const flip = facing < 0 ? -1 : 1;
  // Smooth normals, shared where points coincide.
  const ids = new Map<string, number>(),
    id = pts.map((v) => {
      const key = `${Math.round(v.x * 5e4)},${Math.round(v.y * 5e4)},${Math.round(v.z * 5e4)}`;
      let i = ids.get(key);
      if (i === undefined) ids.set(key, (i = ids.size));
      return i;
    }),
    sums = Array.from({ length: ids.size }, () => new T.Vector3());
  for (const t of tris) {
    const n = normalOf(t).multiplyScalar(flip);
    for (const k of t.k) sums[id[k[2]]].add(n);
  }
  tmp.nm.getNormalMatrix(m);
  for (const t of tris) {
    if (normalOf(t).lengthSq() < 1e-16) continue; // a pole's empty half
    const ks = flip > 0 ? t.k : [t.k[0], t.k[2], t.k[1]];
    for (const [r, c, i] of ks) {
      tmp.a.copy(pts[i]).applyMatrix4(m);
      out.p.push(tmp.a.x, tmp.a.y, tmp.a.z);
      tmp.b.copy(sums[id[i]]).normalize();
      o.lean?.(r, c, tmp.b);
      tmp.b.applyMatrix3(tmp.nm).normalize();
      out.n.push(tmp.b.x, tmp.b.y, tmp.b.z);
      tone(r, c, t.row, t.col, tmp.col);
      out.c.push(tmp.col.r, tmp.col.g, tmp.col.b);
    }
  }
}
type Paint = string | ((x: number, y: number, z: number, into: T.Color) => unknown);
const cache = new Map<string, T.Color>();
/** A hex colour in linear light (kept). */
const lin = (hex: string) => {
  let c = cache.get(hex);
  if (!c) cache.set(hex, (c = new T.Color(hex)));
  return c;
};
/** An ellipsoid of radii r at `at`, turned by `turn`; `seg` columns and `rings` rows. `paint` sees unit coordinates. */
function blob(out: Soup, m: T.Matrix4, at: V3, r: V3, paint: Paint, turn: V3 = [0, 0, 0], seg = 8, rings = 5, shape?: (v: T.Vector3) => unknown) {
  const local = m.clone().multiply(place(at, turn)),
    unit = (row: number, col: number, v: T.Vector3) => {
      const th = (Math.PI * row) / rings, ph = (TAU * col) / seg;
      v.set(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
      return v;
    },
    u = new T.Vector3();
  sheet(out, local, rings, seg, (row, col, v) => {
    unit(row, col, v);
    shape?.(v);
    v.set(v.x * r[0], v.y * r[1], v.z * r[2]);
  }, (row, col, _r, _c, into) => {
    if (typeof paint === 'string') return into.copy(lin(paint));
    unit(row, col, u);
    return paint(u.x, u.y, u.z, into);
  }, { wrap: true, from: [0, 0, 0] });
}
/** A shallow dome facing +z: `r` its half width and height and how far its middle stands out; its rim lies at z 0. */
function button(out: Soup, m: T.Matrix4, r: V3, colour: string, seg = 8, rings = 2) {
  sheet(out, m, rings, seg, (row, col, v) => {
    const t = (Math.PI / 2) * (row / rings), a = (TAU * col) / seg;
    v.set(Math.sin(t) * Math.sin(a) * r[0], Math.sin(t) * Math.cos(a) * r[1], Math.cos(t) * r[2]);
  }, (_r, _c, _row, _col, into) => into.copy(lin(colour)), { wrap: true, from: [0, 0, -1] });
}
/**
 * A lock of hair lying on a coat: from its root at `root` along `dir`, `len` long and `w` across at
 * its shoulder, its middle raised `lift` along `up` (the coat's own outward), its tip drawn down a
 * little. Its normals lean far toward `up`, so it shades as one soft clump. Six triangles.
 */
function lock(out: Soup, m: T.Matrix4, root: T.Vector3, dir: T.Vector3, up: T.Vector3, len: number, w: number, lift: number, base: T.Color, tip: T.Color, curl = 0) {
  const d = dir.clone().addScaledVector(up, -dir.dot(up)).normalize(),
    a = new T.Vector3().crossVectors(up, d).normalize(),
    mid = root.clone().addScaledVector(d, len * 0.42),
    R = root.clone(),
    L = mid.clone().addScaledVector(a, w / 2),
    Q = mid.clone().addScaledVector(a, -w / 2),
    M = mid.clone().addScaledVector(up, lift),
    E = root.clone().addScaledVector(d, len).addScaledVector(up, curl);
  const n = (v: T.Vector3) => (v === L ? a.clone().multiplyScalar(0.55).add(up) : v === Q ? a.clone().multiplyScalar(-0.55).add(up) : v === E ? d.clone().multiplyScalar(0.45).add(up) : v === R ? d.clone().multiplyScalar(-0.3).add(up) : up.clone()).normalize();
  tmp.nm.getNormalMatrix(m);
  const side = tmp.c.crossVectors(tmp.a.subVectors(L, R), tmp.b.subVectors(M, R)).dot(up) >= 0;
  for (const [p, q, s] of [[R, L, M], [R, M, Q], [L, E, M], [M, E, Q]] as const)
    for (const v of side ? [p, q, s] : [p, s, q]) {
      const x = v.clone().applyMatrix4(m), k = n(v).applyMatrix3(tmp.nm).normalize(), c = v === E ? tip : v === R ? base.clone().multiplyScalar(0.86) : base.clone().lerp(tip, 0.35);
      out.p.push(x.x, x.y, x.z);
      out.n.push(k.x, k.y, k.z);
      out.c.push(c.r, c.g, c.b);
    }
}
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
/** The furs, judged after the town's 0.72 grade: none more saturated than the Highland coats (HSV s 0.61). */
const FUR = {
  white: '#f3ead9', caramel: '#b5814a', caramelDark: '#9a6b45', chocolate: '#644a3b', chocolateTip: '#8a6a54', cream: '#ead8b3', honey: '#cfa76f',
  silver: '#a5a5a3', silverTip: '#d2cec4', slate: '#73747a', slateTip: '#8f9094', dark: '#4b403a', darkTip: '#6e5e54', ginger: '#b47640', gingerTip: '#cf9c64',
  pink: '#d7a596', paw: '#e0bca6', pawDark: '#8d6a5c', eye: '#2a221e', nose: '#a8786c', noseDark: '#4a3a35', leaf: '#5f8a3e', leafTip: '#86a853',
};
type Fur = keyof typeof FUR;
/**
 * A coat. `body` picks a lock's fur from where it grows: `along` the back (1 at the shoulders, -1 at
 * the rump), `side` (-1 left to 1 right) and `wob`, a small number of the lock's own, so patches end
 * raggedly between locks. `head` picks a face cell's: `side` as before, `from` 0 at the nose to 1 at
 * the crown. `tuft` is the crown's: a rosette (the crest of a crested guinea pig), a fringe falling
 * over the brow or a short swept tuft. `long` hangs the coat lower and parts it down the back.
 */
type CoatLook = {
  body: (along: number, side: number, wob: number) => Fur;
  tip: Partial<Record<Fur, Fur>>;
  blaze: Fur | null;
  muzzle: Fur;
  cheek: (side: number, from: number) => Fur;
  belly: Fur;
  ear: Fur;
  nose: Fur;
  paw: Fur;
  lid: Fur;
  tuft: { kind: 'rosette' | 'fringe' | 'swept'; fur: Fur };
  long?: boolean;
  /** The ruff's fur where it is not the cheeks' own (a white collar behind the ears). */
  ruff?: Fur;
};
const TIPS: Partial<Record<Fur, Fur>> = { white: 'white', caramel: 'honey', chocolate: 'chocolateTip', cream: 'white', honey: 'cream', silver: 'silverTip', slate: 'slateTip', dark: 'darkTip', ginger: 'gingerTip' };
const LOOKS: Record<CuyCoat, CoatLook> = {
  // Caramel and white: a white collar and blaze between caramel cheeks and a caramel saddle.
  caramel: { body: (a, s, w) => (a + 0.12 * s + w > 0.3 ? 'white' : 'caramel'), tip: TIPS, blaze: 'white', muzzle: 'white', cheek: () => 'caramel', belly: 'white', ear: 'caramelDark', nose: 'nose', paw: 'paw', lid: 'caramelDark', tuft: { kind: 'swept', fur: 'white' }, ruff: 'white' },
  // Dark chocolate all over, with the crested guinea pig's one pale rosette on its brow.
  chocolate: { body: () => 'chocolate', tip: TIPS, blaze: null, muzzle: 'chocolate', cheek: () => 'chocolate', belly: 'chocolate', ear: 'chocolate', nose: 'noseDark', paw: 'pawDark', lid: 'chocolateTip', tuft: { kind: 'rosette', fur: 'white' } },
  // Cream, long-haired: a parting down the back and a fringe, honey at the roots, the ears and the rump.
  cream: { body: (a, _s, w) => (a + w < -0.5 ? 'honey' : 'cream'), tip: TIPS, blaze: null, muzzle: 'cream', cheek: (_s, f) => (f > 0.55 ? 'honey' : 'cream'), belly: 'cream', ear: 'honey', nose: 'nose', paw: 'paw', lid: 'honey', tuft: { kind: 'fringe', fur: 'cream' }, long: true },
  // Silver grey: slate at the roots with silver tips, a slate head and a pale muzzle.
  silver: { body: (a, _s, w) => (a + w > 0.45 ? 'slate' : 'silver'), tip: TIPS, blaze: null, muzzle: 'silverTip', cheek: () => 'slate', belly: 'silverTip', ear: 'slate', nose: 'nose', paw: 'paw', lid: 'silver', tuft: { kind: 'swept', fur: 'slate' } },
  // Tricolour: one ginger and one dark cheek either side of a blaze, white shoulders, patches behind.
  tricolour: { body: (a, s, w) => (a + w > 0.42 ? 'white' : a + 0.55 * s + w < -0.28 ? 'dark' : s + w > 0.05 ? 'ginger' : a + w < -0.2 ? 'dark' : 'white'), tip: TIPS, blaze: 'white', muzzle: 'white', cheek: (s) => (s > 0 ? 'ginger' : 'dark'), belly: 'white', ear: 'dark', nose: 'nose', paw: 'paw', lid: 'darkTip', tuft: { kind: 'swept', fur: 'white' }, ruff: 'white' },
};
/** The ponchos' cloths: the field, the stepped band and its outline; the fringe is always cream. */
const WOVEN: Record<CuyPoncho, { field: string; band: string; edge: string }> = {
  crimson: { field: '#a8564c', band: '#eee3cd', edge: '#cf9f52' },
  teal: { field: '#5c8f8a', band: '#eee3cd', edge: '#a8564c' },
  mustard: { field: '#cf9f52', band: '#a8564c', edge: '#eee3cd' },
  charcoal: { field: '#5a5450', band: '#cf9f52', edge: '#a8564c' },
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
const probe = [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()];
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
 * One drape of hair (town-country's drape): from `top` to a ragged edge of `locks` locks, each a
 * clump combed down and back (`sweep` carries its tip toward the rump), its middle standing proud and
 * its edges in shade all the way up, so it reads as combed hair and not as a row of scales.
 */
type Drape = { top: number; edge: number; teeth: number; locks: number; puff: number; ridge: number; sweep: number; rows: number; gap: number };
const DRAPES: Drape[] = [
  { top: 0.0, edge: 0.82, teeth: 0.62, locks: 10, puff: 0.01, ridge: 0.0065, sweep: 0.42, rows: 3, gap: 0.62 },
  { top: 0.6, edge: HANG + 0.4, teeth: 0.38, locks: 12, puff: 0.013, ridge: 0.007, sweep: 0.22, rows: 3, gap: 0 },
];
/** The long coat: the same drapes, longer and closer to the ground. */
const LONG: Drape[] = [
  { top: 0.0, edge: 1.02, teeth: 0.66, locks: 10, puff: 0.015, ridge: 0.009, sweep: 0.26, rows: 3, gap: 0.62 },
  { top: 0.78, edge: HANG + 0.5, teeth: 0.36, locks: 12, puff: 0.018, ridge: 0.008, sweep: 0.14, rows: 3, gap: 0 },
];
/** A lock's shape across its four columns: the notch, a flank, the tip, a flank. */
const TOOTH = [0, 0.62, 1, 0.56];
function drape(out: Soup, m: T.Matrix4, look: CoatLook, seed: number, d: Drape, down: T.Vector3, fly = 0) {
  const n = d.locks * 4,
    closed = d.gap === 0,
    span = TAU - 2 * d.gap,
    // Locks of uneven width: each notch strays from its even place.
    notch = (k: number) => d.gap + (span * (k + (k % d.locks ? (hash(seed + k * 7) - 0.5) * 0.45 : 0))) / d.locks,
    phiOf = (c: number) => {
      const k = Math.floor(c / 4), f = (c % 4) / 4;
      return notch(k) + (notch(k + 1) - notch(k)) * f;
    },
    reach = (c: number) => TOOTH[c % 4] * d.teeth * (0.4 + 0.9 * hash(seed + Math.floor(c / 4) * 13 + 1)),
    base = new T.Color(),
    tip = new T.Color();
  sheet(out, m, d.rows, n, (r, c, v) => {
    const t = r / d.rows,
      cc = closed ? c % n : c,
      ph0 = phiOf(cc),
      s = TOOTH[cc % 4],
      th = d.top + (d.edge + reach(cc) - d.top) * t;
    // Swept toward the rump (phi pi), more the further down the lock.
    const ph = ph0 + d.sweep * t ** 1.6 * (0.55 + 0.45 * s) * Math.sin(ph0);
    // A lower drape starts inside the body, so it never shows through the one above it.
    coatPoint(th, ph, (d.top ? -0.008 * (1 - t) ** 2 : 0.002) + (d.puff + fly) * t ** 1.3 + d.ridge * (1.5 * s - 0.55) * (d.top ? t : 0.35 + 0.65 * t), down, v);
  }, (r, c, _row, col, into) => {
    const k = Math.floor(col / 4),
      ph = phiOf(k * 4 + 2),
      fur = look.body(Math.cos(ph), Math.sin(ph), (hash(seed + k * 31 + 5) - 0.5) * 0.24),
      t = r / d.rows,
      s = c % 4 === 0 ? 0 : TOOTH[c % 4],
      own = 0.96 + 0.08 * hash(seed + k * 17 + 2);
    base.copy(lin(FUR[fur])).multiplyScalar(mix(d.top > 0 ? 0.84 : 0.97, 1.0, sstep(t, 0, 0.5)) * mix(0.88, 1.03, s) * own);
    tip.copy(lin(FUR[look.tip[fur] ?? fur])).multiplyScalar(own);
    into.copy(base).lerp(tip, 0.42 * t * t * (0.25 + 0.75 * s));
  }, { wrap: closed, from: [0, LOAF.y * 0.6, LOAF.z], lean: (r, c, nn) => nn.addScaledVector(loafNormal(Math.min(HANG, d.top + (d.edge - d.top) * (r / d.rows)), phiOf(closed ? c % n : c), outward), 0.5) });
}

/**
 * The head, in its own frame (its pivot in the neck, +z the nose): rings from the blunt nose to the
 * nape as [z, middle y, up, down, half width]. No neck: the last rings sit in the body.
 */
const HEAD: number[][] = [
  [0.1835, -0.001, 0.001, 0.001, 0.001],
  [0.177, 0.0, 0.032, 0.03, 0.041],
  [0.157, 0.006, 0.055, 0.046, 0.064],
  [0.12, 0.013, 0.075, 0.057, 0.082],
  [0.076, 0.017, 0.088, 0.064, 0.095],
  [0.032, 0.018, 0.092, 0.065, 0.099],
  [-0.03, 0.018, 0.071, 0.052, 0.077],
  [-0.06, 0.018, 0.001, 0.001, 0.001],
];
/** The head's surface at ring position u (0 the nose to 7 the nape) and angle v from its top. */
function headAt(u: number, v: number, out: T.Vector3) {
  const i = Math.min(HEAD.length - 2, Math.max(0, Math.floor(u))),
    f = u - i,
    ring = HEAD[i].map((a, k) => {
      // Catmull-Rom through the rings, so features may sit between them.
      const p0 = HEAD[Math.max(0, i - 1)][k], p1 = a, p2 = HEAD[i + 1][k], p3 = HEAD[Math.min(HEAD.length - 1, i + 2)][k];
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
/** Head columns: the top's middle, the blaze's two edges and four a side below them, the blaze wide at the nose and narrow at the crown. */
const blazeAt = (r: number) => [1.5, 1.35, 0.85, 0.46, 0.34, 0.32, 0.36, 0.4][r];
const headColumn = (r: number, c: number) => {
  const b = blazeAt(r),
    side = c <= 6 ? 1 : -1,
    k = c <= 6 ? c : 12 - c; // 0 the top .. 6 under the chin
  return side * (k === 0 ? 0 : k === 6 ? Math.PI : b + ((Math.PI - b) * (k - 1)) / 5);
};
function headOf(out: Soup, m: T.Matrix4, look: CoatLook, seed: number, shut: boolean, ruff: boolean, fall = 0) {
  const white = lin(FUR[look.muzzle]);
  sheet(out, m, 7, 12, (r, c, v) => headAt(r, headColumn(r, c), v), (r, _c, row, col, into) => {
    const k = col < 6 ? col : 11 - col, // 0 the blaze's half .. 5 under the chin
      side = col < 6 ? 1 : -1,
      from = row / 6;
    if (row > 4 && look.ruff) into.copy(lin(FUR[look.ruff]));
    else if (row < 1 || (row < 2 && (k > 1 || look.blaze)) || k > 3) into.copy(white);
    else if (k === 0 && look.blaze) into.copy(lin(FUR[look.blaze]));
    else into.copy(lin(FUR[look.cheek(side, from)]));
    into.multiplyScalar((k > 3 ? 0.86 : 1) * mix(1.03, 0.93, sstep(r, 3, 6)));
  }, { wrap: true, from: [0, 0.01, 0.06] });
  // The nose: a small soft triangle at the tip.
  blob(out, m, [0, 0.013, 0.178], [0.0145, 0.0095, 0.0085], FUR[look.nose], [-0.35, 0, 0], 6, 4, (v) => (v.x *= 1 + 0.35 * v.y));
  const at = new T.Vector3(),
    n = new T.Vector3(),
    q = new T.Quaternion();
  for (const s of [-1, 1]) {
    // The eye: a dark dot in a soft lid, looking out and a little up and forward; shut, a curved lash.
    const u = 2.9, v = s * 1.04;
    headAt(u, v, at);
    headNormal(u, v, n);
    // Its own frame: +z out of the head, +y as near up as the head allows.
    const x = new T.Vector3(0, 1, 0).cross(n).normalize(), y = new T.Vector3().crossVectors(n, x);
    q.setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, n));
    const eye = (out_: number, dx = 0, dy = 0) => m.clone().multiply(new T.Matrix4().compose(at.clone().addScaledVector(n, out_).addScaledVector(x, dx).addScaledVector(y, dy), q, new T.Vector3(1, 1, 1)));
    if (shut) button(out, eye(-0.002), [0.021, 0.018, 0.006], FUR[look.lid], 8, 2);
    if (shut) blob(out, eye(0.0035, 0, -0.003), [0, 0, 0], [0.0175, 0.0042, 0.004], FUR.eye, [0, 0, 0], 6, 4, (p) => (p.y -= 1.1 * (1 - p.x * p.x)));
    else {
      button(out, eye(-0.002), [0.0222, 0.0212, 0.0068], FUR[look.lid], 9, 2);
      button(out, eye(0.0005), [0.0172, 0.0172, 0.0118], FUR.eye, 9, 2);
      button(out, eye(0.0092, 0.0035, 0.0068), [0.0045, 0.0045, 0.0028], '#fbf4e6', 6, 1);
    }
    // The ear: a soft rose petal set low behind the eye, its back up, drooping out and a little forward.
    headAt(4.25, s * 1.12, at);
    const long = new T.Vector3(s * 0.76, shut ? -0.7 : -0.56, 0.16).normalize(),
      under = new T.Vector3(s * -0.45, -0.5, 0.72).addScaledVector(long, -new T.Vector3(s * -0.45, -0.5, 0.72).dot(long)).normalize(),
      ear = m.clone().multiply(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(long, under), long, under).setPosition(at));
    blob(out, ear, [0, 0.021, 0], [0.032, 0.0335, 0.0085], (x, y, z, into) => into.copy(lin(z > 0.2 ? FUR.pink : FUR[look.ear])).multiplyScalar(z > 0.2 ? 0.9 : mix(0.86, 1.12, sstep(y, -0.7, 0.7)) * (1 - 0.1 * x * x)), [0, 0, 0], 6, 6, (p) => {
      p.x *= (1 - 0.36 * Math.max(0, -p.y) ** 1.5) * (1 - 0.3 * Math.max(0, p.y) ** 2); // narrow at its root, softly pointed
      p.z += 1.9 * p.x * p.x + 1.0 * Math.max(0, p.y) ** 2; // cupped, its tip curling under
    });
  }
  // The crown: a rosette, a fringe or a swept tuft.
  const fur = lin(FUR[look.tuft.fur]),
    tip = lin(FUR[look.tip[look.tuft.fur] ?? look.tuft.fur]),
    dir = new T.Vector3();
  const shaded = new T.Color(),
    tuftLock = (u: number, v: number, lift: number, len: number, w: number, k: number, curl: number, ridge = 0.012) => {
      headAt(u, v, at);
      headNormal(u, v, n);
      const own = 0.93 + 0.1 * hash(seed + k * 29);
      lock(out, m, at.clone().addScaledVector(n, lift), dir, n.clone(), len, w, ridge, shaded.copy(fur).multiplyScalar(own).clone(), tip.clone().multiplyScalar(own), curl);
    };
  if (look.tuft.kind === 'rosette') {
    headAt(3.85, 0, at);
    headNormal(3.85, 0, n);
    button(out, m.clone().multiply(new T.Matrix4().compose(at.clone().addScaledVector(n, -0.002), q.setFromUnitVectors(new T.Vector3(0, 0, 1), n), new T.Vector3(1, 1, 1))), [0.03, 0.032, 0.0115], FUR.white, 7, 2);
    // A whorl: uneven locks spun out round one point (not a star), the outer lying down, the inner standing.
    for (let i = 0; i < 14; i++) {
      const low = i < 9, h = hash(seed + i * 3), a = low ? (TAU * (i + 0.5 * hash(seed + i))) / 9 : (TAU * (i - 9 + 0.5 * hash(seed + i))) / 5;
      dir.set(Math.sin(a + 0.45), 0, Math.cos(a + 0.45)); // spun off the radius
      headAt(3.85 + (low ? 0.3 : 0.12) * Math.cos(a) * -1, (low ? 0.16 : 0.07) * Math.sin(a), at);
      headNormal(3.85, 0, n);
      const own = 0.9 + 0.12 * hash(seed + i * 29);
      lock(out, m, at.clone().addScaledVector(n, low ? 0.002 : 0.01), dir, n.clone().addScaledVector(dir, low ? 0.25 : -0.5).normalize(), (low ? 0.05 : 0.034) * (0.75 + 0.5 * h), low ? 0.034 : 0.028, 0.012, fur.clone().multiplyScalar(own * 0.86), tip.clone().multiplyScalar(own), low ? -0.008 : 0.014);
    }
  } else if (look.tuft.kind === 'fringe') {
    for (let i = 0; i < 6; i++) {
      const v = (i - 2.5) * 0.24;
      dir.set(v * 0.55 + (hash(seed + i) - 0.5) * 0.3, -0.2, 1);
      tuftLock(4.3 - 0.25 * hash(seed + i * 5), v, 0.008, 0.082 * (0.8 + 0.35 * hash(seed + i * 9)), 0.036, i, -0.006);
    }
  } else {
    // Swept: a few flat strands combed back over the crown into the ruff.
    for (let i = 0; i < 5; i++) {
      const v = (i - 2) * 0.27;
      dir.set(v * 0.35 + (hash(seed + i) - 0.5) * 0.35, 0.05, -1);
      tuftLock(3.75 + 0.35 * hash(seed + i * 7), v, 0.001, 0.088 * (0.85 + 0.3 * hash(seed + i * 9)), 0.034, i, ruff && !fall ? -0.006 : -0.03, 0.006);
    }
  }
  // The ruff: a cape of locks from the crown and the cheeks back over the shoulders.
  if (!ruff) return;
  const locks = 9,
    rows = fall ? 2 : 1,
    span = 2.15,
    vOf = (c: number) => -span + (2 * span * (c + (c % 2 ? (hash(seed + c * 3) - 0.5) * 0.6 : 0))) / (locks * 2);
  sheet(out, m, rows, locks * 2, (r, c, v) => {
    const t = r / rows,
      a = vOf(c),
      len = 0.052 + (c % 2 ? 0.03 + 0.03 * hash(seed + c * 11) : 0);
    headAt(4.9, a, v);
    const k = 1.01 + 0.1 * t + (c % 2 ? 0.03 : 0) * t,
      back = Math.max(0, Math.cos(a)); // the crown's locks, which fall when it sits up
    v.set(v.x * k, 0.018 + (v.y - 0.018) * (k + 0.05 * t) - fall * back * t * t * 0.075, v.z - len * t * (1 - 0.1 * fall * back));
  }, (r, c, _row, col, into) => {
    const k = Math.floor(col / 2),
      a = vOf(k * 2 + 1),
      f: Fur = look.ruff ?? (Math.abs(a) < 0.36 && look.blaze ? look.blaze : look.cheek(Math.sign(a) || 1, 1));
    into.copy(lin(FUR[f])).multiplyScalar((0.9 + 0.1 * (r / rows)) * (0.95 + 0.1 * hash(seed + k * 5))).lerp(lin(FUR[look.tip[f] ?? f]), 0.4 * (r / rows) * (c % 2));
  }, { from: [0, 0.01, 0.03] });
}

/**
 * Where a pose puts the parts. The body and the head turn about their own frames' origins (`body.at`
 * the ground under it, `head.at` the neck); feet are [x, y, z, toes' turn, toes' pitch]; a leg shows
 * where the feet leave the coat. `fly` lifts the hem's locks (in the air).
 */
type Stance = {
  body: { at: V3; turn: V3; size?: V3 };
  head: { at: V3; turn: V3 };
  feet: { at: V3; turn: V3; hind: boolean; hip?: V3 }[];
  shut?: boolean;
  fly?: number;
  grass?: boolean;
  drop?: number;
  /** Haunches: soft thighs showing at the foot of a body sat up on them. */
  haunch?: { at: V3; r: V3; turn: V3 }[];
};
const feetAt = (front: V3, hind: V3, yaw = 0.18): Stance['feet'] =>
  [-1, 1].flatMap((s) => [
    { at: [s * front[0], front[1], front[2]] as V3, turn: [0, s * yaw, 0] as V3, hind: false, hip: [s * (front[0] - 0.004), 0.075, front[2] - 0.028] as V3 },
    { at: [s * hind[0], hind[1], hind[2]] as V3, turn: [0, s * (yaw + 0.12), 0] as V3, hind: true, hip: [s * (hind[0] - 0.014), 0.075, hind[2] - 0.006] as V3 },
  ]);
function stanceOf(pose: CuyPose, seed: number): Stance {
  const j = (n: number) => hash(seed * 7 + n) - 0.5; // the animal's own small differences
  if (pose === 'nibble') return { body: { at: [0, -0.004, 0], turn: [0.07, 0, 0] }, head: { at: [0, 0.092, 0.07], turn: [0.42, 0.25 * j(1), 0.1 * j(2)] }, feet: feetAt([0.064, 0, 0.08], [0.09, 0, -0.108]), grass: true };
  if (pose === 'trot') {
    // Diagonal pairs: one front foot and the other hind foot forward together.
    const s = hash(seed * 3 + 1) < 0.5 ? -1 : 1, k = 0.75 + 0.5 * hash(seed * 5 + 2);
    return {
      body: { at: [0, 0.016 + 0.006 * j(3), 0], turn: [-0.03, 0, 0.03 * s] },
      head: { at: [0, 0.137 + 0.008 * j(4), 0.066], turn: [-0.02 + 0.08 * j(5), 0.12 * j(6), 0] },
      feet: [
        { at: [s * 0.055, 0.01, 0.1 * k + 0.04], turn: [-0.3, 0, 0], hind: false, hip: [s * 0.055, 0.075, 0.07] },
        { at: [-s * 0.055, 0.004, 0.045], turn: [0.45, 0, 0], hind: false, hip: [-s * 0.055, 0.075, 0.07] },
        { at: [-s * 0.082, 0.006, -0.055 * k - 0.02], turn: [-0.15, 0, 0], hind: true, hip: [-s * 0.078, 0.08, -0.13] },
        { at: [s * 0.08, 0.012, -0.155 * k - 0.04], turn: [0.6, 0, 0], hind: true, hip: [s * 0.076, 0.08, -0.13] },
      ],
      drop: 0.06,
    };
  }
  if (pose === 'upright') {
    // Sat up on its haunches, the paws at its chest: the body's shoulders swing up over its rump.
    return {
      body: { at: [0, 0.156, 0.1], turn: [-1.13, 0, 0] },
      head: { at: [0, 0.292, 0.034], turn: [-0.04 + 0.1 * j(1), 0.35 * j(2), 0] },
      feet: [
        { at: [-0.072, 0, 0.038], turn: [0, -0.3, 0], hind: true },
        { at: [0.072, 0, 0.038], turn: [0, 0.3, 0], hind: true },
        { at: [-0.03, 0.186, 0.112], turn: [1.0, 0.35, 0], hind: false, hip: [-0.062, 0.222, 0.066] },
        { at: [0.03, 0.186, 0.112], turn: [1.0, -0.35, 0], hind: false, hip: [0.062, 0.222, 0.066] },
      ],
      haunch: [-1, 1].map((s) => ({ at: [s * 0.062, 0.062, -0.006] as V3, r: [0.052, 0.062, 0.068] as V3, turn: [-0.3, s * 0.3, 0] as V3 })),
    };
  }
  if (pose === 'sleep') return { body: { at: [0, -0.012, 0], turn: [0.02, 0, 0], size: [1.07, 0.84, 1.0] }, head: { at: [0.004, 0.062, 0.076], turn: [0.1, 0.42 * (hash(seed) < 0.5 ? -1 : 1), 0.12 * j(2)] }, feet: feetAt([0.05, 0, 0.12], [0.1, 0, -0.1], 0.3).map((f, i) => (i === 1 ? { ...f, at: [-0.135, 0.004, -0.165] as V3, turn: [0, -1.9, 0] as V3, hip: [-0.085, 0.04, -0.12] as V3 } : { ...f, hip: undefined })), shut: true };
  if (pose === 'popcorn') {
    // Straight up off all four feet with a twist, the hind legs kicked out behind.
    const s = hash(seed * 3 + 1) < 0.5 ? -1 : 1;
    return {
      body: { at: [0, 0.125, 0], turn: [-0.3, s * 0.12, s * 0.2] },
      head: { at: [s * -0.018, 0.275, 0.052], turn: [-0.42, s * 0.38, s * 0.1] },
      feet: [
        { at: [-0.066, 0.17, 0.115], turn: [0.7, -0.2, 0], hind: false, hip: [-0.055, 0.225, 0.06] },
        { at: [0.07, 0.19, 0.12], turn: [0.5, 0.2, 0], hind: false, hip: [0.055, 0.23, 0.06] },
        { at: [-0.1, 0.112, -0.235], turn: [1.25, -0.25, 0], hind: true, hip: [-0.07, 0.165, -0.13] },
        { at: [0.105, 0.128, -0.245], turn: [1.1, 0.3, 0], hind: true, hip: [0.07, 0.175, -0.13] },
      ],
      fly: 0.014,
    };
  }
  return { body: { at: [0, 0, 0], turn: [0, 0, 0] }, head: { at: [0, 0.124, 0.064], turn: [0.04 + 0.12 * j(1), 0.3 * j(2), 0] }, feet: feetAt([0.062, 0, 0.088], [0.09, 0, -0.108]) };
}

/** The poncho on the back: how far along the spine its front and rear corners reach and where its side corners hang; its weave is CLOTH.cells square. */
const CLOTH = { front: 0.98, rear: -0.86, across: -0.12, side: HANG + 0.12, puff: 0.022, cells: 10 };
/** The motif along each edge, two small stepped pyramids standing on the hem's stripe: the cells filled in the second and third courses in. */
const MOTIF = [[1, 2, 3, 6, 7, 8], [2, 7]];
/**
 * The poncho: a square of cloth laid as a soft diamond over the back, its corners at the nape, the
 * rump and either flank. A plain stripe runs round its hem with two small stepped pyramids on
 * each edge, woven square by square, and a chunky cream fringe finishes it; a rolled collar holds
 * it round the neck.
 */
function poncho(out: Soup, m: T.Matrix4, head: T.Matrix4, cloth: CuyPoncho, down: T.Vector3, upright: boolean, seed: number) {
  const W = WOVEN[cloth],
    N = CLOTH.cells;
  /** The cloth at (p, q), each -1..1 along its own two edges: (1, 1) the front corner, (-1, -1) the rear. */
  const at = (p: number, q: number, proud: number, v: T.Vector3) => {
    const x = (p + q) / 2, y = (p - q) / 2,
      fold = 0.0035 * Math.sin(5.5 * x + seed) * Math.abs(y) * 2;
    if (upright) return robe(Math.atan2(y, -x), Math.hypot(x, y) * 0.2, CLOTH.puff * 0.6 + proud + fold, v);
    const along = Math.min(0.995, Math.max(-0.995, CLOTH.across + x * (x > 0 ? CLOTH.front - CLOTH.across : CLOTH.across - CLOTH.rear)));
    return coatPoint(Math.abs(y) * CLOTH.side, (y < 0 ? -1 : 1) * Math.acos(along), CLOTH.puff + proud + fold, down, v);
  };
  const from: V3 = [0, LOAF.y * 0.5, LOAF.z],
    course = (i: number) => (2 * i) / N - 1;
  sheet(out, m, N, N, (r, c, v) => at(course(r), course(c), 0, v), (_r, _c, row, col, into) => {
    const in_ = Math.min(row, col, N - 1 - row, N - 1 - col), // courses in from the hem
      along = row === in_ || row === N - 1 - in_ ? col : row,
      on = in_ > 0 && in_ < 3 && MOTIF[in_ - 1].includes(along);
    into.copy(lin(in_ === 0 ? W.edge : on ? W.band : W.field));
  }, { from });
  // The fringe: short fat tassels all round, hanging a little below the cloth's edge.
  const T_ = 12,
    rim = (c: number, out_: number): [number, number] => {
      const k = ((c % (4 * T_)) + 4 * T_) % (4 * T_), e = Math.floor(k / T_), f = -1 + (2 * (k % T_)) / T_, o = 1 + out_;
      return e === 0 ? [o, -f] : e === 1 ? [-f, -o] : e === 2 ? [-o, f] : [f, o];
    };
  sheet(out, m, 1, 4 * T_, (r, c, v) => {
    const [p, q] = rim(c, r ? (c % 2 ? 0.17 : 0.03) : -0.01);
    at(p, q, r ? -0.011 : 0, v);
  }, (r, c, _row, _col, into) => into.copy(lin('#eadfc8')).multiplyScalar(r ? (c % 2 ? 1 : 0.88) : 0.84), { wrap: true, from });
  // The collar: a rolled band round the neck (round the body's own when it sits up).
  const S = 12,
    ring = new T.Vector3(),
    band = soup();
  sheet(band, upright ? m : head, 2, S, (r, c, v) => {
    const a = (TAU * c) / S, t = -1.5 + r * 1.55, roll = 0.0135;
    if (upright) {
      robe(a, 0.012, 0.004, ring);
      const k = 1 + (roll * (0.4 + Math.cos(t))) / Math.hypot(ring.x, ring.y - LOAF.y);
      v.set(ring.x * k, LOAF.y + (ring.y - LOAF.y) * k, ring.z + roll * Math.sin(t));
      return;
    }
    headAt(5.35, a, ring);
    v.set(ring.x * (1.02 + 0.09 * Math.cos(t)), 0.018 + (ring.y - 0.018) * (1.02 + 0.1 * Math.cos(t)), ring.z - 0.012 + roll * Math.sin(t));
  }, (_r, c, _row, _col, into) => into.copy(lin(W.edge)).multiplyScalar(0.96 + 0.05 * Math.cos(c)), { wrap: true });
  outside(band, upright ? new T.Vector3(0, LOAF.y, LOAF.z + LOAF.az * 0.8).applyMatrix4(m) : new T.Vector3(0, 0.018, 0).applyMatrix4(head), out);
}
/** Add a ring-shaped soup to another, wound so that on the whole it faces away from `from`. */
function outside(ring: Soup, from: T.Vector3, out: Soup) {
  let facing = 0;
  for (let i = 0; i < ring.p.length; i += 3) facing += ring.n[i] * (ring.p[i] - from.x) + ring.n[i + 1] * (ring.p[i + 1] - from.y) + ring.n[i + 2] * (ring.p[i + 2] - from.z);
  append(out, ring, facing < 0);
}
/** Add one soup to another, turned inside out when `flip`. */
function append(out: Soup, part: Soup, flip = false) {
  const order = flip ? [0, 2, 1] : [0, 1, 2];
  for (let i = 0; i < part.p.length; i += 9)
    for (const k of order)
      for (let j = 0; j < 3; j++) {
        out.p.push(part.p[i + k * 3 + j]);
        out.n.push(flip ? -part.n[i + k * 3 + j] : part.n[i + k * 3 + j]);
        out.c.push(part.c[i + k * 3 + j]);
      }
}
/** A point `len` down from the neck on the upright body at angle a round its long axis (0 the back, pi the belly), hanging clear of it. */
function robe(a: number, len: number, puff: number, out: T.Vector3) {
  const z0 = LOAF.z + LOAF.az * 0.86,
    z = z0 - len;
  // The widest the body is at or above this height, in this direction.
  let best = 0;
  for (let k = 0; k <= 4; k++) {
    const zz = Math.min(LOAF.az * 0.93, z0 - (len * k) / 4 - LOAF.z),
      kk = zz / LOAF.az,
      sq = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(kk)) ** 2.4)),
      ca = Math.cos(a),
      sa = Math.sin(a),
      up = ca > 0 ? LOAF.ay : LOAF.under;
    best = Math.max(best, sq / Math.hypot(sa / (LOAF.ax * (1 - 0.13 * kk)), ca / up));
  }
  const r = best + puff + 0.05 * len;
  return out.set(Math.sin(a) * r, LOAF.y + Math.cos(a) * r, z);
}

function buildCuy(coat: CuyCoat, pose: CuyPose, cloth: CuyPoncho | null, seed: number): Soup {
  const kind = LOOKS[coat],
    // Its own markings: which side the patches fall on, how far back the collar runs.
    side_ = hash(seed * 11 + 3) < 0.5 ? -1 : 1,
    shift = (hash(seed * 13 + 5) - 0.5) * 0.26,
    out = soup(),
    look: CoatLook = { ...kind, body: (a, s, w) => kind.body(a, s * side_, w + shift), cheek: (s, f) => kind.cheek(s * side_, f) },
    st = stanceOf(pose, seed),
    body = place(st.body.at, st.body.turn, st.body.size ?? 1),
    head = place(st.head.at, st.head.turn, 1.0),
    down = new T.Vector3(0, -1, 0).applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...st.body.turn, 'YXZ')).invert()),
    upright = pose === 'upright';
  // The core: the body under the drapes, darker toward the belly (paler on the belly of a pale one).
  const core = new T.Vector3();
  sheet(out, body, 6, 14, (r, c, v) => {
    const th = (Math.PI * (r + 0.35 * (r === 0 ? -1 : 0))) / 6;
    loafAt(Math.max(0, th), (TAU * c) / 14, v);
    core.set(0, LOAF.y, LOAF.z);
    v.sub(core).multiplyScalar(0.97).add(core);
  }, (r, c, _row, col, into) => {
    const ph = (TAU * (col + 0.5)) / 14,
      belly = sstep(r / 6, 0.55, 0.8);
    into.copy(lin(FUR[look.body(Math.cos(ph), Math.sin(ph), 0)])).multiplyScalar(0.82).lerp(tmp.a && lin(FUR[look.belly]), belly * (upright ? 0.95 : 0.6)).multiplyScalar(upright ? 1 : mix(1, 0.72, belly));
    void c;
  }, { wrap: true, from: [0, LOAF.y, LOAF.z] });
  const drapes = (look.long ? LONG : DRAPES).map((d, k) => ({
      ...d,
      // Stepping out, the hem rides a little higher; sat up, the coat falls down the back to the haunches.
      edge: d.edge > HANG ? (upright ? 1.16 : d.edge - (st.drop ?? 0)) : d.edge,
      sweep: d.sweep * (upright ? (cloth ? 0.5 : 2.4) : 1),
      teeth: d.teeth * (upright ? 0.7 : 1),
      // Under a cloth only the hem shows, and the rump behind it.
      gap: cloth && (upright || !k) ? 2.0 : upright ? (d.gap ? 1.05 : 0.8) : d.gap,
      locks: cloth && (upright || !k) ? 4 : d.locks,
    }));
  drapes.forEach((d, k) => {
    if (!(cloth && upright && !k)) drape(out, body, look, seed * 101 + k * 211, d, down, st.fly ?? 0);
  });
  headOf(out, head, look, seed * 53 + 7, !!st.shut, !cloth, upright ? 1 : 0);
  if (cloth) poncho(out, body, head, cloth, down, upright, seed);
  for (const h of st.haunch ?? []) blob(out, new T.Matrix4(), h.at, h.r, (_x, y, z, into) => into.copy(lin(FUR[look.body(-0.8, Math.sign(h.at[0]), 0)])).multiplyScalar(mix(0.86, 1, sstep(y, -0.6, 0.4)) * (z > 0.6 ? 1.03 : 1)), h.turn, 9, 6);
  // Feet: small soft paws, the hind ones longer; a short furry leg where they leave the coat.
  for (const f of st.feet) {
    const foot = place(f.at, f.turn),
      size: V3 = f.hind ? [0.021, 0.0135, 0.037] : [0.0195, 0.0135, 0.028];
    sheet(out, foot.clone().multiply(place([0, 0.011, 0.012])), 4, 6, (r, c, v) => {
      const th = (Math.PI * r) / 4, ph = (TAU * c) / 6;
      v.set(Math.sin(th) * Math.sin(ph) * size[0], Math.cos(th) * size[1] * (r > 2 ? 0.8 : 1), Math.sin(th) * Math.cos(ph) * size[2]);
    }, (_r, c, _row, _col, into) => into.copy(lin(FUR[look.paw])).multiplyScalar(c % 6 === 0 ? 0.93 : 1), { wrap: true, from: [0, 0, 0] });
    if (f.hip) {
      const a = new T.Vector3(...f.hip), b = new T.Vector3(0, 0.014, 0).applyMatrix4(foot),
        d = b.clone().sub(a),
        side = new T.Vector3(1, 0, 0), front = new T.Vector3().crossVectors(side, d).normalize(),
        fur = FUR[look.body(f.hind ? -0.7 : 0.8, Math.sign(f.at[0]), 0)];
      sheet(out, new T.Matrix4(), 1, 6, (r, c, v) => {
        const g = (TAU * c) / 6, rad = r ? 0.0185 : f.hind ? 0.036 : 0.029;
        v.copy(a).addScaledVector(d, r).addScaledVector(side, Math.sin(g) * rad).addScaledVector(front, Math.cos(g) * rad);
      }, (r, _c, _row, _col, into) => into.copy(lin(fur)).multiplyScalar(0.84 + 0.1 * r), { wrap: true, from: a.clone().addScaledVector(d, 0.5).toArray() as V3 });
    }
  }
  // Nibbling: a few broad blades of green, their ends in its mouth.
  if (st.grass)
    for (let i = 0; i < 4; i++) {
      const root = new T.Vector3(0, -0.02, 0.17).applyMatrix4(head), a = -1.15 + i * 0.75 + 0.3 * hash(seed + i),
        blade = place([root.x, 0.014 + 0.006 * i, root.z], [0.05, a, 0.2 * (hash(seed + i * 3) - 0.5)]);
      blob(out, blade, [0, 0, 0.05], [0.0125, 0.0045, 0.056], (_x, _y, z, into) => into.copy(lin(FUR.leaf)).lerp(lin(FUR.leafTip), 0.6 * sstep(z, -0.2, 1)), [0, 0, 0], 6, 4);
    }
  // Nothing through the ground, unless it is in the air.
  if (pose !== 'popcorn') for (let i = 1; i < out.p.length; i += 3) if (out.p[i] < 0.003) out.p[i] = 0.003;
  footShade(out, pose === 'popcorn' ? 1 : 0.74, 0.085);
  const own = 0.95 + 0.08 * hash(seed * 17 + 9); // no two quite the same tone
  for (let i = 0; i < out.c.length; i++) out.c[i] *= own;
  return out;
}

/* ------------------------------------------------------------------ */
/* The supporting cast                                                 */
/* ------------------------------------------------------------------ */
/** A soft cell field: 1 in the middle of a curl of wool, falling to 0 in the valleys between curls about 1 apart. */
function curlAt(x: number, y: number, z: number, seed: number) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let best = 4;
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++)
      for (let c = k - 1; c <= k + 1; c++) {
        let v = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b);
        v = Math.imul(v ^ (v >>> 15), 0x2c1b3c6d);
        v = Math.imul(v ^ (v >>> 12), 0x297a2d39);
        v ^= v >>> 15;
        const dx = a + 0.22 + 0.56 * ((v & 1023) / 1023) - x, dy = b + 0.22 + 0.56 * (((v >>> 10) & 1023) / 1023) - y, dz = c + 0.22 + 0.56 * (((v >>> 20) & 1023) / 1023) - z;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
  return Math.max(0, 1 - best / 0.66);
}
type Wool = { pitch: number; amp: number; seed: number };
/** How far a curl stands out, and how light it is: the valleys between curls in soft shade. */
const curlOut = (c: number, w: Wool) => w.amp * (c ** 0.75 - 0.3),
  curlTone = (c: number) => mix(0.85, 1.03, sstep(c, 0.0, 0.5));
const balls = new Map<number, { pts: T.Vector3[]; tri: number[] }>();
/** A unit icosphere with shared corners. */
function ball(detail: number) {
  let b = balls.get(detail);
  if (!b) {
    const p = new T.IcosahedronGeometry(1, detail).getAttribute('position'), ids = new Map<string, number>(), pts: T.Vector3[] = [], tri: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const v = new T.Vector3().fromBufferAttribute(p, i), key = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let k = ids.get(key);
      if (k === undefined) {
        ids.set(key, (k = pts.length));
        pts.push(v);
      }
      tri.push(k);
    }
    balls.set(detail, (b = { pts, tri }));
  }
  return b;
}
/**
 * A lump of fleece: a ball of radii r at `at`, its surface swelling into the animal's own field of
 * soft curls, so neighbouring lumps read as one coat; paler on top, its valleys in shade, and its
 * normals leant back to the ball's, so the curls shade softly and never as facets.
 */
function fleece(out: Soup, m: T.Matrix4, at: V3, r: V3, tone: string, top: string, w: Wool, detail: number, turn: V3 = [0, 0, 0]) {
  const { pts, tri } = ball(detail),
    local = m.clone().multiply(place(at, turn)),
    curl: number[] = [],
    base = pts.map((u) => new T.Vector3(u.x / r[0], u.y / r[1], u.z / r[2]).normalize()),
    v = pts.map((u, i) => {
      const p = new T.Vector3(u.x * r[0], u.y * r[1], u.z * r[2]), c = curlAt((p.x + at[0]) / w.pitch, (p.y + at[1]) / w.pitch, (p.z + at[2]) / w.pitch, w.seed);
      curl.push(c);
      return p.addScaledVector(base[i], curlOut(c, w));
    }),
    sums = pts.map(() => new T.Vector3()),
    e1 = new T.Vector3(), e2 = new T.Vector3();
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]];
    e1.subVectors(v[b], v[a]).cross(e2.subVectors(v[c], v[a]));
    for (const k of [a, b, c]) sums[k].add(e1);
  }
  tmp.nm.getNormalMatrix(local);
  for (const k of tri) {
    tmp.a.copy(v[k]).applyMatrix4(local);
    out.p.push(tmp.a.x, tmp.a.y, tmp.a.z);
    tmp.b.copy(sums[k]).normalize().addScaledVector(base[k], 0.3).applyMatrix3(tmp.nm).normalize();
    out.n.push(tmp.b.x, tmp.b.y, tmp.b.z);
    tmp.col.copy(lin(tone)).lerp(lin(top), 0.6 * sstep(tmp.b.y, 0.1, 0.9) * sstep(curl[k], 0.1, 0.7)).multiplyScalar(curlTone(curl[k]) * mix(0.84, 1, sstep(tmp.b.y, -0.9, 0.1)));
    out.c.push(tmp.col.r, tmp.col.g, tmp.col.b);
  }
}
/** A round, tapering limb through points, closed at its end. */
function limb(out: Soup, m: T.Matrix4, points: V3[], radii: number[], paint: (t: number, into: T.Color) => unknown, seg = 8, steps = 6, wool?: Wool, top?: string) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), false, 'centripetal'),
    frames = curve.computeFrenetFrames(steps, false),
    rad = (t: number) => {
      const f = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f));
      return mix(radii[i], radii[i + 1], f - i);
    };
  const curls = new Map<number, number>();
  // Faces are wound from the curve itself: a tube's outside is away from its own middle line.
  const tube = soup();
  sheet(tube, m, steps + 1, seg, (r, c, v) => {
    const t = Math.min(1, r / steps), a = (TAU * c) / seg, end = r > steps ? 0.02 : 1;
    curve.getPointAt(t, v);
    const k = rad(t) * end * (wool && !r ? 0.3 : 1), // wool's first ring drawn in, so its root never shows a rim
      j = Math.min(steps, r),
      out_ = new T.Vector3().addScaledVector(frames.normals[j], Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
    v.addScaledVector(out_, k);
    if (r > steps) v.addScaledVector(frames.tangents[steps], rad(1) * 0.55);
    if (wool) {
      const q = curlAt(v.x / wool.pitch, v.y / wool.pitch, v.z / wool.pitch, wool.seed);
      curls.set(r * 100 + (c % seg), q);
      v.addScaledVector(out_, r ? curlOut(q, wool) * end : 0);
    }
  }, (r, c, _row, _col, into) => {
    paint(Math.min(1, r / steps), into);
    if (wool) into.multiplyScalar(curlTone(curls.get(r * 100 + (c % seg)) ?? 1));
  }, { wrap: true, from: undefined });
  // One global check of the winding against the curve.
  let facing = 0;
  const p = new T.Vector3(), n = new T.Vector3(), inv = m.clone().invert(), near = new T.Vector3();
  for (let i = 0; i < tube.p.length; i += 27) {
    p.set(tube.p[i], tube.p[i + 1], tube.p[i + 2]).applyMatrix4(inv);
    n.set(tube.n[i], tube.n[i + 1], tube.n[i + 2]);
    let best = Infinity;
    for (let s = 0; s <= 8; s++) {
      curve.getPointAt(s / 8, tmp.a);
      const d = tmp.a.distanceToSquared(p);
      if (d < best) {
        best = d;
        near.copy(tmp.a);
      }
    }
    facing += n.dot(p.sub(near));
  }
  // Wool is lit like the fleece it grows out of: paler on top, in shade beneath.
  if (top)
    for (let i = 0; i < tube.c.length; i += 3) {
      const up = facing < 0 ? -tube.n[i + 1] : tube.n[i + 1];
      tmp.col.setRGB(tube.c[i], tube.c[i + 1], tube.c[i + 2]).lerp(lin(top), 0.5 * sstep(up, 0.1, 0.9)).multiplyScalar(mix(0.84, 1, sstep(up, -0.9, 0.1)));
      tmp.col.toArray(tube.c, i);
    }
  append(out, tube, facing < 0);
}

export type AlpacaTone = 'cream' | 'fawn';
const ALPACA = {
  cream: { wool: '#e6dac1', top: '#f6eedd', face: '#e9dcc3', leg: '#dccdb0', ear: '#d9c7a8' },
  fawn: { wool: '#ab855f', top: '#cbab84', face: '#bd9670', leg: '#987353', ear: '#987353' },
};
function buildAlpaca(tone: AlpacaTone, grazing: boolean, seed: number): Soup {
  const out = soup(), I = new T.Matrix4(), A = ALPACA[tone], dark = '#3a302b',
    wool: Wool = { pitch: 0.118, amp: 0.05, seed: seed * 7 + 1 };
  // The fleece: a deep barrel, fuller at the shoulders, and a soft tuft of a tail.
  fleece(out, I, [0, 0.555, -0.085], [0.187, 0.175, 0.3], A.wool, A.top, wool, 6);
  fleece(out, I, [0, 0.555, -0.395], [0.048, 0.092, 0.042], A.wool, A.top, { ...wool, amp: 0.024 }, 1, [0.35, 0, 0]);
  // Legs: full woolly breeches to the knee, slim and clean below, on dark two-toed feet.
  for (const [x, z] of [[-0.094, 0.14], [0.094, 0.14], [-0.1, -0.25], [0.1, -0.25]]) {
    const hind = z < 0;
    limb(out, I, [[x, 0.47, z], [x * 1.03, 0.36, z], [x * 1.03, 0.205, z - (hind ? 0.008 : 0)]], [0.07, hind ? 0.092 : 0.082, 0.056], (t, c) => c.copy(lin(A.wool)).multiplyScalar(mix(0.96, 0.88, t)), 10, 6, { ...wool, amp: 0.03 });
    limb(out, I, [[x, 0.25, z - (hind ? 0.006 : 0)], [x, 0.13, z - (hind ? 0.012 : 0)], [x, 0.03, z + 0.004]], [0.038, 0.032, 0.037], (t, c) => c.copy(lin(A.leg)).multiplyScalar(mix(0.92, 0.82, t)), 7, 3);
    for (const s of [-1, 1]) blob(out, I, [x + s * 0.017, 0.018, z + 0.022], [0.0195, 0.02, 0.037], dark, [0, s * 0.12, 0], 6, 4);
  }
  // The neck, long and woolly, and the head on it.
  const neck: V3[] = grazing ? [[0, 0.5, -0.02], [0, 0.585, 0.16], [0, 0.585, 0.33], [0, 0.43, 0.475], [0, 0.25, 0.54]] : [[0, 0.5, -0.01], [0, 0.575, 0.13], [0, 0.725, 0.25], [0, 0.87, 0.31], [0, 0.99, 0.335]];
  limb(out, I, neck, [0.13, 0.158, 0.12, 0.092, 0.08], (_t, c) => c.copy(lin(A.wool)), 16, 15, { ...wool, amp: 0.044 }, A.top);
  const head = grazing ? place([0, 0.2, 0.562], [1.02, 0, 0]) : place([0, 1.0, 0.345], [0.1, 0.3 * (hash(seed) - 0.5), 0]),
    fine: Wool = { pitch: 0.072, amp: 0.03, seed: seed * 7 + 4 };
  fleece(out, head, [0, 0.01, -0.008], [0.079, 0.08, 0.074], A.wool, A.top, fine, 2); // the woolly cheeks
  fleece(out, head, [0, 0.092, 0.014], [0.064, 0.056, 0.064], A.top, A.top, fine, 3); // the topknot
  // The clean face: a short wedge with a soft muzzle, dark nostrils and a gentle mouth.
  limb(out, head, [[0, 0.026, 0.02], [0, 0.012, 0.1], [0, -0.006, 0.158]], [0.062, 0.05, 0.037], (_t, c) => c.copy(lin(A.face)), 10, 5);
  blob(out, head, [0, -0.012, 0.163], [0.036, 0.029, 0.026], (_x, y, z, c) => c.copy(lin(A.face)).multiplyScalar(y < -0.3 && z > 0.2 ? 0.82 : 1.02), [0, 0, 0], 9, 6);
  blob(out, head, [0, 0.0, 0.187], [0.019, 0.011, 0.007], '#6d5449', [-0.2, 0, 0], 7, 4);
  for (const s of [-1, 1]) {
    blob(out, head, [s * 0.05, 0.035, 0.075], [0.011, 0.0165, 0.0155], '#2a221e', [0, s * 0.2, 0], 8, 5);
    blob(out, head, [s * 0.0585, 0.042, 0.083], [0.0035, 0.005, 0.0045], '#fbf4e6', [0, 0, 0], 5, 3);
    // Spear-shaped ears, upright and a little apart.
    blob(out, head, [s * 0.062, 0.122, -0.022], [0.018, 0.052, 0.012], (_x, _y, z, c) => c.copy(lin(z > 0.2 ? '#caa596' : A.ear)), [-0.15, s * 0.3, s * -0.32], 7, 6, (v) => (v.x *= 1 - 0.45 * Math.max(0, v.y) ** 2));
  }
  footShade(out, 0.8, 0.22);
  return out;
}

export type PenguinPose = 'stand' | 'turn' | 'flap';
/**
 * A Humboldt penguin, 0.42 tall: a dark grey-brown back, a white front with the one black band that
 * loops over the breast and down each flank, a black head with a white line from the bill over the
 * eye and round to the throat, and bare pink skin at the foot of its heavy bill.
 */
function buildPenguin(pose: PenguinPose, seed: number): Soup {
  const out = soup(), I = new T.Matrix4(), DARK = '#3f3f44', WHITE = '#efe9dc', PINK = '#d8a093';
  // The body's rings from the feet up: [y, half width, half depth, middle z].
  const B = [[0.026, 0.02, 0.02, -0.008], [0.04, 0.066, 0.062, -0.006], [0.085, 0.09, 0.086, 0.002], [0.145, 0.098, 0.095, 0.006], [0.205, 0.092, 0.089, 0.005], [0.245, 0.079, 0.076, 0.003], [0.275, 0.064, 0.062, 0.002], [0.305, 0.052, 0.052, 0.002]];
  // Columns by the angle from the breast: the band's two edges are columns of their own.
  const cols = [0, 0.5, 0.82, 1.08, 1.4, 1.95, 2.55, Math.PI],
    angle = (c: number) => (c <= 7 ? cols[c] : -cols[14 - c]);
  sheet(out, I, 7, 14, (r, c, v) => {
    const a = angle(c % 14), [y, w, d, z] = B[r];
    v.set(Math.sin(a) * w, y, z + Math.cos(a) * d);
  }, (r, _c, row, col, into) => {
    const k = col < 7 ? col : 13 - col;
    const band = (k === 2 && row >= 1 && row <= 5) || (row === 5 && k < 3);
    into.copy(lin(band ? DARK : k <= 3 ? WHITE : DARK)).multiplyScalar(mix(0.92, 1.04, r / 7));
  }, { wrap: true, from: [0, 0.16, 0] });
  // The head, on its own turn.
  const head = place([0, 0.305, 0.002], [0.04, pose === 'turn' ? 0.95 : pose === 'flap' ? -0.2 : 0.35 * (hash(seed) - 0.5), 0]),
    H = [[-0.018, 0.054, 0.053, 0], [0.008, 0.05, 0.05, 0.002], [0.034, 0.055, 0.056, 0.006], [0.062, 0.055, 0.058, 0.008], [0.088, 0.042, 0.045, 0.005], [0.104, 0.0005, 0.0005, 0.0]],
    hc = [0, 0.55, 0.95, 1.3, 1.75, 2.4, Math.PI];
  sheet(out, head, 5, 12, (r, c, v) => {
    const k = c % 12, a = k <= 6 ? hc[k] : -hc[12 - k], [y, w, d, z] = H[r];
    v.set(Math.sin(a) * w, y, z + Math.cos(a) * d);
  }, (_r, _c, row, col, into) => {
    const k = col < 6 ? col : 11 - col,
      white = (k === 2 && row <= 3) || (row === 0 && k < 3) || (row === 3 && k === 1);
    into.copy(lin(white ? WHITE : DARK));
  }, { wrap: true, from: [0, 0.04, 0] });
  blob(out, head, [0, 0.042, 0.056], [0.024, 0.021, 0.018], PINK, [0, 0, 0], 8, 5); // the bare skin round the bill
  limb(out, head, [[0, 0.043, 0.06], [0, 0.04, 0.088], [0, 0.029, 0.11]], [0.017, 0.0145, 0.007], (t, c) => c.copy(lin(t > 0.45 && t < 0.7 ? '#a59c90' : '#35322f')), 7, 6);
  for (const s of [-1, 1]) {
    blob(out, head, [s * 0.046, 0.056, 0.036], [0.0075, 0.0085, 0.0085], '#241f1d', [0, 0, 0], 7, 4);
    blob(out, head, [s * 0.0515, 0.0595, 0.0405], [0.0024, 0.003, 0.003], '#fbf4e6', [0, 0, 0], 5, 3);
    // The flipper: a flat paddle, dark outside and pale within, held in or out.
    const open = pose === 'flap' ? 1.15 : 0.16 + 0.1 * hash(seed + s),
      wing = place([s * 0.088, 0.235, -0.004], [0, 0, s * open]);
    blob(out, wing, [s * 0.006, -0.075, 0], [0.013, 0.088, 0.034], (x, _y, _z, c) => c.copy(lin(x * s < -0.25 ? '#d8d1c4' : DARK)), [0.12, 0, 0], 8, 6, (v) => (v.z *= 1 - 0.3 * Math.max(0, -v.y) ** 2));
    blob(out, I, [s * 0.042, 0.015, 0.034], [0.031, 0.015, 0.046], '#6e5a55', [0, s * 0.22, 0], 7, 4);
  }
  blob(out, I, [0, 0.05, -0.078], [0.036, 0.022, 0.042], DARK, [0.5, 0, 0], 7, 4); // the tail
  footShade(out, 0.8, 0.12);
  return out;
}

export type MacawKind = 'blue' | 'scarlet';
const MACAW = {
  blue: { back: '#4f86a8', chest: '#d9a648', crown: '#7f9d5c', throat: '#3f3a36', mid: '#5b93ad', flight: '#3f6a8c', tail: '#4b7fa0', tailUnder: '#d9a648', bill: '#3b3632', bill2: '#3b3632' },
  scarlet: { back: '#b1483d', chest: '#b1483d', crown: '#b1483d', throat: '#b1483d', mid: '#d9a648', flight: '#4b7fa0', tail: '#a8443a', tailUnder: '#8f3b34', bill: '#e2d5bd', bill2: '#3b3632' },
};
/**
 * A macaw on its perch (the origin, the top of the bar it grips), 0.24 above it and its tail 0.15
 * below: head and body one sleek form leaning forward, a bare white cheek, a great hooked bill, the
 * wings folded flat along its sides in broad bands of feathers, and a long tapering tail.
 */
function buildMacaw(kind: MacawKind, seed: number): Soup {
  const out = soup(), I = new T.Matrix4(), M = MACAW[kind];
  // Head and body as one: rings from the tail's root to the crown [y, middle z, half width, front, back].
  const B = [[-0.016, -0.036, 0.004, 0.004, 0.004], [0.006, -0.032, 0.034, 0.032, 0.026], [0.05, -0.014, 0.053, 0.05, 0.036], [0.096, 0.002, 0.06, 0.056, 0.042], [0.136, 0.016, 0.055, 0.047, 0.043], [0.163, 0.027, 0.0475, 0.04, 0.043], [0.19, 0.035, 0.0495, 0.044, 0.047], [0.218, 0.037, 0.043, 0.041, 0.043], [0.236, 0.034, 0.022, 0.022, 0.024], [0.241, 0.032, 0.001, 0.001, 0.001]],
    cols = [0, 0.42, 0.95, 1.5, 2.05, 2.6, Math.PI],
    turn = 0.55 * (hash(seed + 3) - 0.5);
  sheet(out, I, B.length - 1, 12, (r, c, v) => {
    const k = c % 12, a = k <= 6 ? cols[k] : -cols[12 - k], [y, z, w, f, b] = B[r], ca = Math.cos(a), twist = turn * sstep(r, 4, 6);
    v.set(Math.sin(a) * w, 0, ca * (ca > 0 ? f : b));
    v.applyAxisAngle(tmp.a.set(0, 1, 0), twist).add(tmp.b.set(0, y, z));
  }, (r, _c, row, col, into) => {
    const k = col < 6 ? col : 11 - col,
      cheek = row >= 5 && row <= 6 && (k === 1 || k === 2);
    into.copy(lin(cheek ? '#efe7d8' : row >= 7 && k < 3 ? M.crown : row >= 5 ? (row === 5 && k < 3 ? M.throat : M.back) : k < 3 ? M.chest : M.back)).multiplyScalar(mix(0.86, 1.04, sstep(r, 0, 5)));
  }, { wrap: true, from: [0, 0.1, 0] });
  const head = place([0, 0.196, 0.036], [0, turn, 0]);
  // The bill: a deep hook over a short dark lower half.
  limb(out, head, [[0, 0.006, 0.026], [0, 0.007, 0.056], [0, -0.012, 0.079], [0, -0.04, 0.076]], [0.0265, 0.0235, 0.0155, 0.0045], (_t, c) => c.copy(lin(M.bill)), 9, 6);
  blob(out, head, [0, -0.024, 0.047], [0.0165, 0.0135, 0.018], M.bill2, [0.35, 0, 0], 7, 4);
  for (const s of [-1, 1]) {
    blob(out, head, [s * 0.0425, 0.008, 0.02], [0.0065, 0.0088, 0.0088], '#241f1d', [0, s * 0.3, 0], 7, 4);
    blob(out, head, [s * 0.0482, 0.0115, 0.024], [0.0024, 0.003, 0.003], '#fbf4e6', [0, 0, 0], 5, 3);
    // The wing, shoulder to tip, lying on the flank: small feathers, a middle band, the long flights.
    const S = new T.Vector3(s * 0.05, 0.158, 0.006), E = new T.Vector3(s * 0.02, -0.062, -0.077),
      L = E.clone().sub(S), dir = L.clone().normalize(),
      O = new T.Vector3(s, 0.12, -0.3).addScaledVector(dir, -new T.Vector3(s, 0.12, -0.3).dot(dir)).normalize(),
      W = new T.Vector3().crossVectors(dir, O),
      width = [0.002, 0.036, 0.043, 0.041, 0.034, 0.022, 0.001];
    sheet(out, I, 6, 8, (r, c, v) => {
      const a = (TAU * c) / 8, t = Math.min(1, r / 6 + (r > 1 && r < 6 && c % 2 ? 0.035 : 0));
      v.copy(S).addScaledVector(L, t).addScaledVector(W, Math.cos(a) * width[r]).addScaledVector(O, Math.sin(a) * width[r] * 0.42 + 0.004);
    }, (r, _c, row, _col, into) => into.copy(lin(row < 2 ? M.back : row === 2 ? M.mid : M.flight)).multiplyScalar(row > 2 ? mix(1.05, 0.88, (r - 3) / 3) : 1), { wrap: true, from: S.clone().addScaledVector(L, 0.5).toArray() as V3 });
    blob(out, I, [s * 0.023, 0.004, 0.004], [0.0135, 0.0135, 0.023], '#6a625c', [0.1, s * 0.12, 0], 6, 4); // the foot round its perch
  }
  // The long tail: tapering feathers hanging below the perch.
  for (const [x, len, w, colour] of [[-0.014, 0.115, 0.0165, M.flight], [0.014, 0.115, 0.0165, M.flight], [0, 0.155, 0.018, M.tail]] as const)
    blob(out, I, [x, 0.004 - len / 2, -0.046 - len * 0.19], [w, len / 2, 0.0095], (_x, _y, z, c) => c.copy(lin(z > 0.2 ? M.tailUnder : colour)), [0.36, 0, x * 4], 6, 6, (v) => (v.x *= 1 - 0.5 * Math.max(0, -v.y)));
  return out;
}

/* ------------------------------------------------------------------ */
/* The builders                                                        */
/* ------------------------------------------------------------------ */
export function createCuyAnimals(ctx: TownContext, _kit?: Kit) {
  const { material } = ctx;
  void _kit;
  const built = new Map<string, T.BufferGeometry>();
  /** One mesh of a soup, its geometry shared by every animal built the same. */
  function animal(name: string, key: string, make: () => Soup, scale: number) {
    let geometry = built.get(key);
    if (!geometry) {
      const s = make();
      geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(s.p, 3));
      geometry.setAttribute('normal', new T.Float32BufferAttribute(s.n, 3));
      geometry.setAttribute('color', new T.Float32BufferAttribute(s.c, 3));
      built.set(key, geometry);
    }
    // Drawn on its own (before batching) it needs its vertex colours; batch() gives it the town's.
    const m = new T.Mesh(geometry, material('#ffffff', 'fabric'));
    m.castShadow = m.receiveShadow = true;
    m.userData.ground = true; // its own foot shade, not the buildings' (see the head of this file)
    const g = new T.Group();
    g.name = name;
    g.scale.setScalar(scale);
    g.add(m);
    return g;
  }
  return {
    /** A guinea pig: 0.47 nose to rump and 0.25 high at scale 1 (upright 0.4). `seed` varies its locks, its patches' edges and its head's turn. */
    cuy({ coat = 'caramel', pose = 'stand', poncho: cloth = false, seed = 1, scale = 1 }: CuyOptions = {}) {
      const weave = cloth === true ? (['crimson', 'teal', 'mustard', 'charcoal'] as const)[Math.floor(hash(seed + 91) * 4)] : cloth || null;
      return animal('cuy', `cuy|${coat}|${pose}|${weave}|${seed}`, () => buildCuy(coat, pose, weave, seed), scale);
    },
    alpaca({ tone = 'cream', grazing = false, seed = 1, scale = 1 }: { tone?: AlpacaTone; grazing?: boolean; seed?: number; scale?: number } = {}) {
      return animal('alpaca', `alpaca|${tone}|${grazing}|${seed}`, () => buildAlpaca(tone, grazing, seed), scale);
    },
    penguin({ seed = 1, pose = 'stand', scale = 1 }: { seed?: number; pose?: PenguinPose; scale?: number } = {}) {
      return animal('penguin', `penguin|${pose}|${seed}`, () => buildPenguin(pose, seed), scale);
    },
    macaw({ kind = 'blue', seed = 1, scale = 1 }: { kind?: MacawKind; seed?: number; scale?: number } = {}) {
      return animal('macaw', `macaw|${kind}|${seed}`, () => buildMacaw(kind, seed), scale);
    },
  };
}
