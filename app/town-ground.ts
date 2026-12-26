import * as T from 'three';
import { GROUND_HEIGHT_RANGE } from './city-materials';
import * as plan from './town-plan';
import {
  MASK_EXTENT,
  MASK_SIZE,
  palette,
  hash,
  noise2,
  PLANTER,
  plazaPlanters,
  bandstandAt,
  CRANE_BASE,
  HOARDING_THICKNESS,
  hoardingWalls,
  paddockRuns,
  WATER,
  type Steps,
  type TownContext,
} from './town-shared';

/* ------------------------------------------------------------------ */
/* Terrain                                                             */
/* ------------------------------------------------------------------ */
type Point = [number, number, number];

/* ------------------------------------------------------------------ */
/* Shore profile                                                       */
/* ------------------------------------------------------------------ */

/** The airport's surf strip (see buildTerrain): its vertices across, inner edge first. */
export const AIRPORT_FOAM_ROW = 3;

/** The shore's colours that another shore's own banks take from here (the zoo's: its pool, its channels' mouths, its foam). */
export const SHORE_COLOUR = { lip: '#efd9a4', damp: '#d6ba86', shelf: '#a8d8cf', foam: '#eaf6f2' };
/**
 * The shore by width out from the outline: a crisp darker turf lip, dry sand, wet sand, the
 * waterline, a pale shelf, the drop. The shelf colours sit under the sea's translucent turquoise
 * shallows.
 */
export const SHORE_PROFILE = [
  { width: 0, height: 0, color: '#98b74a' },
  { width: 0.22, height: -0.004, color: palette.lawnEdge },
  { width: 0.32, height: -0.008, color: SHORE_COLOUR.lip },
  { width: 1.9, height: -0.014, color: palette.sand },
  { width: 2.5, height: -0.02, color: SHORE_COLOUR.damp },
  { width: 2.85, height: -0.026, color: palette.sandWet },
  { width: 3.3, height: -0.05, color: SHORE_COLOUR.shelf },
  { width: 4.6, height: -0.17, color: '#5fb8c8' },
  { width: 7.2, height: -0.48, color: '#2f8fb6' },
];
/** The shore surface height at a given width out from the outline (props stand at this less 0.01). */
export function shoreHeight(width: number) {
  for (let j = 1; j < SHORE_PROFILE.length; j++)
    if (width <= SHORE_PROFILE[j].width) {
      const a = SHORE_PROFILE[j - 1],
        b = SHORE_PROFILE[j];
      return T.MathUtils.lerp(a.height, b.height, (width - a.width) / (b.width - a.width));
    }
  return SHORE_PROFILE[SHORE_PROFILE.length - 1].height;
}

/* ------------------------------------------------------------------ */
/* Ground masks                                                        */
/* ------------------------------------------------------------------ */

/** One RGBA8 grid over ±MASK_EXTENT (town-shared's; 0.34375 units per texel); texel i runs along x, row j along z. */
export { MASK_EXTENT, MASK_SIZE };
/** Separable box blur along rows or columns, with a running sum and clamped edges. */
function* boxBlurSteps(src: Float32Array, dst: Float32Array, alongX: boolean, radius = 2): Steps {
  const N = MASK_SIZE,
    width = radius * 2 + 1,
    blur = (line: number) => {
      const at = (k: number) => {
        const c = Math.min(N - 1, Math.max(0, k));
        return alongX ? line * N + c : c * N + line;
      };
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[at(k)];
      for (let k = 0; k < N; k++) {
        dst[at(k)] = sum / width;
        sum += src[at(k + radius + 1)] - src[at(k - radius)];
      }
    };
  for (let line = 0; line < N; line++) {
    if (line % 100 === 99) yield;
    blur(line);
  }
}
/**
 * Baked ground masks, all from plan data so later layout changes stay in sync.
 * R: ground darkening (footprint pads, canopy and trunk discs, lamp feet, the grass lip by the pavements).
 * G: the shallow-water ring round the coast and the lighthouse rock (and, added in phases of their
 *    own, the airport's and the neighbours' on the sea: addAirportShallows, addShallowsSteps).
 * B: the mown town lawn (plan.lawnCore). A: terrain height over GROUND_HEIGHT_RANGE.
 */
export function* buildGroundMasksSteps(trees: plan.TreeSpec[], lampSpecs: plan.LampSpec[]): Steps<T.DataTexture> {
  const N = MASK_SIZE,
    E = MASK_EXTENT,
    texel = (2 * E) / N,
    centre = (i: number) => -E + (i + 0.5) * texel,
    ao = new Float32Array(N * N);
  const range = (lo: number, hi: number) =>
    [Math.max(0, Math.floor((lo + E) / texel)), Math.min(N - 1, Math.ceil((hi + E) / texel))] as const;
  /** Max-combine value(dx, dz) into every texel within `reach` of (cx, cz). */
  const stamp = (cx: number, cz: number, reach: number, value: (dx: number, dz: number) => number) => {
    const [i0, i1] = range(cx - reach, cx + reach),
      [j0, j1] = range(cz - reach, cz + reach);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const v = value(centre(i) - cx, centre(j) - cz);
        if (v > ao[j * N + i]) ao[j * N + i] = v;
      }
  };
  /** A w×d rectangle turned by ry (as rotation.y), full strength inside, fading over `margin` outside. */
  const rect = (cx: number, cz: number, w: number, d: number, ry: number, strength: number, margin: number) => {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    stamp(cx, cz, Math.hypot(w, d) / 2 + margin, (dx, dz) => {
      const lx = dx * c - dz * s,
        lz = dx * s + dz * c,
        out = Math.hypot(Math.max(0, Math.abs(lx) - w / 2), Math.max(0, Math.abs(lz) - d / 2));
      return strength * (1 - T.MathUtils.smoothstep(out, 0, margin));
    });
  };
  const disc = (cx: number, cz: number, r: number, strength: number, feather: number) =>
    stamp(cx, cz, r + feather, (dx, dz) => strength * (1 - T.MathUtils.smoothstep(Math.hypot(dx, dz) - r, 0, feather)));

  // Footprint pads under the main island's buildings, and no other's. Not the airport's: its deck
  // stands clear of the ground, and its grass takes no mask shade (the grid stopped short of it until
  // its shallows). Nor the sky island's villa: under it is open sea, 10 below its deck. Nor the tropic
  // island's or the cuy island's, whose ground is their own (their lawns, like the airport's deck,
  // take no mask shade).
  for (const s of plan.siteList) if (plan.onIsland(s.x, s.z)) rect(s.x, s.z, s.w + 0.4, s.d + 0.4, s.rotation, 1, 0.6);
  yield;
  for (const c of plan.cottages) rect(c.x, c.z, 3.0, 2.6, c.rotation, 1, 0.5);
  const plot = plan.reservedPlot;
  rect(plot.x, plot.z, CRANE_BASE, CRANE_BASE, 0, 0.9, 0.4);
  for (const [dx, dz, l, ry] of hoardingWalls(plot)) rect(plot.x + dx, plot.z + dz, l, HOARDING_THICKNESS, ry, 0.5, 0.3);
  for (const p of plazaPlanters()) rect(p.x, p.z, PLANTER.w, PLANTER.d, p.ry, 0.7, 0.35);
  const [bx, bz] = bandstandAt();
  disc(bx, bz, 2.1, 1, 0.5);
  for (const t of trees) {
    disc(t.x, t.z, 1.0 * t.size, 0.45, 0.5);
    disc(t.x, t.z, 0.3 * t.size, 0.85, 0.3);
  }
  yield;
  paddockMasks(rect, disc);
  for (const s of plan.flock) disc(s.x, s.z, 0.3, 0.4, 0.3); // a soft trodden patch under each sheep
  for (const s of plan.standingStones()) disc(s.x, s.z, 0.3, 0.6, 0.25);
  disc(plan.statueSpot[0], plan.statueSpot[1], 1.6, 0.6, 0.5); // the statue's pad
  const scratch = new Float32Array(N * N);
  for (let pass = 0; pass < 2; pass++) {
    yield* boxBlurSteps(ao, scratch, true);
    yield* boxBlurSteps(scratch, ao, false);
  }
  // Features about a texel wide go in after the blur, which would flatten them to nothing;
  // their own falloffs and the texture's linear filtering keep them soft.
  for (const l of lampSpecs) disc(l.x, l.z, 0.25, 0.5, 0.2);
  shoreMasks(rect, disc);
  // A darker grass lip along the pavements and the plaza rim; only texels near the ring can have one.
  // The 0.4-unit ramp is barely wider than a texel, so it starts half a texel out: the first grass
  // texel then always carries the full 0.35, wherever the edge falls between texel centres.
  const { ring } = plan,
    [li0, li1] = range(-ring.hw - 3, ring.hw + 3),
    [lj0, lj1] = range(ring.cz - ring.hd - 3, ring.cz + ring.hd + 3);
  const lipRow = (j: number) => {
    for (let i = li0; i <= li1; i++) {
      const x = centre(i),
        z = centre(j),
        pd = Math.min(plan.distanceToStreets(x, z) - plan.PAVEMENT_WIDTH, Math.hypot(x, z) - plan.PLAZA_RADIUS);
      const lip = pd > 0 ? 0.35 * (1 - Math.max(0, pd - texel / 2) / 0.4) : 0;
      if (lip > ao[j * N + i]) ao[j * N + i] = lip;
    }
  };
  for (let j = lj0; j <= lj1; j++) {
    if (j % 8 === 0) yield;
    lipRow(j);
  }

  const data = new Uint8Array(N * N * 4),
    [rockX, rockZ] = plan.lighthouseRock,
    // The farthest the town's own shallows reach (they fade out 7.5 off its coast).
    far = Math.max(...Array.from({ length: 720 }, (_, k) => plan.islandRadius((k * Math.PI) / 360))) + 7.55,
    byte = (v: number) => Math.round(T.MathUtils.clamp(v, 0, 1) * 255),
    row = (j: number) => {
      for (let i = 0; i < N; i++) {
        const x = centre(i),
          z = centre(j),
          k = (j * N + i) * 4;
        // (Past every shore the town's masks know nothing: nought but the blurred shade, which ends long
        // before. Passing over it there halves the bake's time.)
        if (x * x + z * z > far * far && Math.hypot(x - rockX, z - rockZ) > 4) {
          data[k] = byte(ao[j * N + i]);
          continue;
        }
        const offshore = Math.hypot(x, z) - plan.islandRadius(Math.atan2(z, x));
        const shallow = Math.max(
          1 - T.MathUtils.smoothstep(offshore, 2.6, 7.5),
          1 - T.MathUtils.smoothstep(Math.hypot(x - rockX, z - rockZ), 1.5, 4),
        );
        data[k] = byte(ao[j * N + i]);
        data[k + 1] = byte(shallow);
        data[k + 2] = byte(plan.lawnCore(x, z));
        data[k + 3] = byte(plan.terrainHeight(x, z) / GROUND_HEIGHT_RANGE);
      }
    };
  for (let j = 0; j < N; j++) {
    if (j % 8 === 0) yield;
    row(j);
  }
  const texture = new T.DataTexture(data, N, N, T.RGBAFormat, T.UnsignedByteType);
  texture.colorSpace = T.NoColorSpace;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = texture.wrapT = T.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.name = 'ground-masks';
  texture.needsUpdate = true;
  return texture;
}
/**
 * The airport's shallows: a faint, narrow ring round its island like the main island's, so it sits
 * in water of its own rather than on the deep blue right up to the stones. It is `strength` at
 * the armour's toe (the sea tints by G squared, so a little over a third of the island's full
 * tint), easing out over `width` (the island's runs 4.9 past its shelf); down the causeway's flanks
 * likewise from their toe (`flank` out from the road's top edge).
 */
export const AIRPORT_SHALLOWS = { strength: 0.6, width: 1.8, flank: 0.95 };
/**
 * Bake the airport's shallows into the masks' G, in a phase of its own after them: max-combined
 * with the island's (where the causeway reaches its shallows they meet), only inside the grid
 * (never its border rows or columns: the texture's clamped edge would carry them out over the
 * whole sea).
 */
export function addAirportShallows(texture: T.DataTexture) {
  const N = MASK_SIZE,
    E = MASK_EXTENT,
    texel = (2 * E) / N,
    data = texture.image.data as Uint8Array,
    A = plan.AIRPORT,
    R = plan.AIRPORT_ROAD,
    S = AIRPORT_SHALLOWS,
    reach = A.armour + S.width,
    cell = (v: number) => Math.floor((v + E) / texel),
    [i0, i1] = [Math.max(1, cell(A.x - A.hw - reach)), Math.min(N - 2, cell(A.x + A.hw + reach))],
    [j0, j1] = [Math.max(1, cell(A.z - A.hd - reach)), Math.min(N - 2, cell(R.beach))];
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const x = -E + (i + 0.5) * texel,
        z = -E + (j + 0.5) * texel,
        toe = Math.min(plan.airportDistance(x, z) - A.armour, z > A.z + A.hd && z < R.beach ? Math.abs(x - R.x) - R.top / 2 - S.flank : Infinity),
        ring = Math.round(S.strength * (1 - T.MathUtils.smoothstep(toe, -0.2, S.width)) * 255),
        k = (j * N + i) * 4 + 1;
      if (ring > data[k]) data[k] = ring;
    }
  texture.needsUpdate = true;
}
/** A sea island's shallows (addShallowsSteps): how strong at the waterline and how far past it they fade out, on its sand and by its rocks. */
export type SeaShallows = { strength: number; width: number; rocky: { strength: number; width: number } };
/**
 * The tropic island's shallows (plan.TROPIC): the town's own turquoise ring round a sandy beach,
 * `strength` at the waterline (the sea tints by G squared: 1 is the main island's full tint) easing
 * out to nothing `width` past it; where its rocks stand (plan.tropicRockiness) the airport's
 * fainter, narrower ring round its stones instead (`rocky`). Measured along the island's rays as its
 * shore is laid (plan.tropicAt's `shore`), so the ring follows the coast, its bay, its tail, its
 * knoll and its rocky point, and the beach's own tide line, and lies on its shelf.
 */
export const TROPIC_SHALLOWS: SeaShallows = { strength: 1, width: 3, rocky: { strength: 0.6, width: 1.8 } };
/**
 * The tropic island's tide line wobbles as the town's does along its shore, two waves out and in:
 * the town's (0.12 sin 1.7i + 0.08 sin 4.3i at its stations, i, 0.897 apart) are waves of 3.3 and,
 * as its stations draw the second, 2.8 along the shore. Its own stations stand 0.68 apart, so by
 * the station the same waves would come a quarter shorter and sharper; so they are counted along
 * its waterline instead, `waves` whole waves the way round (plan.TROPIC_ROUND, 77.0), so the line
 * closes where it starts: 22 of 3.5 and 26 of 3.0, a shade longer than the town's, so never sharper
 * (the second's sign as the town's stations draw it).
 */
export const TROPIC_TIDE = { waves: [[0.12, 22], [-0.08, 26]] as [number, number][] };
/**
 * Bake a sea island's shallows into the masks' G, max-combined with what is there (the main island's
 * own ring reaches 7.5 off its coast, short of every neighbour's), only inside the grid (never its
 * border rows or columns); `tint` weakens them where water on the island should read deeper (it is
 * given how strong the shore is there, `strength` or the rocks' own). It
 * returns how to take them away and bring them back: show(false) writes the region's G as it was
 * before them and show(true) as it is with them, so an island's shallows go and come with it (its
 * land's setShown) and leave no ring on the sea. A few rows of the grid at a time, and nothing of it
 * is in the masks before the last step; `shown`, asked then, says whether the island is on screen
 * (one still hidden leaves the masks as they are, with nothing to send to the GPU).
 */
export function* addShallowsSteps(texture: T.DataTexture, isle: plan.SeaIsland, S: SeaShallows, tint?: (x: number, z: number, strength: number) => number, shown: () => boolean = () => true): Steps<SeaRing> {
  const N = MASK_SIZE,
    E = MASK_EXTENT,
    texel = (2 * E) / N,
    data = texture.image.data as Uint8Array,
    P = isle.datum,
    box = isle.span,
    reach = S.width + 1,
    cell = (v: number) => Math.floor((v + E) / texel),
    [i0, i1] = [Math.max(1, cell(box.x0 - reach)), Math.min(N - 2, cell(box.x1 + reach))],
    [j0, j1] = [Math.max(1, cell(box.z0 - reach)), Math.min(N - 2, cell(box.z1 + reach))],
    width = i1 - i0 + 1,
    before = new Uint8Array(width * (j1 - j0 + 1)),
    after = new Uint8Array(before.length),
    each = (texel: (k: number, at: number, i: number, j: number) => void) => {
      for (let j = j0, k = 0; j <= j1; j++) for (let i = i0; i <= i1; i++, k++) texel(k, (j * N + i) * 4 + 1, i, j);
    };
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = -E + (i + 0.5) * texel,
        z = -E + (j + 0.5) * texel,
        { bearing, shore } = isle.at(x, z),
        rocky = isle.rockiness(bearing),
        strength = S.strength + (S.rocky.strength - S.strength) * rocky,
        out = S.width + (S.rocky.width - S.width) * rocky;
      after[(j - j0) * width + (i - i0)] = Math.round(strength * (1 - T.MathUtils.smoothstep(shore, 2.6, P.beach + out)) * (tint ? tint(x, z, strength) : 1) * 255);
    }
    if ((j - j0) % 12 === 11) yield;
  }
  each((k, at) => {
    before[k] = data[at];
    after[k] = Math.max(before[k], after[k]);
  });
  const show = (on: boolean) => {
    const from = on ? after : before;
    each((k, at) => (data[at] = from[k]));
    texture.needsUpdate = true;
  };
  if (shown()) show(true);
  return { region: { i0, i1, j0, j1 }, show };
}
/** A sea island's shallows in the masks: their region's texels (i0..i1 along x, j0..j1 along z), and how to take them away and bring them back. */
export type SeaRing = { region: { i0: number; i1: number; j0: number; j1: number }; show: (on: boolean) => void };
type RectStamp = (cx: number, cz: number, w: number, d: number, ry: number, strength: number, margin: number) => void;
type DiscStamp = (cx: number, cz: number, r: number, strength: number, feather: number) => void;
/** Damp, darker sand under the harbour's beach details (stamped after the blur: each is only a texel or two wide). */
function shoreMasks(rect: RectStamp, disc: DiscStamp) {
  const S = plan.shoreProps,
    at = (s: { i: number; w: number }) => plan.shoreAt(s.i, s.w);
  for (const pool of S.rockPools) disc(...at(pool), pool.r + 0.12, 0.3, 0.25);
  rect(...at(S.creelStack), 0.9, 0.55, plan.shoreTurn(S.creelStack.i), 0.4, 0.25);
  disc(...at(S.creel), 0.32, 0.35, 0.2);
  disc(...at(S.coil), 0.22, 0.25, 0.2);
  for (const post of [S.netFrame.from, S.netFrame.to]) disc(...at(post), 0.2, 0.3, 0.15);
  const [fx, fz] = at(S.driftwood.from),
    [tx, tz] = at(S.driftwood.to);
  rect((fx + tx) / 2, (fz + tz) / 2, Math.hypot(tx - fx, tz - fz), 0.2, Math.atan2(fz - tz, tx - fx), 0.35, 0.15);
}
/** The paddock's ground shade (stamped before the blur): a soft band under every dyke run, a pad under the hay rack and its bale and one under each animal. */
function paddockMasks(rect: RectStamp, disc: DiscStamp) {
  for (const [x, z, length, ry] of paddockRuns()) rect(x, z, length, plan.paddock.wall, ry, 0.5, 0.3);
  rect(plan.hayRack.x, plan.hayRack.z, 0.5, 1.0, 0, 0.6, 0.3);
  rect(plan.hayBale.x, plan.hayBale.z, 0.3, 0.44, plan.hayBale.ry, 0.5, 0.15);
  for (const animal of plan.herd) disc(animal.x, animal.z, 0.45 * animal.scale, 0.5, 0.3);
}

/** The foam bands of a sandy shore, out from the turf's edge on the shore profile: a bright wobbling one on the tide line and a fainter, straight one just beyond it. */
const FOAM_BANDS = [
    { from: 2.8, to: 3.0, wobble: 0.5, alpha: 0.9 },
    { from: 3.3, to: 3.46, wobble: 0, alpha: 0.45 },
  ],
  FOAM_COLOUR = new T.Color(SHORE_COLOUR.foam);
/**
 * A sea island's tide line and the faint band beyond it, as rows of the foam mesh (positions, RGBA and
 * index into `out`): through its shore stations at the shore profile's widths, wobbling by the way round
 * (`tide`), broken along its rocky stretches; `open` thins it where water runs out through it.
 */
export function tideRows(isle: plan.SeaIsland, tide: { waves: [number, number][] }, out: { p: number[]; c: number[]; i: number[] }, open?: (x: number, z: number) => number) {
  const stations = isle.bearings,
    m = stations.length,
    // How far round the waterline each station is (from the first), and the whole way round.
    along = [0];
  for (let j = 1; j <= m; j++) {
    const [ax, az] = isle.shorePoint(stations[j - 1], isle.datum.beach),
      [bx, bz] = isle.shorePoint(stations[j % m], isle.datum.beach);
    along.push(along[j - 1] + Math.hypot(bx - ax, bz - az));
  }
  const round = along[m];
  FOAM_BANDS.forEach((band, b) => {
    const start = out.p.length / 3;
    stations.forEach((bearing, j) => {
      const u = (along[j] / round) * Math.PI * 2,
        wobble = tide.waves.reduce((sum, [amplitude, waves]) => sum + amplitude * Math.sin(u * waves), 0) * band.wobble,
        rocky = isle.rockiness(bearing),
        surf = noise2(j * 0.62 + 5.3 + b * 9.1, 2.3),
        alpha = band.alpha * (1 - rocky + rocky * T.MathUtils.smoothstep(surf, 0.18, 0.42) * (0.55 + 0.45 * surf));
      for (const w of [band.from + wobble, band.to + wobble]) {
        const [x, z] = isle.shorePoint(bearing, w);
        out.p.push(x, WATER + 0.006, z);
        out.c.push(FOAM_COLOUR.r, FOAM_COLOUR.g, FOAM_COLOUR.b, open ? alpha * open(x, z) : alpha);
      }
    });
    for (let j = 0; j < m; j++) {
      const a = start + j * 2,
        c = start + ((j + 1) % m) * 2;
      out.i.push(a, c, c + 1, a, c + 1, a + 1);
    }
  });
}

export function createGround(ctx: TownContext) {
  const { material, land, animated } = ctx;
  function* buildTerrainSteps(): Steps<{ foam: T.Mesh }> {
    const rings = 26,
      segments = plan.OUTLINE_SAMPLES;
    const positions: number[] = [],
      colors: number[] = [],
      indices: number[] = [];
    // A clean yellow-green town lawn (lawnCore: inside the ring and the terrace gardens) and a
    // patchier outer meadow, from two low octaves only so the ~1-unit vertex spacing cannot alias.
    const lo = new T.Color('#98b74a'),
      hi = new T.Color('#aac757'),
      patch = new T.Color('#8bb038'),
      crest = new T.Color('#b4cf5c');
    positions.push(0, plan.terrainHeight(0, 0), 0);
    colors.push(...new T.Color('#a2bf50').toArray());
    for (let i = 1; i <= rings; i++) {
      if (i % 4 === 0) yield;
      for (let j = 0; j < segments; j++) {
        const a = (j / segments) * Math.PI * 2,
          t = Math.pow(i / rings, 1.15),
          r = plan.islandRadius(a) * t,
          x = Math.cos(a) * r,
          z = Math.sin(a) * r;
        positions.push(x, plan.terrainHeight(x, z), z);
        const n = noise2(x * 0.07 + 5, z * 0.07 + 3) * 0.6 + noise2(x * 0.19 + 11, z * 0.19 + 7) * 0.4;
        const c = lo.clone().lerp(hi, T.MathUtils.smoothstep(n, 0.3, 0.7));
        c.lerp(patch, 0.6 * (1 - plan.lawnCore(x, z)) * T.MathUtils.smoothstep(noise2(x * 0.23 + 31, z * 0.23 + 17), 0.6, 0.7));
        c.lerp(crest, 0.45 * T.MathUtils.clamp(plan.terrainHeight(x, z) / 0.9, 0, 1));
        colors.push(c.r, c.g, c.b);
      }
    }
    yield;
    const index = (i: number, j: number) => (i === 0 ? 0 : 1 + (i - 1) * segments + (j % segments));
    for (let j = 0; j < segments; j++) indices.push(0, index(1, j + 1), index(1, j));
    for (let i = 1; i < rings; i++)
      for (let j = 0; j < segments; j++) {
        const a = index(i, j),
          b = index(i, j + 1),
          c = index(i + 1, j),
          d = index(i + 1, j + 1);
        indices.push(a, d, c, a, b, d);
      }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    yield;
    const ground = new T.Mesh(geometry, material('#ffffff', 'grass'));
    yield;
    ground.receiveShadow = true;
    ground.name = 'island-ground';
    land.add(ground);

    // The shore: one ring of SHORE_PROFILE bands at every outline sample.
    const n = plan.OUTLINE_SAMPLES;
    const shorePoint = (i: number, width: number, height: number): Point => {
      const [x, z] = plan.shoreAt(i, width);
      return [x, height, z];
    };
    const sp: number[] = [],
      sc: number[] = [],
      su: number[] = [],
      si: number[] = [];
    for (let i = 0; i < n; i++)
      for (const band of SHORE_PROFILE) {
        // The inner edge meets the lawn's outer ring, which rises where a mound reaches the coast;
        // a flat edge there leaves a crack that shows the sea under the island.
        const [ox, oz] = plan.islandOutline[i],
          p = shorePoint(i, band.width, band.width === 0 ? plan.terrainHeight(ox, oz) : band.height);
        sp.push(...p);
        const tone = 0.96 + 0.04 * Math.sin(i * 0.9 + band.width * 2.1) + 0.02 * (hash(i * 7 + band.width * 13) - 0.5);
        const c = new T.Color(band.color).multiplyScalar(tone);
        sc.push(c.r, c.g, c.b);
        su.push(band.width, 0); // the sand shader's wet band reads the exact width out from the outline
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < SHORE_PROFILE.length - 1; j++) {
        const a = i * SHORE_PROFILE.length + j,
          b = ((i + 1) % n) * SHORE_PROFILE.length + j;
        si.push(a, b, b + 1, a, b + 1, a + 1);
      }
    const shoreGeometry = new T.BufferGeometry();
    shoreGeometry.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    shoreGeometry.setAttribute('color', new T.Float32BufferAttribute(sc, 3));
    shoreGeometry.setAttribute('uv', new T.Float32BufferAttribute(su, 2));
    shoreGeometry.userData.longitudinalUV = true; // batch() keeps this uv
    shoreGeometry.setIndex(si);
    shoreGeometry.computeVertexNormals();
    const beach = new T.Mesh(shoreGeometry, material('#ffffff', 'sand'));
    beach.receiveShadow = true;
    beach.name = 'shore';
    land.add(beach);
    yield;
    // Foam: a bright wobbling band on the tide line and a fainter, straight one just beyond it.
    // RGBA vertex colours (itemSize 4) carry each band's alpha.
    const fp: number[] = [],
      fc: number[] = [],
      fi: number[] = [];
    const foamColour = FOAM_COLOUR,
      foamBands = FOAM_BANDS;
    foamBands.forEach((band, b) => {
      for (let i = 0; i < n; i++) {
        const wobble = (0.12 * Math.sin(i * 1.7) + 0.08 * Math.sin(i * 4.3)) * band.wobble;
        fp.push(...shorePoint(i, band.from + wobble, WATER + 0.006), ...shorePoint(i, band.to + wobble, WATER + 0.006));
        for (let k = 0; k < 2; k++) fc.push(foamColour.r, foamColour.g, foamColour.b, band.alpha);
      }
      for (let i = 0; i < n; i++) {
        const a = (b * n + i) * 2,
          c = (b * n + ((i + 1) % n)) * 2;
        fi.push(a, c, c + 1, a, c + 1, a + 1);
      }
    });
    // The airport's island and causeway (plan.AIRPORT, plan.AIRPORT_ROAD): surf against the rock
    // armour, one strip from the beach's tide line up the causeway's west toe, round the deck and
    // back down the east toe, turning each inside corner where the causeway lands on a 0.6 fillet.
    // Its inner line lies under the stones' lower course (0.66 out from the deck's edge; on the
    // causeway where the flank meets the sea plus most of the stones' reach), so it runs out from
    // the stones with no strip of open water between. Across, it holds its strength to 45% of its
    // width and fades to nothing at its outer edge; along it, its width (0.16 to 0.36) and strength
    // (up to 0.72) wander slowly, gone here and there for a short stretch. Clockwise from above, as
    // the island's bands run, so it faces up: three vertices a row (`AIRPORT_FOAM_ROW`).
    {
      const A = plan.AIRPORT,
        R = plan.AIRPORT_ROAD,
        deckIn = 0.66,
        side = R.top / 2 + (A.deck - 0.03 - WATER) * R.flank + 0.18,
        fillet = 0.6,
        edgeZ = A.z + A.hd + deckIn,
        beachZ = R.beach - 2.95,
        path: { x: number; z: number; nx: number; nz: number }[] = [],
        arc = (cx: number, cz: number, from: number, to: number) => {
          for (let k = 1; k < 6; k++) {
            const a = from + ((to - from) * k) / 6;
            path.push({ x: cx + Math.cos(a) * fillet, z: cz + Math.sin(a) * fillet, nx: -Math.cos(a), nz: -Math.sin(a) });
          }
        },
        rows = (n: number) => Math.max(1, Math.ceil((beachZ - (edgeZ + fillet)) / n));
      for (let i = 0, n = rows(0.25); i <= n; i++) path.push({ x: R.x - side, z: beachZ + ((edgeZ + fillet - beachZ) * i) / n, nx: -1, nz: 0 });
      arc(R.x - side - fillet, edgeZ + fillet, 0, -Math.PI / 2);
      path.push(...plan.airportOutlineRound(deckIn, 0.25, side + fillet));
      arc(R.x + side + fillet, edgeZ + fillet, -Math.PI / 2, -Math.PI);
      for (let i = 0, n = rows(0.25); i <= n; i++) path.push({ x: R.x + side, z: edgeZ + fillet + ((beachZ - edgeZ - fillet) * i) / n, nx: 1, nz: 0 });
      const start = fp.length / 3;
      let run = 0;
      path.forEach((p, i) => {
        if (i) run += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z);
        const strength = noise2(run * 0.45 + 3.1, 7.7),
          width = 0.16 + 0.2 * noise2(run * 1.3 + 11.3, 2.9),
          alpha = 0.72 * T.MathUtils.smoothstep(strength, 0.12, 0.4) * (0.45 + 0.55 * strength);
        for (const [o, a] of [[0, alpha], [0.45 * width, alpha], [width, 0]]) {
          fp.push(p.x + p.nx * o, WATER + 0.006, p.z + p.nz * o);
          fc.push(foamColour.r, foamColour.g, foamColour.b, a);
        }
      });
      for (let i = 0; i + 1 < path.length; i++)
        for (let k = 0; k < AIRPORT_FOAM_ROW - 1; k++) {
          const a = start + i * AIRPORT_FOAM_ROW + k,
            c = a + AIRPORT_FOAM_ROW;
          fi.push(a, c, c + 1, a, c + 1, a + 1);
        }
    }
    // The tropic island (plan.TROPIC): its tide line and the faint band beyond it, as the town's own
    // shore has them, through its shore stations (plan.tropicBearings) at the same widths of the
    // shore profile (plan.tropicShorePoint), wobbling as the town's tide line does along the shore
    // (TROPIC_TIDE: by the way round, not by the station, whose stations stand closer). Along its
    // rocky stretches the surf breaks round the stones as the airport's does: its strength wanders,
    // gone here and there for a short stretch.
    // Its rows come last in the index, from `tropicFoam` on, so the island takes its own foam away
    // with it when it is hidden (town-tropic's setShown draws the foam only up to there).
    const tropicFoam = fi.length;
    yield;
    tideRows(plan.tropicIsle, TROPIC_TIDE, { p: fp, c: fc, i: fi });
    yield;
    const foamGeometry = new T.BufferGeometry();
    foamGeometry.setAttribute('position', new T.Float32BufferAttribute(fp, 3));
    foamGeometry.setAttribute('color', new T.Float32BufferAttribute(fc, 4));
    foamGeometry.setIndex(fi);
    foamGeometry.computeVertexNormals();
    const foamMaterial = material('#ffffff', 'paint').clone();
    foamMaterial.vertexColors = true;
    foamMaterial.transparent = true;
    foamMaterial.opacity = 0.92;
    foamMaterial.depthWrite = false;
    foamMaterial.emissive.set('#ffffff');
    foamMaterial.emissiveIntensity = 0.2;
    const foam = new T.Mesh(foamGeometry, foamMaterial);
    foam.name = 'tide-foam';
    foam.renderOrder = 3;
    foam.userData.keepSeparate = true;
    foam.userData.tropicFoam = tropicFoam;
    land.add(foam);
    animated.push({
      object: foam,
      update(time, night) {
        foamMaterial.emissiveIntensity = 0.2 * (1 - 0.7 * night);
        foamMaterial.opacity = 0.92 + Math.sin(time * 0.7) * 0.06;
      },
    });
    // A few chunky, rounded boulders on the beach. They only turn about y, so their tops stay flat,
    // and brighten upwards; the batch's contact bake darkens their feet.
    yield;
    for (let i = 0; i < n; i++) {
      if (hash(i) >= 0.07) continue;
      const width = 0.6 + 1.6 * hash(i * 3 + 1),
        r = 0.26 + 0.18 * (0.5 + 0.5 * Math.sin(i * 17.1)),
        p = shorePoint(i, width, shoreHeight(width)),
        geometry = new T.IcosahedronGeometry(r, 1),
        position = geometry.getAttribute('position'),
        tint = new T.Color(i % 2 ? '#b9b6a2' : '#9da394'),
        tone = new Float32Array(position.count * 3);
      for (let k = 0; k < position.count; k++) {
        const v = 0.9 + 0.15 * T.MathUtils.smoothstep(position.getY(k), -r, r);
        tone.set([tint.r * v, tint.g * v, tint.b * v], k * 3);
      }
      geometry.setAttribute('color', new T.BufferAttribute(tone, 3));
      const stone = new T.Mesh(geometry, material('#ffffff', 'stone'));
      // Resting on the sand, then sunk by 35% of its half-height.
      stone.position.set(p[0], p[1] + 0.62 * r * (1 - 0.35), p[2]);
      stone.scale.set(1.35, 0.62, 1.05);
      stone.rotation.y = i * 0.93;
      stone.castShadow = stone.receiveShadow = true;
      land.add(stone);
    }
    return { foam };
  }
  return { buildTerrainSteps };
}
