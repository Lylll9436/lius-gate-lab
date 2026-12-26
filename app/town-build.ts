import * as T from 'three';
import { createCityMaterials } from './city-materials';
import { animateResident, createDog, createResident, pedalRider, seatRider } from './city-people';
import { buildings, type BuildingId } from './city-data';
import * as plan from './town-plan';
import type { XZ } from './town-plan';
import type { Season } from './glasgow-sun';
import {
  palette,
  hash,
  bandstandAt,
  WATER,
  finish,
  type Steps,
  type TownContext,
} from './town-shared';
import { createKit } from './town-kit';
import { createBatch } from './town-batch';
import { mergeLampGlass } from './town-lamps';
import { createNature } from './town-nature';
import { createProps } from './town-props';
import { addAirportShallows, buildGroundMasksSteps, createGround } from './town-ground';
import { createStreets } from './town-streets';
import { createHarbour } from './town-harbour';
import { createHomes } from './town-homes';
import { createResidence } from './town-residence';
import { createAirport } from './town-airport';
import { createSkyIsland } from './town-sky';
import { createSkyGarden } from './town-sky-garden';
import { createSkyVilla } from './town-sky-villa';
import { createTropicIsland, tropicGroundAt, type TropicIsland } from './town-tropic';
import { createSde4, type Sde4Build } from './town-sde4';
import { createTropicGarden, tropicGardenSite } from './town-tropic-garden';
import { placeFilipSteps } from './tropic-figure';
import { createCuyLand, worldGround } from './cuy-land';
import { createBuildings } from './town-buildings';
import { createMovers } from './town-movers';
import { createCountry } from './town-country';
export { palette } from './town-shared';
export { treeLook, heatherLook } from './town-nature';
export { MASK_EXTENT, MASK_SIZE, AIRPORT_SHALLOWS, addAirportShallows } from './town-ground';
export { BALLOON, followDrift } from './town-movers';
export { TROPIC_EXTENT, TROPIC_SEEN, type TropicIsland } from './town-tropic';

/**
 * The town itself: terrain, streets, ten buildings, trees, street furniture, the harbour, the
 * lighthouse, the airport's island, the sky island, the tropic island and the things that move.
 * Everything is procedural and merged into a few draw calls per surface family.
 *
 * This file assembles the town; each part lives in its own module:
 * - town-plan.ts: the layout every part reads (sites, streets, planting, the herd, the flock,
 *   the traffic signals, their timing and the rules of the road the tram and the cyclist keep,
 *   and the street life's paths: the cyclist's lane, the dog walk, the ducks and the bike rack);
 * - town-shared.ts: the palette, hash and noise, the plaza, bandstand, crane and paddock layout,
 *   the water level, and TownContext (the material library, season, land group, lamps, clocks
 *   and animated parts of one build);
 * - town-kit.ts: the primitives (boxes, cylinders, roofs, windows, doors, quoins, plinths,
 *   chimneys), lamp glass and groundY;
 * - town-ground.ts: the island, the shore and its foam, and the baked ground masks;
 * - town-streets.ts: the ring road, pavements and avenues, and the plaza with its pool;
 * - town-nature.ts: trees, hedges, beds, topiary, heather and thistles, and their seasons;
 * - town-props.ts: benches, cycle hoops, lamps, the traffic signals, the phone box, bins, the
 *   bandstand, the notice board, the crane, the picnic and the Wellington statue;
 * - town-harbour.ts: the pier, the harbour with its moorings and beach details, and the lighthouse;
 * - town-homes.ts: the three members' homes in their terrace row, and the cottages;
 * - town-residence.ts: the Visiting PhD Residence at the row's north end;
 * - town-airport.ts: the airport's island off the north shore (its deck, armour, runway, apron and
 *   the road and causeway out to it, in its own group, `airportLand`) and its Departures Hall;
 * - town-sky.ts: the sky island off the north-west headland (its lawn, paths and garden, the rock
 *   under it and its coping, in its own groups under `sky.root`);
 * - town-sky-garden.ts: the sky island's garden kit (its short falls and their cloud puffs, clouds,
 *   floating rocks, tea table, telescope, garden lamps and urns), which town-sky places;
 * - town-sky-villa.ts: the red-brick villa on the sky island (its shell, `sky.shell`);
 * - town-tropic.ts: the tropic island off the south shore (its lawn, beach, walks and rocks,
 *   in its own group, `tropicLand`, its shallows in the ground masks and its tide line in the
 *   shore's foam; setShown takes the whole island away and brings it back: its ground, its building,
 *   its garden and Filip, with its shallows and foam);
 * - town-sde4.ts: the cartoon of NUS SDE4 on the tropic island, a model (model 'tropic') whose root
 *   stands at the island's middle, so it builds in the island's own frame;
 * - town-tropic-garden.ts: the tropic island's garden (its rain trees, palms, frangipani, shrub beds
 *   and fans, the round plaza before SDE4's door, the café set and the veranda desk), in a group of
 *   its own in the island's frame;
 * - tropic-figure.ts and tropic-figure-look.ts: Filip Biljecki's figure (his look on the shared rig,
 *   figure-rig.ts) and his day on the island: the desk, the call and coffee;
 * - cuy-plan.ts and cuy-land.ts: the cuy island off the east shore, CUY Lab's open zoo: its plan (its
 *   coast, water, terraces and walks, in its own frame) and its ground, in its own group, `cuyLand`,
 *   with its shallows and its own foam; setShown takes the whole island away and brings it back;
 * - cuy-zoo.ts: all that stands on it: cuy-house.ts (the zoo's house, a model (model 'zoo') whose root
 *   stands at the island's middle), cuy-built.ts (the gate, the bridges, the lamps, the macaws' pergola),
 *   cuy-town.ts (the cuys' town), cuy-plants.ts, cuy-animals.ts with cuy-herd.ts (the cuys' day) and
 *   cuy-figure-look.ts with cuy-figure.ts (Matias Quintana and his day). It is the one part of the town
 *   that comes in a file of its own (fetchZoo);
 * - town-buildings.ts: the gate, the Town Hall, the studio and the archive;
 * - town-movers.ts: the balloon, the tram, the boat and the bicycle;
 * - town-country.ts: the Highland herd and its paddock, the sheep, the standing stones and the
 *   ducks on the gate's pool;
 * - town-batch.ts: batchSteps() (batch() at once), which merges each group by surface family, bakes
 *   contact and eave shade into it and packs its vertices.
 * - town-lamps.ts: the glass of the lamps that stand still, one mesh.
 * Each module's create* factory takes the build's TownContext (and the kit, planting or props
 * it uses) and returns its builders. All factories run before the terrain and make no material
 * or object themselves except the props' one shared lantern glass, so everything keeps its
 * creation order (three breaks ties between equal-depth draws by id). New parts go in the
 * module of their kind, with one call in the Assembly below. Page code imports none of
 * these: they load behind the dynamic imports in page.tsx (check-pages sees to it).
 */

export type Model = {
  root: T.Group;
  shell: T.Group;
  fade: T.MeshStandardMaterial[];
  center: T.Vector3;
  /** Invisible box for pointer picking, set by the scene: the broad phase (see pickTarget in city-scene). */
  hit?: T.Mesh;
};
export type Walker = { root: T.Group; loop: XZ[]; distance: number; speed: number };
/**
 * The sky island: a place of its own, not one of the town's models (it floats 10.5 up, so the
 * models' rules, framing and Inspect do not fit it). Everything of it hangs under `root`, which the
 * scene picks, rings, shades and hides as one: `land` its deck (the lawn, the paths and what stands
 * on them; what of the garden hangs in the air rides on pivots of its own in the animated list),
 * `rock` its underside (the rock and the coping), and `shell` its villa, in the villa's own frame
 * (front +z, y 0 the deck's level); and, after them, Alison's figure (her root, 'alison', town-sky's
 * alison()), which goes about the garden.
 */
export type SkyIsland = { root: T.Group; land: T.Group; rock: T.Group; shell: T.Group };

/**
 * A neighbour island left out of the town as it goes up and built after the town is on screen (the
 * opening view hides them all, so no visitor should wait for one): `build` is its stepwise work, out
 * of the town and unseen, and gives what the town then takes in. They are built one at a time, each
 * to its end, in the list's order (each window pane claims a night time of its own, so an island built
 * out of turn would have a few panes go out a moment earlier or later than it does now). A new
 * neighbour island is one more LaterId, one more entry in buildTownInSteps' `later` (its groups made by
 * generators, its moving parts in a context of its own) and one more in city-scene's `neighbours`.
 * The first two fill what time the browser and the GPU leave idle as the town opens; one that `waits` is
 * not begun before the town shows. `code` fetches what of its code is not in the town's own file: that
 * has to be there before it is built.
 */
export type LaterId = 'sky-island' | 'tropic-island' | 'cuy-island';
export type LaterPlace = { id: LaterId; waits?: boolean; code?: () => Promise<void>; build: () => Steps<PlaceBuilt> };
/**
 * What an island hands the town once it is built and batched: its groups, for the town's own
 * (`city`); its moving parts, for the town's `animated`; and its building, where that is one of the
 * town's models.
 */
export type PlaceBuilt = { groups: T.Object3D[]; animated: TownContext['animated']; model?: Model };

type TownOptions = {
  library?: ReturnType<typeof createCityMaterials>;
  /** Which season the trees wear (blossom, autumn tones); summer, all green, by default. */
  season?: Season;
  /** Leave the neighbour islands out, to be built after the town is on screen (the town's `later`). */
  later?: boolean;
};
export type Town = ReturnType<typeof buildTown>;

/** The zoo's own code (cuy-zoo), once it is here. */
let zoo: typeof import('./cuy-zoo') | undefined, fetching: Promise<void> | undefined;
/**
 * Fetches it, before the zoo is built (one of the neighbour islands, or in a town built all at once): once,
 * and where the line drops it, once more a second later. That is under another address: Safari keeps a file
 * that failed as failed under its own, and never asks for it again. (Its own is the one of the preload that
 * the build puts into the page with the import. Safari lists no file that was cut half way among the page's
 * requests.)
 */
export const fetchZoo = () =>
  (fetching ??= import('./cuy-zoo')
    .catch(async (error) => {
      const file = document.querySelector<HTMLLinkElement>('link[href*="/cuy-zoo"]');
      if (!file) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return import(/* @vite-ignore */ `${file.href}?again`) as Promise<typeof import('./cuy-zoo')>;
    })
    .then((code) => void (zoo = code)));

/** The whole town at once, its neighbour islands in it (the checks, and anything that cannot wait), when the zoo's code is here (fetchZoo). */
export function buildTown(options: TownOptions = {}) {
  return finish(buildTownInSteps(options));
}

/**
 * The town in phases: it stops after each one, yielding the phase's name (the checks hold some of
 * them to a time limit of their own). Run to the end, it returns the same town as buildTown.
 */
export function* buildTownInPhases(options: TownOptions = {}) {
  const steps = buildTownInSteps(options);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (step.value) yield step.value;
  }
}

/**
 * The town in steps of a few milliseconds each (town-shared's Steps; at a phase's end its step yields
 * the phase's name), so the page can hand the main thread back to the browser all through it instead
 * of freezing for the whole build, or for any one phase of it. The order in which things are made
 * never changes with it, nor a vertex of what is made.
 */
export function* buildTownInSteps(options: TownOptions = {}) {
  const library = options.library || createCityMaterials();
  const season = options.season ?? 'summer';
  const material = library.material;
  const city = new T.Group(),
    land = new T.Group(),
    // The airport's ground: its own group, built and batched in its own phases, never in the land's.
    airportLand = new T.Group(),
    // The sky island, likewise: its groups under one root.
    sky: SkyIsland = { root: new T.Group(), land: new T.Group(), rock: new T.Group(), shell: new T.Group() },
    // The tropic island's ground, as the airport's: its own group, built and batched in its own phases.
    tropicLand = new T.Group(),
    // The cuy island's, likewise.
    cuyLand = new T.Group();
  city.name = 'town';
  land.name = 'land';
  airportLand.name = 'airport-land';
  sky.root.name = 'sky-island';
  sky.root.userData.buildingId = 'sky-island';
  sky.land.name = 'sky-land';
  sky.rock.name = 'sky-rock';
  sky.shell.name = 'sky-villa';
  sky.root.add(sky.land, sky.rock, sky.shell);
  tropicLand.name = 'tropic-land';
  cuyLand.name = 'cuy-land';
  city.add(land, airportLand);
  // (Built later, they join the town when they stand.)
  if (!options.later) city.add(sky.root, tropicLand, cuyLand);
  const lamps: TownContext['lamps'] = [],
    clocks: { hour: T.Object3D; minute: T.Object3D }[] = [],
    animated: TownContext['animated'] = [];
  const ctx: TownContext = { library, material, season, land, lamps, clocks, animated },
    // Each neighbour island's own context where it is built later: its moving parts must not move (the
    // frame loop is running by then) before it is batched.
    apart = (): TownContext => (options.later ? { ...ctx, animated: [] } : ctx),
    skyCtx = apart(),
    tropicCtx = apart(),
    cuyCtx = apart();
  yield;
  const kit = createKit(ctx), nature = createNature(ctx, kit), props = createProps(ctx, kit);
  yield;
  const { buildTerrainSteps } = createGround(ctx);
  const { buildStreetsSteps } = createStreets(ctx, kit, nature);
  const { pierAndHarbourSteps, lighthouseSteps } = createHarbour(ctx, kit, props);
  const { buildTerraceSteps, buildCottageSteps } = createHomes(ctx, kit, nature);
  const { buildResidenceSteps } = createResidence(ctx, kit, nature, props);
  const { airportGroundSteps, buildAirportSteps } = createAirport(ctx, kit, props, nature);
  const skyGarden = createSkyGarden(skyCtx, kit, props, nature);
  const skyIsland = createSkyIsland(skyCtx, props, nature, skyGarden);
  const { buildSkyVillaSteps } = createSkyVilla(skyCtx, kit, props, nature);
  const tropicIsland = createTropicIsland(tropicCtx);
  const { buildSde4Steps } = createSde4(tropicCtx, kit, props, nature);
  const tropicGarden = createTropicGarden(tropicCtx, kit);
  const cuyGrounds = createCuyLand(cuyCtx);
  const cuyZoo = plan.once(() => {
    if (!zoo) throw new Error('The zoo is built before its code is here (fetchZoo).');
    return zoo.createCuyZoo(cuyCtx);
  });
  const { buildGateSteps, buildHallSteps, buildStudioSteps, buildArchiveSteps } = createBuildings(ctx, kit, nature, props);
  const { hotAirBalloon, buildTramSteps, buildBoatSteps, buildPlaneSteps, bicycle } = createMovers(ctx, kit);
  const { highlandPaddockSteps, blackfaceSheep, standingStoneRingSteps, pondDucks } = createCountry(ctx, kit);
  const { batchSteps, windows } = createBatch(ctx);
  yield;
  /**
   * A figure batched part by part (the body, each hip and knee, each arm, and each prop a figure
   * holds: every child of its root on its own, and every joint in a child on its own), so its joints
   * still bend.
   */
  function* batchFigure(root: T.Object3D): Steps {
    for (const part of root.children) {
      const joints = part.children.filter((o) => o instanceof T.Group);
      for (const joint of joints) {
        part.remove(joint);
        yield* batchSteps(joint as T.Group, { contact: 'none' });
      }
      yield* batchSteps(part as T.Group, { contact: 'none' });
      if (joints.length) part.add(...joints);
      yield;
    }
  }
  /** The moving parts of `entries` that are not batched already, each on its own. */
  function* batchMoving(entries: TownContext['animated']): Steps {
    for (const entry of entries)
      if (!entry.object.userData.prebatched && (entry.object.children.length > 1 || entry.object.children.some((c) => c instanceof T.Mesh)))
        yield* batchSteps(entry.object, { contact: 'none' });
  }
  const { box } = kit, { tree, flowerBed, moorlandSteps } = nature, { bench, cycleHoop, lamp, trafficSignals, phoneBox, bin, pavilionSteps, memoryBoard, craneSteps, picnic, wellingtonSteps } = props;
  /**
   * The herd answers the pointer as the Corner park does (its label; a click opens Life, where
   * the Highland-cow outing lives) through an invisible box under the park's own hit box. The
   * herd stays out of the park group, so the park's selection ring still traces only the park.
   */
  function herdHit(parkHit: T.Mesh) {
    const P = plan.paddock;
    const hit = new T.Mesh(new T.BoxGeometry(P.w + 0.4, 1.6, P.d + 0.4), parkHit.material);
    hit.name = 'herd-hit';
    hit.position.set(P.x - parkHit.position.x, 0.8 - parkHit.position.y, P.z - parkHit.position.z);
    hit.userData.placeId = 'corner-park';
    parkHit.add(hit);
  }

  /** A building's root and its empty shell where the plan puts it, not in the town yet. */
  function modelAt(id: BuildingId): Model {
    const site = plan.sites[id],
      root = new T.Group(),
      shell = new T.Group();
    root.add(shell);
    root.position.set(site.x, 0, site.z);
    root.rotation.y = site.rotation;
    root.userData.buildingId = id;
    root.name = 'building-' + id;
    return { root, shell, fade: [], center: new T.Vector3(site.x, 0, site.z) };
  }

  /* ---------------------------------------------------------------- */
  /* The neighbour islands, in parts                                    */
  /* ---------------------------------------------------------------- */
  /**
   * The sky island in parts. The town built at once runs each in its own place in the town's order;
   * built later, they follow one another (`later`, below).
   */
  let alison: T.Object3D | undefined;
  const skyParts = {
    /** Its deck, its villa in the shell's own frame on it, and Alison in her chair at tea. */
    *ground(): Steps {
      yield* skyIsland.skyGroundSteps(sky.land);
      const site = plan.sites['sky-island'];
      sky.shell.position.set(site.x, site.y ?? 0, site.z);
      sky.shell.rotation.y = site.rotation;
      yield* buildSkyVillaSteps(sky.shell, site);
      alison = yield* skyIsland.alisonSteps(sky.root);
    },
    /** The rock under it, sculpted from a distance grid (tens of ms). */
    *rock(): Steps {
      yield* skyIsland.skyUndersideSteps(sky.rock);
    },
    /**
     * Contact shade from its own lawn for what stands on it; none for its underside, where every
     * height is below the lawn (it would all bake to the darkest foot). And Alison, part by part as
     * the town's figures are, so her joints still bend and her props still come and go.
     */
    *batch(): Steps {
      yield* batchSteps(sky.land, { floor: plan.skyTop });
      yield* batchSteps(sky.rock, { contact: 'none' });
      yield* batchFigure(alison!);
    },
    /** Its villa, on its deck. */
    *batchVilla(): Steps {
      yield* batchSteps(sky.shell, { place: 'sky-island', floor: plan.skyTop });
    },
  };
  /**
   * The tropic island in parts, likewise. `tropic`, which shows and hides it whole, is made in the
   * town's own build either way (below, with the terrain's foam and masks): hidden before the island is
   * built, its tide line is left out of the town's foam, and everything of it is hidden as it is built.
   */
  let sde4: Sde4Build | undefined, filip: T.Object3D | undefined;
  const tropicGardenGroup = new T.Group(),
    filipGroup = new T.Group();
  tropicGardenGroup.name = 'tropic-garden';
  filipGroup.name = 'tropic-figure';
  for (const g of [tropicGardenGroup, filipGroup]) g.position.set(plan.TROPIC.x, 0, plan.TROPIC.z);
  const tropicParts = {
    /** Its lawn, beach, walks and rocks, and its shallows baked into the masks' G (its tide line is in the shore's foam already). */
    *ground(): Steps {
      yield* tropicIsland.tropicGroundSteps(tropic);
    },
    /**
     * Its building, SDE4, in the island's own frame (its root is at the island's middle), its podium's
     * top 0.12 over the island's level terrace (SDE4_AT). It goes and comes with the island (setShown).
     */
    *building(shell: T.Group): Steps {
      sde4 = yield* buildSde4Steps(shell);
    },
    /**
     * Its garden and Filip, round SDE4 (its plan: tropicGardenSite), each in a group of its own in the
     * island's frame (at its middle, unturned), handed to the island so they go and come with it;
     * Filip one entry in the animated list, batched part by part with the island's ground.
     */
    *garden(): Steps {
      yield* tropicGarden.tropicGardenSteps(tropicGardenGroup, tropicGardenSite(sde4!, tropicLand));
      yield;
      filip = (yield* placeFilipSteps(tropicCtx, filipGroup)).root;
      tropic.join(tropicGardenGroup, filipGroup);
    },
    /** Contact shade from its own lawn (plan.tropicTop), not the sea; Filip part by part, as Alison. */
    *batch(): Steps {
      yield* batchSteps(tropicLand, { floor: plan.tropicTop });
      yield* batchSteps(tropicGardenGroup, { floor: tropicGroundAt });
      yield* batchFigure(filip!);
    },
    /**
     * Its building, on its terrace, last of the buildings: its panes' night lights claim their times
     * after every other building's, so none of theirs moves.
     */
    *batchBuilding(shell: T.Group): Steps {
      yield* batchSteps(shell, { windows: 'campus', place: 'tropic-island', floor: plan.tropicTop });
    },
  };
  /**
   * The cuy island in parts, likewise: `cuy`, made in the town's own build either way, shows and hides
   * it whole, its shallows and its own tide line with it.
   */
  let keeper: T.Group[] = [];
  const cuyGarden = new T.Group(),
    cuyFigures = new T.Group();
  cuyGarden.name = 'cuy-garden';
  cuyFigures.name = 'cuy-figures';
  for (const g of [cuyGarden, cuyFigures]) g.position.set(plan.sites['cuy-island'].x, 0, plan.sites['cuy-island'].z);
  const cuyParts = {
    /** Its three landscapes, terraces, walks, walls, rocks and water, its tide line, and its shallows baked into the masks' G. */
    *ground(): Steps {
      yield* cuyGrounds.cuyGroundSteps(cuy);
    },
    /** The zoo's house, in the island's own frame (its root is at the island's middle). It goes and comes with the island. */
    *building(shell: T.Group): Steps {
      yield* cuyZoo().cuyHouseSteps(shell);
    },
    /**
     * All else that stands on it: the zoo, and its keeper, each in a group of its own in the island's
     * frame, handed to the island so they go and come with it.
     */
    *garden(): Steps {
      keeper = yield* cuyZoo().cuyZooSteps(cuyGarden, cuyFigures);
      cuy.join(cuyGarden, cuyFigures);
    },
    /** Contact shade from its own terraces and beaches (cuy-land's worldGround), not the sea. */
    *batch(): Steps {
      yield* batchSteps(cuyLand, { floor: worldGround });
    },
    /**
     * The zoo, whose cuys' houses have panes, and then its house, after every other building: so none of
     * the others' night lights moves. The keeper part by part, as Alison and Filip.
     */
    *batchGarden(): Steps {
      yield* batchSteps(cuyGarden, { floor: worldGround });
      for (const figure of keeper) yield* batchFigure(figure);
    },
    *batchBuilding(shell: T.Group): Steps {
      yield* batchSteps(shell, { windows: 'villa', place: 'cuy-island', floor: worldGround });
    },
  };

  /* ---------------------------------------------------------------- */
  /* Assembly                                                          */
  /* ---------------------------------------------------------------- */
  const { foam } = yield* buildTerrainSteps();
  yield 'terrain';
  yield* buildStreetsSteps();
  yield 'streets';
  const lampSpecs = plan.lampPlan();
  for (const spec of lampSpecs) {
    lamp(land, spec.x, spec.z);
    yield;
  }
  const trees = plan.plantingPlan();
  yield;
  // Ground shade, shallows and the town lawn, shared by every ground material (and later the sea).
  const groundMasks = yield* buildGroundMasksSteps(trees, lampSpecs);
  library.bakeUniforms.groundMasks.value = groundMasks;
  yield 'ground masks';
  // The airport's own faint shallows, in G (a phase of its own).
  addAirportShallows(groundMasks);
  yield 'airport shallows';
  const parkGroup = new T.Group();
  parkGroup.name = 'corner-park';
  parkGroup.userData.parkSelection = true;
  city.add(parkGroup);
  // Each tree's spin, tone and season accent come from its id, so a tree left out of the plan
  // (the one the paddock took) does not change the look of every tree planted after it.
  for (const spec of trees) {
    const inPark = Math.abs(spec.x - plan.park.x) < plan.park.w / 2 + 0.2 && Math.abs(spec.z - plan.park.z) < plan.park.d / 2 + 0.2;
    tree(inPark ? parkGroup : land, spec, Number(spec.id.slice(5)));
    yield;
  }
  yield 'trees';
  // The corner park, a raised plot: a bevelled turf slab (top 0.10) inside stone edging that opens
  // on the ring side, a gravel strip along that side with spurs to the bandstand and to the ring's
  // inner pavement (z 13.05), then the bandstand, beds and board on the turf, benches and bin on the strip.
  {
    const P = plan.park,
      EDGE = 0.18,
      OPEN = 0.6;
    box(parkGroup, P.x, 0.05, P.z, P.w - 2 * EDGE, 0.1, P.d - 2 * EDGE, palette.grassLight, 'grass', { bevel: 0.04 });
    const edging = (x: number, z: number, w: number, d: number) => box(parkGroup, x, 0.08, z, w, 0.16, d, palette.kerb, 'stone');
    edging(P.x, P.z - P.d / 2 + EDGE / 2, P.w, EDGE);
    for (const s of [-1, 1]) {
      edging(P.x + s * (P.w / 2 - EDGE / 2), P.z, EDGE, P.d - 2 * EDGE);
      edging(P.x + s * (OPEN + P.w / 2) / 2, P.z + P.d / 2 - EDGE / 2, P.w / 2 - OPEN, EDGE);
    }
    const gravel = (g: T.Object3D, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const m = box(g, x, y, z, w, h, d, palette.path, 'gravel');
      m.userData.noShadow = true;
      return m;
    };
    gravel(parkGroup, P.x, 0.115, P.z + P.d / 2 - 0.55, P.w - 0.6, 0.03, 0.7);
    gravel(parkGroup, P.x, 0.115, P.z + 1.625, 0.8, 0.03, 0.45); // to the bandstand plinth (z 10.6 to 11.05)
    // To the ring's inner pavement: it starts under the strip, so no grass shows between them.
    gravel(land, P.x, 0.05, 12.35, 2 * OPEN, 0.1, 1.4);
    yield;
    yield* pavilionSteps(parkGroup, bandstandAt()[0], 0.1, bandstandAt()[1]);
    memoryBoard(parkGroup, P.x + P.w / 2 - 1.0, 0.1, P.z + 1.6, -0.6);
    // At z + 2.1 the benches' back legs stay on the strip.
    bench(parkGroup, P.x - 2.6, 0.13, P.z + 2.1, Math.PI);
    bench(parkGroup, P.x + 1.4, 0.13, P.z + 2.1, Math.PI);
    flowerBed(parkGroup, P.x - 2.8, 0.1, P.z - 1.4, 1.6, 0.7, 7);
    flowerBed(parkGroup, P.x + 2.6, 0.1, P.z - 1.2, 1.4, 0.7, 19);
    bin(parkGroup, P.x + 3.3, 0.13, P.z + 2.2);
  }
  yield;
  picnic(parkGroup);
  yield;
  // Plaza furniture.
  phoneBox(land, plan.phoneBoxSpot[0], plan.levels.plaza, plan.phoneBoxSpot[1], -0.6);
  yield;
  bin(land, 0.9, plan.levels.plaza, 4.9);
  bin(land, -4.9, plan.levels.plaza, 0.9);
  // Traffic signals at the three ring junctions; their lenses follow town time (plan.signalState).
  trafficSignals(land);
  yield;
  // Terrace gardens: a flower bed in each gap between the three homes, standing on the lawn (y 0).
  for (const [side, seed] of [[-0.5, 41], [0.5, 43]] as const)
    flowerBed(land, plan.terraceRow.x + 0.4, 0, plan.terraceRow.z + side * plan.terraceRow.spacing, 1.4, 0.8, seed);
  yield;
  for (const c of plan.cottages) yield* buildCottageSteps(land, c);
  yield* craneSteps(land, plan.reservedPlot.x, plan.reservedPlot.z);
  yield* pierAndHarbourSteps(land);
  yield* lighthouseSteps(land);
  yield* moorlandSteps(land, trees);
  for (const [i, spec] of plan.flock.entries()) {
    blackfaceSheep(land, spec, i);
    yield;
  }
  yield* standingStoneRingSteps(land);
  yield 'park, harbour and moorland';
  // The statue's bronze is sculpted from distance grids (tens of ms), so it is a phase of its own.
  yield* wellingtonSteps(land);
  yield 'the Wellington statue';
  hotAirBalloon(city);
  yield;
  yield* highlandPaddockSteps(land);
  yield 'park, harbour and landmarks';
  // The airport's island, its road and causeway (the Departures Hall is a building, below).
  yield* airportGroundSteps(airportLand);
  yield 'airport ground';
  // The handles of the islands on the sea (setShown), whether they are built now or later.
  const tropic = tropicIsland.tropicHandle(tropicLand, { foam, masks: groundMasks }),
    cuy = cuyGrounds.cuyHandle(cuyLand, { foam, masks: groundMasks });
  if (!options.later) {
    yield* skyParts.ground();
    yield 'sky ground';
    yield* skyParts.rock();
    yield 'sky rock';
    // (The buildings of the islands on the sea are models, built with the town's below.)
    yield* tropicParts.ground();
    yield 'tropic ground';
    yield* cuyParts.ground();
    yield 'cuy ground';
  }

  const models = new Map<BuildingId, Model>();
  for (const b of buildings) {
    // The sky island is no model: it is built in groups of its own. And a later island's building
    // comes with its island.
    if (b.model === 'sky' || ((b.model === 'tropic' || b.model === 'zoo') && options.later)) continue;
    const site = plan.sites[b.id],
      m = modelAt(b.id),
      { shell } = m;
    city.add(m.root);
    if (b.model === 'gate') yield* buildGateSteps(shell);
    else if (b.model === 'hall') yield* buildHallSteps(shell, site);
    else if (b.model === 'studio') yield* buildStudioSteps(shell, site);
    else if (b.model === 'archive') yield* buildArchiveSteps(shell, site);
    else if (b.model === 'residence') yield* buildResidenceSteps(shell, site);
    else if (b.model === 'airport') yield* buildAirportSteps(shell, site);
    else if (b.model === 'tropic') yield* tropicParts.building(shell);
    else if (b.model === 'zoo') yield* cuyParts.building(shell);
    else yield* buildTerraceSteps(shell, site, b.variant ?? 'villa', b.id === 'pengyuan-liu' ? 0 : b.id === 'yunlong-liu' ? 1 : 2);
    models.set(b.id, m);
    yield;
  }
  if (!options.later) {
    tropic.join(models.get('tropic-island')!.root);
    cuy.join(models.get('cuy-island')!.root);
  }

  // People: seven residents on the pavements of the ring.
  const walkers: Walker[] = [];
  for (let i = 0; i < 7; i++) {
    const root = createResident(i, material);
    yield;
    city.add(root);
    const inner = i % 2 === 0;
    walkers.push({
      root,
      loop: plan.walkLoop(inner ? 1.62 : -1.62),
      distance: i * 13.7 + 4,
      speed: (inner ? 0.85 : -0.85) * (0.85 + hash(i + 3) * 0.3),
    });
  }
  // A dog walker and a Border collie on the open lawn east of the corner park: a generic
  // townsperson in muted clothes and a flat cap. Every 15 s they stop for 4 while the dog sniffs
  // and wags faster; the walker's hand on the dog's side is held forward, as if on a lead (a lead
  // itself would be too thin to draw). Both pose from town time, so reduced motion holds them.
  yield;
  const dogWalk = new T.Group(),
    dogWalker = createResident(7, material, { coat: '#7a6a52', legs: '#3a4654', hair: '#8c8577', scarf: '#c4a878' });
  yield;
  const dog = createDog(material);
  dogWalk.name = 'dog-walk';
  dogWalk.userData.prebatched = true; // batched with the walkers below, not by the animated loop
  dogWalk.add(dogWalker, dog);
  city.add(dogWalk);
  {
    const head = dog.getObjectByName('dog-head')!,
      tail = dog.getObjectByName('dog-tail')!,
      leadArm = dogWalker.getObjectByName('arm-left')!; // the -x arm: the dog's side
    let last = 0,
      lastS = 0,
      wag = 0;
    const update = (time: number) => {
      // Clamped steps absorb jumps in time; paused, time stands still and so does everything.
      const dt = Math.min(0.1, Math.max(0, time - last)),
        pose = plan.dogWalkPose(time),
        { walker: w, dog: d } = pose;
      last = time;
      animateResident(dogWalker, Math.abs(pose.s - lastS), dt, dt === 0);
      lastS = pose.s;
      dogWalker.position.set(w.x, plan.terrainHeight(w.x, w.z) - dogWalker.userData.sole, w.z);
      dogWalker.rotation.y = w.heading;
      leadArm.rotation.x = -0.45;
      dog.position.set(d.x, plan.terrainHeight(d.x, d.z) + 0.012 * Math.abs(Math.sin(pose.s * 26)) * (1 - pose.sniff), d.z);
      dog.rotation.y = d.heading;
      head.rotation.x = 0.55 * pose.sniff; // nose down while they stand
      // The wag's phase adds up, so its speed (6 rad/s walking, 10 standing) changes without a jump.
      wag += dt * (6 + 4 * pose.sniff);
      tail.rotation.y = 0.5 * Math.sin(wag);
    };
    update(0);
    animated.push({ object: dogWalk, update });
  }
  yield;
  // A cyclist on the ring, keeping left on its outer side a signal cycle ahead of the tram: a generic
  // rider in an oat jacket and a slate helmet on a red bike with a front lamp (a dot the frame
  // loop lights at night). The bike, the body and the arms are one rigid rig; the legs pedal.
  const cyclist = new T.Group(),
    rig = new T.Group(),
    rider = createResident(8, material, { coat: '#cdb48d', legs: '#3a4654', hair: '#7d91a5', scarf: '#f5efe0' });
  cyclist.name = 'cyclist';
  cyclist.userData.prebatched = true; // batched with the people below
  cyclist.add(rig);
  city.add(cyclist);
  const bike = bicycle(rig, palette.redDoor, { lamp: true });
  cyclist.add(rider);
  rider.position.set(0, 0.05, -0.1);
  const riderJoints = seatRider(rider);
  cyclist.updateMatrixWorld(true);
  for (const part of [bike, rider.getObjectByName('body')!, rider.getObjectByName('arm-left')!, rider.getObjectByName('arm-right')!])
    for (const mesh of part.children.filter((o) => o instanceof T.Mesh)) rig.attach(mesh);
  for (const hip of riderJoints.hips) cyclist.attach(hip);
  bike.removeFromParent();
  rider.removeFromParent();
  {
    const update = (time: number) => {
      const p = plan.cyclistPose(time);
      cyclist.position.set(p.x, plan.levels.road, p.z);
      cyclist.rotation.set(0, p.heading, p.lean); // the lean is about the bike's own axis, into the turn
      pedalRider(riderJoints, p.crank);
    };
    update(0);
    animated.push({ object: cyclist, update });
  }
  yield;
  // Three ducks on the gate's pool; the animated list's batching makes each one mesh.
  pondDucks(city);
  yield;
  // The bike rack at the Research Studio's entrance: two hoops on its apron and a bike on each, front
  // to the plaza, their frames leaning on the hoops. Two, not three: three bikes by the studio of a
  // three-member group would read as theirs. The rack joins the studio's shell, so it batches,
  // rings and inspects with the building (built in the town instead, it would punch holes in the
  // studio's selection ring wherever it stands in front of the apron).
  {
    const rack = new T.Group(),
      { x, y, hoops, parked } = plan.bikeRack,
      studio = models.get('research-studio')!;
    city.add(rack);
    hoops.forEach((z, i) => {
      cycleHoop(rack, x, y, z);
      if (!parked.includes(i)) return;
      const bike = bicycle(rack, i === 0 ? palette.greenDoor : palette.tramCream, { basket: i === 1 });
      bike.position.set(x + 0.025, y, z + 0.1);
      bike.rotation.set(0, -Math.PI / 2, 0.07); // the top tube rests on the hoop's bow
    });
    studio.shell.attach(rack);
  }
  yield;
  const tram = yield* buildTramSteps();
  city.add(tram);
  yield;
  const boat = yield* buildBoatSteps();
  city.add(boat);
  yield;
  // The plane, parked on its stand: nose east, its forward door at the jet bridge (the frame loop
  // poses it there too, beside the tram and the boat).
  const plane = yield* buildPlaneSteps();
  plane.position.set(plan.STAND.x, plan.AIRSIDE, plan.STAND.z);
  plane.rotation.y = plan.STAND.heading;
  city.add(plane);
  yield 'buildings and vehicles';
  if (!options.later) {
    city.add(tropicGardenGroup, filipGroup);
    yield* tropicParts.garden();
    yield 'tropic garden';
    city.add(cuyGarden, cuyFigures);
    yield* cuyParts.garden();
    yield 'cuy garden';
  }

  /* ---------------------------------------------------------------- */
  /* Static batching by surface family                                 */
  /* ---------------------------------------------------------------- */
  city.updateMatrixWorld(true);
  yield* batchSteps(land);
  yield 'batch land';
  // Contact shade from the airport's own deck and causeway, not the sea under them.
  yield* batchSteps(airportLand, { floor: plan.deckHeight });
  yield 'batch airport';
  if (!options.later) {
    yield* skyParts.batch();
    yield 'batch sky';
    yield* tropicParts.batch();
    yield 'batch tropic';
    yield* cuyParts.batch();
    yield 'batch cuy';
  }
  yield* batchSteps(parkGroup);
  yield 'batch park';
  // Each glass pane carries its own night light in aWindow (batch() draws it; see town-batch.ts).
  for (const [id, m] of models) {
    // (The buildings of the neighbours on the sea are batched last of all, below.)
    if (id === 'tropic-island' || id === 'cuy-island') continue;
    const windows = id === 'town-hall' || id === 'city-archive' || id === 'airport' ? 'civic' : id === 'research-studio' ? 'studio' : id === 'visiting-phd' ? 'residence' : 'home';
    // The airport stands on its deck (0.4 up), so its contact shade starts there.
    yield* batchSteps(m.shell, { windows, place: id, floor: id === 'airport' ? plan.deckHeight : undefined });
    // (Its ground's phase is 'batch airport'.)
    yield id === 'airport' ? 'batch departures hall' : `batch ${id}`;
  }
  if (!options.later) {
    yield* skyParts.batchVilla();
    yield 'batch sky villa';
    yield* tropicParts.batchBuilding(models.get('tropic-island')!.shell);
    yield 'batch tropic building';
    yield* cuyParts.batchGarden();
    yield 'batch cuy garden';
    yield* cuyParts.batchBuilding(models.get('cuy-island')!.shell);
    yield 'batch cuy building';
  }
  for (const walker of walkers) yield* batchFigure(walker.root);
  yield* batchFigure(dogWalker);
  yield* batchFigure(cyclist);
  for (const name of ['dog-head', 'dog-tail']) yield* batchSteps(dog.getObjectByName(name)!, { contact: 'none' });
  yield* batchSteps(dog, { contact: 'none' });
  yield* batchSteps(tram, { contact: 'local', localFloor: 0, windows: 'vehicle' });
  yield* batchSteps(boat, { contact: 'none', windows: 'vehicle' });
  yield* batchSteps(plane, { contact: 'none', windows: 'vehicle' });
  yield* batchMoving(animated);
  city.updateMatrixWorld(true);
  yield* mergeLampGlass(city, [land, airportLand], lamps, new Set(animated.map((entry) => entry.object)));

  const parkHit = new T.Mesh(new T.BoxGeometry(plan.park.w, 2.2, plan.park.d), new T.MeshBasicMaterial({ visible: false }));
  parkHit.position.set(plan.park.x, 1.1, plan.park.z);
  parkHit.userData.placeId = 'corner-park';
  city.add(parkHit);
  herdHit(parkHit);

  /**
   * The neighbour islands still to be built (none, when the town was built at once with them in it).
   * Each part finds what it would have found in the town's own order: an island stands on nothing of
   * the town's, and its panes claim their night times after every one of the town's.
   */
  const later: LaterPlace[] = options.later
    ? [
        {
          id: 'sky-island',
          *build() {
            yield* skyParts.ground();
            yield* skyParts.rock();
            sky.root.updateMatrixWorld(true);
            yield* skyParts.batch();
            yield* skyParts.batchVilla();
            yield* batchMoving(skyCtx.animated);
            return { groups: [sky.root], animated: skyCtx.animated };
          },
        },
        {
          id: 'tropic-island',
          *build() {
            const model = modelAt('tropic-island'),
              groups = [tropicLand, model.root, tropicGardenGroup, filipGroup];
            yield* tropicParts.ground();
            yield* tropicParts.building(model.shell);
            tropic.join(model.root);
            yield* tropicParts.garden();
            for (const g of groups) g.updateMatrixWorld(true);
            yield* tropicParts.batch();
            yield* tropicParts.batchBuilding(model.shell);
            yield* batchMoving(tropicCtx.animated);
            return { groups, animated: tropicCtx.animated, model };
          },
        },
        {
          id: 'cuy-island',
          waits: true,
          code: fetchZoo,
          *build() {
            const model = modelAt('cuy-island'),
              groups = [cuyLand, model.root, cuyGarden, cuyFigures];
            yield* cuyParts.ground();
            yield* cuyParts.building(model.shell);
            cuy.join(model.root);
            yield* cuyParts.garden();
            for (const g of groups) g.updateMatrixWorld(true);
            yield* cuyParts.batch();
            yield* cuyParts.batchGarden();
            yield* cuyParts.batchBuilding(model.shell);
            yield* batchMoving(cuyCtx.animated);
            return { groups, animated: cuyCtx.animated, model };
          },
        },
      ]
    : [];

  return {
    city,
    land,
    airportLand,
    sky,
    tropicLand,
    tropic,
    cuyLand,
    cuy,
    // The neighbours on the sea by their places (each one's land: setShown), as the scene shows and hides them.
    sea: new Map<BuildingId, TropicIsland>([['tropic-island', tropic], ['cuy-island', cuy]]),
    later,
    // SDE4's plan and height as built (town-sde4's Sde4Build; none until it is, if it is built later), and
    // the garden's and Filip's groups.
    get tropicSde4() {
      return sde4;
    },
    tropicGarden: tropicGardenGroup,
    filip: filipGroup,
    cuyGarden,
    cuyFigures,
    models,
    walkers,
    tram,
    boat,
    plane,
    lamps,
    clocks,
    windows,
    animated,
    parkGroup,
    parkHit,
    waterLevel: WATER,
    groundMasks,
    materialLibrary: library,
    disposeMaterials: options.library ? () => {} : library.dispose,
  };
}
