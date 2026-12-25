import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, palette, type TownContext } from './town-shared';
import type { SurfaceKind } from './city-materials';
import type { Kit, Piece } from './town-kit';
import { groundAt, type CuyLand } from './cuy-land';
import { createCuyParts, CUY_WALLS, TERRACE_POTS } from './cuy-house';
import { createCuyAnimals } from './cuy-animals';
import { matiasStill } from './cuy-figure-look';
import { plantAll } from './cuy-plants';
import { between, merged, painted, tube, type V3 } from './cuy-shapes';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';

const W = CUY_WALLS;
const { PI, cos, sin, hypot, atan2 } = Math;

/** The zoo on its island: the arrival, the bridges, the cuys' town, the aviary, the planting, the animals and the keeper. */
export function createCuyZoo(ctx: TownContext, kit: Kit, land: CuyLand) {
  const { material, lamps } = ctx,
    { box, cylinder, cluster, chamfered, rod, prism } = kit,
    parts = createCuyParts(ctx, kit);
  const at = (g: T.Object3D, x: number, y: number, z: number, ry = 0) => {
    const f = new T.Group();
    f.position.set(x, y, z);
    f.rotation.y = ry;
    g.add(f);
    return f;
  };
  const mesh = (g: T.Object3D, geo: T.BufferGeometry, kind: SurfaceKind, shadow = true) => {
    const m = new T.Mesh(geo, material('#ffffff', kind));
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (!shadow) m.userData.noShadow = true;
    m.userData.band = true;
    g.add(m);
    return m;
  };

  /* ---- the arrival ---- */
  /** The gate: two battered piers of fitted stone, a double-framed trapezoid way between them, one great lintel and a stepped parapet on it. */
  function gate(g: T.Object3D) {
    const [x, z] = C.onAxis(C.ARRIVAL.gate),
      f = at(g, x, groundAt(x, z) - 0.02, z, C.AXIS),
      H = 1.86,
      rows = 5,
      tones = W.stone,
      piles: Piece[][] = tones.map(() => []);
    const inner = (y: number) => 0.78 - 0.13 * (y / H),
      outer = (y: number) => 1.52 - 0.12 * (y / H);
    for (let r = 0; r < rows; r++) {
      const y0 = (r / rows) * H,
        y1 = ((r + 1) / rows) * H,
        t = 0.74 - 0.035 * r;
      for (const s of [-1, 1]) {
        const a0 = inner(y0),
          a1 = inner(y1),
          b0 = outer(y0),
          b1 = outer(y1),
          cut = r % 2 ? 0.62 : 0.38,
          m0 = a0 + (b0 - a0) * cut,
          m1 = a1 + (b1 - a1) * cut,
          stones = r === rows - 1 ? [[a0, b0, a1, b1]] : [[a0, m0, a1, m1], [m0, b0, m1, b1]];
        stones.forEach(([p, q, u, v], k) => {
          const pts: XZ[] = s > 0 ? [[p, y0], [q, y0], [v, y1], [u, y1]] : [[-q, y0], [-p, y0], [-u, y1], [-v, y1]];
          piles[Math.floor(hash(r * 7 + k * 3 + s * 11 + 40) * tones.length)].push({ geometry: prism(pts, t, 0.035, -t / 2), at: [0, 0, 0] });
        });
      }
    }
    piles.forEach((p, k) => cluster(f, p, tones[k], 'stone'));
    // The inner frame, proud of the piers' faces: the double jamb.
    for (const s of [-1, 1]) cluster(f, [{ geometry: prism(s > 0 ? [[inner(0) - 0.12, 0], [inner(0) + 0.02, 0], [inner(H) + 0.02, H], [inner(H) - 0.12, H]] : [[-inner(0) - 0.02, 0], [-inner(0) + 0.12, 0], [-inner(H) + 0.12, H], [-inner(H) - 0.02, H]], 0.5, 0.02, -0.25), at: [0, 0, 0] }], W.stoneLight, 'stone');
    box(f, 0, H + 0.17, 0, 3.06, 0.34, 0.72, W.stoneLight, 'stone', { bevel: 0.05 });
    // A woven band's colours along the lintel: a quiet step fret in clay red on the stone.
    for (const s of [0, PI]) parts.fret(at(f, 0, H + 0.075, 0, s), 0, 0, 0.355, 25, 0.085, 0.045, W.crimson);
    [[2.2, 0.24], [1.36, 0.24], [0.56, 0.24]].forEach(([w, h], k) => box(f, 0, H + 0.34 + 0.24 * k + h / 2, 0, w, h, 0.56 - 0.04 * k, k % 2 ? W.stone[1] : W.stone[0], 'stone', { bevel: 0.045 }));
    // Two tall banners in woven bands on timber poles, a step along each band's edge.
    for (const s of [-1, 1]) {
      const p = at(f, s * 2.08, 0, 0.12);
      cylinder(p, 0, 1.45, 0, 0.05, 0.062, 2.9, W.timberDark, 'wood', 10);
      kit.sphere(p, 0, 2.94, 0, 0.085, W.mustard, 'paint');
      box(p, -s * 0.0, 2.72, 0.05, 0.56, 0.07, 0.07, W.timber, 'wood');
      const bands: [string, number][] = [[W.crimson, 0.34], [W.cream, 0.13], [W.teal, 0.24], [W.cream, 0.13], [W.mustard, 0.24], [W.crimson, 0.24]];
      let y = 2.68;
      bands.forEach(([c, h]) => {
        box(p, 0, y - h / 2, 0.1, 0.46, h + 0.005, 0.07, c, 'fabric', { bevel: 0.012 });
        y -= h;
      });
      // A stepped tooth over the wide bands.
      for (const [yy, c] of [[2.34, W.cream], [1.6, W.charcoal]] as const) cluster(p, [-2, -1, 0, 1, 2].map((k): Piece => ({ geometry: chamfered(0.092, 0.05 * (3 - Math.abs(k)), 0.03), at: [k * 0.092, yy + 0.025 * (3 - Math.abs(k)), 0.142] })), c, 'fabric', { shadow: false });
      cluster(p, Array.from({ length: 5 }, (_, k): Piece => ({ geometry: chamfered(0.075, 0.12, 0.06), at: [(k - 2) * 0.092, y - 0.05, 0.1] })), W.cream, 'fabric', { shadow: false });
    }
  }
  /** Low dry-stone walls from the gate along the turf's edge, either side: the zoo's front. */
  function frontWalls(g: T.Object3D) {
    for (const s of [-1, 1]) {
      const line: XZ[] = [];
      for (let k = 0; k <= 12; k++) {
        const d = 1.62 + k * 0.17;
        line.push(C.onAxis(C.ARRIVAL.gate - 0.02 * k * k * 0.35 + (s < 0 ? 0.004 : -0.004) * k * k, s * d));
      }
      land.wall(g, line, { low: (x, z) => groundAt(x, z) - 0.05, high: (x, z) => groundAt(x, z) + 0.46, thick: 0.3, out: 0, seed: 40 + s, pitch: 0.4, course: 0.2 });
    }
  }
  /** Planks across a line from a to b, `half` wide, at the heights `y(t)`, on stringers. */
  function planks(g: T.Object3D, line: XZ[], half: number | ((t: number) => number), y: (t: number, x: number, z: number) => number, o: { board?: number; thick?: number; tones?: string[]; keep?: (x: number, z: number) => boolean } = {}) {
    const L0 = C.lengthOf(line),
      board = o.board ?? 0.24,
      n = Math.max(2, Math.round(L0 / board)),
      thick = o.thick ?? 0.08,
      tones = o.tones ?? [W.timber, '#a87d55', '#b98e64'],
      piles: Piece[][] = tones.map(() => []);
    let k = 0,
      past = 0;
    for (let i = 0; i < n; i++) {
      const want = ((i + 0.5) / n) * L0;
      while (k + 2 < line.length && past + hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]) < want) {
        past += hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
        k++;
      }
      const a = line[k],
        b = line[k + 1],
        d = hypot(b[0] - a[0], b[1] - a[1]) || 1,
        f = (want - past) / d,
        x = a[0] + (b[0] - a[0]) * f,
        z = a[1] + (b[1] - a[1]) * f;
      if (o.keep && !o.keep(x, z)) continue;
      const a0 = line[Math.max(0, k - 2)],
        b0 = line[Math.min(line.length - 1, k + 3)],
        ry = atan2(b0[0] - a0[0], b0[1] - a0[1]),
        t = want / L0,
        h = typeof half === 'number' ? half : half(t),
        slope = atan2(y(Math.min(1, t + 0.02), x, z) - y(Math.max(0, t - 0.02), x, z), 0.04 * L0);
      piles[(i + (hash(i * 3.7) < 0.3 ? 1 : 0)) % tones.length].push({ geometry: chamfered(Math.round(2 * h * 50) / 50, thick, Math.round((L0 / n - 0.012) * 200) / 200), at: [x, y(t, x, z) - thick / 2, z], rotation: [-slope * (typeof half === 'number' ? 1 : 0), ry, 0] });
    }
    piles.forEach((p, i) => cluster(g, p, tones[i], 'wood'));
  }
  const line2 = (a: XZ, b: XZ, n = 12): XZ[] => Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  function jetty(g: T.Object3D) {
    const A = C.ARRIVAL,
      a = C.onAxis(A.deck0),
      b = C.onAxis(A.deck1),
      y0 = 0.24,
      deck = 0.3;
    planks(g, line2(a, b), A.half, (t) => y0 + (deck - y0) * Math.min(1, t * 3), { board: 0.25, thick: 0.09 });
    const f = at(g, ...([C.onAxis((A.deck0 + A.deck1) / 2)[0], 0, C.onAxis((A.deck0 + A.deck1) / 2)[1]] as V3), C.AXIS),
      long = A.deck1 - A.deck0;
    for (const s of [-1, 1]) {
      box(f, s * (A.half - 0.12), 0.14, 0.1, 0.12, 0.14, long - 0.3, W.timberDark, 'wood');
      for (const [z, top] of [[-0.55, 0.16], [0.75, 0.62], [1.93, 0.66]]) {
        cylinder(f, s * (A.half + 0.02), (top - 0.75) / 2, z, 0.085, 0.095, top + 0.75, W.timberDark, 'wood', 10);
        if (top > 0.3) cylinder(f, s * (A.half + 0.02), top + 0.02, z, 0.1, 0.1, 0.06, W.stoneLight, 'stone', 10);
      }
      kit.rope(f, [new T.Vector3(s * (A.half + 0.02), 0.52, 0.75), new T.Vector3(s * (A.half + 0.02), 0.4, 1.34), new T.Vector3(s * (A.half + 0.02), 0.54, 1.93)], palette.rope);
    }
  }
  /** A little totora reed boat of the north coast: two bundles bound together, their prow drawn up to a point. */
  function reedBoat(g: T.Object3D, m: T.Matrix4, seed: number) {
    const list: T.BufferGeometry[] = [],
      straw = (p: T.Vector3) => between('#c9ac66', '#ddc78c', 0.5 + 0.5 * Math.sin(atan2(p.x, p.y) * 7 + seed), 0.94 + 0.08 * hash(Math.round(p.z * 5)));
    for (const s of [-1, 1]) list.push(painted(tube([[s * 0.13, 0.05, -0.95], [s * 0.14, 0, -0.4], [s * 0.13, 0.02, 0.3], [s * 0.09, 0.16, 0.85], [s * 0.03, 0.52, 1.3]], [0.12, 0.155, 0.15, 0.1, 0.035], 14, 9), straw));
    for (const [z, y, r] of [[-0.7, 0.02, 0.27], [-0.1, 0, 0.29], [0.45, 0.05, 0.25]]) list.push(painted(new T.TorusGeometry(1, 0.13, 5, 16).scale(r, 0.175, 0.24).translate(0, y, z), () => between(W.crimson, W.crimson, 0)));
    mesh(g, merged(list).applyMatrix4(m), 'fabric');
  }

  /* ---- the bridges ---- */
  function loopBridge(g: T.Object3D, from: number, to: number, seed: number) {
    const line = Array.from({ length: 13 }, (_, k): XZ => C.polar(from + ((to - from) * k) / 12, 8.3)),
      [y0, y1] = [groundAt(...line[0]) + 0.04, groundAt(...line[12]) + 0.04],
      y = (t: number) => y0 + (y1 - y0) * t + 0.2 * sin(PI * t);
    planks(g, line, 0.56, y, { board: 0.2, thick: 0.08 });
    // Low timber rails either side, on four posts.
    for (const s of [-1, 1]) {
      const side = line.map((p, k): XZ => {
          const a = line[Math.max(0, k - 1)],
            b = line[Math.min(12, k + 1)],
            l = hypot(b[0] - a[0], b[1] - a[1]);
          return [p[0] + (s * 0.52 * (b[1] - a[1])) / l, p[1] - (s * 0.52 * (b[0] - a[0])) / l];
        }),
        rails: Piece[] = [],
        posts: Piece[] = [];
      for (let k = 0; k < 12; k += 2) for (const h of [0.44, 0.2]) rails.push(rod([side[k][0], y(k / 12) + h, side[k][1]], [side[k + 2][0], y((k + 2) / 12) + h, side[k + 2][1]], h > 0.3 ? 0.045 : 0.036));
      for (const k of [0, 4, 8, 12]) posts.push({ geometry: chamfered(0.11, 0.62, 0.11), at: [side[k][0], y(k / 12) + 0.22, side[k][1]], rotation: [0, seed, 0] });
      cluster(g, rails, W.timber, 'wood');
      cluster(g, posts, W.timberDark, 'wood');
      const beams: Piece[] = [];
      for (let k = 0; k < 12; k += 2) beams.push(rod([side[k][0], y(k / 12) - 0.14, side[k][1]], [side[k + 2][0], y((k + 2) / 12) - 0.14, side[k + 2][1]], 0.06));
      cluster(g, beams, W.timberDark, 'wood');
    }
  }
  /** The height of the cuys' bridge along its line (0..1): level over the water, up to the square at its end. */
  const cuyDeck = (t: number) => C.CUY_BRIDGE.y + (C.SIERRA.lower + 0.03 - C.CUY_BRIDGE.y) * C.ease((t - 0.62) / 0.36);
  /** The cuys' bridge's line, its two corners just rounded, and the point t of the way along it. */
  const cuyLine = (() => {
    const L0 = C.cuyBridge,
      out: XZ[] = [L0[0]];
    for (let i = 1; i + 1 < L0.length; i++) {
      const [a, b, c] = [L0[i - 1], L0[i], L0[i + 1]],
        r = 0.26,
        la = hypot(a[0] - b[0], a[1] - b[1]),
        lc = hypot(c[0] - b[0], c[1] - b[1]),
        p: XZ = [b[0] + ((a[0] - b[0]) * r) / la, b[1] + ((a[1] - b[1]) * r) / la],
        q: XZ = [b[0] + ((c[0] - b[0]) * r) / lc, b[1] + ((c[1] - b[1]) * r) / lc];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        out.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * b[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * b[1] + t * t * q[1]]);
      }
    }
    out.push(L0[L0.length - 1]);
    return out;
  })();
  function onLine(line: XZ[], t: number) {
    let r = t * C.lengthOf(line);
    for (let k = 0; k + 1 < line.length; k++) {
      const d = hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      if (r <= d || k + 2 === line.length) return { x: line[k][0] + ((line[k + 1][0] - line[k][0]) * r) / d, z: line[k][1] + ((line[k + 1][1] - line[k][1]) * r) / d, ry: atan2(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]) };
      r -= d;
    }
    throw new Error('empty line');
  }
  function cuyBridge(g: T.Object3D) {
    const half = C.CUY_BRIDGE.half,
      n = 44,
      pts = Array.from({ length: n + 1 }, (_, k) => onLine(cuyLine, k / n));
    planks(g, pts.map((p): XZ => [p.x, p.z]), half, cuyDeck, { board: 0.135, thick: 0.07, tones: ['#b98d62', '#c49a6e', '#ad8158'] });
    const kerbs: Piece[] = [],
      posts: Piece[] = [];
    for (const s of [-1, 1]) {
      const side = pts.map((p) => [p.x + s * (half - 0.01) * cos(p.ry), p.z - s * (half - 0.01) * sin(p.ry)]);
      for (let k = 0; k < n; k++) kerbs.push(rod([side[k][0], cuyDeck(k / n) + 0.045, side[k][1]], [side[k + 1][0], cuyDeck((k + 1) / n) + 0.045, side[k + 1][1]], 0.036));
      for (let k = 3; k < n - 3; k += 5) posts.push({ geometry: new T.CylinderGeometry(0.05, 0.055, 0.86, 8), at: [side[k][0], cuyDeck(k / n) - 0.36, side[k][1]] });
    }
    cluster(g, kerbs, W.timberDark, 'wood');
    cluster(g, posts, W.timberDark, 'wood');
  }

  /* ---- the cuys' town ---- */
  function cuyHouse(g: T.Object3D, s: C.CuyHouse, i: number) {
    const [x, z] = C.polar(s.phi, s.r),
      y = groundAt(x, z),
      f = at(g, x, y, z, C.inward(s.phi)),
      { w, d } = s,
      wall = s.wall,
      adobe = W.adobe[s.tone],
      joinery = [W.blue, W.teal, W.crimson][s.door];
    box(f, 0, 0.03, 0, w + 0.06, 0.14, d + 0.06, W.stone[i % 3], 'stone', { bevel: 0.03 });
    box(f, 0, (wall + 0.06) / 2, 0, w, wall + 0.06, d, adobe, 'paint', { bevel: 0.045, taper: 0.012 });
    const front = d / 2;
    // The door: a small trapezoid way in a pale frame, a blue (or teal, or crimson) half-leaf standing open.
    const dx = s.kind === 'bell' ? 0 : (i % 2 ? -1 : 1) * w * 0.2,
      dw = 0.2,
      dh = 0.27;
    parts.trapFrame(f, dx, 0.08, front - 0.02, dw, dh, 0.05, 0.075, W.adobe[3], 'paint', true);
    parts.solid(f, new T.ShapeGeometry(parts.shapeOf(parts.trapezoid(dw, dh, 0.01))), W.charcoal, 'paint', dx, 0.08, front + 0.006, false);
    box(f, dx - (dw / 2 + 0.05), 0.08 + dh * 0.46, front + 0.075, 0.03, dh * 0.86, 0.13, joinery, 'paint', { ry: 0.35 }).userData.noShadow = true;
    if (s.kind !== 'bell') {
      const wx = -dx * 1.15;
      parts.trapFrame(f, wx, 0.2, front - 0.02, 0.13, 0.14, 0.04, 0.06, joinery, 'paint');
      parts.pane(f, wx, 0.2, front + 0.012, 0.13, 0.14, { window: 'villa', windowLit: true });
      // A flower box under the window.
      box(f, wx, 0.165, front + 0.055, 0.22, 0.05, 0.07, W.timberDark, 'wood').userData.noShadow = true;
      cluster(f, [-0.07, 0, 0.07].map((q, k): Piece => ({ geometry: new T.IcosahedronGeometry(0.036, 1), at: [wx + q, 0.205, front + 0.062 + 0.008 * k] })), [W.crimson, W.mustard, '#c98a86'][i % 3], 'foliage', { shadow: false });
    }
    const side = parts;
    void side;
    // The roof: two slopes down to the street and to the terrace behind, the ridge along the street.
    const rise = s.kind === 'bell' ? 0.27 : 0.23,
      e = 0.1,
      half = d / 2 + e,
      a = atan2(rise, d / 2),
      len = half / cos(a) + 0.02,
      tile = s.roof === 'tile',
      thick = tile ? 0.07 : 0.12,
      colour = tile ? W.clay : W.thatch;
    for (const q of [-1, 1]) {
      const r = box(f, 0, wall + 0.06 + rise - (half * Math.tan(a)) / 2 + thick / 2, (q * half) / 2, w + 0.16, thick, len, colour, tile ? 'pantile' : 'foliage', { rx: q * a, bevel: tile ? 0.02 : 0.05, segments: tile ? 1 : 2 });
      Object.assign(r.userData, { roof: true, eaveY: wall + 0.03 });
      if (!tile) box(f, 0, wall + 0.06 + rise - half * Math.tan(a) * 0.32 + thick + 0.012, q * half * 0.32, w + 0.12, 0.07, len * 0.56, W.thatchDark, 'foliage', { rx: q * a, bevel: 0.03 }).userData.noShadow = true;
    }
    // The gables, between the slopes.
    parts.solid(f, new T.ExtrudeGeometry(new T.Shape([[-d / 2 + 0.02, 0], [d / 2 - 0.02, 0], [0, rise - 0.01]].map((p) => new T.Vector2(p[0], p[1]))), { depth: w - 0.04, bevelEnabled: false }).rotateY(PI / 2), adobe, 'paint', -w / 2 + 0.02, wall + 0.05, 0);
    const top = wall + 0.06 + rise + thick;
    cluster(f, [rod([-w / 2 - 0.08, top, 0], [w / 2 + 0.08, top, 0], tile ? 0.045 : 0.06)], tile ? W.clayDark : W.thatchDark, tile ? 'paint' : 'foliage');
    if (s.kind === 'bell') {
      // The square's bell gable: a stepped front with a small bell in its opening.
      const b = at(f, 0, wall + 0.04, front - 0.05);
      [[w * 0.96, 0.14], [w * 0.68, 0.13], [w * 0.4, 0.3], [w * 0.22, 0.08]].reduce((yy, [ww, hh], k) => {
        if (k === 2) {
          for (const q of [-1, 1]) box(b, q * (ww / 2 - 0.045), yy + hh / 2, 0, 0.09, hh, 0.13, W.adobe[3], 'paint', { bevel: 0.015 });
          box(b, 0, yy + hh - 0.04, 0, ww, 0.09, 0.13, W.adobe[3], 'paint', { bevel: 0.015 });
        } else box(b, 0, yy + hh / 2, 0, ww, hh + 0.01, 0.13, W.adobe[3], 'paint', { bevel: 0.02 });
        return yy + hh;
      }, 0);
      const bell = new T.Mesh(new T.LatheGeometry([[0, 0.12], [0.03, 0.12], [0.04, 0.05], [0.065, 0], [0, 0]].map(([r, h]) => new T.Vector2(r, h)).reverse(), 12), material(palette.brass, 'brass'));
      bell.position.set(0, wall + 0.36, front - 0.05);
      bell.castShadow = false;
      bell.userData.noShadow = true;
      f.add(bell);
    }
  }
  function town(g: T.Object3D) {
    C.TOWN.houses.forEach((h, i) => cuyHouse(g, h, i));
    // The square's small round fountain.
    {
      const [x, z] = C.polar(C.TOWN.square.phi - 0.03, 5.72),
        y = groundAt(x, z) + 0.02;
      cylinder(g, x, y + 0.06, z, 0.25, 0.27, 0.13, W.stoneLight, 'stone', 18);
      cylinder(g, x, y + 0.105, z, 0.19, 0.19, 0.06, palette.poolEdge, 'paint', 18).userData.noShadow = true;
      cylinder(g, x, y + 0.18, z, 0.045, 0.065, 0.2, W.stone[1], 'stone', 10);
      cylinder(g, x, y + 0.29, z, 0.1, 0.05, 0.05, W.stoneLight, 'stone', 12);
    }
    // The ramp up to the upper street: earth between two stone cheeks, with cleats.
    {
      const R = C.TOWN.ramp,
        S = C.SIERRA,
        [x, z] = C.polar(R.phi, S.r1),
        f = at(g, x, S.lower - 0.02, z, C.inward(R.phi)),
        rise = S.upper - S.lower + 0.03,
        run = 0.86;
      cluster(f, [{ geometry: prism([[-0.12, -0.05], [run, -0.05], [run, 0.02], [0, rise], [-0.12, rise]], R.w, 0.015, -R.w / 2), at: [0, 0, 0], rotation: [0, -PI / 2, 0] }], '#dcc6a0', 'paint');
      for (const s of [-1, 1]) cluster(f, [{ geometry: prism([[-0.12, -0.05], [run + 0.04, -0.05], [run + 0.04, 0.08], [0, rise + 0.07], [-0.12, rise + 0.07]], 0.09, 0.02, -0.045), at: [s * (R.w / 2 + 0.03), 0, 0], rotation: [0, -PI / 2, 0] }], W.stone[1], 'stone');
      const k = atan2(rise, run);
      cluster(f, [0.18, 0.36, 0.54, 0.72].map((u): Piece => ({ geometry: chamfered(R.w - 0.06, 0.03, 0.05), at: [0, rise * (1 - u / run) + 0.02, u], rotation: [k, 0, 0] })), W.timberDark, 'wood', { shadow: false });
    }
    // The cuys' kitchen gardens on the upper terrace's west end: three narrow beds, quinoa in crimson and gold, greens.
    const beds: [number, number, string][] = [[-0.36, 6.62, W.crimson], [-0.345, 6.98, W.mustard], [-0.335, 7.34, '#7f9f55']];
    for (const [phi, r, c] of beds) {
      const [x, z] = C.polar(phi, r),
        f = at(g, x, groundAt(x, z), z, C.inward(phi));
      box(f, 0, 0.03, 0, 0.86, 0.08, 0.24, '#7a5a3c', 'soil');
      const stems: Piece[] = [],
        heads: Piece[] = [];
      for (let k = 0; k < 6; k++) {
        const px = (k - 2.5) * 0.14,
          h = 0.13 + 0.05 * hash(k * 3 + r * 7);
        stems.push({ geometry: new T.IcosahedronGeometry(0.055, 1), at: [px, 0.09, 0.03 * (k % 2 ? 1 : -1)] });
        heads.push({ geometry: new T.SphereGeometry(1, 7, 5).scale(0.04, 0.075, 0.04), at: [px, 0.1 + h, 0.03 * (k % 2 ? 1 : -1)] });
      }
      cluster(f, stems, '#7f9f55', 'foliage', { shadow: false });
      cluster(f, heads, c, 'foliage', { shadow: false });
    }
  }

  /* ---- walls people lean on, rails, seats ---- */
  function edges(g: T.Object3D) {
    const arc = (cx: number, cz: number, r: number, a: number, b: number, n = 40): XZ[] => Array.from({ length: n + 1 }, (_, k) => [cx + r * sin(a + ((b - a) * k) / n), cz + r * cos(a + ((b - a) * k) / n)]);
    const G = (x: number, z: number) => groundAt(x, z);
    // The plaza's sitting wall along the basin: visitors' front row for the cuys' walk home.
    const sit: XZ[] = Array.from({ length: 41 }, (_, k) => C.polar(-0.5 + (1.32 * k) / 40, 2.36));
    land.wall(g, sit, { low: () => 0.24, high: () => 0.55, thick: 0.26, out: 0, seed: 61, pitch: 0.42, course: 0.3 });
    const cope: Piece[] = [];
    for (let k = 0; k < 9; k++) {
      const phi = -0.5 + (1.32 * (k + 0.5)) / 9,
        [x, z] = C.polar(phi, 2.36);
      cope.push({ geometry: chamfered(0.355, 0.08, 0.32), at: [x, 0.59, z], rotation: [0, C.inward(phi), 0] });
    }
    cluster(g, cope, W.stoneLight, 'stone');
    // The cuys' meadow: a knee-high dry-stone wall, open to the water and at the bridge's foot.
    const M = C.MEADOW,
      ring = arc(M.x, M.z, M.r + 0.02, 0, PI * 2, 72);
    let run: XZ[] = [];
    const runs: XZ[][] = [];
    for (const p of ring) {
      const ok = C.channels(...p) > 0.34 && C.plaza(...p) > 0.12 && C.selvaWalk(...p) > 0.1;
      if (ok) run.push(p);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    runs.filter((r) => r.length > 3).forEach((r, k) => land.wall(g, r, { low: (x, z) => G(x, z) - 0.04, high: (x, z) => G(x, z) + 0.22, thick: 0.2, out: 0, seed: 71 + k, pitch: 0.32, course: 0.3 }));
    // The pool's lookout: a timber rail on the water's side.
    const rail = (line: XZ[], h = 0.5) => {
      const posts: Piece[] = [],
        bars: Piece[] = [];
      line.forEach((p, k) => {
        posts.push({ geometry: chamfered(0.11, h + 0.1, 0.11), at: [p[0], G(...p) + (h - 0.1) / 2, p[1]], rotation: [0, k * 0.3, 0] });
        const q = line[k + 1];
        if (q) for (const [y, r] of [[h, 0.048], [h * 0.5, 0.038]]) bars.push(rod([p[0], G(...p) + y, p[1]], [q[0], G(...q) + y, q[1]], r));
      });
      cluster(g, posts, W.timberDark, 'wood');
      cluster(g, bars, W.timber, 'wood');
    };
    const [lx, lz] = C.LOOKOUTS.pool.at;
    rail(arc(lx, lz, C.LOOKOUTS.pool.r - 0.06, -1.5, 0.75, 6));
    // The bench on the crest, facing over the cuys' roofs; one before the aviary; one in the desert's sun by the house.
    const bench = (x: number, z: number, ry: number, long = 1.3, h = 0.44) => {
      const f = at(g, x, G(x, z) + 0.02, z, ry);
      box(f, 0, h - 0.05, 0, long, 0.1, 0.34, W.timber, 'wood', { bevel: 0.025 });
      for (const s of [-1, 1]) box(f, s * (long / 2 - 0.2), (h - 0.1) / 2 - 0.03, 0, 0.18, h - 0.06, 0.28, W.stone[1], 'stone');
    };
    const B = C.KEEPER.bass;
    bench(B.at[0] - 0.035 * sin(B.ry), B.at[1] - 0.035 * cos(B.ry), B.ry, 1.7);
    bench(6.95, 1.95, atan2(9.55 - 6.95, 2.0 - 1.95) , 1.2);
    // The bench's bay stands free of the crest's wall: a low coped parapet runs along the town's side of the walk (the wall's own top).
  }

  /* ---- the aviary ---- */
  function aviary(g: T.Object3D) {
    const [x, z] = C.AVIARY.at,
      R = C.AVIARY.r,
      y = groundAt(x, z),
      f = at(g, x, y, z, 0.35),
      n = 8,
      posts: Piece[] = [],
      rings: Piece[] = [],
      p = (k: number, h: number): V3 => {
        // The posts lean out as they rise and draw in a little at the head: a basket, open to the sky.
        const a = (k / n) * PI * 2,
          r = R * (0.86 + 0.26 * sin(Math.min(1, h / 2.9) * 1.9));
        return [r * cos(a), h, r * sin(a)];
      };
    const heads = [2.75, 2.95, 2.7, 3.05, 2.8, 2.98, 2.72, 2.9];
    for (let k = 0; k < n; k++) {
      const hs = [-0.1, 0.7, 1.4, 2.1, heads[k]];
      for (let i = 0; i + 1 < hs.length; i++) posts.push(rod(p(k, hs[i]), p(k, hs[i + 1]), 0.052 - 0.004 * i));
      posts.push({ geometry: new T.SphereGeometry(0.066, 8, 6), at: p(k, heads[k]) });
      rings.push(rod(p(k, 2.35), p(k + 1, 2.35), 0.042));
      if (k % n !== 5 && k % n !== 6) rings.push(rod(p(k, 1.05), p(k + 1, 1.05), 0.036));
    }
    // Four perches across it at different heights.
    const perches: [number, number, number, number][] = [[0, 3, 1.72, 1.6], [2, 5, 2.02, 2.1], [4, 7, 1.5, 1.42], [6, 1, 1.88, 1.96]];
    for (const [a, b, h0, h1] of perches) rings.push(rod(p(a, h0), p(b, h1), 0.045));
    cluster(f, posts, W.timber, 'wood');
    cluster(f, rings, W.timberDark, 'wood');
    // Its feet on a ring of flat stones, a shallow stone bath in the middle.
    const stones: Piece[] = [];
    for (let k = 0; k < n; k++) stones.push({ geometry: chamfered(0.36, 0.14, 0.3), at: [p(k, 0)[0], 0.03, p(k, 0)[2]], rotation: [0, -(k / n) * PI * 2 + PI / 2, 0] });
    cluster(f, stones, W.stone[1], 'stone');
    cylinder(f, 0.1, 0.12, -0.1, 0.4, 0.3, 0.26, W.stoneLight, 'stone', 20);
    cylinder(f, 0.1, 0.235, -0.1, 0.33, 0.33, 0.04, palette.poolEdge, 'paint', 20).userData.noShadow = true;
    f.updateMatrix();
    return perches.map(([a, b, h0, h1]) => (t: number) => {
      const u = new T.Vector3(...p(a, h0)).lerp(new T.Vector3(...p(b, h1)), t).applyMatrix4(f.matrix);
      return { x: u.x, y: u.y + 0.045, z: u.z };
    });
  }

  /* ---- lamps ---- */
  let glass: T.MeshStandardMaterial | null = null;
  function lampsAt(g: T.Object3D) {
    const stone: Piece[] = [],
      post: Piece[] = [],
      cap: Piece[] = [],
      globes: T.BufferGeometry[] = [];
    for (const [x, z] of C.LAMPS) {
      const y = groundAt(x, z);
      stone.push({ geometry: chamfered(0.26, 0.16, 0.26), at: [x, y + 0.04, z] });
      post.push({ geometry: chamfered(0.12, 0.46, 0.12), at: [x, y + 0.32, z] });
      cap.push({ geometry: chamfered(0.22, 0.07, 0.22), at: [x, y + 0.56, z] }, { geometry: chamfered(0.24, 0.06, 0.24), at: [x, y + 0.82, z] });
      globes.push(new T.CylinderGeometry(0.085, 0.085, 0.21, 12).deleteAttribute('uv').translate(x, y + 0.69, z));
    }
    cluster(g, stone, W.stoneLight, 'stone');
    cluster(g, post, W.timberDark, 'wood');
    cluster(g, cap, W.charcoal, 'paint');
    if (!glass) {
      glass = kit.lampGlass();
      glass.color.set('#f5e6c4');
    }
    const m = new T.Mesh(mergeGeometries(globes)!, glass);
    m.name = 'cuy-lamp-globes';
    m.castShadow = false;
    m.userData.noShadow = true;
    g.add(m);
    lamps.push(m);
  }

  /* ---- the animals and the keeper ---- */
  function animals(g: T.Object3D, perch: ((t: number) => { x: number; y: number; z: number })[]) {
    const zoo = createCuyAnimals(ctx, kit),
      put = (m: T.Object3D, x: number, z: number, ry: number, y = groundAt(x, z) + 0.02) => {
        m.position.set(x, y, z);
        m.rotation.y = ry;
        g.add(m);
      };
    type Coat = 'caramel' | 'chocolate' | 'cream' | 'silver' | 'tricolour';
    const coats: Coat[] = ['caramel', 'chocolate', 'cream', 'tricolour', 'silver'];
    let seed = 1;
    // The line walking home over the bridge, the last a pup.
    const L0 = C.lengthOf(cuyLine),
      count = 9;
    for (let k = 0; k < count; k++) {
      const t = 0.965 - (k * 0.575) / L0 - (k === count - 1 ? -0.03 : 0),
        p = onLine(cuyLine, t);
      put(zoo.cuy({ coat: coats[(k * 2 + 1) % 5], pose: 'trot', seed: seed++, ...(k === 1 ? { poncho: 'crimson' } : k === 6 ? { poncho: 'teal' } : {}), scale: k === count - 1 ? 0.66 : 1 }), p.x, p.z, p.ry, cuyDeck(t) + 0.004);
    }
    // In the town: on the streets, at the doors, round the fountain, on the ramp.
    const town: [number, number, number, Coat, string, number?, string?][] = [
      [-0.26, 5.24, 1.5, 'cream', 'nibble'], [0.02, 5.18, -0.6, 'caramel', 'upright'], [0.05, 5.66, 0.9, 'chocolate', 'stand'],
      [0.36, 5.16, -1.35, 'silver', 'trot'], [0.56, 5.2, 0.4, 'tricolour', 'stand', 1, 'mustard'], [0.72, 5.12, -1.2, 'caramel', 'nibble'],
      [-0.1, 6.62, 1.3, 'silver', 'stand'], [0.09, 6.62, 0.1, 'caramel', 'popcorn'], [0.33, 6.66, -1.4, 'cream', 'trot', 1, 'crimson'], [0.5, 6.62, 0.5, 'chocolate', 'nibble'], [0.66, 6.95, -0.7, 'cream', 'sleep'], [0.4, 5.3, -1.5, 'cream', 'stand', 0.62],
    ];
    for (const [phi, r, turn, coat, pose, scale, poncho] of town) {
      const [x, z] = C.polar(phi, r);
      put(zoo.cuy({ coat, pose: pose as 'stand', seed: seed++, scale: scale ?? 1, ...(poncho ? { poncho: poncho as 'crimson' } : {}) }), x, z, C.inward(phi) + turn);
    }
    // Round the keeper on their meadow: noses to the greens, one asking on its hind legs, one arriving.
    const K = C.KEEPER.feed,
      near = (ahead: number, left: number): XZ => [K.at[0] + ahead * sin(K.ry) + left * cos(K.ry), K.at[1] + ahead * cos(K.ry) - left * sin(K.ry)],
      facing = (p: XZ, q: XZ) => atan2(q[0] - p[0], q[1] - p[1]);
    const greens = near(0.55, 0.03);
    for (const [ahead, left, coat, pose] of [[0.86, 0.12, 'caramel', 'upright'], [0.72, -0.36, 'chocolate', 'nibble'], [0.62, 0.5, 'cream', 'nibble'], [1.22, -0.3, 'tricolour', 'trot'], [0.1, 0.72, 'silver', 'stand']] as const) {
      const p = near(ahead, left);
      put(zoo.cuy({ coat, pose, seed: seed++ }), p[0], p[1], facing(p, greens));
    }
    // Alpacas on the meadow.
    for (const [phi, r, ry, tone, grazing] of [[0.02, 9.95, 0.9, 'cream', false], [0.27, 9.75, -0.5, 'fawn', true], [-0.24, 9.75, 1.9, 'fawn', false]] as const) {
      const [x, z] = C.polar(phi, r);
      put(zoo.alpaca({ tone, grazing, seed: seed++ }), x, z, ry);
    }
    // Humboldt penguins on the pool's rocks and its sand.
    const P = C.poolPoint;
    for (const [a, o, ry, pose, y] of [[-2.35, -0.95, 0.9, 'stand', null], [-1.95, -1.25, 0.2, 'turn', null], [-2.75, -0.75, 1.7, 'flap', null], [-0.78, 0.55, 0.5, 'stand', 0.16], [1.75, -1.05, -0.3, 'stand', null], [2.05, -0.7, 0.7, 'turn', null]] as const) {
      const [x, z] = P(a, o);
      put(zoo.penguin({ pose, seed: seed++ }), x, z, ry, y ?? groundAt(x, z) + 0.01);
    }
    // Macaws on their perches.
    for (const [i, t, ry, kind] of [[0, 0.42, 0.5, 'scarlet'], [1, 0.55, 0.9, 'blue'], [2, 0.5, 0.2, 'scarlet'], [3, 0.36, 1.0, 'blue']] as const) {
      const p = perch[i](t);
      put(zoo.macaw({ kind, seed: seed++ }), p.x, p.z, ry, p.y);
    }
  }
  /** The keeper in his three places, one shown at a time (the group's userData.show). */
  function keeper(figures: T.Group) {
    const stills: T.Group[] = [];
    for (const kind of ['feed', 'bass', 'camera'] as const) {
      const K = C.KEEPER[kind],
        g = new T.Group();
      g.name = 'cuy-keeper-' + kind;
      g.add(matiasStill(ctx.material, kind));
      g.position.set(K.at[0], groundAt(...K.at) + 0.02, K.at[1]);
      g.rotation.y = K.ry;
      g.visible = kind === 'feed';
      figures.add(g);
      stills.push(g);
    }
    return stills;
  }

  function cuyZoo(g: T.Group, figures: T.Group): T.Group[] {
    gate(g);
    frontWalls(g);
    jetty(g);
    // Reed boats: two stood up to dry by the gate, one moored at the jetty.
    const stood = (t: number, s: number, ry: number, lean: number) => {
      const [x, z] = C.onAxis(t, s);
      return new T.Matrix4().compose(new T.Vector3(x, groundAt(x, z) + 0.86, z), new T.Quaternion().setFromEuler(new T.Euler(-PI / 2 + lean, ry, 0, 'YXZ')), new T.Vector3(1, 1, 1));
    };
    reedBoat(g, stood(6.9, -3.15, 0.5, 0.16), 1);
    reedBoat(g, stood(6.75, -3.85, 0.62, 0.2), 2);
    {
      const [x, z] = C.onAxis(10.1, -1.12);
      reedBoat(g, new T.Matrix4().compose(new T.Vector3(x, 0.03, z), new T.Quaternion().setFromEuler(new T.Euler(0, C.AXIS + 0.12, 0)), new T.Vector3(0.95, 0.95, 0.95)), 3);
    }
    loopBridge(g, -0.845, -0.565, 0.3);
    loopBridge(g, 0.965, 1.225, 0.9);
    planks(g, C.LOOP.selva, (t) => (t > 0.02 && t < 0.98 ? 0.5 : 0.5), (_t, x, z) => groundAt(x, z) + 0.085, { board: 0.27, thick: 0.08, tones: ['#a27a55', '#af8660', '#96704c'], keep: (x, z) => C.channels(x, z) > 0.12 && C.plaza(x, z) > -0.02 });
    cuyBridge(g);
    town(g);
    edges(g);
    const perch = aviary(g);
    lampsAt(g);
    plantAll(ctx, g, groundAt, TERRACE_POTS);
    animals(g, perch);
    return keeper(figures);
  }
  return { cuyZoo };
}
