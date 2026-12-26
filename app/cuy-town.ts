import * as T from 'three';
import { hash, palette, type Steps, type TownContext } from './town-shared';
import { CUY_LOOK, groundAt } from './cuy-land';
import { CUY_WALLS, lantern, pane, ZOO_LANTERNS } from './cuy-house';
import { Stock, block, cloth, frame, frustum, loaf, plate, ridge, shade, slope, thatch, tiles, tone, trapezoid, turned, under, underside, type P2, type Pen, type RGB, type Straw, type V3 } from './cuy-mason';
import * as C from './cuy-plan';

/*
 * The cuys' town: nine houses on two streets, their backs to the terrace walls and their fronts to the
 * plaza, a square with a fountain and a stall of greens and potatoes, a ramp and three kitchen beds. A
 * cuy is 0.25 high and 0.5 long; the houses are 0.95 at most to the top of anything on them. Their eaves
 * are high and short, so that from the town's camera (42 degrees up) every front shows its door and its
 * window.
 * What stands this low takes no contact shade from batch() (a building's, 0.7 tall): each wall is
 * painted its own, dark at its foot and under its eaves.
 */
const W = CUY_WALLS;
const { PI, atan2, cos, hypot } = Math;
const STRAW: Straw = { root: tone(W.strawRoot), body: tone(W.straw), lit: tone(W.strawLit), tip: tone(W.strawTip) };

/** The small houses' measures: their stone foot's top, the eaves of one storey and of two, how far the roof comes out over the street and over the back, the gables' overhang. */
const CUY_TOWN = { foot: 0.07, eaves: 0.5, tall: 0.61, front: 0.05, back: 0.09, verge: 0.07, door: [0.26, 0.32] as P2, top: 0.95 };
/** The houses with a clay jar by the door: never where the file's camera, or a Rotate stop, would see it stand on the head or the back of a cuy that stays before it (check-herd). The last house's did. */
const JARS = [0, 2, 3, 5];
/** The small potatoes heaped in the stall's basket, in Peru's own colours: each one's place over the basket's foot, how it is turned and tipped, its size and its skin. */
const POTATOES: readonly [V3, number, number, number, string][] = [
  [[-0.034, 0.063, 0.024], 0.7, 0.1, 1.1, '#87494a'],
  [[0.036, 0.062, 0.018], -0.5, -0.1, 1.08, '#6c4f58'],
  [[-0.002, 0.066, -0.038], 1.5, 0.06, 1.1, '#c79c5c'],
  [[-0.012, 0.108, 0.002], 1.15, 0.14, 1, '#c79c5c'],
  [[0.03, 0.103, -0.012], -0.2, -0.2, 0.9, '#87494a'],
];

export function createCuyTown(ctx: TownContext) {
  const { material } = ctx,
    M = CUY_TOWN;

  /** Four walls about the frame's upright from y0 to y1, softened at their front corners, shaded at their foot and under their eaves; the back one, close against a terrace, is plain. */
  function walls(p: Pen, w: number, d: number, y0: number, y1: number, c: RGB) {
    const r = 0.035,
      [a, b] = [w / 2, d / 2],
      ring: [number, number, number, number][] = [[-a, -b, -1, 0], [-a, b - r, -1, 0], [-a + r, b, 0, 1], [a - r, b, 0, 1], [a, b - r, 1, 0], [a, -b, 1, 0]],
      rows: P2[] = [[y0, 0.76], [y0 + 0.1, 0.98], [y1 - 0.11, 1.02], [y1, 0.74]];
    p.face([[a, y0, -b], [-a, y0, -b], [-a, y1, -b], [a, y1, -b]], [0, 0, -1], shade(c, 0.76));
    ring.slice(1).forEach(([x1, z1, mx, mz], i) => {
      const [x, z, nx, nz] = ring[i];
      for (let k = 0; k < 3; k++) {
        const [[v0, k0], [v1, k1]] = [rows[k], rows[k + 1]];
        p.face([[x, v0, z], [x1, v0, z1], [x1, v1, z1], [x, v1, z]], [[nx, 0, nz], [mx, 0, mz], [mx, 0, mz], [nx, 0, nz]], [shade(c, k0), shade(c, k0), shade(c, k1), shade(c, k1)]);
      }
    });
  }
  const still = (line: P2[]) => line.map(([x, y], i): P2 => [x, i < 2 ? 0 : y]);
  /** A way in: a pale stone frame, narrower at the head, the dark of the house, and half a door in its colour standing open. */
  function way(f: Pen, x: number, y: number, w: number, h: number, joinery: RGB, open: number) {
    const p = f.at(x, y, 0);
    frame(p, still(trapezoid(w, h, 0.055)), still(trapezoid(w, h)), 0, 0.05, tone(W.stoneLight), { open: true, bevel: 0.014 });
    p.face(still(trapezoid(w, h)).map(([a, b]): V3 => [a, b, 0.004]), [0, 0, 1], [tone('#6d4e39'), tone('#6d4e39'), tone('#4a3427'), tone('#4a3427')]);
    if (open) block(p.at(open * (w / 2 + 0.005), 0, 0.045, open * -0.5), open > 0 ? 0 : -0.13, open > 0 ? 0.13 : 0, 0.005, h * 0.93, -0.03, 0.03, joinery, { bevel: 0.012, hide: 'd' });
  }
  /** A window in a painted frame, a bar across it, a box of flowers under it (`flowers`, their colour; `box`, where the box ends either side of the window's middle). */
  function light(g: T.Object3D, f: Pen, x: number, y: number, w: number, h: number, joinery: RGB, o: { flowers?: RGB; box?: P2; seed?: number; group?: string } = {}) {
    const p = f.at(x, y, 0),
      hole = trapezoid(w, h, 0, 0.04);
    frame(p, trapezoid(w, h, 0.04, 0.04), hole, 0, 0.045, joinery, { bevel: 0.012 });
    pane(g, material, p, hole, 0.012, { group: o.group });
    block(p, -0.015, 0.015, 0, h, 0.01, 0.035, joinery, { bevel: 0, hide: 'udb' });
    if (!o.flowers) return;
    const [a, b] = o.box ?? [-w / 2 - 0.06, w / 2 + 0.06];
    block(p, a, b, -0.115, -0.056, 0, 0.1, tone(W.timberDark), { bevel: 0, hide: 'bdu' });
    // A low bank of leaves with the flowers in it, lumpy, spilling a little over the box's front.
    cloth(p, 7, 2, (u, v) => [a - 0.004 + (b - a + 0.008) * u, -0.05 + 0.055 * Math.sin(PI * (0.12 + 0.76 * v)) * (0.8 + 0.5 * hash(Math.round(u * 7) * 3.1 + (o.seed ?? 0))) - 0.03 * (1 - v), 0.116 - 0.112 * v], (u, v) => (hash(Math.round(u * 7) * 5.3 + Math.round(v * 2) * 9.1 + (o.seed ?? 0)) < 0.5 ? o.flowers! : tone(W.leaf, 1.05 - 0.25 * v)));
  }
  /** Two slopes of clay tiles or of thatch over a house w by d, its walls' top at `y`, rising `rise` to a ridge along x. */
  function roofOver(p: Pen, straw: Pen, w: number, d: number, y: number, rise: number, kind: 'tile' | 'thatch', gable: RGB, seed: number) {
    const long = w + 2 * M.verge,
      pitch = atan2(rise, d / 2),
      up = (over: number) => hypot(d / 2 + over, (d / 2 + over) * Math.tan(pitch));
    for (const s of [-1, 1]) p.face([[(s * w) / 2, y, -d / 2], [(s * w) / 2, y, d / 2], [(s * w) / 2, y + rise, 0]], [s, 0, 0], [shade(gable, 0.86), shade(gable, 0.86), shade(gable, 0.7)]);
    for (const [ry, over] of [[0, M.front], [PI, M.back]] as const) {
      const e = d / 2 + over,
        low = y - over * Math.tan(pitch),
        q = p.at(0, 0, 0, ry),
        board = tone(W.timberDark, 0.92);
      // The boards' edges: along the eaves and up the gables.
      const edge = (x: number, n: V3) => q.face([[x, low - 0.035, e], [x, y + rise - 0.035, 0], [x, y + rise + 0.02, 0], [x, low + 0.02, e]], n, board);
      edge(-long / 2 + 0.012, [-1, 0, 0]);
      edge(long / 2 - 0.012, [1, 0, 0]);
      q.face([[-long / 2 + 0.012, low - 0.035, e], [long / 2 - 0.012, low - 0.035, e], [long / 2 - 0.012, low + 0.02, e], [-long / 2 + 0.012, low + 0.02, e]], [0, 0, 1], board);
      if (kind === 'tile') tiles(slope(q, low + 0.015, e + 0.01, pitch), { w0: long, len: up(over), pitch: 0.152, rows: ry ? 2 : 3, rise: 0.042, step: 0.02, clay: W.clay, seed: seed + ry, ends: !ry });
    }
    // One lid under it all, from eaves to eaves.
    const [ef, eb] = [d / 2 + M.front + 0.014, -d / 2 - M.back - 0.014],
      eaveAt = (over: number) => y - over * Math.tan(pitch) + 0.03;
    under(p, [[-long / 2, eaveAt(M.front), ef], [long / 2, eaveAt(M.front), ef], [long / 2, eaveAt(M.back), eb], [-long / 2, eaveAt(M.back), eb]], tone(W.timberDark, 0.55));
    if (kind === 'tile') ridge(p, [-long / 2 - 0.015, y + rise + 0.045, 0], [long / 2 + 0.015, y + rise + 0.045, 0], 0.042, 5, W.clayDark, seed, { sides: 3, caps: true });
    else thatch(straw.at(0, y + rise, 0), { w: long - 0.03, pitch, front: up(M.front), back: up(M.back), rows: 2, strands: 16, thick: 0.075, ties: 2, seed, straw: STRAW, cord: tone('#7d6338') });
  }
  /** One house of the town's (cuy-plan's TOWN.houses). */
  function house(g: T.Object3D, stone: Pen, straw: Pen, s: C.CuyHouse, i: number) {
    const [x, z] = C.polar(s.phi, s.r),
      at = [x, groundAt(x, z), z, C.inward(s.phi)] as const,
      p = stone.at(...at),
      t = straw.at(...at),
      { w, d } = s,
      tall = s.kind === 'tall',
      eaves = tall ? M.tall : M.eaves,
      adobe = tone(W.adobe[s.tone]),
      joinery = tone([W.blue, W.teal, W.crimson][s.door]),
      f = p.at(0, 0, d / 2),
      side = i % 2 ? -1 : 1,
      flowers = tone([W.crimson, W.mustard, '#c98a86'][i % 3]),
      // The box under the window ends where the open door's leaf comes round to.
      leaf = 0.435 * w - 0.264,
      box: P2 = side > 0 ? [-0.155, leaf] : [-leaf, 0.155];
    frustum(p, -0.07, w + 0.1, d + 0.1, M.foot, w + 0.07, d + 0.07, tone(W.stone[i % 3]), { top: true, foot: 0.8 });
    walls(p, w, d, M.foot, eaves, adobe);
    way(f, side * w * 0.2, M.foot, ...M.door, joinery, -side);
    light(g, f, -side * w * 0.235, 0.215, 0.19, tall ? 0.13 : 0.17, joinery, { flowers, box, seed: i });
    if (tall) {
      // The upper storey: a timber balcony on two brackets, its rail in the house's colour, a way onto it and a window.
      const y = 0.385,
        half = w / 2 - 0.05;
      block(f, -half, half, y - 0.05, y, 0, 0.16, tone(W.timber), { bevel: 0.012, hide: 'b' });
      for (const q of [-1, 1]) block(f, q * (half - 0.06) - 0.025, q * (half - 0.06) + 0.025, y - 0.1, y - 0.05, 0, 0.1, tone(W.timberDark), { bevel: 0, hide: 'bu' });
      block(f, -half, half, y + 0.075, y + 0.14, 0.095, 0.16, joinery, { bevel: 0.014, hide: 'd' });
      for (let k = 0; k < 5; k++) block(f, ((k / 4) * 2 - 1) * (half - 0.036) - 0.035, ((k / 4) * 2 - 1) * (half - 0.036) + 0.035, y, y + 0.08, 0.1, 0.155, shade(joinery, k % 4 ? 0.9 : 1.02), { bevel: 0, hide: 'udb' });
      light(g, f, side * w * 0.2, y + 0.015, 0.15, 0.17, joinery);
      light(g, f, -side * w * 0.235, y + 0.03, 0.15, 0.14, joinery);
    }
    const rise = tall ? 0.18 : 0.215 + 0.015 * (i % 3);
    roofOver(p, t, w, d, eaves, rise, s.roof, adobe, 50 + i * 7);
    if (JARS.includes(i)) turned(f.at(side * (w * 0.2 + 0.24), M.foot - 0.06, 0.085), [[0.03, 0], [0.058, 0.05], [0.05, 0.1], [0.028, 0.125], [0.038, 0.145, true], [0, 0.13]], 6, tone(i % 2 ? W.clayDark : W.clay, 0.95));
  }
  /**
   * The cuys' town hall, on the axis over their square: an arcade of three arches, a blue balcony along
   * the first floor, a white front that climbs in steps (as the zoo's gate does) to a little clock, as
   * Liu's Gate's own Town Hall has. Civic: no bell and no cross.
   */
  function townHall(g: T.Object3D, stone: Pen, s: C.CuyHouse) {
    const [x, z] = C.polar(s.phi, s.r),
      p = stone.at(x, groundAt(x, z), z, C.inward(s.phi)),
      [w, d] = [0.98, 0.68],
      eaves = 0.5,
      white = tone(W.adobe[3]),
      blue = tone(W.blue),
      front = d / 2;
    frustum(p, -0.07, w + 0.1, d + 0.12, M.foot - 0.02, w + 0.07, d + 0.09, tone(W.stone[1]), { top: true, foot: 0.8 });
    walls(p.at(0, 0, -0.05), w - 0.02, d - 0.1, 0.05, eaves, white);
    // The front: arches from the ground, steps up to the clock.
    const f = p.at(0, 0.05, front - 0.1),
      right: P2[] = [[0.49, 0], [0.49, 0.47], [0.35, 0.47], [0.35, 0.56], [0.22, 0.56], [0.22, 0.64], [0.125, 0.64], [0.125, 0.81]],
      arch = (cx: number): P2[] => [[cx - 0.105, 0], ...[4, 3, 2, 1, 0].map((k): P2 => [cx + 0.105 * cos((k / 4) * PI), 0.155 + 0.095 * Math.sin((k / 4) * PI)]), [cx + 0.105, 0]],
      // Anticlockwise: along the foot (in and out of the arches), up the right side and down the left.
      line: P2[] = [[-0.49, 0], ...[-0.3, 0, 0.3].flatMap(arch), ...right, ...right.slice(1).reverse().map(([a, b]): P2 => [-a, b])];
    plate(f, line, 0, 0.11, white, { bevel: 0.014, open: [0, 7, 14, 21] });
    // The arcade's depth: its floor in shade, the wall behind it, a door in the middle one and two lit windows.
    f.face([[-0.47, 0, -0.005], [0.47, 0, -0.005], [0.47, 0.27, -0.005], [-0.47, 0.27, -0.005]], [0, 0, 1], [shade(white, 0.62), shade(white, 0.62), shade(white, 0.42), shade(white, 0.42)]);
    f.face(trapezoid(0.13, 0.2, 0, 0.02).map(([a, b]): V3 => [a, b, 0.004]), [0, 0, 1], tone(W.blueDark));
    for (const q of [-0.3, 0.3]) pane(g, material, f.at(q, 0.075, 0), trapezoid(0.11, 0.115, 0, 0.02), 0.006, { group: 'cuy-hall-arcade' });
    // The balcony, three glazed doors on it.
    const y = 0.31;
    for (const q of [-0.3, 0, 0.3]) light(g, f.at(0, 0, 0.11), q, y + 0.012, 0.12, 0.115, blue);
    block(f, -0.46, 0.46, y - 0.05, y, 0.1, 0.205, tone(W.timber), { bevel: 0.012, hide: 'b' });
    block(f, -0.46, 0.46, y + 0.058, y + 0.115, 0.145, 0.205, blue, { bevel: 0.014, hide: 'd' });
    for (let k = 0; k < 7; k++) block(f, ((k / 6) * 2 - 1) * 0.424 - 0.034, ((k / 6) * 2 - 1) * 0.424 + 0.034, y, y + 0.062, 0.15, 0.2, tone(W.blue, k % 3 ? 0.9 : 1.02), { bevel: 0, hide: 'udb' });
    // Pale copes on the steps, and the clock's own little roof of clay.
    for (const q of [-1, 1]) for (const [a, b, h] of [[0.35, 0.505, 0.47], [0.22, 0.36, 0.56], [0.125, 0.232, 0.64]]) block(f, q > 0 ? a : -b, q > 0 ? b : -a, h, h + 0.03, -0.012, 0.125, tone(W.stoneLight, 1.12), { bevel: 0.01, hide: 'd' });
    // (Its eaves flush with the front: from the town's camera they would hide the dial.)
    const top = f.at(0, 0.81, 0.02);
    frustum(top, -0.012, 0.31, 0.2, 0.012, 0.31, 0.2, tone(W.clayDark));
    frustum(top, 0.012, 0.31, 0.2, 0.09, 0.1, 0.02, tone(W.clay), { top: true, foot: 1.03 });
    for (const q of [-1, 1]) f.face([[q * 0.125, 0.64, 0], [q * 0.125, 0.81, 0], [q * 0.125, 0.81, -0.02], [q * 0.125, 0.64, -0.02]], [q, 0, 0], white);
    f.face([[-0.125, 0.5, -0.001], [0.125, 0.5, -0.001], [0.125, 0.81, -0.001], [-0.125, 0.81, -0.001]], [0, 0, -1], shade(white, 0.9));
    {
      const c = f.at(0, 0.708, 0.11),
        dial = Array.from({ length: 12 }, (_, k): P2 => [0.062 * cos((k / 6) * PI), 0.062 * Math.sin((k / 6) * PI)]);
      turned(c.at(0, 0, 0, 0, PI / 2), [[0.079, 0], [0.079, 0.012], [0.062, 0.018], [0.062, 0.006]], 12, tone(W.stoneLight));
      // (Lit all night as a lantern is; the town's own 'dial' is its Town Hall's four faces and no other.)
      const face = pane(g, material, c, dial, 0.01, { role: ZOO_LANTERNS, colour: '#f3ead6' });
      face.userData.flatGlass = true;
      const ink = tone(W.charcoal);
      block(c, -0.008, 0.008, -0.008, 0.045, 0.01, 0.014, ink, { bevel: 0, hide: 'bdu' });
      block(c.at(0, 0, 0, 0, 0, -2.0), -0.009, 0.009, -0.008, 0.033, 0.01, 0.014, ink, { bevel: 0, hide: 'bdu' });
    }
    // Its roof behind them, along the street as its neighbours' are.
    roofOver(p.at(0, 0, -0.05), p, w - 0.02, d - 0.1, eaves, 0.19, 'tile', white, 90);
  }
  /** The square's round fountain: a stone basin, a stem and a bowl. */
  function fountain(p: Pen) {
    const pale = tone(W.stoneLight),
      water = tone(palette.poolEdge);
    turned(p, [[0.285, -0.05], [0.268, 0.135, true], [0.2, 0.135, true], [0.195, 0.07]], 20, [tone(W.stone[0], 0.75), tone(W.stone[1]), pale, tone(W.stone[0], 0.7)]);
    turned(p, [[0.2, 0.098], [0, 0.104]], 20, water);
    turned(p, [[0.07, 0.09], [0.036, 0.18], [0.115, 0.235], [0.12, 0.262, true], [0.09, 0.262]], 8, pale);
    turned(p, [[0.1, 0.254], [0.045, 0.264], [0.034, 0.3], [0, 0.322]], 8, [water, water, shade(water, 1.1), shade(water, 1.15)]);
  }
  /** The ramp from the square to the upper street: earth between two stone cheeks, with cleats, a small lantern on a post at each cheek's foot. */
  function ramp(g: T.Object3D, p: Pen, timber: Pen, w: number, rise: number, run: number) {
    const k = atan2(rise, run),
      earth = tone(CUY_LOOK.earth);
    p.face([[-w / 2, 0, run], [w / 2, 0, run], [w / 2, rise, 0], [-w / 2, rise, 0]], [0, cos(k), Math.sin(k)], [shade(earth, 0.94), shade(earth, 0.94), earth, earth]);
    p.face([[-w / 2, rise, 0], [w / 2, rise, 0], [w / 2, rise, -0.14], [-w / 2, rise, -0.14]], [0, 1, 0], earth);
    // (A cheek's outline lies in the ramp's own run: x down it, y up.)
    for (const x of [-w / 2, w / 2 + 0.09]) plate(p.at(x, 0, 0, -PI / 2), [[-0.14, -0.08], [run + 0.05, -0.08], [run + 0.05, 0.08], [0, rise + 0.075], [-0.14, rise + 0.075]], 0, 0.09, tone(W.stone[1]), { bevel: 0.018, back: true, open: [0] });
    for (const q of [-1, 1]) {
      const n = p.at(q * (w / 2 + 0.045), 0, run);
      block(n, -0.062, 0.062, -0.08, 0.15, -0.062, 0.062, tone(W.stoneLight), { bevel: 0.018, hide: 'ud' });
      lantern(g, material, n.at(0, 0.15, 0), 0.62);
    }
    for (const u of [0.16, 0.33, 0.5, 0.67]) block(timber.grain(0, u * 9).at(0, rise * (1 - u / run) - 0.006, u, 0, k), -w / 2 + 0.01, w / 2 - 0.01, 0, 0.03, -0.035, 0.035, tone(W.timberDark), { bevel: 0.01, hide: 'dlr' });
  }
  /** A narrow kitchen bed of quinoa, `long` along the frame's x behind a low stone edge: a bank of broad leaves and the tall ripening plumes over it. */
  function bed(p: Pen, plume: string, seed: number) {
    const h = (n: number) => hash(seed * 13.1 + n * 3.9),
      [long, n] = [0.9, 6];
    frustum(p, -0.2, long + 0.1, 0.32, 0.05, long + 0.07, 0.29, tone(W.stone[seed % 3]), { foot: 0.7 });
    frustum(p, 0.05, long + 0.07, 0.29, 0.056, long, 0.22, tone(W.stoneLight));
    p.face([[-long / 2, 0.05, 0.11], [long / 2, 0.05, 0.11], [long / 2, 0.05, -0.11], [-long / 2, 0.05, -0.11]], [0, 1, 0], tone('#7a5a3c'));
    // The leaves: a bank with a broken edge, light and deep by turns.
    cloth(p, 11, 3, (u, v) => {
      const [i, j] = [Math.round(u * 11), Math.round(v * 3)],
        edge = j === 0 || j === 3;
      return [(u - 0.5) * (long - 0.02) + 0.02 * (h(i * 5 + j) - 0.5), 0.045 + (edge ? 0.012 : 0.062 + 0.035 * h(i * 3 + j * 17)), (0.5 - v) * (edge ? 0.2 + 0.09 * h(i * 7 + j) : 0.2)];
    }, (u, v) => tone(W.leaf, 0.68 + 0.5 * h(Math.round(u * 11) * 11 + Math.round(v * 3) * 29)));
    // Each head a full plume, broadest below its middle, and a slighter one leaning out of its foot.
    for (let i = 0; i < n; i++) {
      const c = tone(plume, 0.9 + 0.2 * h(i + 60)),
        k = 0.85 + 0.35 * h(i + 70),
        q = p.at(((i + 0.5) / n - 0.5) * (long - 0.08) + 0.03 * (h(i + 80) - 0.5), 0.08, (i % 2 ? 0.035 : -0.035) + 0.02 * (h(i + 90) - 0.5), h(i) * 6, 0.14 * (h(i + 20) - 0.5));
      turned(q, [[0.014, 0], [0.04, 0.075 * k], [0.03, 0.145 * k], [0, 0.205 * k]], 5, [shade(c, 0.6), shade(c, 0.92), shade(c, 1.1), shade(c, 1.22)]);
      turned(q.at(0.014 * Math.sin(i), 0, 0, i * 2.4 + 0.5, 0.52), [[0.01, 0], [0.027, 0.055 * k], [0, 0.14 * k]], 4, [shade(c, 0.6), c, shade(c, 1.18)]);
    }
  }
  /** A stall against the terrace wall: a striped cloth on four posts over the back of a table, two baskets on its front, greens in the one and a heap of potatoes in the other. */
  function stall(p: Pen) {
    const timber = tone(W.timber),
      [w, z0, z1] = [0.5, -0.15, 0.05];
    for (const sx of [-1, 1]) for (const z of [z0 + 0.02, z1 - 0.01]) block(p, (sx * w) / 2 - 0.034, (sx * w) / 2 + 0.034, -0.05, z > 0 ? 0.33 : 0.36, z - 0.034, z + 0.034, timber, { bevel: z > 0 ? 0.01 : 0, hide: 'ud' });
    block(p, -w / 2 - 0.03, w / 2 + 0.03, 0.085, 0.135, -0.1, 0.19, timber, { bevel: 0.014, hide: 'd' });
    for (const s of [-1, 1]) block(p, s * 0.2 - 0.034, s * 0.2 + 0.034, -0.05, 0.09, 0.11, 0.17, tone(W.timberDark), { bevel: 0, hide: 'udb' });
    const bands = [W.crimson, W.cream, W.teal, W.cream, W.crimson],
      bw = (w + 0.1) / bands.length;
    bands.forEach((hex, i) => {
      const x0 = -(w + 0.1) / 2 + i * bw;
      cloth(p, 1, 3, (u, v) => [x0 + u * bw, 0.345 + 0.065 * v - 0.022 * Math.sin(PI * v), z1 + 0.03 + (z0 - z1 - 0.06) * v], (_u, v) => tone(hex, 0.94 + 0.1 * v));
      p.face([[x0, 0.3, z1 + 0.035], [x0 + bw, 0.3, z1 + 0.035], [x0 + bw, 0.345, z1 + 0.03], [x0, 0.345, z1 + 0.03]], [0, 0.2, 1], tone(hex, 0.88));
    });
    under(p, [[-(w + 0.1) / 2, 0.31, z1 + 0.03], [(w + 0.1) / 2, 0.31, z1 + 0.03], [(w + 0.1) / 2, 0.38, z0 - 0.03], [-(w + 0.1) / 2, 0.38, z0 - 0.03]], tone(W.cream, 0.6));
    underside(p, -w / 2 - 0.03, w / 2 + 0.03, 0.085, -0.1, 0.19, tone(W.timberDark, 0.6));
    const [greens, heap] = [-0.12, 0.12].map((x) => p.at(x, 0.135, 0.07));
    for (const b of [greens, heap]) turned(b, [[0.06, 0], [0.088, 0.055], [0.07, 0.055]], 7, tone(W.straw, 0.8));
    cloth(greens, 4, 4, (u, v) => [(u - 0.5) * 0.15, 0.045 + 0.06 * Math.sin(PI * u) * Math.sin(PI * v) * (0.75 + 0.5 * hash(Math.round(u * 4) * 3 + Math.round(v * 4) * 7 - 0.12)), (0.5 - v) * 0.15], (u, v) => tone(W.leaf, 0.82 + 0.34 * hash(Math.round(u * 4) * 5 + Math.round(v * 4) * 3 - 0.12)));
    turned(heap, [[0.07, 0.055], [0, 0.03]], 7, tone(W.strawRoot, 0.7));
    for (const [[x, y, z], turn, tip, k, hex] of POTATOES)
      loaf(heap.at(x, y, z, turn, tip), 6, ([[-0.044, 0, 0, 0], [-0.029, 0.026, 0.023, 0.002], [0.007, 0.032, 0.028, 0.003], [0.034, 0.02, 0.018, -0.001], [0.043, 0, 0, -0.003]] as const).map(([d, w, h, up]) => [d * k, w * k, h * k, up * k] as const), (_i, up) => tone(hex, 0.86 + 0.2 * up));
  }

  /** The whole town into g: its masonry one mesh, its straw and boards one of timber's grain. */
  function* cuyTownSteps(g: T.Object3D): Steps {
    const stone = new Stock('paint'),
      straw = new Stock('wood'),
      p = stone.pen(),
      t = straw.pen();
    for (const [i, h] of C.TOWN.houses.entries()) {
      if (h.kind === 'bell') townHall(g, p, h);
      else house(g, p, t, h, i);
      yield;
    }
    const on = (pen: Pen, phi: number, r: number, turn = 0, y = 0) => {
      const [x, z] = C.polar(phi, r);
      return pen.at(x, groundAt(x, z) + y, z, C.inward(phi) + turn);
    };
    fountain(on(p, C.TOWN.square.phi - 0.03, 5.72, 0, 0.02));
    {
      const S = C.SIERRA,
        { phi, w, run } = C.TOWN.ramp,
        [x, z] = C.polar(phi, S.r1),
        at = [x, S.lower, z, C.inward(phi)] as const;
      ramp(g, p.at(...at), t.at(...at), w, S.upper - S.lower + C.FLOOR.ramp, run);
    }
    stall(on(p, 0.03, 6.02));
    yield;
    for (const [phi, r, c, k] of [[-0.36, 6.62, W.crimson, 1], [-0.345, 6.98, W.mustard, 2], [-0.335, 7.34, '#9aa862', 3]] as const) {
      // Level beds on a falling ground: each stands on its highest end.
      const ends = [-0.45, 0, 0.45].map((q) => groundAt(...C.polar(phi + q / r, r)));
      bed(on(p, phi, r, 0, Math.max(...ends) - groundAt(...C.polar(phi, r))), c, k);
    }
    yield;
    for (const m of [stone.mesh(material, 'cuy-town', { own: true }), straw.mesh(material, 'cuy-town-straw')]) if (m) g.add(m);
  }
  return { cuyTownSteps };
}
