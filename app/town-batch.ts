import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  COURSE_HEIGHT,
  GROUND_KINDS,
  SURFACE_UV_KINDS,
  WASH_PEAK,
  projectMaterialUV,
  readsUV,
  surfacePattern,
  type SurfaceKind,
} from './city-materials';
import * as plan from './town-plan';
import { finish, type Steps, type TownContext } from './town-shared';

/* ------------------------------------------------------------------ */
/* Static batching by surface family                                   */
/* ------------------------------------------------------------------ */
/*
 * What a merged mesh holds, a vertex. Nearly all the town's vertex data is these meshes, so each
 * value takes the bytes it needs and no more, and every vertex is held once (the meshes are indexed:
 * a triangle's corners name their vertices):
 * - position: 3 floats, in the batched group's frame.
 * - normal: 3 of 4 Int16, normalised (a step of 1/32767, 0.002 of a degree).
 * - color: 4 half floats, linear (r, g, b and 1). Not bytes: a lit white edge runs past 1, and linear
 *   bytes would step in the darks; a half's step is a two-thousandth of the value, whatever it is.
 * - aBake: 4 normalised bytes (contact, eave, corner, pattern; city-materials' bakeShader).
 * - uv: 2 floats, and only where the mesh's material reads it (city-materials' readsUV): masonry,
 *   roofs, wood, glass, streets, sand and textured ground. Leaves, metal, paint, cloth and bark have none.
 * - aWash (4 floats) and aWindow (4 normalised bytes): only on washed meshes and on glass.
 * Read them through the attributes' getX to getW (three's fromBufferAttribute does), which give the
 * plain values back whatever the form; never through `.array`. A mean over a mesh's points goes by its
 * triangles' corners (through the index): a vertex is held once, however many triangles meet in it.
 * Normals and colours take 4 components where 3 are read because a vertex attribute has to start on
 * 4 bytes: 3 x 16 bits is a form Direct3D has none for and Metal reads slowly, so the browser would
 * repack it itself, at the first frame.
 */
/** batch() bakes contact and eave distances up to this many units (the shader's `aBake * 4.`). */
const BAKE_RANGE = 4;
/** The concave-corner distance's reach (aBake.z, 0..1 over this many units). */
const CORNER_REACH = 1;
/**
 * A face takes the corner bake only along its spans of at least this much: the bake is linear
 * between a face's vertices (a box's are at its edges), so a narrower span (a door between its
 * jambs, a step's tread, a frame) would darken all over instead of toward its corner.
 */
const CORNER_SPAN = 0.9;
/** The top-lit gradient: an object's tone at its foot and at its top (5 units up at most). */
const TOP_LIT = [0.91, 1.055] as const;
/** A mesh whose box in g is its own: a plain or rounded box turned only in quarter turns. */
function isSquareBox(o: T.Mesh, toG: T.Matrix4) {
  if (!(o.geometry instanceof RoundedBoxGeometry) && o.geometry.type !== 'BoxGeometry') return false;
  const e = toG.elements;
  for (let c = 0; c < 3; c++) {
    const big = [e[c * 4], e[c * 4 + 1], e[c * 4 + 2]].filter((v) => Math.abs(v) > 1e-4).length;
    if (big !== 1) return false;
  }
  return true;
}
/** Where a ray from q along the unit direction at d[k] enters the box at b[j] (its low corner, then its high one), within `limit` (limit when it misses). */
function rayBox(q: Float64Array, d: Float64Array, k: number, b: number[], j: number, limit: number) {
  let t0 = 0,
    t1 = limit;
  for (let a = 0; a < 3; a++) {
    const way = d[k + a],
      lo = b[j + a],
      hi = b[j + 3 + a];
    if (Math.abs(way) < 1e-9) {
      if (q[a] < lo || q[a] > hi) return limit;
      continue;
    }
    const ta = (lo - q[a]) / way,
      tb = (hi - q[a]) / way;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 > t1) return limit;
  }
  return t0;
}
/** The points `from` to `to` of p through m into `out`: BufferGeometry.applyMatrix4's own sums, kept as floats. */
function movePoints(p: Float32Array, m: number[], out: Float32Array, from: number, to: number) {
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15] = m;
  for (let i = from * 3; i < to * 3; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2],
      w = 1 / (e3 * x + e7 * y + e11 * z + e15);
    out[i] = (e0 * x + e4 * y + e8 * z + e12) * w;
    out[i + 1] = (e1 * x + e5 * y + e9 * z + e13) * w;
    out[i + 2] = (e2 * x + e6 * y + e10 * z + e14) * w;
  }
}
/** The first `count` normals of n through a normal matrix into `out`, of unit length. */
function turnNormals(n: Float32Array, m: number[], out: Float32Array, count: number) {
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8] = m;
  for (let i = 0; i < count * 3; i += 3) {
    const a = n[i],
      b = n[i + 1],
      c = n[i + 2],
      x = e0 * a + e3 * b + e6 * c,
      y = e1 * a + e4 * b + e7 * c,
      z = e2 * a + e5 * b + e8 * c,
      k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    out[i] = x * k;
    out[i + 1] = y * k;
    out[i + 2] = z * k;
  }
}
/** The box round the first `count` points of p. */
function boundsOf(p: Float32Array, count: number) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count * 3; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
}
/** The sphere three would cull the points by (computeBoundingSphere's): about the middle of their box. */
function sphereOf(p: Float32Array, count: number, box: T.Box3) {
  const c = box.getCenter(new T.Vector3());
  let far = 0;
  for (let i = 0; i < count * 3; i += 3) {
    const dx = c.x - p[i],
      dy = c.y - p[i + 1],
      dz = c.z - p[i + 2];
    far = Math.max(far, dx * dx + dy * dy + dz * dz);
  }
  return new T.Sphere(c, Math.sqrt(far));
}
/** The nearest half float to a colour's component (0 or more), from its bits as a float. */
const half = (float: number, value: number) => (float < 0x38800000 ? Math.round(value * 2 ** 24) : ((float + 0x1000) >>> 13) - 0x1c000),
  HALF_ONE = 0x3c00;

/*
 * Night windows. Every glass pane carries its own light in `aWindow` (four normalised bytes, the
 * same on each of its vertices): r its level tonight (0 dark, 0.45 dim, 0.7 cool, 1 full), g its
 * tint (0 warm, 128 exactly today's glow, 255 cool), b the night clock's `out` at which it goes
 * dark and a the `wake` at which it comes on in the morning (255 = never). The glass shader
 * reads them against the window clock (city-materials' setWindows).
 */
export type WindowRole = 'home' | 'residence' | 'civic' | 'studio' | 'villa' | 'campus' | 'kiosk' | 'cab' | 'beacon' | 'dial' | 'vehicle' | 'cockpit' | 'entrance' | 'unlit' | 'clear';
type Mix = { lit: number; dim: number; cool: number; goes: number; span: [number, number]; risers: number };
/**
 * Evening share lit (of which dim and cool), share that goes out and over which stretch of `out`, early risers.
 * Cool stays an accent (about one lit room in ten, besides the phone box): the pale cool white reads as a flat grey
 * card beside the warm panes, so a whole ribbon or a row of arches in it looks like a blank board. The evening starts
 * full (about two rooms in three) and thins after 22:00: at 0.4 and 0.55 the town hall and the archive were nearly
 * dark subjects in their own chapters and the evening town read as half-dark and grey.
 */
const WINDOW_MIX: Partial<Record<WindowRole, Mix>> = {
  home: { lit: 0.7, dim: 0.25, cool: 0.1, goes: 0.5, span: [0.03, 0.97], risers: 0.25 }, // 22:08-02:22
  // The Visiting PhD Residence: one light a flat, warm only and a calmer share lit (its lobby is lit late).
  residence: { lit: 0.6, dim: 0.3, cool: 0, goes: 0.5, span: [0.03, 0.97], risers: 0.25 }, // 22:08-02:22
  civic: { lit: 0.65, dim: 0.25, cool: 0.1, goes: 0.75, span: [0.02, 0.45], risers: 0 }, // cleaners, 22:05-00:02
  studio: { lit: 0.85, dim: 0, cool: 0.1, goes: 0.5, span: [0.6, 0.98], risers: 0 }, // 00:42-02:25
  // The sky villa (town-sky-villa): as the reference's dusk, every window lit in the evening, warm
  // (a fifth of them dim, none cool); then half go out one by one, late, and the rest stay on till
  // morning, as half the homes' lit rooms do, so the island is never a dark shape in the deep night
  // (09:30 in Beijing). Not one of the town's rooms: check-town's shares and its count of night
  // lamps leave it out.
  villa: { lit: 1, dim: 0.2, cool: 0, goes: 0.5, span: [0.3, 0.9], risers: 0.25 }, // 23:20-02:02
  // SDE4 on the tropic island (town-sde4): offices and studios, three in four lit in the evening (a
  // fifth of them dim, cool kept an accent), half going out one by one between 22:30 and 01:30, a
  // few early risers. Not one of the town's rooms either: check-town's shares and night lamps leave
  // it out, as they leave the villa.
  campus: { lit: 0.75, dim: 0.2, cool: 0.15, goes: 0.5, span: [0.11, 0.78], risers: 0.1 }, // 22:30-01:30
};
/** [level, tint, off, wake] for panes that never change (1 = never). */
const WINDOW_FIXED: Partial<Record<WindowRole, number[]>> = {
  kiosk: [0.8, 1, 1, 1],
  // The control tower's cab: lit all night, dim and warm, a room kept low to see out of. The kiosk's
  // pale cool white over its eight big panes read as a frosted acrylic lantern, the brightest and
  // the only cool light at the airport.
  cab: [0.55, 0.25, 1, 1],
  beacon: [1, 0, 1, 1],
  dial: [1, 0.5, 1, 1],
  vehicle: [0.85, 0.25, 1, 1],
  // The parked plane's cockpit: a dim warm glow all night, its instruments' and no more. Lit as its
  // cabin is, the windscreen's wrap round the nose read as a headlight, the brightest thing near it.
  cockpit: [0.3, 0.25, 1, 1],
  // The sky villa's front door: the hall behind it, warm and left on all night.
  entrance: [0.85, 0.25, 1, 1],
  unlit: [0, 0, 1, 1],
  // Glass that is no window (the residence's balustrades): never lit.
  clear: [0, 0, 1, 1],
};
type WindowPane = { role: WindowRole; place: string; at: T.Vector3; light: number[] };
type Claimed = { off: Set<number>; wake: Set<number> };
const byte = (v: number) => Math.round(v * 255);
/** Five uniform draws from a pane's world centre (to the centimetre): the same pane gets the same light on every build. */
function paneDraws(p: T.Vector3) {
  let h = Math.imul(Math.round(p.x * 100), 0x27d4eb2d) ^ Math.imul(Math.round(p.y * 100), 0x165667b1) ^ Math.imul(Math.round(p.z * 100), 0x9e3779b1);
  return Array.from({ length: 5 }, () => {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  });
}
/** The free byte nearest lo + (hi - lo) * u in [lo, hi], searching up and wrapping to lo: no two panes switch together. */
function claim(set: Set<number>, lo: number, hi: number, u: number) {
  if (!(lo < hi)) throw new Error(`Empty window span ${lo}..${hi}`);
  for (let i = 0, b = lo + Math.round((hi - lo) * u); i <= hi - lo; i++, b = b >= hi ? lo : b + 1)
    if (!set.has(b)) {
      set.add(b);
      return b;
    }
  throw new Error(`No free window byte in ${lo}..${hi}`);
}
/**
 * A pane's four aWindow bytes. `windowLit` panes are lit at today's colour (at full level, or at
 * the level `windowLit` gives as a number) and go out no earlier than 01:22. A `nightLight` pane
 * is a dim warm lamp left on all night (the dim look, never out, never a riser), so the deep night
 * keeps a few warm points. Only a pane that is dark by morning can be an early riser, so every
 * riser comes on from dark rather than brightening a lamp left on all night.
 */
function windowLight(o: T.Object3D, role: WindowRole, at: T.Vector3, claimed: Claimed) {
  const fixed = WINDOW_FIXED[role];
  if (fixed) return fixed.map(byte);
  if (o.userData.nightLight) return [byte(0.45), 0, 255, 255];
  const m = WINDOW_MIX[role]!,
    [u0, u1, u2, u3, u4] = paneDraws(at),
    forced = !!o.userData.windowLit,
    forcedLevel = typeof o.userData.windowLit === 'number' ? o.userData.windowLit : 1;
  const lit = forced || u0 < m.lit,
    dim = !forced && u1 < m.dim,
    cool = !forced && !dim && u1 < m.dim + m.cool;
  const level = !lit ? 0 : forced ? forcedLevel : dim ? 0.45 : cool ? 0.7 : 1;
  const tint = forced ? 0.5 : !lit || dim ? 0 : cool ? 1 : u2 < 0.7 ? 0 : 0.5; // dark panes get 0: risers are warm
  const lo = forced ? Math.max(m.span[0], 0.75) : m.span[0],
    hi = forced ? Math.min(0.98, Math.max(m.span[1], lo + 0.2)) : m.span[1];
  const off = lit && u3 < m.goes ? claim(claimed.off, byte(lo), byte(hi), u3 / m.goes) : 255;
  return [byte(level), byte(tint), off, u4 < m.risers && (!lit || off < 255) ? claim(claimed.wake, 10, 245, u4 / m.risers) : 255];
}

/**
 * Light from a lamp washed onto a wall (city-materials' WASH_FRAGMENT), asked for by a solid's
 * `userData.wash`: the lamp (x, y, z) and the wall's outward normal (nx, nz), both in the mesh's
 * parent's frame, its strength, and the half width across the wall it fades out by. `glow` lights
 * the whole mesh evenly at the wash's peak instead (a lamp's lens).
 */
export type Wash = { x: number; y: number; z: number; nx: number; nz: number; strength: number; half: number; glow?: boolean };
/**
 * A washed mesh's aWash in g's space (its `count` vertices' places `at` and `normals` already there;
 * toG takes its parent's frame to g's), written into `out` from vertex `start`: x the lamp's strength,
 * faded out on faces turned from the wall (a pier's returns stay dark, its bevels take a little), y
 * the distance across the wall from the lamp, z the height over it, w the half width negated (the
 * shader's gate: see city-materials' wash). Linear in position, so they interpolate exactly across a face.
 */
function writeWash(wash: Wash, toG: T.Matrix4, at: Float32Array, normals: Float32Array, count: number, out: Float32Array, start: number) {
  const lamp = new T.Vector3(wash.x, wash.y, wash.z).applyMatrix4(toG),
    face = new T.Vector3(wash.nx, 0, wash.nz).transformDirection(toG);
  for (let i = 0, a = 0, w = start * 4; i < count; i++, a += 3, w += 4) {
    out[w + 3] = -wash.half;
    if (wash.glow) {
      out[w] = wash.strength;
      out[w + 2] = WASH_PEAK;
      continue;
    }
    const dx = at[a] - lamp.x,
      dz = at[a + 2] - lamp.z,
      facing = normals[a] * face.x + normals[a + 1] * face.y + normals[a + 2] * face.z;
    out[w] = wash.strength * T.MathUtils.smoothstep(facing, 0.3, 0.9);
    out[w + 1] = dx * face.z - dz * face.x;
    out[w + 2] = at[a + 1] - lamp.y;
  }
}

/* ------------------------------------------------------------------ */
/* A mesh's geometry as batch() reads it                               */
/* ------------------------------------------------------------------ */
/**
 * A geometry's vertices once each, as plain floats, and its triangles' corners as places in them.
 * An indexed geometry keeps its own vertices, in their own order; an un-indexed one is welded, and an
 * indexed one whose faces each bring their own corners (`loose`: the zoo's): the corners that share a
 * position, a normal and a colour to the last bit are one vertex, so nothing that reads them can tell
 * (the bake is worked out once a vertex, not once a corner).
 */
type Source = {
  /** The vertices the triangles use come first, `used` of `all`: a crown culled inside keeps vertices no triangle has. Those count in its bounds and its height, and are never drawn. */
  used: number;
  all: number;
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array | null;
  /** Kept only where batch() can read it: a geometry's own (`longitudinalUV`), or a round part's, that runs round it. */
  uv: Float32Array | null;
  /** The geometry's own aWash (the garden lamps' pools). */
  wash: Float32Array | null;
  corners: Uint16Array | Uint32Array;
};
const ROUND_GEOMETRY = new Set(['CylinderGeometry', 'ConeGeometry', 'LatheGeometry', 'SphereGeometry']);
type Attribute = T.BufferAttribute | T.InterleavedBufferAttribute;
/** The first `size` components of an attribute as plain floats: its own array where that is what it holds. */
function floats(a: Attribute, size: number) {
  if (a instanceof T.BufferAttribute && a.array instanceof Float32Array && a.itemSize === size) return a.array;
  const out = new Float32Array(a.count * size),
    read = [a.getX, a.getY, a.getZ, a.getW];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = read[c].call(a, i);
  return out;
}
/** `list`'s vertices of an array of `size` floats a vertex. */
function pick(array: Float32Array, size: number, list: Uint32Array, count: number) {
  const out = new Float32Array(count * size);
  if (size === 3)
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      const j = list[i] * 3;
      out[k] = array[j];
      out[k + 1] = array[j + 1];
      out[k + 2] = array[j + 2];
    }
  else for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) out[i * size + c] = array[list[i] * size + c];
  return out;
}
/** The bits of an array of floats, to compare them exactly. */
const bits = (array: Float32Array) => new Uint32Array(array.buffer, array.byteOffset, array.length);
/**
 * Welds corners `from` to `to` of an un-indexed geometry onto the `count` vertices found so far, by an
 * open table of their positions' and normals' bits (`rest`: whatever else must match): `corners` gets each corner's
 * vertex, `first` each vertex's first corner. Returns the count.
 */
function weld(p: Uint32Array, n: Uint32Array, rest: { bits: Uint32Array; size: number }[], table: Int32Array, mask: number, corners: Uint32Array, first: Uint32Array, from: number, to: number, count: number) {
  for (let i = from, a = from * 3; i < to; i++, a += 3) {
    const x = p[a], y = p[a + 1], z = p[a + 2], nx = n[a], ny = n[a + 1], nz = n[a + 2];
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d) ^ Math.imul(nx, 0x27d4eb2f) ^ Math.imul(ny, 0x165667b1) ^ Math.imul(nz, 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 15), 0x297a2d39);
    for (let slot = (h ^ (h >>> 13)) & mask; ; slot = (slot + 1) & mask) {
      const v = table[slot];
      if (v < 0) {
        table[slot] = count;
        first[count] = i;
        corners[i] = count++;
        break;
      }
      const j = first[v],
        b = j * 3;
      if (p[b] !== x || p[b + 1] !== y || p[b + 2] !== z || n[b] !== nx || n[b + 1] !== ny || n[b + 2] !== nz) continue;
      let same = true;
      for (const r of rest) for (let c = 0; c < r.size && same; c++) same = r.bits[i * r.size + c] === r.bits[j * r.size + c];
      if (same) {
        corners[i] = v;
        break;
      }
    }
  }
  return count;
}

/** batchSteps pauses each time it has done about this much work (vertices shaded, or what costs as much): some 0.3 ms on a laptop. */
const STEP = 6000;
/** Its loops take this many vertices at a time, so no mesh is too big to pause in. */
const RUN = 4096;
/** Reads a mesh's geometry (Source), pausing whenever `due` says the step is full. `scratch` keeps the weld's table from one geometry to the next (only the part it needs is cleared). */
function* read(o: T.Mesh, scratch: { table: Int32Array }, due: (work: number) => boolean): Steps<Source> {
  let geometry = o.geometry;
  if (!geometry.getAttribute('normal')) (geometry = geometry.clone()).computeVertexNormals();
  const { position: p, normal: n, color: c, uv: t, aWash: w } = geometry.attributes as Record<string, Attribute | undefined>,
    count = p!.count,
    position = floats(p!, 3),
    normal = floats(n!, 3),
    color = c ? floats(c, 3) : null,
    uv = t && (geometry.userData.longitudinalUV || ROUND_GEOMETRY.has(geometry.type)) ? floats(t, 2) : null,
    wash = w ? floats(w, 4) : null,
    /** The vertices `order` lists, the first `used` of them the triangles'. */
    take = (order: Uint32Array, used: number, all: number, corners: Uint16Array | Uint32Array): Source => ({
      used,
      all,
      position: pick(position, 3, order, all),
      normal: pick(normal, 3, order, all),
      color: color && pick(color, 3, order, all),
      uv: uv && pick(uv, 2, order, all),
      wash: wash && pick(wash, 4, order, all),
      corners,
    });
  if (geometry.index && !geometry.userData.loose) {
    const own = geometry.index.array as Uint16Array | Uint32Array,
      { place, used } = usedFirst(own, count);
    if (due(own.length / 8)) yield;
    if (used === count) return { used, all: count, position, normal, color, uv, wash, corners: own };
    const order = new Uint32Array(count),
      corners = new Uint32Array(own.length);
    for (let v = 0; v < count; v++) order[place[v]] = v;
    for (let i = 0; i < own.length; i++) corners[i] = place[own[i]];
    return take(order, used, count, corners);
  }
  if (o.userData.keepCorners) return { used: count, all: count, position, normal, color, uv, wash, corners: Uint32Array.from({ length: count }, (_, i) => i) };
  const size = 2 ** Math.ceil(Math.log2(count * 1.5)),
    corners = new Uint32Array(count),
    first = new Uint32Array(count),
    rest: { bits: Uint32Array; size: number }[] = [];
  if (color) rest.push({ bits: bits(color), size: 3 });
  if (uv) rest.push({ bits: bits(uv), size: 2 });
  if (wash) rest.push({ bits: bits(wash), size: 4 });
  if (scratch.table.length < size) scratch.table = new Int32Array(size);
  scratch.table.fill(-1, 0, size);
  let found = 0;
  for (let i = 0; i < count; i += RUN) {
    found = weld(bits(position), bits(normal), rest, scratch.table, size - 1, corners, first, i, Math.min(count, i + RUN), found);
    if (due(Math.min(count - i, RUN) / 4)) yield;
  }
  if (!geometry.index) return take(first, found, found, corners);
  // (Loose faces: their index, by the vertices their corners became.)
  const own = Uint32Array.from(geometry.index.array, (i) => corners[i]),
    { place, used } = usedFirst(own, found),
    order = new Uint32Array(found);
  for (let v = 0; v < found; v++) order[place[v]] = first[v];
  for (let i = 0; i < own.length; i++) own[i] = place[own[i]];
  if (due(own.length / 4)) yield;
  return take(order, used, found, own);
}
/** Where each of `count` vertices goes so that the ones an index uses come first, in their order, and those no triangle has last (where the merge leaves them out). */
function usedFirst(index: ArrayLike<number>, count: number) {
  const place = new Int32Array(count).fill(-1);
  let used = 0;
  for (let i = 0; i < index.length; i++) place[index[i]] = 0;
  for (let v = 0; v < count; v++) if (place[v] === 0) place[v] = used++;
  for (let v = 0, last = used; v < count; v++) if (place[v] < 0) place[v] = last++;
  return { place, used };
}
/**
 * A small un-indexed geometry whose vertices an animation moves, welded beforehand as batch() welds, but
 * corners of different `apart` (what they move with, a number a corner) kept apart: indexed, so batch()
 * leaves its vertices in their order; and `first`, each vertex's first corner in the geometry as it was.
 */
export function weldedApart(geometry: T.BufferGeometry, apart: ArrayLike<number>) {
  const { position, normal, color } = geometry.attributes as Record<string, T.BufferAttribute>,
    [p, n, c] = [position, normal, color].map((a) => floats(a, 3)),
    count = position.count,
    size = 2 ** Math.ceil(Math.log2(count * 1.5)),
    corners = new Uint32Array(count),
    first = new Uint32Array(count),
    found = weld(bits(p), bits(n), [{ bits: bits(c), size: 3 }, { bits: Uint32Array.from(apart), size: 1 }], new Int32Array(size).fill(-1), size - 1, corners, first, 0, count, 0),
    out = new T.BufferGeometry();
  for (const [name, array] of [['position', p], ['normal', n], ['color', c]] as const) out.setAttribute(name, new T.BufferAttribute(pick(array, 3, first, found), 3));
  return { geometry: out.setIndex(new T.BufferAttribute(corners, 1)), first: first.subarray(0, found) };
}

/** `meshes` where they stand in the world as one geometry, packed as batch()'s merged ones are, for a material that reads a place and a normal and nothing else. */
export function* joinedSteps(meshes: T.Mesh[]): Steps<T.BufferGeometry> {
  const known = new Map<T.BufferGeometry, Source>(),
    scratch = { table: new Int32Array(0) },
    turn = new T.Matrix3();
  let [vertices, corners] = [0, 0];
  for (const o of meshes) {
    let source = known.get(o.geometry);
    if (!source) known.set(o.geometry, (source = yield* read(o, scratch, () => false)));
    vertices += source.used;
    corners += source.corners.length;
  }
  yield;
  const position = new Float32Array(vertices * 3),
    turned = new Float32Array(vertices * 3),
    index = vertices <= 65535 ? new Uint16Array(corners) : new Uint32Array(corners);
  let [v, c] = [0, 0];
  for (const { geometry, matrixWorld } of meshes) {
    const source = known.get(geometry)!;
    movePoints(source.position, matrixWorld.elements, position.subarray(v * 3), 0, source.used);
    turnNormals(source.normal, turn.getNormalMatrix(matrixWorld).elements, turned.subarray(v * 3), source.used);
    offset(source.corners, v, index, c);
    v += source.used;
    c += source.corners.length;
  }
  const normal = Int16Array.from({ length: vertices * 4 }, (_, i) => (i % 4 < 3 ? Math.round(turned[(i >> 2) * 3 + (i % 4)] * 32767) : 0)),
    joined = new T.BufferGeometry();
  joined.setAttribute('position', new T.BufferAttribute(position, 3));
  joined.setAttribute('normal', new T.BufferAttribute(normal, 4, true));
  joined.setIndex(new T.BufferAttribute(index, 1));
  joined.boundingBox = boundsOf(position, vertices);
  joined.boundingSphere = sphereOf(position, vertices, joined.boundingBox);
  return joined;
}

/* ------------------------------------------------------------------ */
/* Surface coordinates                                                 */
/* ------------------------------------------------------------------ */
/*
 * Surface coordinates for the bake shader's patterns (uv, in units; see city-materials' SURFACE_PATTERN).
 * Masonry and roofs: x across the face (horizontal, in the batch's frame, so courses and bonds
 * line up from one mesh to the next), y up the face from the mesh's foot, or up its slope on a
 * sloped face (so courses run along the eaves); a face looking up or down takes x and z. Round
 * parts (cylinders, cones, lathes) measure x round their own circumference. A coursed mesh only
 * one or two courses high (a plinth) has its courses stretched to fit it whole.
 * Wood: x along the grain (the mesh's longest axis), y across it on the face, offset by 1000 where
 * the face is not planked (narrower than 0.42: posts, rails, beams, single boards such as the
 * pier's deck planks); round wood is
 * planked (staves) from a radius of 0.2.
 * `at` and `normals` are the vertices' in the batch's frame, `bounds` the mesh's there.
 */
function surfaceUV(o: T.Mesh, source: Source, at: Float32Array, normals: Float32Array, bounds: T.Box3, kind: SurfaceKind, uv: Float32Array, start: number) {
  const { used, all, position: own, normal: ownNormals, uv: ownUV } = source,
    s = o.scale,
    round = ROUND_GEOMETRY.has(o.geometry.type) && !!ownUV;
  let radius = 0;
  if (round) {
    for (let i = 0; i < all; i++) radius += Math.hypot(own[i * 3] * s.x, own[i * 3 + 2] * s.z);
    radius /= all;
  }
  const around = (i: number) => ownUV![i * 2] * 2 * Math.PI * radius;
  if (kind === 'wood') {
    const size = boundsOf(own, all).getSize(new T.Vector3()).multiply(s).toArray(),
      scale = s.toArray(),
      long = size.indexOf(Math.max(...size)),
      [b, c] = [0, 1, 2].filter((a) => a !== long),
      wide = size[b] >= size[c] ? b : c;
    for (let i = 0, k = start * 2; i < used; i++, k += 2) {
      const a = i * 3;
      if (round) {
        uv[k] = own[a + 1] * scale[1];
        uv[k + 1] = around(i) + (radius >= 0.2 ? 0 : 1000);
        continue;
      }
      const lx = Math.abs(ownNormals[a]),
        ly = Math.abs(ownNormals[a + 1]),
        lz = Math.abs(ownNormals[a + 2]),
        face = lx >= ly && lx >= lz ? 0 : ly >= lz ? 1 : 2,
        across = face === long ? wide : 3 - long - face;
      uv[k] = own[a + long] * scale[long];
      uv[k + 1] = own[a + across] * scale[across] + (face !== long && size[across] >= 0.42 ? 0 : 1000);
    }
    return;
  }
  const course = COURSE_HEIGHT[kind],
    foot = bounds.min.y,
    tall = bounds.max.y - foot,
    fit = course && tall / course < 2.5 ? (Math.max(1, Math.round(tall / course)) * course) / tall : 1;
  for (let i = 0, a = 0, k = start * 2; i < used; i++, a += 3, k += 2) {
    const px = at[a],
      py = at[a + 1],
      pz = at[a + 2],
      nx = normals[a],
      ny = normals[a + 1],
      nz = normals[a + 2];
    if (round) {
      uv[k] = around(i);
      uv[k + 1] = (py - foot) * fit;
      continue;
    }
    const hn = Math.hypot(nx, nz);
    if (hn > 0.25) {
      uv[k] = (px * nz - pz * nx) / hn;
      // Up the face: height on a wall, the distance up the slope on a roof.
      uv[k + 1] = hn > 0.97 ? (py - foot) * fit : (py * (1 - ny * ny) - ny * (nx * px + nz * pz)) / hn;
    } else {
      uv[k] = px;
      uv[k + 1] = pz;
    }
  }
}
/**
 * Pane coordinates for the glass glint, in units from the pane's middle: x across the face
 * (to the right seen from outside, so every pane leans the same way on screen), y up. The
 * middle is the whole opening's, so an arched pane's band runs over the arch too.
 * A curtain wall (`paneSpan`) is one sheet several units tall, and measured in units its whole
 * upper storey would sit in the shader's clamped top lean (a pale strip). Its height maps
 * instead onto one gentle sweep, -0.6 at the foot to 0.2 at the head. A `flatGlass` face (the
 * clock dials) keeps one lean all over, so it reads as an even face under the glass. A sash pane
 * (`sashPane`, 0.2-0.4 tall) reads its glint as a 0.95-tall window would: the shared glint constants
 * stay, the pane's coordinates stretch to about +-0.475.
 */
function paneUV(count: number, at: Float32Array, normals: Float32Array, bounds: T.Box3, look: { flatGlass?: boolean; paneSpan?: boolean; sashPane?: boolean }, uv: Float32Array, start: number) {
  if (look.flatGlass) return;
  const mid = bounds.getCenter(new T.Vector3()),
    foot = bounds.min.y,
    tall = Math.max(1e-3, bounds.max.y - foot);
  for (let i = 0, a = 0, k = start * 2; i < count; i++, a += 3, k += 2) {
    // Across = up x normal; a face looking straight up or down has no across.
    const ax = normals[a + 2],
      az = -normals[a],
      len = Math.hypot(ax, az);
    uv[k] = len > 0.1 ? ((at[a] - mid.x) * ax + (at[a + 2] - mid.z) * az) / len : 0;
    uv[k + 1] = look.paneSpan ? -0.6 + (0.8 * (at[a + 1] - foot)) / tall : at[a + 1] - mid.y;
  }
  if (!look.sashPane) return;
  const stretch = 0.95 / tall;
  for (let k = start * 2; k < (start + count) * 2; k++) uv[k] *= stretch;
}

/* ------------------------------------------------------------------ */
/* One mesh on its way into its merged mesh                            */
/* ------------------------------------------------------------------ */
/** One merged mesh in the making: how much it holds, and which of the optional attributes it needs. */
type Group = { mat: T.Material; cast: boolean; glass: boolean; vertices: number; corners: number; uv: boolean; wash: boolean; out?: Merged };
type Merged = {
  position: Float32Array;
  normal: Int16Array;
  /** Half floats (Float16BufferAttribute's own array). */
  color: Uint16Array;
  bake: Uint8Array;
  uv: Float32Array | null;
  wash: Float32Array | null;
  lights: Uint8Array | null;
  index: Uint16Array | Uint32Array;
};
/** A mesh's vertices' places in g's frame, its bounds there, each vertex's height over the ground (solids only), and where it goes in its group. */
type Piece = {
  o: T.Mesh;
  kind: SurfaceKind;
  color: T.Color;
  toG: T.Matrix4;
  source: Source;
  at: Float32Array;
  bounds: T.Box3;
  size: T.Vector3;
  heights: Float64Array | null;
  object: T.Object3D;
  group: Group;
  start: number;
  corner: number;
};
/** Writes a piece's uv into its merged mesh, where its kind reads one (a plain stone piece among brick ones stays at 0); returns whether it did. */
function writeUV({ o, kind, source, at, bounds, start }: Piece, normals: Float32Array, uv: Float32Array) {
  const { used } = source;
  if (!readsUV(kind, o.material as T.MeshStandardMaterial)) return false;
  if (kind === 'glass') paneUV(used, at, normals, bounds, o.userData, uv, start);
  else if (kind !== 'grass' && o.geometry.userData.longitudinalUV) uv.set(source.uv!.subarray(0, used * 2), start * 2);
  else if (SURFACE_UV_KINDS.has(kind)) surfaceUV(o, source, at, normals, bounds, kind, uv, start);
  else {
    // Projected along its faces: grass in the batch's frame, so its drifts run on from one lawn to the next; the rest in the mesh's own.
    const grass = kind === 'grass',
      flat = new T.BufferGeometry();
    flat.setAttribute('position', new T.BufferAttribute((grass ? at : source.position).slice(0, used * 3), 3));
    flat.setAttribute('normal', new T.BufferAttribute((grass ? normals : source.normal).slice(0, used * 3), 3));
    if (!grass) flat.scale(o.scale.x, o.scale.y, o.scale.z);
    projectMaterialUV(flat, kind);
    uv.set(flat.getAttribute('uv').array, start * 2);
  }
  return true;
}
/** The heights of the points `from` to `to` over the ground under them (`toWorld` takes them to the world, where `floor` is measured). */
function heightsOver(at: Float32Array, toWorld: number[], floor: (x: number, z: number) => number, out: Float64Array, from: number, to: number) {
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15] = toWorld;
  for (let i = from, a = from * 3; i < to; i++, a += 3) {
    const x = at[a],
      y = at[a + 1],
      z = at[a + 2],
      w = 1 / (e3 * x + e7 * y + e11 * z + e15);
    out[i] = (e1 * x + e5 * y + e9 * z + e13) * w - floor((e0 * x + e4 * y + e8 * z + e12) * w, (e2 * x + e6 * y + e10 * z + e14) * w);
  }
}
/** The lowest and the highest of an object's heights, with one more mesh's. */
type Reach = { low: number; high: number };
function widen(r: Reach, heights: Float64Array) {
  let { low, high } = r;
  for (let i = 0; i < heights.length; i++) {
    const v = Math.fround(heights[i]);
    if (v < low) low = v;
    if (v > high) high = v;
  }
  r.low = low;
  r.high = high;
}
/** A piece's corners into its merged mesh's index, its vertices starting at `start`. */
function offset(corners: Uint16Array | Uint32Array, start: number, out: Uint16Array | Uint32Array, to: number) {
  for (let i = 0; i < corners.length; i++) out[to + i] = corners[i] + start;
}
/** What a piece's shading takes that is the same for all its vertices (see shade). */
type Shading = {
  /** The material's colour, times the shade of the piece's own where it has one. */
  r: number;
  g: number;
  b: number;
  own: number;
  pattern: number;
  solid: boolean;
  /** Whether it takes the contact and eave bakes, and the overhangs over it: [eave, x0, x1, z0, z1] each. */
  contact: boolean;
  over: number[];
  /** A receiver's size (null: it takes no corner bake), and the boxes its faces can meet: [x0, y0, z0, x1, y1, z1] each. */
  span: T.Vector3 | null;
  near: number[];
  /** Bevels that catch the light; glass that brightens upwards, from `foot` over `tall`. */
  rounded: boolean;
  pane: boolean;
  foot: number;
  tall: number;
  /** The top-lit gradient, `amp` strong, from `low` over `rise`. */
  amp: number;
  low: number;
  rise: number;
};
const ways = new Float64Array(12),
  probe = new Float64Array(3);
/**
 * The distance (0..1 units) from a point on a receiver's face to the nearest concave corner it
 * makes with another box (a rounded box has vertices only at its bevel rows, so this reads the
 * steps a face meets at its edges: a wall on its plinth or a ledge, a ledge against a wall):
 * from just off the face, along the face both ways and down (a wall standing on a ledge), or
 * along a top face (a ledge meeting a wall), along the face's spans of CORNER_SPAN or more.
 * Boxes the probe starts inside are hidden overlaps and ignored. Linear across a face, like the
 * other bake distances.
 */
function cornerAt(near: number[], span: T.Vector3, px: number, py: number, pz: number, nx: number, ny: number, nz: number) {
  const hn = Math.hypot(nx, nz);
  let k = 0;
  const way = (dx: number, dy: number, dz: number) => {
    if (Math.abs(dx) * span.x + Math.abs(dy) * span.y + Math.abs(dz) * span.z < CORNER_SPAN) return;
    ways[k++] = dx;
    ways[k++] = dy;
    ways[k++] = dz;
  };
  if (ny >= 0.6) {
    way(1, 0, 0);
    way(-1, 0, 0);
    way(0, 0, 1);
    way(0, 0, -1);
  } else if (hn > 0.6) {
    way(nz / hn, 0, -nx / hn);
    way(-nz / hn, 0, nx / hn);
    way(0, -1, 0);
  }
  probe[0] = px + nx * 0.05;
  probe[1] = py + ny * 0.05;
  probe[2] = pz + nz * 0.05;
  let best = CORNER_REACH;
  for (let b = 0; b < near.length; b += 6) {
    if (probe[0] > near[b] && probe[0] < near[b + 3] && probe[1] > near[b + 1] && probe[1] < near[b + 4] && probe[2] > near[b + 2] && probe[2] < near[b + 5]) continue;
    for (let d = 0; d < k; d += 3) best = Math.min(best, rayBox(probe, ways, d, near, b, best));
  }
  return best;
}
/** How far a point (py up; qx, qz just off its face) is below the nearest overhang, at most BAKE_RANGE. */
function eaveAt(over: number[], qx: number, py: number, qz: number) {
  let eave = BAKE_RANGE;
  for (let b = 0; b < over.length; b += 5) if (over[b] > py - 0.06 && qx >= over[b + 1] && qx <= over[b + 2] && qz >= over[b + 3] && qz <= over[b + 4]) eave = Math.min(eave, Math.max(0, over[b] - py));
  return eave;
}
const unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** RUN vertices' colours as floats, and those floats' bits. */
const tones = new Float32Array(RUN * 3),
  toneBits = bits(tones);
/**
 * Shades a piece's vertices `from` to `to` (at most RUN of them) and writes them into its merged mesh:
 * their normals, the bake (contact, eave, corner, pattern) and their colours.
 */
function shade(s: Shading, { source, at, heights, start }: Piece, normals: Float32Array, out: Merged, from: number, to: number) {
  const { normal, bake, color } = out,
    { color: paint, normal: ownNormals } = source;
  for (let i = from, a = from * 3, q = (start + from) * 4, c = 0; i < to; i++, a += 3, q += 4, c += 3) {
    const nx = normals[a],
      ny = normals[a + 1],
      nz = normals[a + 2];
    let h = BAKE_RANGE,
      eave = BAKE_RANGE,
      corner = CORNER_REACH,
      tone = s.own,
      warm = 0;
    if (s.solid) {
      const px = at[a],
        py = at[a + 1],
        pz = at[a + 2];
      if (s.span && ny > -0.6) corner = cornerAt(s.near, s.span, px, py, pz, nx, ny, nz);
      // Contact: height above the ground; eave: depth below the nearest overhang.
      if (s.contact && ny < 0.6) {
        h = heights![i];
        if (s.over.length && ny > -0.6) eave = eaveAt(s.over, px + nx * 0.08, py, pz + nz * 0.08);
      }
      // Bright tops, bevels that catch the light (mesh-local normals), glass that brightens upwards.
      if (ny > 0.6) tone *= 1.04;
      if (s.rounded) {
        const e = 1 - Math.max(Math.abs(ownNormals[a]), Math.abs(ownNormals[a + 1]), Math.abs(ownNormals[a + 2]));
        if (ny < -0.2) tone *= 1 - 0.35 * e;
        else {
          const lift = 0.35 * e * unit(ny * 0.8 + 0.4);
          tone *= 1 + lift;
          warm = lift * 0.3;
        }
      }
      if (s.pane) tone *= T.MathUtils.lerp(0.7, 1.15, (py - s.foot) / s.tall);
    }
    normal[q] = Math.round(nx * 32767);
    normal[q + 1] = Math.round(ny * 32767);
    normal[q + 2] = Math.round(nz * 32767);
    bake[q] = Math.round(unit(h / BAKE_RANGE) * 255);
    bake[q + 1] = Math.round(unit(eave / BAKE_RANGE) * 255);
    bake[q + 2] = Math.round(unit(corner / CORNER_REACH) * 255);
    bake[q + 3] = s.pattern;
    tones[c] = s.r * (paint ? paint[a] : 1) * tone * (1 + warm);
    tones[c + 1] = s.g * (paint ? paint[a + 1] : 1) * tone;
    tones[c + 2] = s.b * (paint ? paint[a + 2] : 1) * tone * (1 - 0.6 * warm);
    if (s.amp > 0) {
      const lit = 1 + s.amp * (TOP_LIT[0] - 1 + (TOP_LIT[1] - TOP_LIT[0]) * unit((Math.fround(heights![i]) - s.low) / s.rise));
      tones[c] *= lit;
      tones[c + 1] *= lit;
      tones[c + 2] *= lit;
    }
  }
  for (let c = 0, q = (start + from) * 4; c < (to - from) * 3; c += 3, q += 4) {
    color[q] = half(toneBits[c], tones[c]);
    color[q + 1] = half(toneBits[c + 1], tones[c + 1]);
    color[q + 2] = half(toneBits[c + 2], tones[c + 2]);
    color[q + 3] = HALF_ONE;
  }
}

/* ------------------------------------------------------------------ */
/* A merged mesh under the pointer                                     */
/* ------------------------------------------------------------------ */
/** The triangles to a block of a merged mesh (see MergedMesh), and how far a block's box stands off them. */
const BLOCK = 32,
  BLOCK_SLACK = 1e-3;
const toLocal = new T.Matrix4(),
  localRay = new T.Ray(),
  slope = new T.Vector3();
/** Whether a ray (from `o`, 1 over its direction in `s`) goes through a block's box, at b[j]. (A ray along a face of it gives no number, and counts.) */
function meets(o: T.Vector3, s: T.Vector3, b: Float32Array, j: number) {
  const x0 = (b[j] - BLOCK_SLACK - o.x) * s.x,
    x1 = (b[j + 3] + BLOCK_SLACK - o.x) * s.x,
    y0 = (b[j + 1] - BLOCK_SLACK - o.y) * s.y,
    y1 = (b[j + 4] + BLOCK_SLACK - o.y) * s.y,
    z0 = (b[j + 2] - BLOCK_SLACK - o.z) * s.z,
    z1 = (b[j + 5] + BLOCK_SLACK - o.z) * s.z;
  return !(Math.max(0, Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)) > Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
}
/** The boxes of a merged geometry's blocks: [x0, y0, z0, x1, y1, z1] each. */
function blockBoxes(p: Float32Array, index: Uint16Array | Uint32Array) {
  const boxes = new Float32Array(Math.ceil(index.length / (BLOCK * 3)) * 6);
  for (let i = 0, j = 0; i < index.length; i += BLOCK * 3, j += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let c = i; c < Math.min(index.length, i + BLOCK * 3); c++) {
      const v = index[c] * 3,
        x = p[v],
        y = p[v + 1],
        z = p[v + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    boxes[j] = x0;
    boxes[j + 1] = y0;
    boxes[j + 2] = z0;
    boxes[j + 3] = x1;
    boxes[j + 4] = y1;
    boxes[j + 5] = z1;
  }
  return boxes;
}
/**
 * A merged mesh holds many parts of a place, and a ray (the pointer's, on each frame that it or the
 * camera moves) goes by nearly all of them. So its triangles come in blocks, and only the blocks
 * whose box the ray goes through are handed to three's own raycast, in their order: the same hits.
 */
class MergedMesh extends T.Mesh<T.BufferGeometry, T.Material> {
  /** Its blocks' boxes, measured when a ray first comes by, and again when its vertices or its index change. */
  private blocks: { boxes: Float32Array; position: T.BufferAttribute; index: T.BufferAttribute; version: number } | null = null;
  raycast(raycaster: T.Raycaster, hits: T.Intersection[]) {
    const { index, drawRange } = this.geometry,
      position = this.geometry.getAttribute('position') as T.BufferAttribute,
      { start, count } = drawRange;
    if (!index || index.count <= BLOCK * 6 || start !== 0 || count !== Infinity) return super.raycast(raycaster, hits);
    localRay.copy(raycaster.ray).applyMatrix4(toLocal.copy(this.matrixWorld).invert());
    if (this.geometry.boundingBox && !localRay.intersectsBox(this.geometry.boundingBox)) return;
    // (An attribute's version only rises, so the two added up stand still only while both do.)
    const version = position.version + index.version;
    if (this.blocks?.position !== position || this.blocks.index !== index || this.blocks.version !== version)
      this.blocks = { boxes: blockBoxes(position.array as Float32Array, index.array as Uint16Array | Uint32Array), position, index, version };
    const { boxes } = this.blocks,
      { origin, direction } = localRay;
    slope.set(1 / direction.x, 1 / direction.y, 1 / direction.z);
    let run = -1;
    for (let j = 0; j <= boxes.length; j += 6) {
      const through = j < boxes.length && meets(origin, slope, boxes, j);
      if (through && run < 0) run = j;
      if (through || run < 0) continue;
      this.geometry.setDrawRange((run / 6) * BLOCK * 3, ((j - run) / 6) * BLOCK * 3);
      super.raycast(raycaster, hits);
      run = -1;
    }
    this.geometry.setDrawRange(start, count);
  }
}

/* ------------------------------------------------------------------ */
/* Batching                                                            */
/* ------------------------------------------------------------------ */
/** What stands round a batch's meshes: overhangs (a roof or a flat slab, its eave's height `top`) and square boxes, `seen` by the last look through their grid. */
type Cap = { id: number; box: T.Box3; top: number; bay: boolean; seen: number };
type Solid = { id: number; box: T.Box3; seen: number };
/**
 * `windows` is the role of g's glass where a pane has no `userData.window` of its own (home by
 * default), `place` the name its panes are listed under (g's name by default). `floor` is the
 * ground the 'terrain' contact is measured from (the terrain by default; the airport's own deck,
 * plan.deckHeight, for the airport).
 */
export type BatchOptions = { contact?: 'terrain' | 'local' | 'none'; localFloor?: number; windows?: WindowRole; place?: string; floor?: (x: number, z: number) => number };

export function createBatch(ctx: TownContext) {
  const { library, lamps } = ctx;
  // Per build, like ctx: the off and wake bytes already taken, every lit place's pane list, and
  // each window group's one light.
  const claimed: Claimed = { off: new Set(), wake: new Set() },
    windows: WindowPane[] = [],
    groupLight = new Map<string, number[]>();
  /** A pane's light into its merged mesh, listed once in `windows`. */
  function light({ o, source, group, start }: Piece, role: WindowRole, place: string) {
    // A window group (a bay storey's sash panes) is one light: its first pane draws and claims, the rest reuse it.
    const name: string | undefined = o.userData.windowGroup;
    let own = name ? groupLight.get(name) : undefined;
    if (!own) {
      const at = o.getWorldPosition(new T.Vector3());
      role = o.userData.window ?? role;
      own = windowLight(o, role, at, claimed);
      if (name) groupLight.set(name, own);
      windows.push({ role, place, at, light: own.map((v) => v / 255) });
    }
    // A pane's own vertex shade may dim its light as well (`glowShade`: the share of the
    // shade's darkening that carries into the glow), so the departures board's tile joints,
    // drawn by shading alone, still part its tiles at night instead of three solid bars.
    const lights = group.out!.lights!,
      shades = o.userData.glowShade > 0 ? source.color : null;
    for (let i = 0, q = start * 4; i < source.used; i++, q += 4) {
      lights.set(own, q);
      if (shades) lights[q] = Math.round(own[0] * (1 - o.userData.glowShade * unit(1 - (shades[i * 3] + shades[i * 3 + 1] + shades[i * 3 + 2]) / 3)));
    }
  }
  /**
   * batch() in short steps, for a page that is being looked at: the same work in the same order (it is
   * what batch() runs, to its end), pausing after every few thousand vertices, so whoever drives it
   * can hand the main thread back whenever its slice is up. Nothing in g changes until the last step,
   * which takes the old meshes out and puts the merged ones in. Run one batch to its end before the
   * next: the panes' night lights are handed out in order.
   */
  function* batchSteps(g: T.Object3D, opts: BatchOptions = {}): Steps {
    let load = 0;
    /** Whether this much more work fills a step. */
    const due = (work: number) => {
      load += work;
      if (load < STEP) return false;
      load = 0;
      return true;
    };
    const mode = opts.contact ?? 'terrain',
      floor = opts.floor ?? plan.terrainHeight;
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert(),
      kindOf = (o: T.Mesh) => (o.material as T.Material).userData?.surfaceKind as SurfaceKind,
      meshes: { o: T.Mesh; toG: T.Matrix4 }[] = [];
    g.traverse((o) => {
      if (o instanceof T.Mesh && !lamps.includes(o)) meshes.push({ o, toG: inv.clone().multiply(o.matrixWorld) });
    });

    // Pass 1: overhangs in g space (roofs and flat solid slabs, never foliage, ground or a `band`
    // course such as a bay's sill or string course), in a 4-unit grid. A `bayCap` (a bay's own
    // cornice or roof) darkens only meshes tagged `bay`, so the main wall behind keeps its bake.
    // Concave corners: the axis-aligned boxes (plain or rounded, square to g) that a face can meet,
    // in a grid of the same cells; see cornerAt.
    const caps = new Map<number, Cap[]>(),
      solids = new Map<number, Solid[]>(),
      receivers = new Map<number, T.Vector3>(); // the boxes whose faces take the corner bake (0.4 or more across), by size
    /** The grid's cells a box covers, `margin` wider all round. */
    function cells({ min, max }: T.Box3, margin = 0) {
      const keys: number[] = [],
        x1 = Math.floor((max.x + margin) / 4),
        z1 = Math.floor((max.z + margin) / 4);
      for (let x = Math.floor((min.x - margin) / 4); x <= x1; x++) for (let z = Math.floor((min.z - margin) / 4); z <= z1; z++) keys.push((x + 512) * 1024 + z + 512);
      return keys;
    }
    function file<V>(grid: Map<number, V[]>, box: T.Box3, value: V) {
      for (const key of cells(box)) {
        const list = grid.get(key);
        if (list) list.push(value);
        else grid.set(key, [value]);
      }
    }
    if (mode !== 'none')
      for (const { o, toG } of meshes) {
        const k = kindOf(o);
        if (GROUND_KINDS.has(k) || k === 'foliage' || o.userData.ground) continue;
        const p = o.geometry.getAttribute('position');
        o.geometry.boundingBox ??= boundsOf(floats(p, 3), p.count);
        const box = o.geometry.boundingBox.clone().applyMatrix4(toG),
          s = box.getSize(new T.Vector3());
        if (mode === 'terrain' && k !== 'glass' && k !== 'bark' && Math.min(s.x, s.y, s.z) >= 0.04 && isSquareBox(o, toG)) {
          if (Math.max(s.x, s.y, s.z) >= 0.4) receivers.set(o.id, s);
          file(solids, box, { id: o.id, box, seen: 0 });
        }
        if (!o.userData.band && (o.userData.roof || (s.y <= 0.3 && s.y >= 0.03 && Math.min(s.x, s.z) >= 0.5))) {
          // A sloped roof's box drops below the wall plate, so roofs say where their eave is.
          const top = o.userData.eaveY !== undefined ? new T.Vector3(0, o.userData.eaveY, 0).applyMatrix4(inv.clone().multiply(o.parent!.matrixWorld)).y : box.min.y;
          file(caps, box, { id: o.id, box, top, bay: !!o.userData.bayCap, seen: 0 });
        }
        if (due(p.count / 4 + 60)) yield;
      }
    let look = 0;
    /** The overhangs that can darken a mesh (its bounds in g): [eave, x0, x1, z0, z1] each. */
    function capsOver(o: T.Mesh, b: T.Box3) {
      const out: number[] = [];
      if (!caps.size) return out;
      look++;
      for (const key of cells(b, 0.1))
        for (const c of caps.get(key) ?? []) {
          if (c.seen === look) continue;
          c.seen = look;
          const { min, max } = c.box;
          if (c.id === o.id || (c.bay && !o.userData.bay) || c.top <= b.min.y - 0.06 || c.top >= b.max.y + BAKE_RANGE) continue;
          if (min.x <= b.max.x + 0.1 && max.x >= b.min.x - 0.1 && min.z <= b.max.z + 0.1 && max.z >= b.min.z - 0.1) out.push(c.top, min.x, max.x, min.z, max.z);
        }
      return out;
    }
    /** The boxes a receiver's faces can meet within CORNER_REACH of its bounds: [x0, y0, z0, x1, y1, z1] each. */
    function solidsBy(o: T.Mesh, b: T.Box3) {
      const out: number[] = [],
        close = b.clone().expandByScalar(CORNER_REACH + 0.1);
      look++;
      for (const key of cells(close))
        for (const s of solids.get(key) ?? []) {
          if (s.seen === look) continue;
          s.seen = look;
          if (s.id !== o.id && s.box.intersectsBox(close)) out.push(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z);
        }
      return out;
    }

    // Pass 2: each mesh's vertices read once each and put in g's frame, its bounds there, the merged
    // mesh it goes into and, for solids, each vertex's height over the ground.
    // The top-lit gradient's objects: a building's shell or a mover is one object, the land's and
    // the park's are their top-level parts (a tree, a lamp, a cottage).
    const whole = opts.place !== undefined || mode !== 'terrain';
    const objectOf = (o: T.Object3D) => {
      if (whole) return g;
      let top = o;
      while (top.parent && top.parent !== g) top = top.parent;
      return top;
    };
    const pieces: Piece[] = [],
      groups = new Map<string, Group>(),
      sources = new Map<T.BufferGeometry, Source>(),
      reach = new Map<T.Object3D, Reach>(),
      looks = new Map<T.Material, { mat: T.Material; reads: boolean }>(),
      scratch = { table: new Int32Array(0) };
    for (const { o, toG } of meshes) {
      let keep: T.Object3D | null = o;
      while (keep && keep !== g && !keep.userData.keepSeparate) keep = keep.parent;
      if (keep && keep !== g) continue;
      const material = o.material as T.MeshStandardMaterial;
      if (!(material instanceof T.MeshStandardMaterial)) continue;
      const kind = material.userData.surfaceKind as SurfaceKind;
      let own = looks.get(material);
      if (!own) looks.set(material, (own = { mat: library.batchMaterial(material, material.side === T.DoubleSide), reads: readsUV(kind, material) }));
      let source = sources.get(o.geometry);
      if (!source) sources.set(o.geometry, (source = yield* read(o, scratch, due)));
      const at = new Float32Array(source.all * 3);
      for (let i = 0; i < source.all; i += RUN) {
        movePoints(source.position, toG.elements, at, i, Math.min(source.all, i + RUN));
        if (due(RUN / 8)) yield;
      }
      const bounds = boundsOf(at, source.all),
        size = bounds.getSize(new T.Vector3());
      // Cast by size: glass volumes cast, flowers, trims and thin panes do not, water never does.
      const cast = Math.max(size.x, size.y, size.z) >= 0.3 && kind !== 'water' && !(kind === 'glass' && Math.min(size.x, size.y, size.z) < 0.3) && !o.userData.noShadow,
        key = own.mat.uuid + (cast ? '|c' : '|n');
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { mat: own.mat, cast, glass: kind === 'glass', vertices: 0, corners: 0, uv: false, wash: false }));
      const object = objectOf(o),
        // Solids get the bake; ground surfaces and wafer-thin decals keep their own shading.
        solid = !GROUND_KINDS.has(kind) && !o.userData.ground && size.y >= 0.03;
      let heights: Float64Array | null = null;
      if (solid) {
        // Height above the ground (or the mover's floor), for the contact and the top-lit gradient.
        heights = new Float64Array(source.all);
        if (mode === 'terrain')
          for (let i = 0; i < source.all; i += RUN) {
            heightsOver(at, g.matrixWorld.elements, floor, heights, i, Math.min(source.all, i + RUN));
            if (due(Math.min(source.all - i, RUN))) yield;
          }
        else for (let i = 0; i < source.all; i++) heights[i] = at[i * 3 + 1] - (mode === 'local' ? (opts.localFloor ?? 0) : 0);
        if (kind !== 'glass') {
          const r = reach.get(object) ?? { low: Infinity, high: -Infinity };
          widen(r, heights);
          reach.set(object, r);
        }
      }
      pieces.push({ o, kind, color: material.color, toG, source, at, bounds, size, heights, object, group, start: group.vertices, corner: group.corners });
      group.vertices += source.used;
      group.corners += source.corners.length;
      group.uv ||= own.reads;
      group.wash ||= !!source.wash || (!!o.userData.wash && solid && kind !== 'glass');
      if (due(source.all / 4 + 60)) yield;
    }

    // Pass 3: every vertex's shading, written straight into its merged mesh.
    const colors = new Map<Group, T.Float16BufferAttribute>();
    for (const group of groups.values()) {
      const { vertices: n, corners } = group,
        color = new T.Float16BufferAttribute(n * 4, 4);
      colors.set(group, color);
      group.out = {
        position: new Float32Array(n * 3),
        normal: new Int16Array(n * 4),
        color: color.array as Uint16Array,
        bake: new Uint8Array(n * 4),
        uv: group.uv ? new Float32Array(n * 2) : null,
        wash: group.wash ? new Float32Array(n * 4) : null,
        lights: group.glass ? new Uint8Array(n * 4) : null,
        // (An index of 65535 itself is the primitive restart in WebGL2.)
        index: n <= 65535 ? new Uint16Array(corners) : new Uint32Array(corners),
      };
      if (due(n / 4)) yield;
    }
    let normals = new Float32Array(RUN * 3);
    const turn = new T.Matrix3();
    for (const piece of pieces) {
      const { o, kind, color, source, at, bounds, heights, group, start } = piece,
        { used } = source,
        out = group.out!,
        solid = !!heights,
        glass = kind === 'glass';
      out.position.set(at.subarray(0, used * 3), start * 3);
      offset(source.corners, start, out.index, piece.corner);
      if (normals.length < used * 3) normals = new Float32Array(used * 3);
      turnNormals(source.normal, turn.getNormalMatrix(piece.toG).elements, normals, used);
      if (due((used + source.corners.length) / 6 + 60)) yield;
      if (out.uv && writeUV(piece, normals, out.uv) && due(used * 2)) yield;
      // The night wash, where a solid asks for it, or its geometry brings its own (the rest of its batch stays at 0).
      if (o.userData.wash && solid && !glass) writeWash(o.userData.wash, inv.clone().multiply(o.parent!.matrixWorld), at, normals, used, out.wash!, start);
      else if (source.wash) out.wash!.set(source.wash.subarray(0, used * 4), start * 4);
      // Tonal depth: each object a little deeper at its foot and lighter toward its top (TOP_LIT),
      // over its height up to 5 units; objects under about a unit tall fade to no gradient.
      const r = solid && !glass ? reach.get(piece.object)! : null,
        low = r && mode === 'none' ? r.low : 0,
        rise = r ? Math.min(5, r.high - low) : 1,
        span = (solid && receivers.get(o.id)) || null,
        shading: Shading = {
          r: color.r,
          g: color.g,
          b: color.b,
          // Dressed stone (cornices, quoins, sills, rocks): each piece a shade of its own, within 2.5%.
          own: kind === 'stone' && solid ? 1 + 0.05 * (plan.hash(bounds.min.x * 12.9898 + bounds.min.y * 78.233 + bounds.min.z * 37.719) - 0.5) : 1,
          // The surface pattern (city-materials' SURFACE_PATTERN), for solids only.
          pattern: solid && !glass ? surfacePattern(kind) : 0,
          solid,
          contact: mode !== 'none',
          over: solid ? capsOver(o, bounds) : [],
          span,
          near: span ? solidsBy(o, bounds) : [],
          rounded: solid && o.geometry instanceof RoundedBoxGeometry,
          pane: solid && glass && !o.userData.flatGlass,
          foot: bounds.min.y,
          tall: Math.max(1e-3, piece.size.y),
          amp: r ? T.MathUtils.smoothstep(rise, 0.4, 1.6) : 0,
          low,
          rise,
        };
      for (let i = 0; i < used; i += RUN) {
        shade(shading, piece, normals, out, i, Math.min(used, i + RUN));
        if (due(Math.min(used - i, RUN))) yield;
      }
      if (glass) light(piece, opts.windows ?? 'home', opts.place ?? g.name);
    }

    // The merged meshes, with their bounds (what three would work out at the first frame).
    const merged: T.Mesh[] = [];
    for (const group of groups.values()) {
      const { position, normal, bake, uv, wash, lights, index } = group.out!,
        geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new T.BufferAttribute(normal, 4, true));
      if (uv) geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
      geometry.setAttribute('color', colors.get(group)!);
      geometry.setAttribute('aBake', new T.BufferAttribute(bake, 4, true));
      if (wash) geometry.setAttribute('aWash', new T.BufferAttribute(wash, 4));
      if (lights) geometry.setAttribute('aWindow', new T.BufferAttribute(lights, 4, true));
      geometry.setIndex(new T.BufferAttribute(index, 1));
      geometry.boundingBox = boundsOf(position, group.vertices);
      geometry.boundingSphere = sphereOf(position, group.vertices, geometry.boundingBox);
      const mesh = new MergedMesh(geometry, group.mat);
      mesh.castShadow = group.cast;
      mesh.receiveShadow = true;
      merged.push(mesh);
      if (due(group.vertices / 2)) yield;
    }
    // The old meshes out and these in, all in the last step: a frame drawn between two steps shows g as it was.
    for (const { o } of pieces) o.removeFromParent();
    for (const mesh of merged) g.add(mesh);
  }
  /** Merges g's meshes by surface family, their contact, eave, corner and top-lit shading baked in (see the notes at the top). */
  const batch = (g: T.Object3D, opts: BatchOptions = {}) => finish(batchSteps(g, opts));
  return { batch, batchSteps, windows };
}
