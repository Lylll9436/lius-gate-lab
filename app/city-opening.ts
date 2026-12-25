import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createGulls, gullPresence } from './city-atmosphere';
import type { createCityInk } from './city-ink';
import { createStreetLighting } from './city-lighting';
import { createCityMaterials, type SurfaceKind } from './city-materials';
import { createIslandWater } from './city-water';
import { createBatchSteps } from './town-batch-steps';
import { nextTask } from './next-task';
import * as plan from './town-plan';
import { WATER, type Steps, type TownContext } from './town-shared';

/*
 * How the town opens without holding the page up. Everything heavy is stepwise work (town-shared's
 * Steps), run in slices of a few milliseconds, a fresh task between two, so a scroll, a click or a
 * frame of the page never waits for more than one slice:
 * - the build itself (inSlices drives town-build's buildTownInSteps);
 * - the shaders: the ones the first frame needs are compiled from the very start, in the browser's
 *   background, by a rehearsal of the town (rehearse), while the town is still being built;
 * - the GPU's share (createWarmUp): each material's program asked for, then the vertex data handed
 *   over a few megabytes a step, so the first frame the visitor sees finds everything there;
 * - and, once the town is on screen, the neighbour islands the same way (city-scene's raiseIslands),
 *   in the time the frames leave (breathe).
 */

/** The longest a slice goes on taking steps (ms). A step runs to its end, so a slice may last one step longer. */
const SLICE = 7;
/**
 * What a step yields when it has nothing to do but wait (for the browser to link a shader, for other
 * stepwise work to get there): the slice ends with it, and the next one comes a few milliseconds later.
 */
export const WAITING = 'waiting';

/**
 * Once the page has drawn its own first frames (in a tab that draws none, at once; and after a quarter
 * of a second at the latest): until then the GPU has its hands full with them, and whoever asks it for
 * something waits its turn.
 */
export function pageDrawn(then: () => void) {
  if (document.hidden) return then();
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    then();
  };
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(tell)));
  window.setTimeout(tell, 250);
}
/** Some milliseconds from now, for waiting on the browser or the GPU (in a hidden tab, whose timers sleep, a fresh task). */
export const moment = (ms: number) => (document.hidden ? nextTask() : new Promise<void>((resolve) => window.setTimeout(resolve, ms)));

/**
 * Runs stepwise work to its end, a slice a task, and gives what it made. `aside` is other stepwise
 * work that mostly waits (the rehearsal): it goes first in every slice, until it has to wait. `pause`
 * gives each slice its task and says when it must end (performance.now()); by default a fresh task and
 * SLICE ms. `stop` leaves the work off, before a slice (then nothing is given; run again, it goes on
 * from there). `spent` is told how long each slice took (ms).
 */
export async function inSlices<R>(
  steps: Steps<R>,
  options: { aside?: Steps; pause?: () => Promise<number>; stop?: () => boolean; spent?: (ms: number) => void } = {},
): Promise<R | undefined> {
  const { pause = () => nextTask().then(() => performance.now() + SLICE), stop, spent } = options;
  let { aside } = options;
  for (;;) {
    const until = await pause();
    if (stop?.()) return undefined;
    const from = performance.now();
    while (aside && performance.now() < until) {
      const step = aside.next();
      if (step.done) aside = undefined;
      else if (step.value === WAITING) break;
    }
    let step;
    do step = steps.next();
    while (!step.done && step.value !== WAITING && performance.now() < until);
    spent?.(performance.now() - from);
    if (step.done) return step.value;
    if (step.value === WAITING) await moment(4);
  }
}

/**
 * The next moment for a slice while the town is on screen, and when that slice must end: the time the
 * browser has left over before the next frame. Where the frames leave none (a slow machine), a slice all
 * the same after a frame or two, a third as long as it waited for its turn, so the work gets a quarter of
 * the time and never takes for ever (Safari, which doesn't tell what is left over, has a slice after every
 * frame). While `hurried` says the visitor waits for the work, a fresh task at once, the frames taking
 * their turn between two, and a slice twice as long as that turn took: a machine whose frames fill its
 * time gives the work two thirds of it. And in a hidden tab, where no frame is drawn (and idle time is
 * rationed), slice upon slice.
 */
export function breathe(hurried: () => boolean): Promise<number> {
  const asked = performance.now(),
    share = (of: number, least: number, most: number) => performance.now() + T.MathUtils.clamp(of * (performance.now() - asked), least, most);
  if (hurried() || document.hidden) return nextTask().then(() => share(2, SLICE, 40));
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback((idle) => resolve(idle.didTimeout ? share(1 / 3, 3, 12) : performance.now() + T.MathUtils.clamp(idle.timeRemaining() - 1, 3, SLICE)), { timeout: 24 });
      return;
    }
    const next = () => nextTask().then(() => resolve(performance.now() + SLICE));
    requestAnimationFrame(next);
    // (No frame comes once the tab is hidden.)
    window.setTimeout(next, 100);
  });
}

/**
 * Whether the GPU has done all it has been given so far (or `limit` ms have passed), to be asked now
 * and then, in a task of its own each time: the page never blocks on it as it would in a frame drawn at
 * once.
 */
export function gpuDone(renderer: T.WebGLRenderer, limit = 3000) {
  const gl = renderer.getContext() as WebGL2RenderingContext,
    end = performance.now() + limit;
  let sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return () => {
    if (sync && !gl.isContextLost() && performance.now() < end && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    gl.deleteSync(sync);
    sync = null;
    return true;
  };
}

/** three's program, as far as this needs it: whether the browser has linked it, and its uniforms and attributes, asked for at its first use (which waits for the link). */
type Program = { isReady: () => boolean; getUniforms: () => unknown; getAttributes: () => unknown };
/** The programs looked up already (programsReady). */
const known = new WeakSet<Program>();
/**
 * Every program the renderer has been asked for made ready to draw with: once the browser has linked
 * them all (in the background where it can), the uniforms and attributes of each are looked up, one a
 * step. Drawn with straight away instead, each would hold the main thread until its link is done; and
 * looked up while others are still being linked, it would wait for those before it in the queue. While
 * the town is on screen (`drawing`) the queue holds its frames as well, so each look waits until the
 * GPU is through with the last one (or for a frame or two, where it never quite is).
 */
export function* programsReady(renderer: T.WebGLRenderer, drawing = false): Steps {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // (A lost context links nothing; three asks for every program again once it is back.)
  while (!gl.isContextLost()) {
    const asked = ((renderer.info.programs ?? []) as unknown as Program[]).filter((p) => !known.has(p));
    if (!asked.length) return;
    if (!asked.every((p) => p.isReady())) {
      yield WAITING;
      continue;
    }
    for (const program of asked) {
      for (let look = 0; drawing && look < 2; look++) {
        const { frame } = renderer.info.render,
          through = gpuDone(renderer, 100);
        do yield WAITING;
        while (!through());
        if (renderer.info.render.frame === frame) break;
      }
      program.getUniforms();
      program.getAttributes();
      known.add(program);
      yield;
    }
  }
}

type Ink = ReturnType<typeof createCityInk>;

/** The layer a warm-up draws its share of the meshes on (the selection ring's masks use 31). */
const WARM_LAYER = 30;
/** How much vertex data one step of the warm-up hands the GPU, about (bytes). */
const WARM_BYTES = 2 * 1048576;
/**
 * Makes parts of `scene` ready for the GPU before they are first drawn, a step at a time, in the
 * scene's lights, fog and studio light as they stand. `roots` are the parts; `all` takes what is
 * hidden in them too (an island in the town but not shown yet), else only what shows.
 */
export function createWarmUp(renderer: T.WebGLRenderer, scene: T.Scene, ink: Ink) {
  // The town, wherever it stands, inside this lens; the one below looks past all of it.
  const lens = new T.OrthographicCamera(-500, 500, 500, -500, -500, 500),
    past = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  lens.updateMatrixWorld();
  past.position.y = 5000;
  past.updateMatrixWorld();
  const lost = () => renderer.getContext().isContextLost(),
    meshesOf = (roots: readonly T.Object3D[], all: boolean) => {
      const meshes: T.Mesh[] = [],
        take = (o: T.Object3D) => {
          if ((o instanceof T.Mesh || o instanceof T.Line) && (o.material as T.Material).visible) meshes.push(o as T.Mesh);
        };
      for (const root of roots)
        if (all) root.traverse(take);
        else root.traverseVisible(take);
      return meshes;
    };
  /** Draw `meshes` and nothing else, unseen, whatever of them is hidden. */
  function draw(meshes: T.Mesh[]) {
    const lights: T.Object3D[] = [],
      hidden = new Set<T.Object3D>(),
      shadows = renderer.shadowMap.needsUpdate;
    for (const mesh of meshes) {
      mesh.layers.enable(WARM_LAYER);
      for (let o: T.Object3D | null = mesh; o; o = o.parent) if (!o.visible) hidden.add(o);
    }
    // (The lights are asked for by layer too.)
    scene.traverse((o) => {
      if (o instanceof T.Light) lights.push(o);
    });
    for (const light of lights) light.layers.enable(WARM_LAYER);
    for (const o of hidden) o.visible = true;
    lens.layers.set(WARM_LAYER);
    renderer.shadowMap.needsUpdate = false;
    try {
      ink.apart(() => renderer.render(scene, lens));
    } finally {
      renderer.shadowMap.needsUpdate = shadows;
      lens.layers.set(0);
      for (const o of hidden) o.visible = false;
      for (const light of lights) light.layers.disable(WARM_LAYER);
      for (const mesh of meshes) mesh.layers.disable(WARM_LAYER);
    }
  }
  return {
    /**
     * Each material's program asked for (three finds the rehearsal's, or has the browser compile it
     * in the background), one a step. `lit` asks for those in other lights than the scene's, which it
     * sets for each call only: of the materials that take light, as three keeps the rest to whichever
     * program they were last asked for. A program the browser has to compile ends the slice: it takes
     * the GPU's own time as well.
     */
    *materials(roots: readonly T.Object3D[], all = false, lit?: (compile: () => void) => void): Steps {
      const seen = new Set<T.Material>(),
        count = () => renderer.info.programs?.length ?? 0;
      for (const mesh of meshesOf(roots, all)) {
        const material = mesh.material as T.Material,
          compile = () => ink.apart(() => renderer.compile(mesh, lens, scene));
        if (seen.has(material)) continue;
        seen.add(material);
        if (lit && !(material instanceof T.MeshStandardMaterial || material instanceof T.ShadowMaterial || (material instanceof T.ShaderMaterial && material.lights))) continue;
        if (lost()) return;
        const before = count();
        if (lit) lit(compile);
        else compile();
        yield count() > before ? WAITING : undefined;
      }
    },
    /** The meshes' vertex data and textures handed to the GPU, a few megabytes a step, by drawing them into a few pixels (so the GPU makes its pipelines for them too). */
    *buffers(roots: readonly T.Object3D[], all = false): Steps {
      const given = new Set<T.BufferGeometry>();
      let bytes = 0,
        share: T.Mesh[] = [];
      for (const mesh of meshesOf(roots, all)) {
        const { geometry } = mesh;
        if (!given.has(geometry)) {
          given.add(geometry);
          for (const a of [...Object.values(geometry.attributes), geometry.index]) bytes += a?.array.byteLength ?? 0;
          // (A pass over every vertex, which the first frame to cull or sort it would ask for.)
          if (!geometry.boundingSphere) {
            geometry.computeBoundingSphere();
            yield;
          }
        }
        share.push(mesh);
        if (bytes < WARM_BYTES) continue;
        if (lost()) return;
        draw(share);
        bytes = 0;
        share = [];
        yield;
      }
      if (share.length && !lost()) draw(share);
    },
    /** The shadow map drawn, the casters' first pass, and nothing else (in one go: it is only their draws). */
    shadows() {
      if (lost()) return;
      renderer.shadowMap.needsUpdate = true;
      ink.apart(() => renderer.render(scene, past));
    },
  };
}

/** The surfaces the town is batched in, one of each that has a program of its own (every other solid shares the stone's). */
const REHEARSED: SurfaceKind[] = ['stone', 'enamel', 'glass', 'grass', 'sand', 'paving', 'asphalt', 'gravel', 'water'];
/** How many of the plaza's lanterns shine (city-scene's litLanterns), as the plan has them: their number is in every lit shader. */
const lanternsLit = () => plan.lampPlan().filter((l) => Math.hypot(l.x, plan.terrainHeight(l.x, l.z) + 1.6, l.z) < 9.5).slice(0, 6).length;

/**
 * A rehearsal of the first frame, begun before the town is: a model village of a few boxes, one of
 * each surface, batched by the town's own batch in materials of its own from the town's library, on
 * the town's sea, in the lights the town will open in (`night`, 0 to 1; `shadows`: how many of its
 * lanterns cast one). Its shaders are the town's to the letter, so the renderer shares them when the
 * town asks for its own; and the browser compiles them in the background while the town is built,
 * where the town's first frame would have waited for each in turn. Then the village is drawn once,
 * into a few pixels, shadow and all, so the GPU's pipelines are made too. What it misses is only
 * compiled later (createWarmUp's materials); nothing depends on its list being whole.
 *
 * Stepwise work that soon only waits (inSlices' `aside`). It gives what clears the village away, for
 * when the town's own materials have their programs.
 */
export function* rehearse(renderer: T.WebGLRenderer, ink: Ink, light: { night: number; shadows: number }): Steps<() => void> {
  const village = new T.Scene(),
    library = createCityMaterials(),
    lens = new T.OrthographicCamera(-20, 20, 20, -20, -50, 50),
    // The studio light as the shaders know it (its layout, a 256 px cube's), before there is one.
    studio = new T.Texture({ width: 768, height: 1024 } as unknown as HTMLImageElement),
    // (Nothing to ask a lost context for: three asks for every program again once it is back.)
    ask = (...what: Parameters<T.WebGLRenderer['compile']>) => {
      if (!renderer.getContext().isContextLost()) ink.apart(() => renderer.compile(...what));
    };
  studio.mapping = T.CubeUVReflectionMapping;
  village.environment = studio;
  village.fog = new T.Fog('#ffffff', 72, 150);
  const sun = new T.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(16, 16);
  sun.position.set(0, 10, 10);
  village.add(sun, sun.target, new T.HemisphereLight());
  yield;

  // The studio light's own first, as they take the browser longest: its room, the plain box behind it
  // and the blur (made by the generator with the size of what it bakes: three keeps those to itself,
  // so if it ever names them otherwise the bake just compiles its own on the spot).
  const room = new RoomEnvironment(),
    cube = new T.PerspectiveCamera(90, 1, 0.1, 100),
    backdrop = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ side: T.BackSide, depthWrite: false, depthTest: false })),
    pmrem = new T.PMREMGenerator(renderer),
    inside = pmrem as unknown as { _setSize?: (size: number) => void; _allocateTargets?: () => T.WebGLRenderTarget; _blurMaterial?: T.ShaderMaterial; _lodPlanes?: T.BufferGeometry[] };
  ask(room, cube);
  yield;
  ask(backdrop, cube);
  if (inside._setSize && inside._allocateTargets) {
    inside._setSize(256);
    inside._allocateTargets().dispose();
    if (inside._blurMaterial && inside._lodPlanes?.[0]) ask(new T.Mesh(inside._lodPlanes[0], inside._blurMaterial), cube);
  }
  yield;

  // The village.
  const houses = new T.Group(),
    lamps: T.Mesh[] = [],
    ctx = { library, material: library.material, season: 'summer', land: houses, lamps, clocks: [], animated: [] } as TownContext;
  for (const kind of REHEARSED) {
    const house = new T.Mesh(new T.BoxGeometry(1, 1, 1), library.material('#ffffff', kind));
    house.castShadow = true;
    houses.add(house);
    yield;
  }
  yield* createBatchSteps(ctx).batchSteps(houses, { contact: 'none' });
  // What the town leaves out of its batches: a lamp's glass, a clock's iron hands, the surf (alpha on
  // its vertices).
  for (const kind of ['glass', 'iron'] as const) houses.add(new T.Mesh(new T.BoxGeometry(), library.material('#ffffff', kind)));
  const surf = new T.Mesh(new T.BoxGeometry(), library.material('#ffffff', 'paint').clone());
  Object.assign(surf.material, { vertexColors: true, transparent: true, depthWrite: false });
  surf.geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(24 * 4), 4));
  houses.add(surf);
  const sea = createIslandWater(WATER, -0.5),
    gulls = createGulls(1);
  village.add(houses, sea.bottom, sea.mesh);
  if (gullPresence(light.night, 0) > 0.001) village.add(gulls.object);
  const lanterns = createStreetLighting(village, Array.from({ length: lanternsLit() }, () => new T.Mesh()), { shadows: light.shadows, shadowSize: 16 });
  lanterns.update(light.night, false);
  yield;

  // Each program asked for, one a step: the browser compiles and links them side by side.
  const asked = new Set<T.Material>(),
    meshes: T.Mesh[] = [];
  village.traverse((o) => {
    if (o instanceof T.Mesh) meshes.push(o);
  });
  for (const mesh of meshes) {
    if (asked.has(mesh.material as T.Material)) continue;
    asked.add(mesh.material as T.Material);
    ask(mesh, lens, village);
    yield;
  }
  // The shadow pass's own (three's depth material, drawn in no fog, its far side out).
  const depth = new T.Mesh(new T.BoxGeometry(), new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.BackSide })),
    { fog } = village;
  village.fog = null;
  ask(depth, lens, village);
  village.fog = fog;
  yield;
  yield* ink.prepare();
  yield;

  yield* programsReady(renderer);
  // The village drawn, its shadow map with it.
  if (!renderer.getContext().isContextLost()) {
    const wanted = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = true;
    ink.apart(() => renderer.render(village, lens));
    renderer.shadowMap.needsUpdate = wanted;
  }
  yield;
  return () => {
    village.traverse((o) => {
      if (o instanceof T.Mesh) o.geometry.dispose();
    });
    for (const mesh of [depth, backdrop]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    (surf.material as T.Material).dispose();
    lanterns.dispose();
    sun.dispose();
    sea.dispose();
    gulls.dispose();
    studio.dispose();
    room.dispose();
    pmrem.dispose();
    library.dispose();
  };
}
