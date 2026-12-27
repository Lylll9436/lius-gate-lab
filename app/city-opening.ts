import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createGulls, gullPresence } from './city-atmosphere';
import type { createCityInk } from './city-ink';
import { createStreetLighting } from './city-lighting';
import { createCityMaterials, type SurfaceKind } from './city-materials';
import { createIslandWater } from './city-water';
import { createBatch } from './town-batch';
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
 * The same for what may be seconds away, or never come (a file, on the line): the next slice comes
 * FAR_LOOK ms later, by a timer, in a hidden tab too. Looked at like the rest, it would wake a phone two
 * hundred times a second, and have a hidden tab, where every look is a fresh task, never rest at all.
 */
export const FAR = 'far';
const FAR_LOOK = 50;

/**
 * Once the page has drawn its own first frames, its glass panels with them (in a tab that draws none, at
 * once; and after 0.4 s at the latest): until then the GPU has its hands full, and whoever asks it for
 * something waits its turn, for up to a tenth of a second.
 */
export function pageDrawn(then: () => void) {
  if (document.hidden) return then();
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    then();
  };
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(tell, 120))));
  window.setTimeout(tell, 400);
}
/** Some milliseconds from now, for waiting on the browser or the GPU (in a hidden tab, whose timers sleep, a fresh task). */
export const moment = (ms: number) => (document.hidden ? nextTask() : new Promise<void>((resolve) => window.setTimeout(resolve, ms)));

type Slices = { aside?: Steps; pause?: () => Promise<number>; stop?: () => boolean; spent?: (ms: number) => void };
/**
 * Runs stepwise work to its end, a slice a task, and gives what it made. `aside` is other stepwise
 * work that mostly waits (the rehearsal): it goes first in every slice, until it has to wait. `pause`
 * gives each slice its task and says when it must end (performance.now()); by default a fresh task and
 * SLICE ms. `stop` leaves the work off, before a slice: the rest of it is given then, to go on from
 * there, unless it came to its end before. `spent` is told how long each slice took (ms).
 */
export async function inSlices<R>(steps: Steps<R>, options?: Slices & { stop?: undefined }): Promise<R>;
export async function inSlices<R>(steps: Steps<R>, options: Slices): Promise<R | Steps<R>>;
export async function inSlices<R>(steps: Steps<R>, options: Slices = {}): Promise<R | Steps<R>> {
  const { pause = () => nextTask().then(() => performance.now() + SLICE), stop, spent } = options;
  let { aside } = options;
  for (;;) {
    const until = await pause();
    if (stop?.()) return steps;
    const from = performance.now();
    while (aside && performance.now() < until) {
      const step = aside.next();
      if (step.done) aside = undefined;
      else if (step.value === WAITING) break;
    }
    let step;
    do step = steps.next();
    while (!step.done && step.value !== WAITING && step.value !== FAR && performance.now() < until);
    spent?.(performance.now() - from);
    if (step.done) return step.value;
    // (While other work goes on beside it, the wait keeps to that one's pace.)
    if (step.value === FAR && !aside) await new Promise<void>((resolve) => window.setTimeout(resolve, FAR_LOOK));
    else if (step.value === FAR || step.value === WAITING) await moment(4);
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
 * How long a look at the GPU goes without an answer before the browser is asked outright (ms). For Chrome
 * doesn't always say that a program is linked or a fence passed. While its GPU process has its hands full
 * (other windows draw, or a weak graphics card can't keep up with the page's own frames), a canvas that
 * isn't on the page goes untold, for minutes. A round trip to that process (gl.getError) brings the answer,
 * but the page stands still until the GPU has got that far: so it is asked late, and seldom, as it may truly
 * be at work (a slow phone's first visit takes up to half a second over a program or a draw). Only when two
 * asks have brought what no look had said is nothing looked at any more: what comes next is asked outright
 * as it is drawn, as it would be without all this.
 */
const PATIENCE = 600;
/**
 * How long the GPU is waited for (ms): all the waits that keep the town from the page together
 * (countWaits), and before and after them any time without an answer. Then, too, nothing is looked at.
 */
const LONGEST_WAIT = 8000;
/**
 * What a renderer's waits have come to: how much longer its GPU is waited for (0: everything counts as
 * ready), whether they add up, when it was last looked at; when it was last asked outright, how long that
 * held the page, and how many asks have brought an answer.
 */
const waits = new WeakMap<T.WebGLRenderer, { left: number; together: boolean; looked: number; asked: number; held: number; brought: number }>();
/** From now on the waits for the GPU add up (`together`: the town is built, and only they keep it from the page), or are counted afresh, each by itself (it is there, and the browser may well say again). */
export function countWaits(renderer: T.WebGLRenderer, together: boolean) {
  const { left = 1, ...asks } = (together && waits.get(renderer)) || { asked: 0, held: 0, brought: 0 };
  waits.set(renderer, { ...asks, left: left > 0 ? LONGEST_WAIT : 0, together, looked: 0 });
}
/** Whether a wait for the GPU is over, to be asked now and then, in a task of its own each time: `look` says yes, or it has gone on for `limit` ms, or the GPU is waited for no longer. */
function waited(renderer: T.WebGLRenderer, what: 'program' | 'fence', look: () => boolean, limit = Infinity, patience = PATIENCE) {
  if (!waits.has(renderer)) countWaits(renderer, false);
  const began = performance.now();
  let asked = false;
  waits.get(renderer)!.looked = began;
  return () => {
    const its = waits.get(renderer)!,
      yes = look(),
      now = performance.now(),
      silent = now - Math.max(began, its.asked);
    // (A long time between two looks is no waiting: the page had other work, or slept.)
    if (its.left > 0) its.left = yes && !its.together ? LONGEST_WAIT : its.left - Math.min(now - its.looked, 100);
    its.looked = now;
    // (What an ask brought about a program is seen by the next look; about a fence, some frames later.)
    if (asked && yes) its.brought++;
    if (what === 'program') asked = false;
    if (its.brought > 1) its.left = 0;
    if (yes || its.left <= 0 || now - began > limit) return true;
    // (Asked by whichever of the waits under way comes to it first, once for all of them; and never for
    // more than a fifth of the time.)
    if (silent > Math.max(its.brought ? PATIENCE : patience, 4 * its.held)) {
      renderer.getContext().getError();
      its.asked = performance.now();
      its.held = its.asked - now;
      asked = true;
    }
    return false;
  };
}

/**
 * Whether the GPU has done all it has been given so far (or `limit` ms have passed), to be asked now
 * and then, in a task of its own each time: the page never blocks on it as it would in a frame drawn at
 * once. In WebKit it does. Whatever the page asks there, and to set the fence is to ask, is answered in its
 * turn, once the GPU's process has got through all it was given before, and the page stands still until
 * then: about a tenth of a second after something drawn for the first time, whose pipeline is made then.
 * But a pipeline waits for every shader still being compiled, on a first visit for seconds; so there the
 * rehearsal draws nothing before they all are.
 */
export function gpuDone(renderer: T.WebGLRenderer, limit = 3000, patience?: number) {
  const gl = renderer.getContext() as WebGL2RenderingContext,
    sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0),
    // (Anything but a plain "not yet": a lost context, or the one given back since, answers null.)
    over = waited(renderer, 'fence', () => !sync || gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.UNSIGNALED, limit, patience);
  let done = false;
  gl.flush();
  return () => {
    if (!done && over()) {
      gl.deleteSync(sync);
      done = true;
    }
    return done;
  };
}

/**
 * The same as steps, which only wait. What needs an answer from the GPU, or room to hand it more, would
 * otherwise hold the page up until it is through with all it has: on a first visit, when it makes its
 * pipelines at each first draw, for as long as a second.
 */
export function* gpuThrough(renderer: T.WebGLRenderer, limit?: number, patience?: number): Steps {
  const through = gpuDone(renderer, limit, patience);
  while (!through()) yield WAITING;
}

/** How long a file is waited for (ms). The town's code, five times as much as the zoo's, came over the same line just before: what takes longer than this is not coming. */
const LONGEST_ARRIVAL = 20000;
/** The same for what comes over the line (a file): done once it is here; failed as it failed, or once it has been waited for long enough (LONGEST_ARRIVAL). */
export function* arrival(coming: Promise<unknown>): Steps {
  let end: { error?: unknown } | undefined,
    left = LONGEST_ARRIVAL,
    looked = performance.now();
  coming.then(
    () => (end = {}),
    (error) => (end = { error }),
  );
  while (!end) {
    const now = performance.now();
    // (A long time between two looks is no waiting: the page had other work, or slept.)
    left -= Math.min(now - looked, 100);
    looked = now;
    if (left < 0) throw new Error(`A file has not come in ${LONGEST_ARRIVAL / 1000} s.`);
    yield FAR;
  }
  if ('error' in end) throw end.error;
}

/** three's program, as far as this needs it: whether the browser has linked it, and its uniforms and attributes, asked for at its first use (which waits for the link). */
type Program = { id: number; isReady: () => boolean | null; getUniforms: () => unknown; getAttributes: () => unknown };
/** The programs looked up already (programsReady). */
const known = new WeakSet<Program>();
/** The programs the renderer has been asked for so far. */
const programsOf = (renderer: T.WebGLRenderer) => [...((renderer.info.programs ?? []) as unknown as Program[])];
/** The first of `these` whose program the browser has linked, as soon as there is one (or any of them, once the GPU is waited for no longer). */
function* firstLinked<X>(renderer: T.WebGLRenderer, these: readonly X[], programOf: (x: X) => Program | undefined): Steps<X> {
  // (One asked for in a context lost since has nothing left to link: null, for good.)
  const linked = () => these.find((x) => programOf(x)?.isReady() !== false),
    over = waited(renderer, 'program', () => !!linked());
  while (!over()) yield WAITING;
  return linked() ?? these[0];
}
/**
 * Programs made ready to draw with (`among`, or every one the renderer has been asked for): as soon as
 * the browser has linked one (in the background where it can), its uniforms and attributes are looked
 * up, one program a step. Drawn with straight away instead, each would hold the main thread until its
 * link is done. While the town is on screen (`drawing`) the queue holds its frames as well, so each look
 * waits until the GPU is through with the last one (or for a frame or two, where it never quite is).
 */
export function* programsReady(renderer: T.WebGLRenderer, drawing = false, among?: readonly Program[]): Steps {
  // (A lost context links nothing; three asks for every program again once it is back.)
  while (!renderer.getContext().isContextLost()) {
    const left = (among ?? programsOf(renderer)).filter((p) => !known.has(p));
    if (!left.length) return;
    const program = yield* firstLinked(renderer, left, (p) => p);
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
    },
    // Whether the lights are in a material's shader. (three keeps any other to the program it is first drawn with.)
    takesLight = (material: T.Material) => material instanceof T.MeshStandardMaterial || material instanceof T.ShadowMaterial || (material instanceof T.ShaderMaterial && material.lights),
    // The program a material was last asked for, or drawn with.
    programOf = (material: T.Material) => (renderer.properties.get(material) as { currentProgram?: Program }).currentProgram,
    // What has been drawn so far: with each program, the makes of mesh. (A context given back has new programs.)
    drawn = new WeakMap<Program, Set<string>>(),
    makesDrawn = (program: Program) => {
      const makes = drawn.get(program) ?? new Set<string>();
      drawn.set(program, makes);
      return makes;
    },
    // What tells meshes apart for the GPU, whose pipelines are made for one: the form of their vertices, and how they are laid over the picture.
    makeOf = ({ geometry, material }: T.Mesh) => {
      const { transparent, blending } = material as T.Material;
      return Object.entries(geometry.attributes).map(([name, a]) => [name, a.itemSize, a.normalized, a.array.constructor.name].join()).sort().concat(`${transparent}`, `${blending}`).join(' ');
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
    for (const mesh of meshes) {
      const program = programOf(mesh.material as T.Material);
      if (program) makesDrawn(program).add(makeOf(mesh));
    }
  }
  return {
    /**
     * Those of the meshes that take no light and have never been drawn, hidden as they are so far. Drawn once
     * (materials, then buffers), they have the one program they will ever need, whatever the lights do.
     */
    undrawn: (roots: readonly T.Object3D[]) => meshesOf(roots, true).filter(({ material }) => !takesLight(material as T.Material) && !programOf(material as T.Material)),
    /**
     * Each material's program asked for (three finds the rehearsal's, or has the browser compile it
     * in the background), one a step. `lit` asks for those in other lights than the scene's, which it
     * sets for each call only: of the materials that take light (undrawn: the others). After a program
     * the browser has to compile, the GPU's own time for it (and for all it had to do before). It gives
     * the materials' programs.
     */
    *materials(roots: readonly T.Object3D[], all = false, lit?: (compile: () => void) => void): Steps<Map<T.Material, Program>> {
      const programs = new Map<T.Material, Program>(),
        seen = new Set<T.Material>(),
        count = () => renderer.info.programs?.length ?? 0;
      for (const mesh of meshesOf(roots, all)) {
        const material = mesh.material as T.Material,
          compile = () => ink.apart(() => renderer.compile(mesh, lens, scene));
        if (seen.has(material)) continue;
        seen.add(material);
        if (lit && !takesLight(material)) continue;
        if (lost()) break;
        const before = count();
        if (lit) lit(compile);
        else compile();
        programs.set(material, programOf(material)!);
        yield;
        if (count() > before) yield* gpuThrough(renderer, 250);
      }
      return programs;
    },
    /** The meshes' vertex data and textures handed to the GPU, a few megabytes a step, by drawing them into a few pixels (so the GPU makes its pipelines for them too). */
    *buffers(roots: readonly T.Object3D[], all = false): Steps {
      const given = new Set<T.BufferGeometry>();
      let bytes = 0,
        share: T.Mesh[] = [],
        before = () => true;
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
        // (Never more than two shares under way.)
        while (!before()) yield WAITING;
        before = gpuDone(renderer, 250);
      }
      if (share.length && !lost()) draw(share);
    },
    /**
     * What takes light under `roots`, drawn with all its programs in the lights that `lit` sets for it (as for
     * materials), unseen. The GPU makes its pipeline for a program, and for each make of mesh drawn with it, only
     * as it first draws with it, and holds every frame until it has: on a first visit for some 50 to 100 ms each.
     * So one of each, one at a time, each once the GPU is through with the one before and a frame has come (which
     * it holds up, should the browser not say when it is through); as long as that takes no time (it kept them
     * from an earlier visit), two and then four; `out` hears as they go out, and as they are through. Whether it
     * came to its end: until a look finds nothing left that was never drawn so (an island may have joined the
     * town meanwhile), or the context is lost.
     */
    *firstDraws(roots: readonly T.Object3D[], lit: (draw: () => void) => void, out: (is: boolean) => void): Steps<boolean> {
      for (let share = 1, slow = false, told = true; ; ) {
        const programs = yield* this.materials(roots, true, lit),
          left = new Map<string, { program: Program; make: string; mesh: T.Mesh }>();
        yield* programsReady(renderer, true, [...new Set(programs.values())]);
        if (lost()) return false;
        // (Of those alike the first one found, which is the town's own: Inspect's copy may be gone by its turn.)
        for (const mesh of meshesOf(roots, true)) {
          const program = programs.get(mesh.material as T.Material),
            make = makeOf(mesh);
          if (program && !makesDrawn(program).has(make) && !left.has(program.id + make)) left.set(program.id + make, { program, make, mesh });
        }
        if (!left.size) return true;
        for (const due = [...left.values()]; due.length; ) {
          const now = due.splice(0, share),
            from = performance.now();
          out(true);
          lit(() => draw(now.map(({ mesh }) => mesh)));
          for (const { program, make } of now) makesDrawn(program).add(make);
          const through = told ? gpuDone(renderer, 1000) : () => true;
          let framed = false;
          requestAnimationFrame(() => (framed = true));
          do yield WAITING;
          while (!through() || !(framed || document.hidden));
          out(false);
          const took = performance.now() - from;
          slow ||= took > 40;
          told &&= took < 1000;
          share = slow ? 1 : Math.min(4, 2 * share);
          if (lost()) return false;
        }
      }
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
 * where the town's first frame would have waited for each in turn. As each is there its box is drawn,
 * into a few pixels, shadow and all, so the GPU's pipelines are made too, one at a time, with the page's
 * own frames between two. And before the first of them, while the GPU has nothing to do yet, `bake` is
 * called, which bakes the town's studio light: its shaders are asked for first, and are there first.
 * (In WebKit the light and the boxes wait until every shader is there: gpuDone says why.)
 * What the village misses is only compiled later (createWarmUp's materials); nothing depends on its
 * list being whole.
 *
 * Stepwise work that soon only waits (inSlices' `aside`). It gives what clears the village away, for
 * when the town's own materials have their programs.
 */
export function* rehearse(renderer: T.WebGLRenderer, ink: Ink, light: { night: number; shadows: number }, bake: () => void): Steps<() => void> {
  const village = new T.Scene(),
    library = createCityMaterials(),
    lens = new T.OrthographicCamera(-20, 20, 20, -20, -50, 50),
    // (A view with nothing in it: only the shadow map is drawn for it.)
    past = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    // The studio light as the shaders know it (its layout, a 256 px cube's), before there is one.
    studio = new T.Texture({ width: 768, height: 1024 } as unknown as HTMLImageElement),
    // (Nothing to ask a lost context for: three asks for every program again once it is back.)
    lost = () => renderer.getContext().isContextLost(),
    // Whether a fence holds the page (gpuDone): in WebKit, on an iPhone the engine of every browser, which names
    // its maker in all of them. (The idle callback it lacks, by which breathe goes, is on its way. A browser
    // wrongly taken for WebKit only bakes a little later on a first visit; WebKit not known by this would
    // stand still there for seconds.)
    holds = navigator.vendor.startsWith('Apple'),
    ask = (...what: Parameters<T.WebGLRenderer['compile']>) => {
      if (!lost()) ink.apart(() => renderer.compile(...what));
    },
    draw = (camera: T.Camera, shadows: boolean) => {
      const { needsUpdate } = renderer.shadowMap;
      renderer.shadowMap.needsUpdate = shadows;
      if (!lost()) ink.apart(() => renderer.render(village, camera));
      renderer.shadowMap.needsUpdate = needsUpdate;
    };
  past.position.y = 5000;
  // (The one thing three asks the GPU in the middle of a first draw: asked before there is one.)
  renderer.capabilities.getMaxAnisotropy();
  yield;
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
  // (And the pool's water, a see-through copy of the library's.)
  const pool = library.material('#ffffff', 'water').clone();
  Object.assign(pool, { transparent: true, depthWrite: false });
  for (const surface of [...REHEARSED.map((kind) => library.material('#ffffff', kind)), pool]) {
    const house = new T.Mesh(new T.BoxGeometry(1, 1, 1), surface);
    house.castShadow = true;
    houses.add(house);
    yield;
  }
  yield* createBatch(ctx).batchSteps(houses, { contact: 'none' });
  // What the town leaves out of its batches: a clock's glass and iron hands; and in copies of the
  // library's, which leave its patches behind, a lamp's glass and the surf (alpha on its vertices).
  const lampGlass = library.material('#ffffff', 'glass').clone(),
    foam = library.material('#ffffff', 'paint').clone();
  Object.assign(foam, { vertexColors: true, transparent: true, depthWrite: false });
  for (const surface of [library.material('#ffffff', 'glass'), library.material('#ffffff', 'iron'), lampGlass, foam])
    houses.add(new T.Mesh(new T.BoxGeometry().setAttribute('color', new T.BufferAttribute(new Float32Array(24 * 4), 4)), surface));
  const sea = createIslandWater(WATER, -0.5),
    gulls = createGulls(1);
  village.add(houses, sea.bottom, sea.mesh);
  if (gullPresence(light.night, 0) > 0.001) village.add(gulls.object);
  const lanterns = createStreetLighting(village, Array.from({ length: lanternsLit() }, () => new T.Mesh()), { shadows: light.shadows, shadowSize: 16 });
  lanterns.update(light.night, false);
  yield;

  // Each program asked for, one a step: the browser compiles and links them side by side. The shadow
  // pass's own first (three's depth material, drawn in no fog, its far side out).
  const depth = new T.Mesh(new T.BoxGeometry(), new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.BackSide })),
    { fog } = village;
  village.fog = null;
  ask(depth, lens, village);
  village.fog = fog;
  yield;
  const first = programsOf(renderer),
    asked = new Set<T.Material>(),
    meshes: T.Mesh[] = [];
  village.traverse((o) => {
    if (o instanceof T.Mesh) meshes.push(o);
  });
  for (const mesh of meshes) {
    mesh.visible = false;
    if (asked.has(mesh.material as T.Material)) continue;
    asked.add(mesh.material as T.Material);
    ask(mesh, lens, village);
    yield;
  }
  yield* ink.prepare();
  yield;

  // (Where a fence holds the page, every program so far, not the light's own alone.)
  yield* programsReady(renderer, false, holds ? undefined : first);
  if (!lost()) bake();
  // (The one long task here: a slow phone's first visit takes nearly two seconds over it.)
  yield* gpuThrough(renderer, 3000, 2000);
  // A shadow drawn, a plain stone box's: three stays with the program of the first it draws, and one with
  // a picture on it would take another.
  const plain = new T.Mesh(depth.geometry, library.material('#ffffff', 'stone'));
  plain.castShadow = true;
  village.add(plain);
  draw(past, true);
  village.remove(plain);
  yield;
  yield* gpuThrough(renderer);
  // The village drawn, each mesh as soon as its program is there.
  const undrawn = new Set(meshes),
    programOf = (mesh: T.Mesh) => (renderer.properties.get(mesh.material) as { currentProgram?: Program }).currentProgram;
  while (undrawn.size && !lost()) {
    const mesh = yield* firstLinked(renderer, [...undrawn], programOf);
    undrawn.delete(mesh);
    mesh.visible = true;
    draw(lens, false);
    mesh.visible = false;
    yield;
    yield* gpuThrough(renderer);
  }
  yield* programsReady(renderer);
  return () => {
    village.traverse((o) => {
      if (o instanceof T.Mesh) o.geometry.dispose();
    });
    for (const mesh of [depth, backdrop]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const copy of [pool, lampGlass, foam]) copy.dispose();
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
