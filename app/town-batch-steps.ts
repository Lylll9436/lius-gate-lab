/*
 * TEMPORARY, until the vertex-data lane's stepwise batch is merged: town-batch.ts's batch() as a
 * generator, the same work in the same order with places to leave off (town-shared's Steps), bit for
 * bit the same result. Then delete this file and take `batchSteps` from town-batch's createBatch
 * (createBatchSteps is imported and called once in town-build, and once in city-opening's rehearse).
 */
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeAttributes } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  COURSE_HEIGHT,
  GROUND_KINDS,
  SURFACE_UV_KINDS,
  WASH_PEAK,
  projectMaterialUV,
  surfacePattern,
  type SurfaceKind,
} from './city-materials';
import * as plan from './town-plan';
import type { WindowRole, Wash } from './town-batch';
import { copyGeometry, type Steps, type TownContext } from './town-shared';

/* ------------------------------------------------------------------ */
/* Static batching by surface family                                   */
/* ------------------------------------------------------------------ */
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
/** Where a ray from q along unit d enters box b, within `limit` (limit when it misses). */
function rayBox(q: number[], d: number[], b: T.Box3, limit: number) {
  let t0 = 0,
    t1 = limit;
  const lo = [b.min.x, b.min.y, b.min.z],
    hi = [b.max.x, b.max.y, b.max.z];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (q[a] < lo[a] || q[a] > hi[a]) return limit;
      continue;
    }
    let ta = (lo[a] - q[a]) / d[a],
      tb = (hi[a] - q[a]) / d[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return limit;
  }
  return t0;
}

/*
 * Night windows. Every glass pane carries its own light in `aWindow` (four normalised bytes, the
 * same on each of its vertices): r its level tonight (0 dark, 0.45 dim, 0.7 cool, 1 full), g its
 * tint (0 warm, 128 exactly today's glow, 255 cool), b the night clock's `out` at which it goes
 * dark and a the `wake` at which it comes on in the morning (255 = never). The glass shader
 * reads them against the window clock (city-materials' setWindows).
 */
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
/**
 * A washed mesh's aWash in g's space (geometry already there; toG takes its parent's frame to g's),
 * per vertex: x the lamp's strength, faded out on faces turned from the wall (a pier's returns stay
 * dark, its bevels take a little), y the distance across the wall from the lamp, z the height over
 * it, w the half width negated (the shader's gate: see city-materials' wash). Linear in position,
 * so they interpolate exactly across a face.
 */
function washAttribute(wash: Wash, toG: T.Matrix4, geometry: T.BufferGeometry) {
  const p = geometry.getAttribute('position'),
    n = geometry.getAttribute('normal'),
    lamp = new T.Vector3(wash.x, wash.y, wash.z).applyMatrix4(toG),
    out = new T.Vector3(wash.nx, 0, wash.nz).transformDirection(toG),
    values = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    if (wash.glow) {
      values.set([wash.strength, 0, WASH_PEAK, -wash.half], i * 4);
      continue;
    }
    const dx = p.getX(i) - lamp.x,
      dz = p.getZ(i) - lamp.z,
      facing = n.getX(i) * out.x + n.getY(i) * out.y + n.getZ(i) * out.z;
    values.set([wash.strength * T.MathUtils.smoothstep(facing, 0.3, 0.9), dx * out.z - dz * out.x, p.getY(i) - lamp.y, -wash.half], i * 4);
  }
  return new T.BufferAttribute(values, 4);
}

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
 */
const ROUND_GEOMETRY = new Set(['CylinderGeometry', 'ConeGeometry', 'LatheGeometry', 'SphereGeometry']);
function surfaceUV(o: T.Mesh, geometry: T.BufferGeometry, bounds: T.Box3, kind: SurfaceKind) {
  const p = geometry.getAttribute('position'),
    n = geometry.getAttribute('normal'),
    count = p.count,
    uv = new Float32Array(count * 2),
    src = o.geometry,
    srcUV = src.getAttribute('uv'),
    srcP = src.getAttribute('position'),
    s = o.scale;
  const round = ROUND_GEOMETRY.has(src.type) && !!srcUV && srcUV.count === count;
  let radius = 0;
  if (round) {
    for (let i = 0; i < count; i++) radius += Math.hypot(srcP.getX(i) * s.x, srcP.getZ(i) * s.z);
    radius /= count;
  }
  const around = (i: number) => srcUV.getX(i) * 2 * Math.PI * radius;
  if (kind === 'wood') {
    src.computeBoundingBox();
    const size = src.boundingBox!.getSize(new T.Vector3()).multiply(s).toArray(),
      sn = src.getAttribute('normal'),
      long = size.indexOf(Math.max(...size));
    for (let i = 0; i < count; i++) {
      const lp = [srcP.getX(i) * s.x, srcP.getY(i) * s.y, srcP.getZ(i) * s.z];
      if (round) {
        uv[i * 2] = lp[1];
        uv[i * 2 + 1] = around(i) + (radius >= 0.2 ? 0 : 1000);
        continue;
      }
      const ln = sn ? [Math.abs(sn.getX(i)), Math.abs(sn.getY(i)), Math.abs(sn.getZ(i))] : [0, 1, 0],
        face = ln.indexOf(Math.max(...ln)),
        others = [0, 1, 2].filter((a) => a !== long),
        across = face === long ? (size[others[0]] >= size[others[1]] ? others[0] : others[1]) : 3 - long - face;
      uv[i * 2] = lp[long];
      uv[i * 2 + 1] = lp[across] + (face !== long && size[across] >= 0.42 ? 0 : 1000);
    }
  } else {
    const course = COURSE_HEIGHT[kind],
      tall = bounds.max.y - bounds.min.y,
      fit = course && tall / course < 2.5 ? Math.max(1, Math.round(tall / course)) * course / tall : 1;
    for (let i = 0; i < count; i++) {
      const px = p.getX(i),
        py = p.getY(i),
        pz = p.getZ(i),
        nx = n.getX(i),
        ny = n.getY(i),
        nz = n.getZ(i),
        hn = Math.hypot(nx, nz);
      if (round) {
        uv[i * 2] = around(i);
        uv[i * 2 + 1] = (py - bounds.min.y) * fit;
      } else if (hn > 0.25) {
        uv[i * 2] = (px * nz - pz * nx) / hn;
        // Up the face: height on a wall, the distance up the slope on a roof.
        uv[i * 2 + 1] = hn > 0.97 ? (py - bounds.min.y) * fit : (py * (1 - ny * ny) - ny * (nx * px + nz * pz)) / hn;
      } else {
        uv[i * 2] = px;
        uv[i * 2 + 1] = pz;
      }
    }
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
}

/** mergeGeometries (three's BufferGeometryUtils, without groups), an attribute at a time. */
function* mergeSteps(geometries: T.BufferGeometry[]): Steps<T.BufferGeometry | null> {
  const names = Object.keys(geometries[0].attributes),
    merged = new T.BufferGeometry();
  for (const geo of geometries)
    if (Object.keys(geo.attributes).length !== names.length || names.some((n) => !geo.attributes[n])) {
      console.error('A batch of geometries with different attributes was left out.', names, Object.keys(geo.attributes));
      return null;
    }
  for (const name of names) {
    yield;
    const attribute = mergeAttributes(geometries.map((geo) => geo.attributes[name] as T.BufferAttribute));
    if (!attribute) return null;
    merged.setAttribute(name, attribute);
  }
  return merged;
}

export function createBatchSteps(ctx: TownContext) {
  const { library, lamps } = ctx;
  // Per build, like ctx: the off and wake bytes already taken, every lit place's pane list, and
  // each window group's one light.
  const claimed: Claimed = { off: new Set(), wake: new Set() },
    windows: WindowPane[] = [],
    groupLight = new Map<string, number[]>();
  /**
   * Pane coordinates for the glass glint, in units from the pane's middle: x across the face
   * (to the right seen from outside, so every pane leans the same way on screen), y up. The
   * middle is the whole opening's, so an arched pane's band runs over the arch too.
   * A curtain wall (`paneSpan`) is one sheet several units tall, and measured in units its whole
   * upper storey would sit in the shader's clamped top lean (a pale strip). Its height maps
   * instead onto one gentle sweep, -0.6 at the foot to 0.2 at the head. A `flatGlass` face (the
   * clock dials) keeps one lean all over, so it reads as an even face under the glass.
   */
  function paneUV(geometry: T.BufferGeometry, bounds: T.Box3, look: { flatGlass?: boolean; paneSpan?: boolean }) {
    const p = geometry.getAttribute('position'),
      n = geometry.getAttribute('normal'),
      mid = bounds.getCenter(new T.Vector3()),
      tall = Math.max(1e-3, bounds.max.y - bounds.min.y),
      uv = new Float32Array(p.count * 2);
    if (!look.flatGlass)
      for (let i = 0; i < p.count; i++) {
        // Across = up x normal; a face looking straight up or down has no across.
        const ax = n.getZ(i), az = -n.getX(i), len = Math.hypot(ax, az);
        uv[i * 2] = len > 0.1 ? ((p.getX(i) - mid.x) * ax + (p.getZ(i) - mid.z) * az) / len : 0;
        uv[i * 2 + 1] = look.paneSpan ? -0.6 + (0.8 * (p.getY(i) - bounds.min.y)) / tall : p.getY(i) - mid.y;
      }
    geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  }
  /**
   * `windows` is the role of g's glass where a pane has no `userData.window` of its own (home by
   * default), `place` the name its panes are listed under (g's name by default). `floor` is the
   * ground the 'terrain' contact is measured from (the terrain by default; the airport's own deck,
   * plan.deckHeight, for the airport).
   */
  function* batchSteps(g: T.Object3D, opts: { contact?: 'terrain' | 'local' | 'none'; localFloor?: number; windows?: WindowRole; place?: string; floor?: (x: number, z: number) => number } = {}): Steps {
    const mode = opts.contact ?? 'terrain',
      localFloor = opts.localFloor ?? 0,
      floor = opts.floor ?? plan.terrainHeight;
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert(),
      groups = new Map<string, { mat: T.Material; cast: boolean; list: T.BufferGeometry[] }>(),
      old: T.Mesh[] = [];
    const kindOf = (o: T.Mesh) => (o.material as T.Material).userData?.surfaceKind as SurfaceKind;
    // Pass 1: overhangs in g space (roofs and flat solid slabs, never foliage, ground or a `band`
    // course such as a bay's sill or string course), in a 4-unit grid. A `bayCap` (a bay's own
    // cornice or roof) darkens only meshes tagged `bay`, so the main wall behind keeps its bake.
    type Cap = { id: number; box: T.Box3; top: number; bay: boolean };
    const caps = new Map<number, Cap[]>();
    const cellOf = (x: number, z: number) => (Math.floor(x / 4) + 512) * 1024 + Math.floor(z / 4) + 512;
    // Concave corners: the axis-aligned boxes (plain or rounded, square to g) that a face can meet,
    // in a 1-unit grid; see cornerAt below.
    type Solid = { id: number; box: T.Box3; seen: number; inside: boolean };
    const solids = new Map<number, Solid[]>(),
      receivers = new Map<number, T.Vector3>(); // the boxes whose faces take the corner bake (0.4 or more across), by size
    const unitCell = (x: number, z: number) => (Math.floor(x) + 512) * 1024 + Math.floor(z) + 512;
    const everything: T.Object3D[] = [];
    g.traverse((o) => void everything.push(o));
    let turn = 0;
    if (mode !== 'none')
      for (const o of everything) {
        if (++turn % 64 === 0) yield;
        if (!(o instanceof T.Mesh) || lamps.includes(o)) continue;
        const k = kindOf(o);
        if (GROUND_KINDS.has(k) || k === 'foliage' || o.userData.ground) continue;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const toG = inv.clone().multiply(o.matrixWorld),
          box = o.geometry.boundingBox!.clone().applyMatrix4(toG),
          s = box.getSize(new T.Vector3());
        if (mode === 'terrain' && k !== 'glass' && k !== 'bark' && Math.min(s.x, s.y, s.z) >= 0.04 && isSquareBox(o, toG)) {
          const solid = { id: o.id, box, seen: 0, inside: false };
          if (Math.max(s.x, s.y, s.z) >= 0.4) receivers.set(o.id, s);
          for (let cx = Math.floor(box.min.x); cx <= Math.floor(box.max.x); cx++)
            for (let cz = Math.floor(box.min.z); cz <= Math.floor(box.max.z); cz++) {
              const key = (cx + 512) * 1024 + cz + 512;
              const list = solids.get(key);
              if (list) list.push(solid);
              else solids.set(key, [solid]);
            }
        }
        if (o.userData.band) continue;
        if (!o.userData.roof && !(s.y <= 0.3 && s.y >= 0.03 && Math.min(s.x, s.z) >= 0.5)) continue;
        // A sloped roof's box drops below the wall plate, so roofs say where their eave is.
        const top =
          o.userData.eaveY !== undefined
            ? new T.Vector3(0, o.userData.eaveY, 0).applyMatrix4(inv.clone().multiply(o.parent!.matrixWorld)).y
            : box.min.y;
        const cap = { id: o.id, box, top, bay: !!o.userData.bayCap };
        for (let cx = Math.floor(box.min.x / 4); cx <= Math.floor(box.max.x / 4); cx++)
          for (let cz = Math.floor(box.min.z / 4); cz <= Math.floor(box.max.z / 4); cz++) {
            const key = (cx + 512) * 1024 + cz + 512;
            const list = caps.get(key);
            if (list) list.push(cap);
            else caps.set(key, [cap]);
          }
      }
    yield;
    /**
     * The distance (0..1 units) from a point on a receiver's face to the nearest concave corner it
     * makes with another box (a rounded box has vertices only at its bevel rows, so this reads the
     * steps a face meets at its edges: a wall on its plinth or a ledge, a ledge against a wall):
     * from just off the face, along the face both ways and down (a wall standing on a ledge), or
     * along a top face (a ledge meeting a wall), along the face's spans of CORNER_SPAN or more.
     * Boxes the probe starts inside are hidden overlaps and ignored. Linear across a face, like the
     * other bake distances.
     */
    const probe = [0, 0, 0],
      dirs: number[][] = [];
    let stamp = 0;
    function cornerAt(id: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number) {
      const hn = Math.hypot(nx, nz),
        span = receivers.get(id)!;
      dirs.length = 0;
      if (ny >= 0.6) dirs.push([1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]);
      else if (hn > 0.6) dirs.push([nz / hn, 0, -nx / hn], [-nz / hn, 0, nx / hn], [0, -1, 0]);
      for (let i = dirs.length - 1; i >= 0; i--) {
        const [dx, dy, dz] = dirs[i];
        if (Math.abs(dx) * span.x + Math.abs(dy) * span.y + Math.abs(dz) * span.z < CORNER_SPAN) dirs.splice(i, 1);
      }
      probe[0] = px + nx * 0.05;
      probe[1] = py + ny * 0.05;
      probe[2] = pz + nz * 0.05;
      let best = CORNER_REACH;
      stamp++;
      for (const d of dirs)
        for (let cx = Math.floor(Math.min(probe[0], probe[0] + d[0] * CORNER_REACH)); cx <= Math.floor(Math.max(probe[0], probe[0] + d[0] * CORNER_REACH)); cx++)
          for (let cz = Math.floor(Math.min(probe[2], probe[2] + d[2] * CORNER_REACH)); cz <= Math.floor(Math.max(probe[2], probe[2] + d[2] * CORNER_REACH)); cz++)
            for (const solid of solids.get(unitCell(cx, cz)) ?? []) {
              if (solid.id === id) continue;
              const b = solid.box;
              if (solid.seen !== stamp) {
                solid.seen = stamp;
                if (probe[0] > b.min.x && probe[0] < b.max.x && probe[1] > b.min.y && probe[1] < b.max.y && probe[2] > b.min.z && probe[2] < b.max.z) {
                  solid.inside = true;
                  continue;
                }
                solid.inside = false;
              } else if (solid.inside) continue;
              best = Math.min(best, rayBox(probe, d, b, best));
            }
      return best;
    }
    // The top-lit gradient's objects: a building's shell or a mover is one object, the land's and
    // the park's are their top-level parts (a tree, a lamp, a cottage). Each vertex's height above
    // the ground (or, for a mover, above its foot) is kept until the object's height is known.
    const whole = opts.place !== undefined || mode !== 'terrain';
    const objectOf = (o: T.Object3D) => {
      if (whole) return g;
      let top = o;
      while (top.parent && top.parent !== g) top = top.parent;
      return top;
    };
    const toned: { colors: Float32Array; heights: Float32Array; object: T.Object3D }[] = [],
      reach = new Map<T.Object3D, { low: number; high: number }>();
    const world = new T.Vector3();
    each: for (const o of everything) {
      if (!(o instanceof T.Mesh)) continue;
      if (lamps.includes(o)) continue;
      let keep: T.Object3D | null = o;
      while (keep && keep !== g) {
        if (keep.userData.keepSeparate) continue each;
        keep = keep.parent;
      }
      const source = o.material as T.MeshStandardMaterial;
      if (!(source instanceof T.MeshStandardMaterial)) continue;
      yield;
      const mat = library.batchMaterial(source, source.side === T.DoubleSide);
      const geometry = copyGeometry(o.geometry) as T.BufferGeometry;
      if (!geometry.userData.longitudinalUV) {
        const big = geometry.attributes.position.count > 3000;
        const local = copyGeometry(geometry).scale(o.scale.x, o.scale.y, o.scale.z);
        if (big) yield;
        projectMaterialUV(local, source.userData.surfaceKind);
        geometry.setAttribute('uv', local.getAttribute('uv').clone());
        local.dispose();
        if (big) yield;
      }
      geometry.applyMatrix4(inv.clone().multiply(o.matrixWorld));
      // Cast by size: glass volumes cast, flowers, trims and thin panes do not, water never does.
      geometry.computeBoundingBox();
      const bb = geometry.boundingBox!,
        size = bb.getSize(new T.Vector3());
      const k = source.userData.surfaceKind as SurfaceKind;
      const cast = Math.max(size.x, size.y, size.z) >= 0.3 && k !== 'water'
        && !(k === 'glass' && Math.min(size.x, size.y, size.z) < 0.3) && !o.userData.noShadow;
      const key = mat.uuid + (cast ? '|c' : '|n');
      if (source.userData.surfaceKind === 'grass') projectMaterialUV(geometry, 'grass');
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      if (SURFACE_UV_KINDS.has(k) && !geometry.userData.longitudinalUV) surfaceUV(o, geometry, bb, k);
      if (k === 'glass') {
        paneUV(geometry, bb, o.userData);
        if (o.userData.sashPane) {
          // A sash pane (0.2-0.4 tall) reads its glint as a 0.95-tall window would: the shared
          // glint constants stay, the pane's coordinates stretch to about +-0.475.
          const uv = geometry.getAttribute('uv') as T.BufferAttribute,
            stretch = 0.95 / Math.max(1e-3, size.y);
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * stretch, uv.getY(i) * stretch);
        }
      }
      if (geometry.attributes.position.count > 3000) yield;
      const count = geometry.getAttribute('position').count,
        previous = geometry.getAttribute('color'),
        positions = geometry.getAttribute('position'),
        normals = geometry.getAttribute('normal'),
        meshNormals = o.geometry.getAttribute('normal');
      // Solids get the bake; ground surfaces and wafer-thin decals keep their own shading.
      const solid = !GROUND_KINDS.has(k) && !o.userData.ground && size.y >= 0.03,
        rounded = o.geometry instanceof RoundedBoxGeometry,
        span = Math.max(1e-3, size.y);
      const colors = new Float32Array(count * 3),
        heights = new Float32Array(count),
        bake = new Uint8Array(count * 4),
        object = objectOf(o),
        corners = solid && receivers.has(o.id);
      // The surface pattern (city-materials' SURFACE_PATTERN), for solids only.
      const pattern = solid && k !== 'glass' ? surfacePattern(k) : 0;
      // Dressed stone (cornices, quoins, sills, rocks): each piece a shade of its own, within 2.5%.
      const piece = k === 'stone' && solid ? 1 + 0.05 * (plan.hash(bb.min.x * 12.9898 + bb.min.y * 78.233 + bb.min.z * 37.719) - 0.5) : 1;
      // (A plain function, a few hundred vertices a call: the engine never settles a loop that a
      // generator leaves and comes back to, and this is the build's longest.)
      const shadeSome = (from: number, to: number) => {
        for (let i = from; i < to; i++) {
          let h = BAKE_RANGE,
            eave = BAKE_RANGE,
            corner = CORNER_REACH,
            shade = piece,
            warm = 0;
          if (solid) {
            const px = positions.getX(i),
              py = positions.getY(i),
              pz = positions.getZ(i),
              nx = normals.getX(i),
              ny = normals.getY(i),
              nz = normals.getZ(i);
            // Height above the ground (or the mover's floor), for the contact and the top-lit gradient.
            let above = py;
            if (mode === 'local') above = py - localFloor;
            else if (mode === 'terrain') {
              world.set(px, py, pz).applyMatrix4(g.matrixWorld);
              above = world.y - floor(world.x, world.z);
            }
            heights[i] = above;
            if (corners && ny > -0.6) corner = cornerAt(o.id, px, py, pz, nx, ny, nz);
            // Contact: height above the ground; eave: depth below the nearest overhang.
            if (mode !== 'none' && ny < 0.6) {
              h = above;
              if (Math.abs(ny) < 0.6) {
                const qx = px + nx * 0.08,
                  qz = pz + nz * 0.08;
                for (const c of caps.get(cellOf(qx, qz)) ?? [])
                  if (c.id !== o.id && (!c.bay || o.userData.bay) && c.top > py - 0.06 && qx >= c.box.min.x && qx <= c.box.max.x && qz >= c.box.min.z && qz <= c.box.max.z)
                    eave = Math.min(eave, Math.max(0, c.top - py));
              }
            }
            // Bright tops, bevels that catch the light (mesh-local normals), glass that brightens upwards.
            if (ny > 0.6) shade *= 1.04;
            if (rounded) {
              const e = 1 - Math.max(Math.abs(meshNormals.getX(i)), Math.abs(meshNormals.getY(i)), Math.abs(meshNormals.getZ(i)));
              if (ny < -0.2) shade *= 1 - 0.35 * e;
              else {
                const lift = 0.35 * e * T.MathUtils.clamp(ny * 0.8 + 0.4, 0, 1);
                shade *= 1 + lift;
                warm = lift * 0.3;
              }
            }
            if (k === 'glass' && !o.userData.flatGlass) shade *= T.MathUtils.lerp(0.7, 1.15, (py - bb.min.y) / span);
          }
          bake[i * 4] = Math.round(T.MathUtils.clamp(h / BAKE_RANGE, 0, 1) * 255);
          bake[i * 4 + 1] = Math.round(T.MathUtils.clamp(eave / BAKE_RANGE, 0, 1) * 255);
          bake[i * 4 + 2] = Math.round(T.MathUtils.clamp(corner / CORNER_REACH, 0, 1) * 255);
          bake[i * 4 + 3] = pattern;
          colors[i * 3] = source.color.r * (previous ? previous.getX(i) : 1) * shade * (1 + warm);
          colors[i * 3 + 1] = source.color.g * (previous ? previous.getY(i) : 1) * shade;
          colors[i * 3 + 2] = source.color.b * (previous ? previous.getZ(i) : 1) * shade * (1 - 0.6 * warm);
        }
      };
      for (let from = 0; from < count; from += 512) {
        if (from) yield;
        shadeSome(from, Math.min(count, from + 512));
      }
      geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
      geometry.setAttribute('aBake', new T.BufferAttribute(bake, 4, true));
      // The night wash, where a solid asks for it (the rest of its batch gets zeros below).
      if (o.userData.wash && solid && k !== 'glass') geometry.setAttribute('aWash', washAttribute(o.userData.wash, inv.clone().multiply(o.parent!.matrixWorld), geometry));
      if (solid && k !== 'glass') {
        toned.push({ colors, heights, object });
        const r = reach.get(object) ?? { low: Infinity, high: -Infinity };
        for (const v of heights) {
          r.low = Math.min(r.low, v);
          r.high = Math.max(r.high, v);
        }
        reach.set(object, r);
      }
      if (k === 'glass') {
        // A window group (a bay storey's sash panes) is one light: its first pane draws and claims, the rest reuse it.
        const group: string | undefined = o.userData.windowGroup;
        let light = group ? groupLight.get(group) : undefined;
        if (!light) {
          const at = o.getWorldPosition(new T.Vector3()),
            role: WindowRole = o.userData.window ?? opts.windows ?? 'home';
          light = windowLight(o, role, at, claimed);
          if (group) groupLight.set(group, light);
          windows.push({ role, place: opts.place ?? g.name, at, light: light.map((v) => v / 255) });
        }
        const bytes = light,
          lights = new Uint8Array(count * 4).map((_, i) => bytes[i % 4]),
          // A pane's own vertex shade may dim its light as well (`glowShade`: the share of the
          // shade's darkening that carries into the glow), so the departures board's tile joints,
          // drawn by shading alone, still part its tiles at night instead of three solid bars.
          glowShade: number = o.userData.glowShade ?? 0;
        if (glowShade > 0 && previous)
          for (let i = 0; i < count; i++) {
            const tone = (previous.getX(i) + previous.getY(i) + previous.getZ(i)) / 3;
            lights[i * 4] = Math.round(bytes[0] * (1 - glowShade * T.MathUtils.clamp(1 - tone, 0, 1)));
          }
        geometry.setAttribute('aWindow', new T.BufferAttribute(lights, 4, true));
      }
      if (!groups.has(key)) groups.set(key, { mat, cast, list: [] });
      groups.get(key)!.list.push(geometry);
      old.push(o);
    }
    yield;
    // Tonal depth: each object a little deeper at its foot and lighter toward its top (TOP_LIT),
    // over its height up to 5 units; objects under about a unit tall fade to no gradient.
    for (const { colors, heights, object } of toned) {
      const r = reach.get(object)!,
        foot = mode === 'none' ? r.low : 0,
        tall = Math.min(5, r.high - foot),
        amp = T.MathUtils.smoothstep(tall, 0.4, 1.6);
      if (amp <= 0) continue;
      if (++turn % 32 === 0) yield;
      for (let i = 0; i < heights.length; i++) {
        const t = T.MathUtils.clamp((heights[i] - foot) / tall, 0, 1),
          tone = 1 + amp * (TOP_LIT[0] - 1 + (TOP_LIT[1] - TOP_LIT[0]) * t);
        colors[i * 3] *= tone;
        colors[i * 3 + 1] *= tone;
        colors[i * 3 + 2] *= tone;
      }
    }
    old.forEach((o) => o.removeFromParent());
    for (const { mat, cast, list: geometries } of groups.values()) {
      // A batch with a washed piece in it gives the rest of it a wash of 0 (merging wants every
      // piece to carry the same attributes); one without carries none, so it is as it was.
      if (geometries.some((geo) => geo.getAttribute('aWash')))
        for (const geo of geometries) if (!geo.getAttribute('aWash')) geo.setAttribute('aWash', new T.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 4), 4));
      const normalized: T.BufferGeometry[] = [];
      for (const geo of geometries) {
        yield;
        const plain = geo.index ? geo.toNonIndexed() : geo;
        for (const name of Object.keys(plain.attributes))
          if (!['position', 'normal', 'color', 'uv', 'aBake', 'aWash', 'aWindow'].includes(name)) plain.deleteAttribute(name);
        if (!plain.getAttribute('normal')) plain.computeVertexNormals();
        normalized.push(plain);
      }
      const merged = yield* mergeSteps(normalized);
      if (merged) {
        const mesh = new T.Mesh(merged, mat);
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        g.add(mesh);
      }
      const disposed = new Set<T.BufferGeometry>();
      for (const geo of [...geometries, ...normalized])
        if (!disposed.has(geo)) {
          geo.dispose();
          disposed.add(geo);
        }
    }
  }
  return { batchSteps, windows };
}
