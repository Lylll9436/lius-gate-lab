import * as T from 'three';
import { WASH_PEAK } from './city-materials';
import { hash, palette, type Steps, type TownContext } from './town-shared';
import type { WindowRole } from './town-batch';
import { Stock, blend, block, cloth, cuts, frame, frustum, loaf, plate, ridge, shade, slope, stone, tiles, tone, trapezoid, tube, turned, under, underside, unit, type P2, type Pen, type RGB, type V3 } from './cuy-mason';
import { agave } from './cuy-plants';
import { createSheet } from './cuy-shapes';
import * as C from './cuy-plan';

/** The zoo's colours in masonry and joinery (the brief's: adobe, andesite, clay, blue joinery, timber, straw, the woven bands). */
export const CUY_WALLS = {
  adobe: ['#dcbc98', '#d3ab86', '#e3cba9', '#efe3cd'],
  shade: '#c79f7c',
  stone: ['#a59d90', '#b3ab9c', '#988f83'],
  stoneLight: '#c2baab',
  clay: '#bd7459',
  clayDark: '#a3604c',
  floor: '#cf9a7e',
  straw: '#b89d66',
  strawLit: '#ccb583',
  strawTip: '#9d8450',
  strawRoot: '#665430',
  blue: '#4f7691',
  blueDark: '#3b5a70',
  timber: '#b0855b',
  timberDark: '#8a6543',
  cream: '#eee3cd',
  crimson: '#a8564c',
  mustard: '#cf9f52',
  teal: '#5c8f8a',
  charcoal: '#4a4643',
  leaf: '#7f9a5a',
};
const W = CUY_WALLS;
const { PI, atan2, cos, hypot, sin } = Math;
/** The woven bands' order, as the terrace's awning and the gate's banners wear them. */
export const WOVEN = [W.crimson, W.cream, W.mustard, W.cream, W.teal, W.cream, W.crimson];
/** Every window of the zoo is a room lit warm in the evening, half of them going out one by one late (town-batch's 'villa' mix, the sky villa's); a lantern burns all night ('entrance'). */
const ZOO_WINDOWS: WindowRole = 'villa';
export const ZOO_LANTERNS: WindowRole = 'entrance';

/**
 * A pane of glass in an opening (its outline in the pen's frame, at z), a mesh of its own, so that
 * batch() gives it a light of its own at night; panes with one `group` are one light.
 */
export function pane(g: T.Object3D, material: TownContext['material'], pen: Pen, line: P2[], z: number, o: { role?: WindowRole; group?: string; lit?: boolean; colour?: string } = {}) {
  const x = line.reduce((s, p) => s + p[0], 0) / line.length,
    y = line.reduce((s, p) => s + p[1], 0) / line.length,
    m = new T.Mesh(new T.ShapeGeometry(new T.Shape(line.map(([a, b]) => new T.Vector2(a - x, b - y)))), material(o.colour ?? palette.glass, 'glass'));
  m.applyMatrix4(pen.at(x, y, z).matrix());
  m.userData.window = o.role ?? ZOO_WINDOWS;
  if (o.group) m.userData.windowGroup = o.group;
  if (o.lit) m.userData.windowLit = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}
/**
 * A lantern on the frame's origin, its foot on y 0: a pale glass between a square foot and a small
 * hipped cap of clay, lit all night. `s` its size (1: 0.3 tall over its foot); a small one has no
 * corner posts (they would be thinner than anything in the town that stands free).
 */
export function lantern(g: T.Object3D, material: TownContext['material'], pen: Pen, s = 1) {
  const w = 0.17 * s,
    posts = s > 0.8,
    q = 0.024 * s;
  frustum(pen, 0, w * 1.25, w * 1.25, 0.05 * s, w * 1.12, w * 1.12, tone(W.timberDark), { top: true });
  if (posts) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) block(pen, (x * w) / 2 - q, (x * w) / 2 + q, 0.05 * s, 0.24 * s, (z * w) / 2 - q, (z * w) / 2 + q, tone(W.timberDark), { bevel: 0, hide: 'ud' });
  const eaves = pen.at(0, 0.24 * s, 0);
  frustum(eaves, 0, w * 1.75, w * 1.75, 0.035 * s, w * 1.75, w * 1.75, tone(W.clayDark, 0.9));
  underside(eaves, -w * 0.875, w * 0.875, 0, -w * 0.875, w * 0.875, tone(W.timberDark, 0.7));
  frustum(eaves, 0.035 * s, w * 1.75, w * 1.75, 0.15 * s, w * 0.2, w * 0.2, tone(W.clay), { top: true, foot: 1.04 });
  const r = w * (posts ? 0.6 : 0.72),
    glass = new T.CylinderGeometry(r, r, 0.19 * s, 4, 1, true).rotateY(PI / 4),
    m = new T.Mesh(glass, material('#f0dfba', 'glass'));
  m.applyMatrix4(pen.at(0, 0.145 * s, 0).matrix());
  Object.assign(m.userData, { window: ZOO_LANTERNS, flatGlass: true, noShadow: true });
  g.add(m);
}
/** A stool-high bench along the frame's x, its seat's top at `h`: two boards (`hex`) on two stones. */
export function bench(timber: Pen, masonry: Pen, long: number, h: number, seed: number, hex = W.timber) {
  for (const [z, k] of [[-0.092, 0], [0.092, 1]]) block(timber.grain(0, seed * 1.7 + k), -long / 2, long / 2, h - 0.075, h, z - 0.085, z + 0.085, tone(hex, k ? 1 : 0.95), { bevel: 0.022 });
  underside(timber, -long / 2, long / 2, h - 0.075, -0.177, 0.177, tone(hex, 0.6));
  for (const s of [-1, 1]) block(masonry, s * (long / 2 - 0.21) - 0.075, s * (long / 2 - 0.21) + 0.075, -0.06, h - 0.075, -0.14, 0.14, tone(W.stone[1]), { bevel: 0.025, hide: 'du', lean: [0.12, 0.1] });
}

/* ------------------------------------------------------------------ */
/* The zoo's house                                                      */
/* ------------------------------------------------------------------ */
/**
 * The house's measures, in its own frame (its plan's middle, x east, z south, y 0 the ground):
 * - `wall`: the adobe's faces; `base`: the fitted stones' plane and top, how far they swell out of their
 *   joints and how wide those are (steep: at 0.032 a stone's cheek stood edge-on to the file's camera, and
 *   the ring round the house, which cannot tell what lies behind what along such a face, showed through
 *   Matias as he walked past); `floor`: the terrace's floor, `sill` its parapet's top and `deep` that
 *   parapet's thickness;
 * - `room`: the lookout over the penguins, on the south-west corner (its plan; `eaves` its plate's
 *   height, `out` how far its roof oversails it, `rise` the roof's), and its balcony's reach;
 * - `veranda`: along the plaza's side, its reach, its roof's head and drop;
 * - `stair`: up the north wall from the loop walk's side to the terrace: from x0 (its foot, west) to x1
 *   in `n` risers, then its landing to x2; `tread` its width and `flank` the stepped parapet's.
 */
const CUY_HOUSE = {
  wall: { x: 2.06, z: 1.51 },
  base: { x: 2.09, z: 1.54, top: 0.46, swell: 0.045, joint: 0.018 },
  floor: 2.12,
  sill: 2.54,
  deep: 0.18,
  room: { x0: -2.06, x1: -0.28, z0: -0.17, z1: 1.51, eaves: 3.42, out: 0.32, rise: 0.74 },
  veranda: { reach: 0.74, head: 1.93, drop: 0.36 },
  stair: { x0: -1.52, x1: 0.56, x2: 1.13, n: 13, tread: 0.45, flank: 0.13 },
};
/** Where the house stands (the island's frame), and the ground it stands on (asked for as it is built: the ground's tables are not worked out as the page loads). */
const houseAt = (): V3 => [C.HOUSE.x, C.low(C.HOUSE.x + 1.6, C.HOUSE.z + 1.4) + 0.02, C.HOUSE.z];
/** The lantern by the front door: where it hangs out of the south wall, and how strong its light on that wall is at night. */
const DOOR_LAMP = { x: -0.37, y: 1.49, out: 0.2, strength: 0.9 };
/**
 * Its light on the wall, as batch()'s aWash has it: the town's wash turned over, since a capped lantern
 * throws its light down (its scallop, 1.1 long and as wide at its foot, is linear in the place, so it
 * holds across a whole wall's one face).
 */
const doorLight = (x: number, y: number) => [DOOR_LAMP.strength, 0.62 * (x - DOOR_LAMP.x), 0.75 * (DOOR_LAMP.y + 0.16 - y), -0.8];
/** Where that light lies on the paving before the door (the island's frame). */
export const DOOR_LIGHT = { x: C.HOUSE.x + DOOR_LAMP.x, z: C.HOUSE.z + CUY_HOUSE.wall.z + 0.42 };
/** The lantern of the lookout room, under the middle of the balcony's beam (the house's frame): its flame's place, its size, and how strong its light is and how far it goes. */
const ROOM_LAMP = { x: -1.17, y: 3.12, z: 1.91, s: 0.75, strength: 0.6, far: 2.2 };
/** That light on what stands about it: on the floors a fan from under the lantern back into the room (linear in the place, so it holds across a whole floor's one face); on what is upright by how near it is and how far it is turned to the lantern. */
const roomLight = (x: number, y: number, z: number, [a, b, c]: V3) => {
  const L = ROOM_LAMP,
    [dx, dy, dz] = [L.x - x, L.y - y, L.z - z],
    l = hypot(dx, dy, dz);
  if (b > 0.9) return [dy > 0 ? L.strength : 0, 0.12 * dx, WASH_PEAK + 0.42 * Math.max(0, dz - 0.12), -1];
  return [L.strength * Math.max(0, Math.min(1, (1.4 * (a * dx + b * dy + c * dz)) / l)), 0, WASH_PEAK + (0.85 - WASH_PEAK) * Math.min(1, l / L.far), -1];
};
/** The terrace's two pots, in the house's frame. */
const POTS: P2[] = [[1.65, 1.09], [0.02, 1.09]];

/**
 * The zoo's house: a low adobe block on a fitted stone base, its flat roof a terrace that looks into all
 * three regions from behind a parapet capped with clay tiles; a lookout room under a hipped roof of
 * clay barrel tiles on its south-west corner (toward the penguins), a blue timber balcony before it; a
 * tiled veranda on timber posts along the plaza; stone doorways and windows a little narrower at the
 * head, as the highlands' old ones are; and up its north wall, from the loop walk's side, an outside
 * stair behind a parapet that climbs in steps, three niches in it.
 */
export function createCuyHouse(ctx: TownContext) {
  const { material } = ctx,
    H = CUY_HOUSE;

  /** A window: its stone frame, sill and lintel, blue sashes, and a pair of panelled shutters standing open. */
  function windowOn(g: T.Object3D, f: Pen, x: number, y: number, w: number, h: number, o: { shutters?: 'open' | 'flat'; seed: number }) {
    const p = f.at(x, y, 0),
      hole = trapezoid(w, h),
      out = trapezoid(w, h, 0.1);
    // The head is one stone, taller than the jambs are wide.
    out[2] = [out[2][0], h + 0.16];
    out[3] = [out[3][0], h + 0.16];
    frame(p, out, hole, 0, 0.12, tone(W.stoneLight), { back: 0.02 });
    block(p, -w / 2 - 0.17, w / 2 + 0.17, -0.19, -0.095, 0, 0.19, tone(W.stoneLight, 1.02), { hide: 'bd' });
    underside(p, -w / 2 - 0.17, w / 2 + 0.17, -0.19, 0, 0.19, tone(W.stoneLight, 0.7));
    // The sash: a border, a mullion and a transom, in front of the glass.
    const blue = tone(W.blue);
    frame(p, hole, trapezoid(w, h, -0.045), 0.02, 0.055, blue, { bevel: 0 });
    block(p, -0.026, 0.026, 0, h, 0.02, 0.06, blue, { bevel: 0, hide: 'udb' });
    block(p, -w / 2 + 0.03, w / 2 - 0.03, h * 0.62 - 0.026, h * 0.62 + 0.026, 0.02, 0.06, blue, { bevel: 0, hide: 'lrb' });
    pane(g, material, p, hole, 0.028);
    if (!o.shutters) return;
    for (const s of [-1, 1]) {
      // Hung on the frame and folded back to the wall, a hair open; flat on a wall that is seen from its end (a hair open there, it was a loose stick beside the corner).
      const leaf = o.shutters === 'flat' ? p.at(s * (w / 2 + 0.13), -0.03, 0.02) : p.at(s * (w / 2 + 0.13), -0.03, 0.05, s * 0.1),
        [a, b] = s > 0 ? [0, 0.27] : [-0.27, 0];
      block(leaf, a, b, 0, h + 0.06, -0.025, 0.03, blue, { hide: 'bd', bevel: 0.015 });
      for (const [k0, k1] of [[0.07, 0.44], [0.52, 0.93]]) plate(leaf.at(0, 0, 0), [[a + 0.055, h * k0], [b - 0.055, h * k0], [b - 0.055, h * k1], [a + 0.055, h * k1]], 0.03, 0.045, tone(W.blue, 1.1), { bevel: 0.015, open: [0, 1, 2, 3] });
    }
  }
  /** A doorway: a double jamb of stone and one great lintel, a step carved on it, two blue panelled leaves with a brass ring, a doorstep (`step`: the pen it is cut with, where a light lies on it). */
  function doorOn(f: Pen, x: number, w: number, h: number, step = f) {
    const p = f.at(x, 0, 0);
    frame(p, trapezoid(w, h, 0.21).map(([a, b], i): P2 => [a, i < 2 ? -0.06 : b]), trapezoid(w, h, 0.08).map(([a, b], i): P2 => [a, i < 2 ? -0.06 : b]), 0, 0.17, tone(W.stoneLight), { open: true });
    frame(p, trapezoid(w, h, 0.09).map(([a, b], i): P2 => [a, i < 2 ? 0 : b]), trapezoid(w, h).map(([a, b], i): P2 => [a, i < 2 ? 0 : b]), 0, 0.1, tone(W.stone[0]), { open: true, bevel: 0.012 });
    block(p, -w / 2 - 0.34, w / 2 + 0.34, h + 0.17, h + 0.38, 0, 0.25, tone(W.stone[1]), { hide: 'b', bevel: 0.035 });
    block(p, -w / 2 - 0.09, w / 2 + 0.09, h + 0.38, h + 0.5, 0, 0.2, tone(W.stoneLight), { hide: 'bd', bevel: 0.03 });
    const lean = 0.06,
      dark = tone(W.blueDark);
    p.face(trapezoid(w, h, 0.004).map(([a, b]): V3 => [a, b, 0.03]), [0, 0, 1], dark);
    for (const s of [-1, 1])
      for (const [y0, y1] of [[0.07, 0.4], [0.47, 0.78], [0.84, 0.95]]) {
        const at = (u: number, v: number): P2 => [s * (0.03 + (w / 2 - lean * h * v - 0.075) * u), h * v],
          line = [at(0, y0), at(1, y0), at(1, y1), at(0, y1)];
        plate(p, s > 0 ? line : line.reverse(), 0.03, 0.062, tone(W.blue), { bevel: 0.018, open: [0, 1, 2, 3] });
      }
    for (const s of [-1, 1]) turned(p.at(s * 0.055, h * 0.44, 0.062, 0, PI / 2), [[0.032, 0], [0.036, 0.018], [0, 0.034]], 6, tone(palette.brass));
    block(step.at(x, 0, 0), -w / 2 - 0.3, w / 2 + 0.3, -0.06, 0.055, 0.0, 0.46, tone(W.stoneLight), { hide: 'db', bevel: 0.03, drop: 0.5 });
  }
  /** The fitted base along one wall (its frame, its plane at z 0), `half` its half length, left out in the `gaps` (a doorway's, the stair's). */
  function baseOn(f: Pen, half: number, seed: number, gaps: P2[] = []) {
    const B = H.base,
      levels = [-0.06, 0.2, B.top],
      runs: P2[] = [];
    let from = -half;
    for (const [a, b] of [...gaps, [half, half] as P2]) {
      if (a - from > 0.02) runs.push([from, a]);
      from = b;
    }
    runs.forEach(([x0, x1], k) => {
      for (let r = 0; r < 2; r++) {
        const at = cuts(x1 - x0, r ? 0.46 : 0.56, seed + k * 1.7 + r * 3.3).map((v) => v + x0);
        for (let i = 0; i + 1 < at.length; i++) {
          const [a, b, y0, y1] = [at[i], at[i + 1], levels[r], levels[r + 1]],
            c = tone(W.stone[Math.floor(hash(seed * 5.1 + r * 11 + i * 3.7 + k) * 3) % 3], 0.98 + 0.1 * hash(seed + i * 7.1 + r));
          stone(f, [[a, y0, 0], [b, y0, 0], [b, y1, 0], [a, y1, 0]], [0, 0, 1], B.joint, B.swell, c, [r ? 0.5 : 0.8, i + 2 === at.length ? 1 : 0.46, r ? 1 : 0.54, i ? 0.46 : 1]);
        }
      }
      // The ledge the adobe stands back on.
      f.face([[x0, B.top, 0], [x1, B.top, 0], [x1, B.top + 0.01, -0.03], [x0, B.top + 0.01, -0.03]], [0, 1, 0], tone(W.stoneLight));
    });
  }
  /** The parapet's cap along the frame's x, `long`: a small roof of clay tiles either side of a ridge, the outer side's ends round and hollow. */
  function capOn(f: Pen, long: number, seed: number) {
    const pitch = 0.5,
      half = 0.17,
      rise = half * Math.tan(pitch),
      n = Math.max(1, Math.round(long / 0.27)) * 0.27;
    for (const s of [1, -1]) tiles(slope(f.at(0, 0, 0, s > 0 ? 0 : PI), 0, half, pitch), { w0: long, len: half / cos(pitch), pitch: (long / n) * 0.27, rows: 1, rise: 0.045, step: 0.0, clay: W.clay, seed: seed + s, ends: s > 0 });
    underside(f, -long / 2, long / 2, 0, -half, half, tone(W.clayDark, 0.6));
    ridge(f, [-long / 2 - 0.02, rise + 0.02, 0], [long / 2 + 0.02, rise + 0.02, 0], 0.052, Math.max(2, Math.round(long / 0.36)), W.clayDark, seed, { sides: 3, caps: true });
  }

  function* buildCuyHouseSteps(shell: T.Object3D): Steps {
    const g = new T.Group();
    g.name = 'cuy-house';
    g.position.set(...houseAt());
    const masonry = new Stock('paint'),
      roof = new Stock('paint'),
      veranda = new Stock('paint'),
      m = masonry.pen(),
      { wall: A, floor: F, sill: P, deep: D, room: R, veranda: V, stair: S } = H,
      adobe = tone(W.adobe[0]),
      foot = shade(adobe, 0.9),
      south = m.lit(doorLight).at(0, 0, A.z),
      east = m.at(0, 0, 0, PI / 2),
      north = m.at(0, 0, -A.z, PI),
      west = m.at(0, 0, 0, -PI / 2);

    /* ---- the block: its base, its adobe walls up into the parapet, soft at the corners ---- */
    baseOn(m.lit(doorLight).at(0, 0, H.base.z), H.base.x, 3, [[-0.07, 0.91]]);
    baseOn(m.at(H.base.x, 0, 0, PI / 2), H.base.z, 5, [[-0.45, 0.45]]);
    baseOn(m.at(0, 0, -H.base.z, PI), H.base.x, 7, [[-S.x2 - 0.05, -S.x0 + 0.05]]);
    baseOn(m.at(-H.base.x, 0, 0, -PI / 2), H.base.z, 9);
    // The ledge's four corners, under the walls' round ones; and the wall behind the stair, where its first steps leave it bare.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.face([[sx * H.base.x, H.base.top, sz * H.base.z], [sx * (A.x - 0.1), H.base.top, sz * H.base.z], [sx * (A.x - 0.1), H.base.top, sz * (A.z - 0.1)], [sx * H.base.x, H.base.top, sz * (A.z - 0.1)]], [0, 1, 0], tone(W.stoneLight));
    north.face([[-S.x2 - 0.05, -0.06, 0], [-S.x0 + 0.05, -0.06, 0], [-S.x0 + 0.05, H.base.top, 0], [-S.x2 - 0.05, H.base.top, 0]], [0, 0, 1], shade(adobe, 0.78));
    yield;
    {
      const r = 0.07,
        y0 = H.base.top,
        // Round the plan, anticlockwise from above: each wall and the soft corner after it.
        ring: [number, number, number, number][] = [[-A.x + r, A.z, 0, 1], [A.x - r, A.z, 0, 1], [A.x, A.z - r, 1, 0], [A.x, -A.z + r, 1, 0], [A.x - r, -A.z, 0, -1], [-A.x + r, -A.z, 0, -1], [-A.x, -A.z + r, -1, 0], [-A.x, A.z - r, -1, 0]];
      // Up to the parapet's top, but no higher than the floor under the lookout room (its own balustrades stand there; in front, up to its piers' feet) and at the head of the stair.
      const lengths: Record<number, [number, number][]> = { 0: [[R.x1, F + 0.08], [A.x - r, P]], 4: [[S.x2 - 0.03, P], [S.x1 + 0.03, F], [-A.x + r, P]], 6: [[R.z0, P], [A.z - r, F]], 7: [[NaN, F]] };
      ring.forEach(([x0, z0, nx, nz], i) => {
        const [x1, z1, mx, mz] = ring[(i + 1) % 8],
          pen = i ? m : south.at(0, 0, -A.z);
        let [x, z] = [x0, z0];
        for (const [to, top] of lengths[i] ?? [[NaN, P]]) {
          const [xe, ze] = Number.isNaN(to) ? [x1, z1] : i === 6 ? [x1, to] : [to, z1];
          pen.face([[x, y0, z], [xe, y0, ze], [xe, top, ze], [x, top, z]], [[nx, 0, nz], [mx, 0, mz], [mx, 0, mz], [nx, 0, nz]], [foot, foot, adobe, adobe]);
          [x, z] = [xe, ze];
        }
      });
    }
    // (A ceiling nobody sees: no sun on the ground within, whose light would leak out under the walls.)
    underside(m, -A.x, A.x, H.base.top + 0.02, -A.z, A.z, foot);
    // The terrace's floor of clay tiles, each a shade of its own, and the parapet's inner faces.
    {
      const [nx, nz] = [8, 6],
        [x0, x1, z0, z1] = [-A.x + D, A.x - D, -A.z + D, A.z - D];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const [a, b, c, d] = [x0 + ((x1 - x0) * i) / nx, x0 + ((x1 - x0) * (i + 1)) / nx, z0 + ((z1 - z0) * j) / nz, z0 + ((z1 - z0) * (j + 1)) / nz];
          if (b < R.x1 && c > R.z0) continue;
          m.face([[a, F, d], [b, F, d], [b, F, c], [a, F, c]], [0, 1, 0], tone(W.floor, 0.95 + 0.1 * hash(i * 3.1 + j * 7.7) + ((i + j) % 2 ? 0.03 : -0.03)));
        }
      const inner = (a: V3, b: V3, n: V3) => m.face([[a[0], F, a[2]], [b[0], F, b[2]], [b[0], P, b[2]], [a[0], P, a[2]]], n, [shade(adobe, 0.78), shade(adobe, 0.78), adobe, adobe]);
      inner([R.x1, 0, z1], [x1, 0, z1], [0, 0, -1]);
      inner([x1, 0, z0], [x1, 0, z1], [-1, 0, 0]);
      inner([x0, 0, z0], [x0, 0, R.z0], [1, 0, 0]);
      inner([x0, 0, z0], [S.x1 + 0.03, 0, z0], [0, 0, 1]);
      inner([S.x2 - 0.03, 0, z0], [x1, 0, z0], [0, 0, 1]);
      // Where the stair arrives, the parapet stops in two dressed ends.
      for (const [x, s] of [[S.x1 + 0.03, 1], [S.x2 - 0.03, -1]]) m.face([[x, F, -A.z], [x, F, z0], [x, P, z0], [x, P, -A.z]], [s, 0, 0], [foot, foot, adobe, adobe]);
      m.face([[S.x1 + 0.03, F + 0.004, -A.z - 0.02], [S.x2 - 0.03, F + 0.004, -A.z - 0.02], [S.x2 - 0.03, F + 0.004, z0 + 0.02], [S.x1 + 0.03, F + 0.004, z0 + 0.02]], [0, 1, 0], tone(W.stoneLight));
    }
    yield;
    // The parapet's caps, and its three corners' stepped piers.
    const mid = (a: number, b: number) => (a + b) / 2,
      zc = A.z - D / 2,
      xc = A.x - D / 2;
    capOn(m.at(mid(R.x1, xc - 0.2), P, zc), xc - 0.2 - R.x1, 1);
    capOn(m.at(xc, P, 0, PI / 2), 2 * zc - 0.4, 2);
    capOn(m.at(mid(-xc + 0.2, S.x1 + 0.02), P, -zc, PI), S.x1 + 0.02 + xc - 0.2, 3);
    capOn(m.at(mid(S.x2 - 0.02, xc - 0.2), P, -zc, PI), xc - 0.2 - S.x2 + 0.02, 4);
    capOn(m.at(-xc, P, mid(-zc + 0.2, R.z0), -PI / 2), R.z0 + zc - 0.2, 5);
    yield;
    for (const [x, z] of [[xc, zc], [xc, -zc], [-xc, -zc]]) {
      const q = m.at(x - Math.sign(x) * 0.11, P, z - Math.sign(z) * 0.11);
      block(q, -0.2, 0.2, -0.03, 0.17, -0.2, 0.2, adobe, { bevel: 0.045 });
      block(q, -0.135, 0.135, 0.17, 0.3, -0.135, 0.135, tone(W.adobe[2]), { bevel: 0.035 });
      block(q, -0.07, 0.07, 0.3, 0.39, -0.07, 0.07, tone(W.adobe[2]), { bevel: 0.03 });
    }
    // A thin moulded course under the tiles, all round the parapet: a ledge, a round nose and a hollow back to the adobe, mitred at the corners. It stops at the lookout room and at the head of the stair.
    {
      const course: [number, number, number, number][] = [[-0.03, 0.006, 0, 1], [0.034, 0, 0.35, 0.94], [0.05, -0.022, 1, 0], [0.047, -0.052, 0.9, -0.44], [0.02, -0.076, 0.6, -0.8], [-0.036, -0.1, 0.3, -0.95]],
        c = tone(W.adobe[2]);
      for (const [f, x0, x1, a, b] of [[south, R.x1, A.x, 0, 1], [east.at(0, 0, A.x), -A.z, A.z, 1, 1], [north, -A.x, -S.x2 - 0.06, 1, 0], [north, -S.x1 - 0.03, A.x, 0, 1], [west.at(0, 0, A.x), -A.z, R.z0, 1, 0]] as const) {
        const at = ([out, up]: number[], end: number): V3 => [end ? x1 + b * out : x0 - a * out, P - 0.1 + up, out];
        for (let i = 0; i + 1 < course.length; i++) {
          const [p, q] = [course[i], course[i + 1]],
            [n, o]: V3[] = [[0, p[3], p[2]], [0, q[3], q[2]]];
          f.face([at(p, 0), at(p, 1), at(q, 1), at(q, 0)], [n, n, o, o], c);
          if (i) for (const [end, free] of [[0, !a], [1, !b]] as const) if (free) f.face([at(course[0], end), at(p, end), at(q, end)], [end ? 1 : -1, 0, 0], c);
        }
      }
    }
    yield;

    /* ---- the south front, on the walk ---- */
    doorOn(south, 0.42, 0.7, 1.3, m.lit((x) => [0.4, 0, WASH_PEAK + 0.67 * Math.max(0, x - DOOR_LAMP.x), -1]).at(0, 0, A.z));
    yield;
    windowOn(g, south, -1.17, 0.79, 0.6, 0.86, { shutters: 'open', seed: 1 });
    windowOn(g, south, 1.55, 0.79, 0.54, 0.86, { seed: 2 });
    {
      // A lantern on a bracket by the door.
      const p = m.at(DOOR_LAMP.x, DOOR_LAMP.y, A.z);
      block(p, -0.035, 0.035, -0.07, 0, 0, DOOR_LAMP.out + 0.04, tone(W.timberDark), { hide: 'b', bevel: 0.012 });
      lantern(g, material, p.at(0, 0, DOOR_LAMP.out), 0.95);
    }
    yield;
    /* ---- the west wall, over the pool ---- */
    const w = west.at(0, 0, A.x);
    // (Their shutters end short of the wall's round corners.)
    windowOn(g, w, 0.69, 0.79, 0.56, 0.86, { shutters: 'flat', seed: 3 });
    windowOn(g, w, -0.75, 0.79, 0.56, 0.86, { shutters: 'flat', seed: 4 });
    yield;

    /* ---- the north side: the stair ---- */
    windowOn(g, north, -1.61, 0.79, 0.46, 0.8, { seed: 5 });
    windowOn(g, north, 1.12, 1.0, 0.46, 0.62, { seed: 6 });
    {
      const n = north,
        rise = F / S.n,
        going = (S.x1 - S.x0) / (S.n - 1),
        step = tone(W.stoneLight);
      // (In this wall's frame x runs west: the flight climbs toward -x.)
      for (let i = 0; i < S.n; i++) {
        const top = (i + 1) * rise,
          [a, b] = i === S.n - 1 ? [-S.x2, -S.x1] : [-(S.x0 + (i + 1) * going), -(S.x0 + i * going)],
          k = 0.95 + 0.09 * hash(i * 5.3 + 1);
        n.face([[a, top, S.tread], [b, top, S.tread], [b, top, 0], [a, top, 0]], [0, 1, 0], [shade(step, k), shade(step, k * 1.05), shade(step, k * 1.0), shade(step, k * 0.86)]);
        n.face([[b, top - rise, S.tread], [b, top - rise, 0], [b, top, 0], [b, top, S.tread]], [1, 0, 0], [shade(step, 0.7), shade(step, 0.66), shade(step, 0.84), shade(step, 0.88)]);
      }
      // The flank: adobe on a course of fitted stone, its top climbing in five great steps under stone copes, the landing's parapet the last of them.
      const f = n.at(0, 0, S.tread),
        great = 5,
        x0 = -S.x0 + 0.14,
        x1 = -S.x2 - S.flank,
        run = (S.x1 - S.x0 + 0.14) / great,
        top = (k: number) => Math.min(P - 0.02, 0.53 + k * 0.4475),
        edge = (k: number) => (k <= 0 ? x0 : k > great ? x1 : x0 - k * run),
        line: P2[] = [[x1, -0.06], [x0, -0.06]];
      for (let k = 0; k <= great; k++) line.push([edge(k), top(k)], [edge(k + 1), top(k)]);
      plate(f, line, 0, S.flank, adobe, { bevel: 0.02, open: [0], back: true });
      for (let k = 0; k <= great; k++) {
        const [from, to] = [edge(k + 1) - 0.02, edge(k) + 0.045];
        block(f, from, to, top(k), top(k) + 0.075, -0.035, S.flank + 0.045, tone(W.stoneLight, 0.97 + 0.06 * hash(k * 3.3)), { hide: 'dl', bevel: 0.022 });
        // (A shadow is cast by what faces away from the sun: without its underside the light came through under each cope.)
        underside(f, from, to, top(k), -0.035, S.flank + 0.045, tone(W.stoneLight, 0.6));
      }
      // The landing's far end.
      block(n, -S.x2 - S.flank, -S.x2, -0.06, P - 0.02, 0, S.tread, adobe, { hide: 'dbfu', bevel: 0 });
      block(n, -S.x2 - S.flank - 0.045, -S.x2 + 0.035, P - 0.02, P + 0.055, 0, S.tread + S.flank + 0.045, tone(W.stoneLight), { hide: 'db', bevel: 0.022 });
      underside(n, -S.x2 - S.flank - 0.045, -S.x2 + 0.035, P - 0.02, 0, S.tread + S.flank + 0.045, tone(W.stoneLight, 0.6));
      yield;
      const base = cuts(x0 - x1, 0.5, 21).map((v) => v + x1);
      for (let i = 0; i + 1 < base.length; i++) stone(f.at(0, 0, S.flank), [[base[i], -0.06, 0], [base[i + 1], -0.06, 0], [base[i + 1], 0.28, 0], [base[i], 0.28, 0]], [0, 0, 1], H.base.joint, 0.04, tone(W.stone[(i * 2) % 3]), [0.8, i + 2 === base.length ? 1 : 0.46, 1, i ? 0.46 : 1]);
      stone(m.at(S.x2 + S.flank, 0, -A.z, PI / 2), [[0.02, -0.06, 0], [S.tread + S.flank, -0.06, 0], [S.tread + S.flank, 0.28, 0], [0.02, 0.28, 0]], [0, 0, 1], H.base.joint, 0.04, tone(W.stone[1]), [0.8, 1, 1, 0.46]);
      // Three niches, the highlands' blind windows, growing with the stair, a clay pot in each.
      for (const [x, y, nw, nh] of [[0.52, 0.42, 0.3, 0.42], [-0.12, 0.62, 0.34, 0.54], [-0.78, 0.86, 0.38, 0.66]]) {
        const q = f.at(x, y, S.flank),
          hole = trapezoid(nw, nh);
        frame(q, trapezoid(nw, nh, 0.07), hole, 0, 0.05, tone(W.stoneLight), { bevel: 0.015 });
        q.face(hole.map(([a, b]): V3 => [a, b, 0.004]), [0, 0, 1], [tone(W.shade, 0.72), tone(W.shade, 0.72), tone(W.shade, 0.46), tone(W.shade, 0.46)]);
        turned(q.at(0.02, 0, 0.055), [[0.045, 0], [0.085, 0.07], [0.075, 0.13], [0.04, 0.165], [0.052, 0.19, true], [0, 0.17]], 7, tone(x < -0.5 ? W.clayDark : W.clay));
      }
    }
    yield;

    /* ---- the plaza's side: the veranda ---- */
    {
      const e = east.at(0, 0, A.x),
        half = A.z - 0.06,
        v = V.reach - 0.07,
        beamY = V.head - V.drop - 0.1;
      doorOn(e, 0, 0.62, 1.2);
      windowOn(g, e, -0.98, 0.79, 0.5, 0.8, { seed: 7 });
      windowOn(g, e, 0.98, 0.79, 0.5, 0.8, { seed: 8 });
      yield;
      const timber = tone(W.timber),
        dark = tone(W.timberDark);
      for (let i = 0; i < 4; i++) {
        const p = e.at((i / 3 - 0.5) * 2 * (half - 0.08), 0, v);
        // (Its top weathered flat: a chamfer at half a right angle, seen from above and behind, is edge-on, as the base's joints were.)
        block(p, -0.12, 0.12, -0.06, 0.16, -0.12, 0.12, tone(W.stoneLight), { bevel: 0.035, drop: 0.5, lean: [0.18, 0.18] });
        block(p, -0.062, 0.062, 0.16, beamY - 0.13, -0.062, 0.062, timber, { bevel: 0.018, hide: 'ud' });
        // A carved bolster between post and beam.
        plate(p.at(0, beamY - 0.13, -0.055), [[-0.1, 0], [0.1, 0], [0.22, 0.09], [0.22, 0.13], [-0.22, 0.13], [-0.22, 0.09]], 0, 0.11, dark, { bevel: 0.014, back: true });
      }
      block(e, -half - 0.03, half + 0.03, beamY, beamY + 0.13, v - 0.065, v + 0.065, timber, { bevel: 0.02, hide: '' });
      const p = veranda.pen().at(0, 0, 0, PI / 2).at(0, 0, A.x),
        pitch = atan2(V.drop, V.reach + 0.12),
        len = hypot(V.drop, V.reach + 0.12);
      // The boards the tiles lie on (out to the tiles' own edge, so no light comes between), their edge a fascia under the eaves.
      p.face([[-half - 0.1, V.head - 0.02, 0], [half + 0.1, V.head - 0.02, 0], [half + 0.1, V.head - V.drop + 0.047, V.reach + 0.155], [-half - 0.1, V.head - V.drop + 0.047, V.reach + 0.155]], [0, -cos(pitch), -sin(pitch)], tone(W.timberDark, 0.8));
      for (const s of [-1, 1]) p.face([[s * (half + 0.1), V.head - 0.02, 0], [s * (half + 0.1), V.head - V.drop - 0.02, V.reach + 0.12], [s * (half + 0.1), V.head - V.drop + 0.05, V.reach + 0.12], [s * (half + 0.1), V.head + 0.06, 0]], [s, 0, 0], timber);
      p.face([[-half - 0.1, V.head - V.drop - 0.02, V.reach + 0.12], [half + 0.1, V.head - V.drop - 0.02, V.reach + 0.12], [half + 0.1, V.head - V.drop + 0.03, V.reach + 0.12], [-half - 0.1, V.head - V.drop + 0.03, V.reach + 0.12]], [0, 0, 1], timber);
      tiles(slope(p, V.head - V.drop + 0.02, V.reach + 0.14, pitch), { w0: 2 * half + 0.24, len: len + 0.02, pitch: 0.25, rows: 3, soft: 3, rise: 0.065, step: 0.03, clay: W.clay, seed: 31 });
      ridge(p, [-half - 0.13, V.head + 0.06, 0.02], [half + 0.13, V.head + 0.06, 0.02], 0.06, 9, W.clayDark, 6, { sides: 3 });
      // A bench against the wall and a pot of leaves at its end.
      bench(e.at(-0.98, 0, 0.25), e.at(-0.98, 0, 0.25), 0.84, 0.42, 3);
    }
    yield;

    /* ---- the lookout room ---- */
    yield* lookout(g, masonry, roof);

    /* ---- the terrace's shade, bench and pots ---- */
    {
      const [ax, az, aw, ad] = [0.99, -0.42, 1.5, 1.2],
        timber = tone(W.timber),
        bw = (aw + 0.16) / WOVEN.length,
        y = F + 1.05;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(m, ax + (sx * aw) / 2 - 0.042, ax + (sx * aw) / 2 + 0.042, F, y + (sz < 0 ? 0.1 : 0), az + (sz * ad) / 2 - 0.042, az + (sz * ad) / 2 + 0.042, timber, { bevel: 0.014, hide: 'ud' });
      for (const sz of [-1, 1]) tube(m, [[ax - aw / 2 - 0.1, y + (sz < 0 ? 0.1 : 0), az + (sz * ad) / 2], [ax + aw / 2 + 0.1, y + (sz < 0 ? 0.1 : 0), az + (sz * ad) / 2]], 0.036, 5, timber, { caps: true });
      // The cloth hangs a little between its two rails, over both of them, and falls over the front one. Its shadow is drawn from its underside, and an underside in the cloth's own place hatched it with its own shadow: so it is a body, 0.05 thick where its edge shows and 0.14 inside, where no view comes (a phone's shadow map is coarser: on 0.05 the hatch was still there, faintly).
      const [left, right] = [-1, 1].map((s) => ax + (s * (aw + 0.16)) / 2),
        [front, back] = [az + ad / 2, az - ad / 2 - 0.05],
        top = (q: number): P2 => [front + 0.05 + (back - front - 0.05) * q, y + 0.05 + 0.1 * q - 0.085 * sin(PI * q)],
        [hem, inner] = [[front + 0.07, y - 0.07], [front + 0.025, y - 0.07]],
        row = [0, 1, 2, 3, 4, 5].map((j) => {
          const [z, up] = top(j / 5);
          return { over: [z, up], edge: j ? [z, up - 0.05] : inner, below: j ? [z, up - (j < 5 ? 0.14 : 0.05)] : inner };
        }),
        at = (x: number, [z, up]: number[]): V3 => [x, up, z];
      WOVEN.forEach((hex, i) => {
        const [x0, x1, c] = [left + i * bw, left + (i + 1) * bw, tone(hex)];
        cloth(m, 1, 5, (u, q) => at(x0 + u * bw, top(q)), (_u, q) => shade(c, 0.9 + 0.14 * Math.abs(q - 0.45)));
        m.face([at(x0, hem), at(x1, hem), at(x1, row[0].over), at(x0, row[0].over)], [0, 0.25, 0.97], shade(c, 0.9));
        m.face([at(x0, row[5].edge), at(x1, row[5].edge), at(x1, row[5].over), at(x0, row[5].over)], [0, 0, -1], shade(c, 0.86));
      });
      const [side, dark] = [tone(WOVEN[0], 0.86), tone(W.cream, 0.62)];
      for (let j = 0; j < 5; j++) {
        const [a, b] = [row[j], row[j + 1]];
        for (const [x, s] of [[left, -1], [right, 1]]) {
          m.face([at(x, a.over), at(x, b.over), at(x, b.edge), at(x, a.edge)], [s, 0, 0], side);
          under(m, [at(x, a.edge), at(x - s * 0.1, a.below), at(x - s * 0.1, b.below), at(x, b.edge)], dark);
        }
        under(m, [at(left + 0.1, a.below), at(right - 0.1, a.below), at(right - 0.1, b.below), at(left + 0.1, b.below)], dark);
      }
      for (const [x, s] of [[left, -1], [right, 1]]) m.face([at(x, row[0].over), at(x, hem), at(x, inner)], [s, 0, 0], side);
      const b = m.at(ax, F, az - 0.32);
      bench(b, b, 0.95, 0.36, 5);
      for (const [x, z] of POTS) turned(m.at(x, F, z), [[0.12, 0], [0.165, 0.2], [0.165, 0.2, true], [0.19, 0.21, true], [0.19, 0.28, true], [0.15, 0.28, true], [0.145, 0.245, true], [0, 0.25]], 9, [0.8, 1, 1, 1.05, 1.08, 1.05].map((k) => tone(W.clay, k)).concat([tone('#6b5038'), tone('#6b5038')]));
      // An agave in each. They are the house's own and not the garden's: whoever has the house alone before him, in Inspect or inside its ring, has them with it. (Painted as the house is, so they go into its one mesh.)
      const leaves = createSheet();
      POTS.forEach(([x, z], i) => agave(leaves, { x, z, s: 0.72, seed: i + 40 }, F + 0.245, 9));
      const green = new T.Mesh(leaves.geometry(), material('#ffffff', 'paint'));
      green.name = 'cuy-house-agaves';
      green.castShadow = green.receiveShadow = green.userData.band = true;
      g.add(green);
    }
    yield;
    for (const [stock, name, eave] of [[masonry, 'cuy-house-walls', undefined], [roof, 'cuy-house-roof', R.eaves - 0.02], [veranda, 'cuy-house-veranda', V.head - V.drop - 0.04]] as const) {
      const mesh = stock.mesh(material, name, { roof: eave });
      if (mesh) g.add(mesh);
      yield;
    }
    g.userData.terrace = F;
    shell.add(g);
  }

  /** The lookout room: four piers over a stone string, open to the pool and the desert, its back a wall with a glazed door on the terrace; a blue balcony; a hipped roof of barrel tiles, a pair of clay cuys on its peak. */
  function* lookout(g: T.Object3D, masonry: Stock, roof: Stock): Steps {
    const { room: R, floor: F } = CUY_HOUSE,
      cx = (R.x0 + R.x1) / 2,
      cz = (R.z0 + R.z1) / 2,
      hw = (R.x1 - R.x0) / 2,
      hd = (R.z1 - R.z0) / 2,
      top = R.eaves - F,
      m = masonry.pen().lit(roomLight).at(cx, F, cz),
      adobe = tone(W.adobe[0]),
      pale = tone(W.adobe[2]),
      blue = tone(W.blue),
      timber = tone(W.timber),
      dark = tone(W.timberDark);
    // (Its string stands out over the pool and the terrace, and stops at the south front, whose wall runs up past it behind the balcony.)
    block(m, -hw - 0.045, hw + 0.045, -0.06, 0.08, -hd - 0.045, hd, tone(W.stoneLight), { bevel: 0.03, hide: 'df' });
    m.face([[-hw - 0.045, -0.06, hd], [-hw + 0.07, -0.06, hd], [-hw + 0.07, 0.08, hd], [-hw - 0.045, 0.08, hd]], [0, 0, 1], tone(W.stoneLight));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const p = m.at(sx * (hw - 0.16), 0, sz * (hd - 0.16));
        block(p, -0.16, 0.16, 0.08, top - 0.27, -0.16, 0.16, adobe, { bevel: 0.045, hide: 'ud' });
        block(p, -0.2, 0.2, top - 0.27, top - 0.17, -0.2, 0.2, tone(W.stoneLight), { bevel: 0.025, hide: 'u' });
      }
    // The plate over them: one pale beam a side.
    for (const s of [-1, 1]) {
      block(m, -hw - 0.01, hw + 0.01, top - 0.17, top, s * (hd - 0.12) - 0.12, s * (hd - 0.12) + 0.12, pale, { bevel: 0.03, hide: 'u' });
      block(m, s * (hw - 0.12) - 0.12, s * (hw - 0.12) + 0.12, top - 0.17, top, -hd + 0.2, hd - 0.2, pale, { bevel: 0.03, hide: 'ufb' });
    }
    // Low blue balustrades to the pool and the terrace.
    for (const s of [-1, 1]) {
      const p = m.at(s * (hw - 0.13), 0.08, 0, PI / 2),
        half = hd - 0.32;
      block(p, -half, half, 0.4, 0.48, -0.05, 0.05, blue, { bevel: 0.018, hide: 'lr' });
      for (let i = 0; i < 5; i++) block(p, ((i + 0.5) / 5 - 0.5) * 2 * half - 0.038, ((i + 0.5) / 5 - 0.5) * 2 * half + 0.038, 0, 0.41, -0.036, 0.036, tone(W.blue, 0.94), { bevel: 0, hide: 'ud' });
    }
    // The back wall, and a glazed double door in it on the terrace, lit in the evening.
    {
      const p = m.at(0, 0.08, -hd + 0.1, PI),
        half = hw - 0.3,
        [dw, dh] = [0.6, 0.86],
        hole = trapezoid(dw, dh).map(([a, b], i): P2 => [a, i < 2 ? 0 : b]);
      block(p, -half, half, 0, top - 0.23, -0.06, 0.06, adobe, { bevel: 0, hide: 'udlr' });
      frame(p, trapezoid(dw, dh, 0.09).map(([a, b], i): P2 => [a, i < 2 ? 0 : b]), hole, 0.06, 0.13, tone(W.stoneLight), { open: true });
      p.face(hole.map(([a, b]): V3 => [a, b, 0.07]), [0, 0, 1], tone(W.blueDark));
      for (const s of [-1, 1]) {
        const line: P2[] = [[s * 0.045, dh * 0.42], [s * (dw / 2 - 0.085), dh * 0.42], [s * (dw / 2 - 0.105), dh * 0.92], [s * 0.045, dh * 0.92]];
        pane(g, material, p.at(0, 0, 0), s > 0 ? line : line.reverse(), 0.082, { group: 'cuy-house-lookout', lit: true });
        const panel: P2[] = [[s * 0.045, dh * 0.07], [s * (dw / 2 - 0.05), dh * 0.07], [s * (dw / 2 - 0.07), dh * 0.35], [s * 0.045, dh * 0.35]];
        plate(p, s > 0 ? panel : panel.reverse(), 0.07, 0.095, blue, { bevel: 0.015, open: [0, 1, 2, 3] });
      }
    }
    yield;
    // The balcony: a box of blue timber out over the walk on three carved brackets, two slim posts up to the eaves.
    {
      const out = 0.42,
        half = hw - 0.12,
        p = m.at(0, 0, hd),
        light = tone(W.blue, 1.06);
      block(p, -half - 0.03, half + 0.03, -0.03, 0.06, 0, out + 0.03, timber, { bevel: 0.022, hide: 'b' });
      for (const x of [-0.55, 0, 0.55]) plate(p.at(x + 0.05, -0.03, 0, -PI / 2), [[0, -0.36], [0.1, -0.33], [0.2, -0.16], [out - 0.05, -0.1], [out - 0.05, 0], [0, 0]], 0, 0.1, dark, { bevel: 0.016, open: [4, 5], back: true });
      const side = (f: Pen, long: number, n: number, ends: string) => {
        block(f, -long / 2, long / 2, 0.46, 0.54, -0.045, 0.05, light, { bevel: 0.02, hide: ends });
        block(f, -long / 2, long / 2, 0.1, 0.17, -0.036, 0.036, blue, { bevel: 0, hide: ends + 'd' });
        for (let i = 0; i < n; i++) block(f, ((i + 0.5) / n - 0.5) * long - 0.04, ((i + 0.5) / n - 0.5) * long + 0.04, 0.16, 0.47, -0.035, 0.035, tone(W.blue, i % 2 ? 0.98 : 0.9), { bevel: 0, hide: 'ud' });
      };
      side(p.at(0, 0, out - 0.02), 2 * half, 9, '');
      for (const s of [-1, 1]) side(p.at(s * (half - 0.02), 0, out / 2 - 0.03, (s * PI) / 2), out - 0.06, 2, 'lr');
      for (const s of [-1, 1]) {
        block(p, s * (half - 0.015) - 0.045, s * (half - 0.015) + 0.045, 0.06, top - 0.02, out - 0.065, out + 0.025, blue, { bevel: 0.016, hide: 'ud' });
        // A curved brace from the post up to the eaves' beam.
        plate(p.at(s * (half - 0.015), top - 0.42, out - 0.045), s > 0 ? [[-0.045, 0], [-0.045, 0.3], [-0.3, 0.3], [-0.13, 0.2]] : [[0.045, 0], [0.13, 0.2], [0.3, 0.3], [0.045, 0.3]], -0.01, 0.06, blue, { bevel: 0, back: true });
      }
      block(p, -half - 0.03, half + 0.03, top - 0.12, top - 0.02, out - 0.06, out + 0.02, blue, { bevel: 0.016, hide: '' });
      lantern(g, material, masonry.pen().lit(roomLight).at(ROOM_LAMP.x, ROOM_LAMP.y - 0.145 * ROOM_LAMP.s, ROOM_LAMP.z), ROOM_LAMP.s);
    }
    yield;
    // What the room is for: at the balcony's rail a small brass telescope on three legs, turned to the pool, and a stool to sit at it.
    {
      const [x, z] = [-0.475, hd + 0.16],
        p = m.at(x, 0.06, z, atan2(C.POOL.x - (C.HOUSE.x + cx + x), C.POOL.z - (C.HOUSE.z + cz + z))),
        [brass, rim, lens] = [tone(palette.brass), tone(palette.bronze), tone(W.blueDark)];
      for (const a of [PI / 3, PI, -PI / 3]) tube(p, [[0.02 * sin(a), 0.52, 0.02 * cos(a)], [0.17 * sin(a), -0.02, 0.17 * cos(a)]], 0.035, 5, dark);
      turned(p, [[0.03, 0.44], [0.052, 0.47], [0.052, 0.53], [0.03, 0.57]], 6, dark);
      turned(p.at(0, 0.6, 0, 0, PI / 2 + 0.12), [[0, -0.16], [0.038, -0.16, true], [0.038, -0.08, true], [0.056, -0.075, true], [0.06, 0.19], [0.082, 0.28, true], [0.068, 0.28, true], [0, 0.262]], 8, [rim, rim, rim, brass, brass, brass, lens, lens]);
      const s = m.at(0.1, 0.08, 0.69);
      turned(s, [[0.1, 0.235], [0.13, 0.25], [0.135, 0.285], [0.115, 0.3], [0, 0.304]], 10, timber);
      for (let k = 0; k < 3; k++) tube(s, [[0.06 * sin(k * 2.1), 0.25, 0.06 * cos(k * 2.1)], [0.1 * sin(k * 2.1), -0.02, 0.1 * cos(k * 2.1)]], 0.035, 5, dark);
    }
    yield;
    // The roof.
    const q = roof.pen().at(cx, R.eaves, cz + 0.05),
      a = hw + R.out,
      b = hd + R.out + 0.07,
      t = 0.1,
      r = 0.05,
      boards = tone(W.timberDark);
    block(q, -a + 0.05, a - 0.05, -0.02, t - 0.02, -b + 0.05, b - 0.05, boards, { bevel: 0.02, hide: 'u' });
    // (Out to the tiles' own edge, or a hairline of sun runs round inside the roof's shadow.)
    underside(q, -a - 0.02, a + 0.02, t + 0.0285, -b - 0.02, b + 0.02, boards);
    for (const [ry, wide, deep] of [[0, a, b], [PI / 2, b, a], [PI, a, b], [-PI / 2, b, a]] as const) {
      const pitch = atan2(R.rise, deep - (ry % PI ? r : 0));
      tiles(slope(q.at(0, 0, 0, ry), t, deep, pitch), { w0: 2 * wide, w1: ry % PI ? 0.02 : 2 * r, len: hypot(R.rise, deep - (ry % PI ? r : 0)), pitch: 0.26, rows: 4, soft: 2, rise: 0.07, step: 0.034, clay: W.clay, seed: 41 + ry * 3 });
      yield;
    }
    const peak = t + R.rise + 0.02;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) ridge(q, [sx * a, t + 0.05, sz * b], [sx * r, peak, 0], 0.075, 5, W.clayDark, 7 + sx + 2 * sz, { sides: 4, caps: true });
    // Highland houses set a pair of clay bulls on the ridge for luck, side by side in a bed of mortar: here two clay cuys, on a flat ridge tile where the four hips meet, looking out over the front.
    const bed = q.at(0, peak + 0.1, 0);
    frustum(bed, -0.28, 0.62, 0.56, -0.04, 0.38, 0.32, tone(W.clayDark, 0.9), { foot: 0.85 });
    block(bed, -0.25, 0.25, -0.055, 0, -0.215, 0.215, tone(W.clayDark, 1.12), { bevel: 0.018, hide: '' });
    for (const s of [-1, 1]) clayCuy(bed.at(s * 0.118, 0, -0.005));
  }
  /**
   * A little clay cuy, nose along +z, standing on the frame's floor: a plump closed body on four stubs, no neck, a blunt head
   * with two round lugs for ears; pale fired clay all over but for one painted band (of a colour no fur has, so nobody takes it for a live one).
   */
  function clayCuy(p: Pen) {
    const clay = tone('#ecd6b4'),
      // (The band lies between the fifth and the sixth place along its body, each given twice.)
      painted = (i: number, up: number) => shade(i === 5 || i === 6 ? tone(W.teal) : clay, 0.88 + 0.14 * up),
      plain = (_i: number, up: number) => shade(clay, 0.88 + 0.14 * up);
    loaf(p, 10, [[-0.17, 0, 0, 0.092], [-0.158, 0.05, 0.047, 0.092], [-0.118, 0.085, 0.078, 0.097], [-0.066, 0.098, 0.089, 0.103], [-0.034, 0.097, 0.089, 0.104], [-0.034, 0.097, 0.089, 0.104], [0.014, 0.091, 0.083, 0.102], [0.014, 0.091, 0.083, 0.102], [0.054, 0.081, 0.074, 0.105], [0.098, 0.079, 0.073, 0.112], [0.142, 0.066, 0.062, 0.107], [0.17, 0.042, 0.04, 0.099], [0.181, 0, 0, 0.095]], painted);
    for (const e of [-1, 1]) {
      loaf(p.at(e * 0.05, 0.166, 0.088, e * 1.75, 0.12, e * 0.5), 6, [[-0.02, 0.022, 0.012, 0], [0.018, 0.033, 0.014, 0], [0.04, 0.025, 0.011, -0.004], [0.052, 0, 0, -0.009]], plain);
      for (const [z, r] of [[-0.09, 0.034], [0.066, 0.03]]) turned(p.at(e * 0.056, 0, z), [[r * 0.9, 0], [r, 0.05]], 5, [shade(clay, 0.8), shade(clay, 0.74)]);
    }
  }
  return { buildCuyHouseSteps };
}
