import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, palette, type TownContext } from './town-shared';
import type { SurfaceKind } from './city-materials';
import type { Kit, Piece } from './town-kit';
import * as C from './cuy-plan';

/** The zoo's colours in masonry and joinery (the brief's: adobe, andesite, clay, blue joinery, timber, the woven bands). */
export const CUY_WALLS = {
  adobe: ['#dcbc98', '#d3ab86', '#e3cba9', '#efe3cd'],
  shade: '#c79f7c',
  stone: ['#a59d90', '#b3ab9c', '#988f83'],
  stoneLight: '#bdb5a5',
  clay: '#b8705a',
  clayDark: '#a3604c',
  thatch: '#cdb67e',
  thatchDark: '#b79d64',
  blue: '#4f7691',
  blueDark: '#41637b',
  timber: '#b0855b',
  timberDark: '#8a6543',
  cream: '#eee3cd',
  crimson: '#a8564c',
  mustard: '#cf9f52',
  teal: '#5c8f8a',
  charcoal: '#4a4643',
};
const W = CUY_WALLS;
type P2 = [number, number];
const trapezoid = (w: number, h: number, grow = 0, lean = 0.1): P2[] => {
  // Wider at the foot than at the head, as the highlands' old stone openings are.
  const a = w / 2 + grow,
    b = w / 2 - lean * h * 0.5 + grow;
  return [[-a, -grow], [a, -grow], [b, h + grow], [-b, h + grow]];
};
const shapeOf = (pts: P2[]) => new T.Shape(pts.map(([x, y]) => new T.Vector2(x, y)));

/** Masonry and joinery parts the house, the gate and the cuys' town share. */
export function createCuyParts(ctx: TownContext, kit: Kit) {
  const { material } = ctx;
  function solid(g: T.Object3D, geometry: T.BufferGeometry, colour: string, kind: SurfaceKind, x = 0, y = 0, z = 0, shadow = true) {
    const m = new T.Mesh(geometry, material(colour, kind));
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (!shadow) m.userData.noShadow = true;
    m.userData.band = true;
    g.add(m);
    return m;
  }
  /** A trapezoid frame ring standing `deep` out of the wall (local +z), its foot on y. */
  function trapFrame(g: T.Object3D, x: number, y: number, z: number, w: number, h: number, f: number, deep: number, colour: string, kind: SurfaceKind, door = false) {
    const outer = trapezoid(w, h, f);
    if (door) outer[0][1] = outer[1][1] = 0;
    const s = shapeOf(outer),
      hole = trapezoid(w, h);
    if (door) hole[0][1] = hole[1][1] = -0.01;
    s.holes.push(new T.Path(hole.map(([a, b]) => new T.Vector2(a, b))));
    const bev = Math.min(0.025, deep / 4),
      geo = door
        ? new T.ExtrudeGeometry(new T.Shape([outer[0], [hole[0][0], 0], hole[3], hole[2], [hole[1][0], 0], outer[1], outer[2], outer[3]].map((p) => new T.Vector2(p[0], p[1]))), { depth: deep - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 1 })
        : new T.ExtrudeGeometry(s, { depth: deep - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 1 });
    return solid(g, geo, colour, kind, x, y, z + bev);
  }
  function pane(g: T.Object3D, x: number, y: number, z: number, w: number, h: number, role?: Record<string, unknown>) {
    const m = new T.Mesh(new T.ShapeGeometry(shapeOf(trapezoid(w, h, 0.01))), material(palette.glass, 'glass'));
    m.position.set(x, y, z);
    Object.assign(m.userData, role);
    g.add(m);
    return m;
  }
  /** A flat step fret along x: `n` steps up and down, cells `s` square, `deep` proud (one raised band). */
  function fret(g: T.Object3D, x: number, y: number, z: number, n: number, s: number, deep: number, colour: string, kind: SurfaceKind = 'paint') {
    const parts: Piece[] = [];
    for (let i = 0; i < n; i++) {
      const k = [0, 1, 2, 1][i % 4];
      parts.push({ geometry: kit.chamfered(s, s * (k + 1), deep), at: [x + (i - (n - 1) / 2) * s, y + (s * (k + 1)) / 2, z + deep / 2] });
    }
    return kit.cluster(g, parts, colour, kind, { shadow: false });
  }
  /** Fitted stone courses round a rectangle w by d (its outer faces), from y0 to y1, battered a little. */
  function courses(g: T.Object3D, x: number, z: number, w: number, d: number, y0: number, y1: number, rows: number, seed: number, o: { proud?: number; pitch?: number; tones?: string[] } = {}) {
    const tones = o.tones ?? W.stone,
      piles: Piece[][] = tones.map(() => []),
      tall = (y1 - y0) / rows,
      pitch = o.pitch ?? 0.44,
      proud = o.proud ?? 0.07;
    for (let r = 0; r < rows; r++)
      for (const [side, len, across] of [[0, w, d], [1, d, w], [2, w, d], [3, d, w]] as const) {
        const out = proud - 0.018 * r,
          run = len + 2 * out,
          n = Math.max(1, Math.round(run / pitch + (r % 2 ? 0.5 : 0))),
          cuts = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? run : (run * (i + (hash(seed * 13 + r * 7 + side * 31 + i) - 0.5) * 0.34)) / n));
        for (let i = 0; i < n; i++) {
          const a = cuts[i],
            b = cuts[i + 1],
            c = -run / 2 + (a + b) / 2,
            off = across / 2 + out - 0.09,
            ry = (side * Math.PI) / 2;
          piles[Math.floor(hash(seed * 5 + r * 11 + side * 17 + i * 3) * tones.length)].push({
            geometry: kit.chamfered(Math.round((b - a) * 100) / 100, Math.round(tall * 100) / 100, 0.18),
            at: [x + c * Math.cos(ry) + off * Math.sin(ry), y0 + tall * (r + 0.5), z - c * Math.sin(ry) + off * Math.cos(ry)],
            rotation: [0, ry, 0],
          });
        }
      }
    piles.forEach((p, k) => kit.cluster(g, p, tones[k], 'stone'));
  }
  /** A hipped clay roof over w by d at y (its wall plate), eaves `e` out, rising `rise` to a short ridge along x. */
  function hipRoof(g: T.Object3D, x: number, y: number, z: number, w: number, d: number, e: number, rise: number, colour = W.clay) {
    const a = w / 2 + e,
      b = d / 2 + e,
      r = Math.max(0.06, a - b),
      t = 0.11,
      A = [new T.Vector3(-a, 0, b), new T.Vector3(a, 0, b), new T.Vector3(a, 0, -b), new T.Vector3(-a, 0, -b)],
      R = [new T.Vector3(-r, rise, 0), new T.Vector3(r, rise, 0)],
      geo = new T.BufferGeometry().setFromPoints([A[0], A[1], R[1], A[0], R[1], R[0], A[1], A[2], R[1], A[2], A[3], R[0], A[2], R[0], R[1], A[3], A[0], R[0]]);
    geo.computeVertexNormals();
    const roof = solid(g, geo, colour, 'pantile', x, y + t, z);
    Object.assign(roof.userData, { roof: true, eaveY: 0, band: false });
    kit.box(g, x, y + t / 2, z, 2 * a, t, 2 * b, W.clayDark, 'pantile', { bevel: 0.03 }).userData.band = true;
    kit.box(g, x, y - 0.05, z, 2 * a - 0.14, 0.1, 2 * b - 0.14, W.timberDark, 'wood').userData.band = true;
    // The hips' and the ridge's half-round tiles.
    const rolls: Piece[] = [];
    const roll = (p: T.Vector3, q: T.Vector3) => rolls.push(kit.rod([p.x, p.y + 0.02, p.z], [q.x, q.y + 0.02, q.z], 0.062));
    roll(A[0], R[0]); roll(A[3], R[0]); roll(A[1], R[1]); roll(A[2], R[1]); roll(R[0].clone().add(new T.Vector3(-0.05, 0, 0)), R[1].clone().add(new T.Vector3(0.05, 0, 0)));
    const m = kit.cluster(g, rolls, W.clayDark, 'paint');
    m?.position.set(x, y + t, z);
    return y + t + rise;
  }
  return { solid, trapFrame, pane, fret, courses, hipRoof, shapeOf, trapezoid };
}
export type CuyParts = ReturnType<typeof createCuyParts>;

/**
 * The zoo's house: a low adobe block on a fitted stone base, its flat roof a terrace that looks into all three
 * regions behind a tile-capped parapet; a lookout room under a hipped clay roof on its south-west corner (toward
 * the penguins); a tiled veranda on timber posts along the plaza; blue joinery; an outside stair up its north wall.
 */
export function createCuyHouse(ctx: TownContext, kit: Kit) {
  const parts = createCuyParts(ctx, kit),
    { box, cylinder, cluster, chamfered, rod } = kit,
    { trapFrame, pane, fret, courses, hipRoof } = parts;
  /** A frame of its own on a wall: local x along it, +z out of it. */
  const face = (g: T.Object3D, x: number, y: number, z: number, ry: number) => {
    const f = new T.Group();
    f.position.set(x, y, z);
    f.rotation.y = ry;
    g.add(f);
    return f;
  };
  function windowOn(f: T.Object3D, x: number, y: number, w: number, h: number, shutters = true) {
    trapFrame(f, x, y, 0, w, h, 0.1, 0.13, W.stoneLight, 'stone');
    pane(f, x, y, 0.045, w, h, { window: 'villa' });
    // Blue sashes: a middle bar and a lower rail, and a turned grille's sill.
    cluster(f, [{ geometry: chamfered(0.07, h, 0.05), at: [x, y + h / 2, 0.075] }, { geometry: chamfered(w * 0.95, 0.07, 0.05), at: [x, y + h * 0.62, 0.075] }], W.blue, 'paint', { shadow: false });
    box(f, x, y - 0.13, 0.1, w + 0.34, 0.09, 0.2, W.stoneLight, 'stone');
    if (!shutters) return;
    for (const s of [-1, 1]) {
      box(f, x + s * (w / 2 + 0.25), y + h / 2, 0.035, 0.27, h + 0.04, 0.07, W.blue, 'paint', { bevel: 0.015 });
      cluster(f, [0.24, 0.5, 0.76].map((k): Piece => ({ geometry: chamfered(0.17, h * 0.17, 0.03), at: [x + s * (w / 2 + 0.25), y + h * k, 0.08] })), W.blueDark, 'paint', { shadow: false });
    }
  }
  function doorOn(f: T.Object3D, x: number, w: number, h: number) {
    trapFrame(f, x, 0, 0, w, h, 0.2, 0.2, W.stoneLight, 'stone', true);
    trapFrame(f, x, 0, 0, w - 0.02, h, 0.07, 0.25, W.stone[0], 'stone', true);
    parts.solid(f, new T.ShapeGeometry(parts.shapeOf(parts.trapezoid(w, h, 0.01))), W.blueDark, 'paint', x, 0, 0.05, false);
    // Two leaves of raised panels, a lintel stone with one step on it.
    const lean = 0.05 * h;
    for (const s of [-1, 1]) for (const [k, t] of [[0.2, 0.3], [0.56, 0.3], [0.85, 0.16]]) box(f, x + s * (w / 4 - (lean * k) / 2), h * k, 0.075, w * 0.36 - lean * k * 0.5, h * t, 0.06, W.blue, 'paint', { bevel: 0.015 });
    kit.sphere(f, x + 0.07, h * 0.45, 0.13, 0.042, palette.brass, 'brass');
    box(f, x, h + 0.3, 0.13, w + 0.72, 0.2, 0.26, W.stone[1], 'stone');
    box(f, x, h + 0.45, 0.12, w + 0.2, 0.12, 0.22, W.stoneLight, 'stone');
  }
  function buildCuyHouse(shell: T.Object3D) {
    const H = C.HOUSE,
      g = new T.Group(),
      hw = H.w / 2,
      hd = H.d / 2;
    g.position.set(H.x, C.low(H.x + 1.6, H.z + 1.4) + 0.02, H.z);
    shell.add(g);
    const base = 0.46,
      floor = 2.12, // the terrace's floor
      sill = 0.42; // the parapet over it
    // The adobe block on its stone base.
    box(g, 0, base / 2 - 0.1, 0, H.w - 0.06, base + 0.2, H.d - 0.06, W.stone[0], 'stone');
    courses(g, 0, 0, H.w - 0.02, H.d - 0.02, -0.06, base, 2, 3);
    box(g, 0, (base + floor) / 2, 0, H.w - 0.08, floor - base + 0.02, H.d - 0.08, W.adobe[0], 'paint', { bevel: 0.07, segments: 2 });
    // The terrace: terracotta tiles inside the parapet, a string course of stone under it, and the ceiling beams' round ends.
    box(g, 0, floor + 0.01, 0, H.w - 0.3, 0.06, H.d - 0.3, '#c98f74', 'paving').userData.band = true;
    const ends: Piece[] = [];
    for (let x = -hw + 0.32; x < hw - 0.2; x += 0.42) for (const s of [-1, 1]) ends.push(rod([x, floor - 0.13, s * (hd - 0.1)], [x, floor - 0.13, s * (hd + 0.13)], 0.06));
    cluster(g, ends, W.timberDark, 'wood');
    // The parapet: adobe under a cap of clay tiles, stepped up at the corners and in the middle of the plaza's side.
    const cap = (x: number, y: number, z: number, long: number, ry: number) => {
      const f = face(g, x, y, z, ry);
      for (const s of [-1, 1]) box(f, 0, 0.045, s * 0.075, long, 0.07, 0.2, W.clay, 'pantile', { rx: s * 0.5, bevel: 0.02 }).userData.band = true;
      cluster(f, [rod([-long / 2, 0.1, 0], [long / 2, 0.1, 0], 0.05)], W.clayDark, 'paint', { shadow: false });
    };
    const para = (x: number, z: number, long: number, ry: number, y = floor, tall = sill) => {
      const f = face(g, x, y, z, ry);
      box(f, 0, tall / 2, 0, long, tall, 0.18, W.adobe[0], 'paint', { bevel: 0.04 });
    };
    const tx = -hw + 0.93, // the lookout room's middle and half size
      tz = hd - 0.86,
      tw = 0.93,
      td = 0.86;
    // South (from the room to the corner), east, north, west (from the room back).
    para((tx + tw + hw) / 2, hd - 0.13, hw - tx - tw, 0);
    cap((tx + tw + hw) / 2, floor + sill, hd - 0.13, hw - tx - tw - 0.5, 0);
    para(hw - 0.13, 0, H.d - 0.08, Math.PI / 2);
    cap(hw - 0.13, floor + sill, 0, H.d - 1.0, Math.PI / 2);
    // (The north one opens where the outside stair arrives.)
    for (const [x0, x1] of [[-hw + 0.38, -1.12], [-0.4, hw - 0.38]]) {
      para((x0 + x1) / 2, -hd + 0.13, x1 - x0, 0);
      cap((x0 + x1) / 2, floor + sill, -hd + 0.13, x1 - x0 - 0.06, 0);
    }
    para(-hw + 0.13, (-hd + tz - td) / 2, tz - td + hd - 0.06, Math.PI / 2);
    cap(-hw + 0.13, floor + sill, (-hd + tz - td) / 2, tz - td + hd - 0.5, Math.PI / 2);
    for (const [x, z] of [[hw - 0.2, hd - 0.2], [hw - 0.2, -hd + 0.2], [-hw + 0.2, -hd + 0.2]]) {
      box(g, x, floor + 0.31, z, 0.36, 0.62, 0.36, W.adobe[0], 'paint', { bevel: 0.05 });
      box(g, x, floor + 0.68, z, 0.24, 0.16, 0.24, W.adobe[2], 'paint', { bevel: 0.04 });
    }
    // The lookout room: four corner piers, open between them over blue balustrades, a stepped fret under its eaves.
    const y0 = floor,
      y1 = floor + 1.22;
    box(g, tx, y0 + 0.06, tz, 2 * tw, 0.12, 2 * td, W.stoneLight, 'stone').userData.band = true;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(g, tx + sx * (tw - 0.17), (y0 + y1) / 2, tz + sz * (td - 0.17), 0.34, y1 - y0, 0.34, W.adobe[0], 'paint', { bevel: 0.05, taper: 0.03 });
      box(g, tx + sx * (tw - 0.17), y1 - 0.06, tz + sz * (td - 0.17), 0.42, 0.12, 0.42, W.stoneLight, 'stone').userData.band = true;
    }
    for (const [x, z, long, ry] of [[tx, tz + td - 0.1, 2 * tw, 0], [tx, tz - td + 0.1, 2 * tw, 0], [tx + tw - 0.1, tz, 2 * td, Math.PI / 2], [tx - tw + 0.1, tz, 2 * td, Math.PI / 2]]) {
      const f = face(g, x, y0, z, ry);
      box(f, 0, 1.22 - 0.02 + 0.09, 0, long + 0.06, 0.2, 0.24, W.adobe[2], 'paint', { bevel: 0.04 }).userData.band = true;
    }
    for (const [x, z, ry, long] of [[tx, tz + td, 0, 2 * tw], [tx + tw, tz, Math.PI / 2, 2 * td], [tx - tw, tz, -Math.PI / 2, 2 * td], [tx, tz - td, Math.PI, 2 * tw]] as const) {
      const f = face(g, x, y1 + 0.02, z, ry);
      fret(f, 0, 0.015, 0.0, Math.floor((long - 0.1) / 0.075 / 4) * 4 + 1, 0.075, 0.05, W.crimson);
    }
    const inner = 2 * tw - 0.68;
    // The south balcony: a box of blue timber out over the walk on three brackets.
    {
      const f = face(g, tx, y0 + 0.02, tz + td, 0),
        out = 0.4;
      box(f, 0, 0.02, out / 2, inner + 0.42, 0.09, out + 0.06, W.timber, 'wood').userData.band = true;
      const rails: Piece[] = [],
        panel: Piece[] = [];
      for (const [x, z, long, ry] of [[0, out - 0.03, inner + 0.42, 0], [-inner / 2 - 0.18, out / 2 - 0.02, out - 0.04, Math.PI / 2], [inner / 2 + 0.18, out / 2 - 0.02, out - 0.04, Math.PI / 2]]) {
        rails.push({ geometry: chamfered(long + 0.05, 0.08, 0.1), at: [x, 0.5, z], rotation: [0, ry, 0] }, { geometry: chamfered(long, 0.07, 0.08), at: [x, 0.1, z], rotation: [0, ry, 0] });
        const n = Math.max(1, Math.round(long / 0.2));
        for (let i = 0; i < n; i++) {
          const u = -long / 2 + ((i + 0.5) * long) / n;
          panel.push({ geometry: chamfered(0.09, 0.32, 0.05), at: [x + u * Math.cos(ry), 0.3, z - u * Math.sin(ry)], rotation: [0, ry, 0] });
        }
      }
      cluster(f, rails, W.blue, 'paint');
      cluster(f, panel, W.blueDark, 'paint');
      cluster(f, [-0.55, 0, 0.55].map((x): Piece => ({ geometry: kit.prism([[0, 0], [0, -0.34], [0.1, -0.34], [out - 0.04, -0.1], [out - 0.04, 0]], 0.1, 0.015, -0.05), at: [x, -0.02, 0], rotation: [0, -Math.PI / 2, 0] })), W.timberDark, 'wood');
      // Two slim posts up to the eaves.
      for (const s of [-1, 1]) box(f, s * (inner / 2 + 0.17), 0.62, out - 0.05, 0.09, 1.22, 0.09, W.blue, 'paint', { bevel: 0.015 });
    }
    // The room's other sides: low blue balustrades.
    for (const [x, z, ry, long] of [[tx + tw - 0.12, tz, Math.PI / 2, 2 * td - 0.68], [tx - tw + 0.12, tz, Math.PI / 2, 2 * td - 0.68]] as const) {
      const f = face(g, x, y0 + 0.1, z, ry);
      cluster(f, [{ geometry: chamfered(long, 0.08, 0.1), at: [0, 0.42, 0] }, ...Array.from({ length: 4 }, (_, i): Piece => ({ geometry: chamfered(0.09, 0.4, 0.06), at: [((i + 0.5) / 4 - 0.5) * long, 0.2, 0] }))], W.blue, 'paint');
    }
    // The room's back wall, warm in the evening.
    { const f = face(g, tx, y0 + 0.12, tz - td + 0.16, 0); box(f, 0, 0.5, 0, inner, 1.0, 0.1, W.adobe[2], 'paint', { bevel: 0.02 }); trapFrame(f, 0, 0.2, 0.05, 0.42, 0.52, 0.08, 0.08, W.stoneLight, 'stone'); pane(f, 0, 0.2, 0.075, 0.42, 0.52, { window: 'villa', windowLit: true }); }
    const ridge = hipRoof(g, tx, y1 + 0.2, tz + 0.06, 2 * tw, 2 * td + 0.12, 0.3, 0.72);
    // On the ridge, where highland houses set a pair of clay bulls for luck: a pair of clay cuys.
    const pair: T.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const at = new T.Matrix4().makeRotationY(s * 0.35).setPosition(tx + s * 0.13, ridge + 0.13, tz + 0.06);
      for (const [r, p] of [[[0.075, 0.08, 0.12], [0, 0, 0]], [[0.06, 0.06, 0.07], [0, 0.04, 0.12]], [[0.026, 0.03, 0.02], [0.045, 0.09, 0.1]], [[0.026, 0.03, 0.02], [-0.045, 0.09, 0.1]]] as [number[], number[]][])
        pair.push(new T.SphereGeometry(1, 10, 7).scale(r[0], r[1], r[2]).translate(p[0], p[1], p[2]).applyMatrix4(at));
    }
    parts.solid(g, mergeGeometries(pair)!, W.clayDark, 'paint', 0, 0, 0);

    // South front: the door on the walk, a window either side.
    const S = face(g, 0, 0, hd - 0.04, 0);
    doorOn(S, 0.42, 0.66, 1.22);
    box(S, 0.42, 0.045, 0.3, 1.3, 0.09, 0.42, W.stoneLight, 'stone').userData.band = true;
    windowOn(S, -1.12, 0.82, 0.52, 0.74);
    windowOn(S, 1.5, 0.82, 0.44, 0.7, false);
    // The plaza's side: a veranda under a slope of clay tiles on timber posts with stone feet; a door and two windows behind it.
    const E = face(g, hw - 0.04, 0, 0, Math.PI / 2),
      vd = 0.74,
      vw = H.d - 0.24;
    windowOn(E, -0.98, 0.8, 0.46, 0.7, false);
    windowOn(E, 0.98, 0.8, 0.46, 0.7, false);
    doorOn(E, 0, 0.6, 1.14);
    {
      const drop = 0.34,
        a = Math.atan2(drop, vd + 0.12);
      const roof = box(E, 0, 1.92 - drop / 2, (vd + 0.12) / 2, vw + 0.24, 0.1, Math.hypot(vd + 0.12, drop) + 0.04, W.clay, 'pantile', { rx: a, bevel: 0.025 });
      Object.assign(roof.userData, { roof: true, eaveY: 1.62 });
      cluster(E, [rod([-vw / 2 - 0.12, 1.96, 0.04], [vw / 2 + 0.12, 1.96, 0.04], 0.055)], W.clayDark, 'paint', { shadow: false });
      box(E, 0, 1.5, vd - 0.06, vw + 0.1, 0.13, 0.13, W.timber, 'wood').userData.band = true;
      for (let i = 0; i < 4; i++) {
        const x = (i / 3 - 0.5) * (vw - 0.16);
        box(E, x, 0.09, vd - 0.06, 0.2, 0.2, 0.2, W.stoneLight, 'stone');
        box(E, x, 0.8, vd - 0.06, 0.12, 1.3, 0.12, W.timber, 'wood', { bevel: 0.02 });
        box(E, x, 1.4, vd - 0.06, 0.34, 0.09, 0.12, W.timberDark, 'wood', { bevel: 0.02 });
      }
      // A bench against the wall.
      box(E, 0.98, 0.4, 0.24, 0.86, 0.08, 0.3, W.timber, 'wood');
      for (const s of [-1, 1]) box(E, 0.98 + s * 0.32, 0.19, 0.24, 0.1, 0.36, 0.24, W.timberDark, 'wood');
    }
    // West side: one window; north: the outside stair to the terrace.
    const We = face(g, -hw + 0.04, 0, 0, -Math.PI / 2);
    windowOn(We, 0.55, 0.82, 0.46, 0.7);
    windowOn(We, -0.75, 0.82, 0.46, 0.7, false);
    const N = face(g, 0, 0, -hd + 0.04, Math.PI),
      steps = 9,
      run = 2.5;
    for (let i = 0; i < steps; i++) {
      const top = ((i + 1) / steps) * (floor + 0.04);
      box(N, -1.55 + (i + 0.5) * (run / steps), top / 2, 0.36, run / steps + 0.01, top, 0.6, i % 2 ? W.stoneLight : W.stone[1], 'stone', { bevel: 0.03 });
    }
    windowOn(N, 1.55, 0.82, 0.44, 0.66, false);
    // The terrace's room: a woven shade on four slim posts, a bench, two pots of agave.
    const ax = 0.98,
      az = -0.42,
      aw = 1.5,
      ad = 1.2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, ax + (sx * aw) / 2, floor + 0.5 + (sz < 0 ? 0.06 : 0), az + (sz * ad) / 2, 0.08, 1.0 + (sz < 0 ? 0.12 : 0), 0.08, W.timber, 'wood', { bevel: 0.015 });
    const bands = [W.crimson, W.cream, W.mustard, W.cream, W.teal, W.cream, W.crimson],
      bw = (aw + 0.16) / bands.length;
    bands.forEach((c, i) => {
      const m = box(g, ax - (aw + 0.16) / 2 + (i + 0.5) * bw, floor + 1.05, az, bw, 0.07, ad + 0.2, c, 'fabric', { rx: 0.1, bevel: 0.01 });
      m.userData.band = true;
    });
    box(g, ax, floor + 0.27, az - 0.3, 0.95, 0.08, 0.32, W.timber, 'wood');
    for (const s of [-1, 1]) box(g, ax + s * 0.36, floor + 0.13, az - 0.3, 0.1, 0.24, 0.26, W.timberDark, 'wood');
    for (const [x, z] of [[hw - 0.45, hd - 0.46], [-0.02, hd - 0.46]]) cylinder(g, x, floor + 0.16, z, 0.17, 0.12, 0.28, W.clay, 'paint', 14);
    g.userData.terrace = floor;
  }
  return { buildCuyHouse };
}
/** The terrace's pots (the island's frame), where the planting sets two agaves. */
export const TERRACE_POTS = [[C.HOUSE.w / 2 - 0.45, C.HOUSE.d / 2 - 0.46], [-0.02, C.HOUSE.d / 2 - 0.46]].map(([x, z]) => ({ x: C.HOUSE.x + x, z: C.HOUSE.z + z, y: C.low(C.HOUSE.x + 1.6, C.HOUSE.z + 1.4) + 0.02 + 2.12 + 0.28 }));
