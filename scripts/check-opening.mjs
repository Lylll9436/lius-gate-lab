import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';

// The town opened as a visitor's browser opens it: the real createCity, from its first line to the last
// island, in a stand-in page with stand-in graphics, which draw nothing but answer as a browser's do:
// soon, only when asked outright, or never. Whatever the GPU, the tab or an island does on the way, the
// town comes, and what the visitor asks for meanwhile happens.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  output = path.join(root, 'work', 'opening-check'),
  load = (name) => import(pathToFileURL(path.join(output, name + '.mjs')).href);
await fs.mkdir(output, { recursive: true });
await fs.copyFile(path.join(root, 'content/lab.json'), path.join(output, 'lab.json'));
// Some modules hand one function each to the case at hand (`stand` below): the town's builder and the
// rehearsal, which can then be given another one, or one that fails; and the page's sky.
const stood = { 'town-build': 'buildTownInSteps', 'city-opening': 'rehearse', 'use-sky': 'useGlasgowSky' };
for (const file of await fs.readdir(path.join(root, 'app'))) {
  const [, name] = /^([\w-]+)\.tsx?$/.exec(file) ?? [];
  if (!name) continue;
  const { outputText } = ts.transpileModule(await fs.readFile(path.join(root, 'app', file), 'utf8'), {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }),
    // (React is the stand-in below, under which no icon is ever drawn.)
    code = outputText
      .replace(/import ({[^}]*}) from 'lucide-react'/, 'const $1 = {}')
      .replace(/(['"])react(\/jsx-runtime)?\1/g, "'./react.mjs'")
      .replace(/(['"])\.\/([\w-]+)\1/g, "'./$2.mjs'")
      .replace("'../content/lab.json'", "'./lab.json'");
  await fs.writeFile(path.join(output, stood[name] ? `${name}.own.mjs` : `${name}.mjs`), code);
}
for (const [name, given] of Object.entries(stood))
  await fs.writeFile(path.join(output, `${name}.mjs`), `import { ${given} as own } from './${name}.own.mjs';\nexport * from './${name}.own.mjs';\nexport const ${given} = (...given) => globalThis.stand.${given}(own, ...given);\n`);
await fs.writeFile(path.join(output, 'react.mjs'), 'export const { useState, useRef, useCallback, useEffect, useLayoutEffect, useSyncExternalStore, memo, jsx, jsxs, Fragment } = globalThis.react;');

/* ------------------------------------------------------------------ */
/* The page                                                             */
/* ------------------------------------------------------------------ */
// On a clock of its own, which only moves as the page waits for something, or asks for the time (`TICK`
// each time, about what a step of the town's build takes): minutes of waiting take no time here, and a
// case goes the same way on any machine.
const TICK = 0.25,
  FRAME = 16,
  { setImmediate: nextTurn } = globalThis,
  { log } = console,
  page = { clock: 0, turn: 0, tasks: 0, hidden: false, loaded: 0, busy: 0, jobs: new Set(), errors: [] };
// (What the town reports is for the case to judge; three's word that a context was lost, for nobody.)
console.log = () => {};
console.error = (error) => page.errors.push(error);
/** The moment a job is due: a timer once the page has `loaded`; a frame once the GPU has its hands free (`page.busy`); and in a tab put away no frame is drawn, and timers wake once a second. */
function due({ kind, at }) {
  if (kind === 'timer') return Math.max(page.loaded, page.hidden ? Math.ceil(at / 1000) * 1000 : at);
  if (page.hidden && kind !== 'task') return Infinity;
  return kind === 'frame' ? Math.max(page.busy, at) : at;
}
function later(kind, at, run) {
  const job = { kind, at, run };
  page.jobs.add(job);
  return job;
}
/** Lets the page go on until `done`, or for `ms` of its time; whether it was done. */
async function goOn(done, ms = 120000) {
  const end = page.clock + ms;
  for (;;) {
    // (Whatever the last job's promises lead to runs first.)
    await new Promise(nextTurn);
    if (done()) return true;
    let next = null;
    for (const job of page.jobs) if (!next || due(job) < due(next)) next = job;
    if (!next || due(next) > end) {
      // (A job may have run past it.)
      page.clock = Math.max(page.clock, end);
      return false;
    }
    page.jobs.delete(next);
    page.clock = Math.max(page.clock, due(next));
    page.turn++;
    next.run(page.clock);
  }
}
/** The page goes on for `ms`. */
const pass = (ms) => goOn(() => false, ms);

class Part extends EventTarget {
  constructor(tag) {
    super();
    Object.assign(this, { tag, style: {}, children: [], parentElement: null, width: 300, height: 150 });
  }
  get clientWidth() {
    return page.size[0];
  }
  get clientHeight() {
    return page.size[1];
  }
  get ownerDocument() {
    return document;
  }
  getRootNode() {
    return document;
  }
  getBoundingClientRect() {
    const [width, height] = page.size;
    return { left: 0, top: 0, right: width, bottom: height, width, height };
  }
  setAttribute() {}
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  setPointerCapture() {}
  releasePointerCapture() {}
  appendChild(part) {
    this.children.push(part);
    part.parentElement = this;
    return part;
  }
  remove() {
    this.parentElement?.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  getContext(kind, wanted) {
    return kind === '2d' ? { drawImage() {} } : (this.gl ??= graphics(this, wanted));
  }
  animate(_, ms) {
    let over, off;
    const finished = new Promise((resolve, reject) => ((over = resolve), (off = reject)));
    finished.catch(() => {});
    const job = later('timer', page.clock + ms, over);
    return {
      finished,
      finish: () => over(),
      cancel() {
        page.jobs.delete(job);
        off(new Error('cancelled'));
      },
    };
  }
}
const listening = new EventTarget(),
  timer = (run, ms = 0) => later('timer', page.clock + Math.max(1, ms), run),
  drop = (job) => page.jobs.delete(job);
Object.assign(globalThis, {
  window: globalThis,
  self: globalThis,
  document: Object.assign(new EventTarget(), { createElement: (tag) => new Part(tag), createElementNS: (_, tag) => new Part(tag), documentElement: { dataset: {} }, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null }),
  location: { search: '?debug', hash: '', href: 'http://localhost/?debug' },
  history: {
    state: null,
    pushState: (state, _, hash = location.hash) => (Object.assign(location, { hash, href: 'http://localhost/?debug' + hash }), (history.state = state)),
    replaceState: (...given) => history.pushState(...given),
  },
  scrollTo() {},
  devicePixelRatio: 1,
  setTimeout: timer,
  clearTimeout: drop,
  // (A frame of the town's own takes the page `page.slow` ms.)
  requestAnimationFrame: (run) =>
    later('frame', (Math.floor(page.clock / FRAME) + 1) * FRAME, (now) => {
      run(now);
      if (run.name === 'frame') page.clock += page.slow;
    }),
  cancelAnimationFrame: drop,
  MessageChannel: class {
    port1 = {};
    port2 = { postMessage: () => (page.tasks++, later('task', page.clock, () => this.port1.onmessage({}))) };
  },
  matchMedia: (query) => Object.assign(new EventTarget(), { matches: /min-width/.test(query) ? page.size[0] >= parseInt(query.split(': ')[1]) : /coarse/.test(query) && page.coarse }),
  // (The stage keeps its size, unless a case gives it another one, `page.size`, and has the town told: `page.resized`.)
  ResizeObserver: class {
    constructor(tell) {
      page.resized = tell;
    }
    observe() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    observe() {}
    disconnect() {}
  },
});
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent']) globalThis[name] = listening[name].bind(listening);
Object.defineProperty(document, 'hidden', { get: () => page.hidden });
Object.defineProperty(globalThis, 'performance', { value: { now: () => (page.clock += TICK) } });
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8, deviceMemory: 8 } });
/** Idle time: soon, and 8 ms of it; or never, with only the limit the caller set to it (`page.idle`). */
const idle = (run, { timeout = Infinity } = {}) =>
  page.idle ? later('idle', page.clock + 4, () => run({ didTimeout: false, timeRemaining: () => 8 })) : later('idle', page.clock + timeout, () => run({ didTimeout: true, timeRemaining: () => 0 }));

/* ------------------------------------------------------------------ */
/* The graphics                                                         */
/* ------------------------------------------------------------------ */
/**
 * A WebGL2 context that draws nothing. A shader program is linked `page.gpu.link` ms after it is asked
 * for, and `page.gpu.each` ms after the one before it (used sooner, it holds the page until then:
 * `page.held`, the longest time); the GPU is through with what it was given, one thing after the other,
 * `page.gpu.done` ms each, and with the first, the studio light, after `page.gpu.bake` ms. Whether the page
 * is told so when it looks (COMPLETION_STATUS, a fence) is up to `page.gpu.tells` (and `page.gpu.fences`,
 * for those alone): 'soon', as in a quiet browser; 'asked', only once it has asked outright since, as in
 * Chrome while its GPU process is busy; or 'never'. To ask outright (gl.getError(); `page.asks` has when) is
 * a round trip that holds the page for `page.gpu.ask` ms, or until the GPU is through; what it brings about
 * a fence shows `page.gpu.late` ms after it. As in Chrome, a fence looked at twice in one task gives the
 * same answer twice. Whatever the context makes is of its `age`, and dead once it was lost. Its attributes are
 * those it was `wanted` with. (And on a first visit, `page.gpu.first`, no frame comes while the GPU draws with a
 * shader for the first time: firstVisit.)
 */
function graphics(canvas, wanted) {
  let constants = 1,
    lost = false,
    age = 0,
    through = 0;
  const { gpu } = page,
    asked = { through: 0 },
    last = { at: 0 },
    promise = (ms) => ({ age, at: page.clock + ms }),
    told = (it, tells) => it.told || (it.told = (tells === 'soon' && page.clock >= it.at) || it.at <= asked.through),
    COMPLETION_STATUS = 0x91b1,
    hold = (until) => {
      page.held = Math.max(page.held, until - page.clock);
      page.clock = Math.max(page.clock, until);
    },
    // As in WebKit (`page.gpu.holds`): whatever the page asks, and to set a fence is to ask, holds it until the
    // GPU is through with all it was given before.
    inTurn = () => gpu.holds && hold(through),
    own = {
      canvas,
      isContextLost: () => lost,
      getError() {
        page.asks.push(page.clock);
        inTurn();
        page.clock = Math.max(page.clock + gpu.ask, through);
        if (gpu.tells !== 'never') asked.through = page.clock;
        return 0;
      },
      getContextAttributes: () => (lost ? null : wanted),
      getExtension: (name) => (lost || (name === 'KHR_parallel_shader_compile' && !gpu.parallel) || /multisampled|multi_draw/.test(name) ? null : { COMPLETION_STATUS_KHR: COMPLETION_STATUS }),
      getSupportedExtensions: () => [],
      getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
      getParameter(name) {
        if (name === own.VERSION) return 'WebGL 2.0 (stand-in)';
        return name === own.SCISSOR_BOX || name === own.VIEWPORT ? new Int32Array([0, 0, canvas.width, canvas.height]) : 16;
      },
      createProgram: () => (lost ? null : promise(Infinity)),
      linkProgram: (it) => it && (last.at = Object.assign(it, { at: Math.max(page.clock + gpu.link, last.at + gpu.each) }).at),
      // (What a context was asked for before it was lost means nothing to the one given back: null.)
      getProgramParameter(it, what) {
        inTurn();
        if (what === COMPLETION_STATUS) return lost || (it.age === age ? told(it, gpu.tells) : null);
        hold(it.at);
        return what === own.ACTIVE_UNIFORMS || what === own.ACTIVE_ATTRIBUTES ? 0 : true;
      },
      getProgramInfoLog: () => '',
      checkFramebufferStatus: () => own.FRAMEBUFFER_COMPLETE,
      // (And there what is drawn first with a program waits for every shader still being compiled.)
      useProgram(it) {
        if (!gpu.holds || !it || it.drawn) return;
        it.drawn = true;
        through = Math.max(through, last.at);
      },
      fenceSync() {
        through = Math.max(through, page.clock) + (page.fence ? gpu.done : gpu.bake);
        inTurn();
        return lost ? null : (page.fence = { age, at: through });
      },
      getSyncParameter(it) {
        inTurn();
        if (lost || it.age !== age) return null;
        if (it.looked !== page.turn) Object.assign(it, { looked: page.turn, seen: page.clock >= asked.through + gpu.late && told(it, gpu.fences ?? gpu.tells) });
        return it.seen ? own.SIGNALED : own.UNSIGNALED;
      },
      getUniformLocation: () => null,
      getAttribLocation: () => -1,
    };
  // Everything else is a constant of its own, or a call that does nothing.
  const rest = new Proxy(
    {},
    {
      get(_, name, self) {
        if (typeof name !== 'string') return undefined;
        const value = /^[A-Z][A-Z0-9_]*$/.test(name) ? constants++ : name.startsWith('create') ? () => (lost ? null : { age }) : () => {};
        Object.defineProperty(self, name, { value });
        return value;
      },
    },
  );
  // (The opening knows WebKit by its maker.)
  navigator.vendor = gpu.holds ? 'Apple Computer, Inc.' : 'Google Inc.';
  page.context = {
    lose() {
      lost = true;
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    },
    restore() {
      lost = false;
      age++;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    },
    get age() {
      return age;
    },
    /** The GPU has `ms` more to do, and is through with it then. */
    works: (ms) => (through = Math.max(through, page.clock) + ms),
  };
  return Object.setPrototypeOf(own, rest);
}

/* ------------------------------------------------------------------ */
/* The page's own code                                                  */
/* ------------------------------------------------------------------ */
// As much of React as page.tsx itself needs, with nothing drawn under it. As in React, its layout effects
// run with the render that asks for them; the others in a task of their own after it, or as the next render
// comes, before it.
let rendering = null;
const kept = (first) => (rendering.hooks[rendering.at++] ??= first()),
  same = (was, deps) => !!was && !!deps && deps.every((dep, i) => Object.is(dep, was[i])),
  effect = (when) => (run, deps) => {
    const it = kept(() => ({}));
    if (!same(it.deps, deps)) rendering[when].push(Object.assign(it, { run, deps }));
  },
  /** (Of the page's parts only the stage is looked at: it gives the town its place, and has all the page's controls.) */
  jsx = (_, { mount, ctl }) => {
    if (!ctl) return;
    rendering.it.ctl = ctl;
    mount.current = rendering.it.mount;
  };
globalThis.react = {
  useState(first) {
    const it = kept(() => ({ value: typeof first === 'function' ? first() : first, changed: rendering.changed }));
    it.set ??= (next) => {
      const { value } = it;
      it.value = typeof next === 'function' ? next(value) : next;
      if (!Object.is(it.value, value)) it.changed();
    };
    return [it.value, it.set];
  },
  useRef: (current) => kept(() => ({ current })),
  useCallback(run, deps) {
    const it = kept(() => ({}));
    return (same(it.deps, deps) ? it : Object.assign(it, { run, deps })).run;
  },
  useEffect: effect('after'),
  useLayoutEffect: effect('layout'),
  memo: (part) => part,
  jsx,
  jsxs: jsx,
};
/** The page itself on the stage of `it`, by an `address`: its controls are `it.ctl`. */
function render(Page, it, address) {
  history.pushState(null, '', address);
  const hooks = [],
    after = [],
    run = (effects) => {
      for (const { off } of effects) off?.();
      for (const effect of effects) effect.off = effect.run();
    },
    flush = () => run(after.splice(0));
  let due = null;
  function draw() {
    drop(due);
    due = null;
    flush();
    rendering = { it, hooks, at: 0, layout: [], after, changed: () => (due ??= later('task', page.clock, draw)) };
    Page({});
    run(rendering.layout);
    later('task', page.clock + 1, flush);
  }
  draw();
  return Object.assign(it, {
    /** The visitor presses something: what that changes is on the page with it, effects and all. */
    press(does) {
      does(it.ctl);
      while (due) {
        draw();
        flush();
      }
    },
    api: {
      dispose() {
        for (const { off } of hooks) off?.();
        drop(due);
      },
    },
  });
}

/* ------------------------------------------------------------------ */
/* An opening                                                           */
/* ------------------------------------------------------------------ */
// The first opening builds the real town and its islands; the others are lent them, and take as many steps
// over it: they are about how the town comes, not about what is in it.
const lent = new Map();
/** What `steps` make, the first time; from then on the same, after as many steps that do nothing. */
function* once(name, steps) {
  const known = lent.get(name);
  for (let i = 0; i < known?.n; i++) yield;
  if (known) return known.made;
  for (let n = 0, step; ; n++) {
    step = steps.next();
    if (step.done) lent.set(name, { n, made: step.value });
    if (step.done) return step.value;
    yield step.value;
  }
}
/** What is in the town before any neighbour island joins it, for the next opening to begin with. */
let alone = null;
globalThis.stand = {
  *buildTownInSteps(own, options) {
    const town = yield* once('town', own(options)),
      { city, models, animated } = town;
    alone ??= { parts: [...city.children], models: [...models], animated: [...animated] };
    city.clear();
    city.add(...alone.parts);
    models.clear();
    for (const [id, model] of alone.models) models.set(id, model);
    animated.splice(0, Infinity, ...alone.animated);
    return { ...town, later: town.later.map((place) => ({ ...place, code: place.code && (() => (page.file ?? ((own) => own()))(place.code)), build: () => island(place.id, place.build) })) };
  },
  rehearse(own, ...given) {
    if (page.gpu.first) firstVisit(given[0]);
    return (page.rehearse ?? own)(...given);
  },
  useGlasgowSky: () => page.sky,
};
/**
 * As the GPU first draws with a lit surface's shader, compiled or not, and with it each form of mesh, it makes
 * itself ready for that: `page.gpu.first` ms, in which no frame comes. (The other shaders are small. And from an
 * earlier visit it knows them all by heart.)
 */
function firstVisit(renderer) {
  const { renderBufferDirect } = renderer,
    forms = new Map(),
    known = new Set();
  renderer.renderBufferDirect = (...given) => {
    renderBufferDirect(...given);
    const [, , geometry, material] = given;
    if (!material.isMeshStandardMaterial) return;
    if (!forms.has(geometry)) forms.set(geometry, Object.entries(geometry.attributes).map(([name, { itemSize, normalized, array }]) => [name, itemSize, normalized, array.constructor.name].join()).sort());
    const what = [renderer.properties.get(material).currentProgram.id, material.transparent, material.blending, forms.get(geometry)].join();
    if (!known.has(what)) page.busy = page.context.works(page.gpu.first);
    known.add(what);
  };
}
/** An island's steps, after whatever the case has it do first (`page.islands`). */
function* island(id, build) {
  yield* page.islands[id]?.() ?? [];
  return yield* once(id, build());
}
const { createCity } = await load('city-scene'),
  { WAITING } = await load('city-opening'),
  { default: Home } = await load('page');
/** The sky as the page tells of it, at noon (`night` 0) or at midnight (1). */
const skyAt = (night) => ({ night, elevation: 0.7 - night, azimuth: Math.PI, hours: 12 + 12 * night }),
  ISLANDS = ['sky-island', 'tropic-island', 'cuy-island'],
  OTHERS = ISLANDS.slice(0, 2);
/**
 * A visitor opens the page, as page.tsx does: on the reading page, or by an address in the city (`city`);
 * by day or by `night` (1). `gpu` is how the graphics answers (graphics), `bare` a browser that lacks what
 * some do (no parallel compile, no idle callback), `idle` whether the page ever is, `loads` when a browser
 * that holds its timers back until the page has loaded lets them go (ms), `islands` and `rehearse` what goes
 * wrong with those, `file` how the zoo's own file comes (given what fetches it; at once, if omitted). Given an
 * `address`, it is page.tsx itself that opens the town and calls it (render).
 */
function visit({ gpu = {}, city = false, night = 0, phone = false, bare = false, idle: rests = true, loads = 0, islands = {}, rehearse, file, address } = {}) {
  Object.assign(page, { sky: skyAt(night), hidden: false, loaded: page.clock + loads, busy: 0, slow: 0, idle: rests, coarse: phone, size: phone ? [390, 844] : [1440, 900], gpu: { link: 60, each: 0, bake: 8, done: 8, ask: 40, late: 0, tells: 'soon', parallel: !bare, ...gpu }, asks: [], held: 0, errors: [], context: null, fence: null, islands, rehearse, file });
  if (bare) delete globalThis.requestIdleCallback;
  else globalThis.requestIdleCallback = idle;
  const began = page.clock,
    mount = new Part('div').appendChild(new Part('div')),
    it = { mount, city, api: null, failed: null, at: 0, told: [], missing: [] };
  if (address) render(Home, it, address);
  else createCity(mount, () => {}, () => {}, { night: () => night, neighbours: () => it.city, onLost: (lost) => it.told.push(lost), onMissing: (id) => it.missing.push(id) }).then(
    (api) => Object.assign(it, { api, at: page.clock - began }),
    (error) => (it.failed = error),
  );
  return Object.assign(it, {
    /** The page goes on until the town is on it, within `ms`, and makes its first calls. */
    async opens(ms) {
      await goOn(() => (address ? it.ctl.ready || it.ctl.error : it.api || it.failed), ms);
      assert(!it.failed, `The city could not load: ${it.failed?.stack}`);
      assert(address ? it.ctl.ready : it.api, `No town after ${ms / 1000} s.`);
      if (address) return;
      it.api.setDrift(false);
      it.api.setCityMode(it.city);
      it.api.setSky(skyAt(night));
      if (it.city) it.api.overview(true);
      else it.api.reset();
      it.api.setFrameShift(0);
      return `${Math.round(it.at)} ms`;
    },
    /** What the scene says of itself (city-scene's `?debug`). */
    state: () => globalThis.__city.state(),
    /** The islands in its view. */
    shown() {
      const { skyShown, sea } = it.state();
      return ISLANDS.filter((id) => (id === 'sky-island' ? skyShown : sea[id].shown));
    },
    /** `ids`, and no others, come into view within `ms`, and none pops up: they fade in, over a view that stands still. */
    async fades(ids, ms) {
      const { camera } = globalThis.__city,
        had = it.shown().length;
      let was;
      await goOn(() => it.shown().length > had || ((was = camera.clone()), false), ms);
      assert.deepEqual(it.shown(), ids, `In view after ${ms / 1000} s: ${it.shown().join(', ') || 'none'}.`);
      assert(it.state().veil, `Pops up: ${ids.join(', ')}.`);
      // (By how much the edge of the frame moves, some 40 units from its middle.)
      const by = Math.max(camera.position.distanceTo(was.position), 40 * Math.abs(camera.zoom / was.zoom - 1));
      assert(by < 0.012, `Fades in over a view that moves (by ${by.toFixed(2)} a frame): ${ids.join(', ')}.`);
    },
    /** Every island is in the town within `ms`, with its building if it has one; and all of it in the studio light, baked in the context that is there. */
    async stands(ms) {
      assert(await goOn(() => !it.state().awaited.length, ms), `Still waited for after ${ms / 1000} s: ${it.state().awaited.join(', ')}.`);
      const { scene, renderer } = globalThis.__city;
      assert.equal(renderer.properties.get(scene.environment ?? {}).__webglTexture?.age, page.context.age, 'The town stands without its studio light.');
      const { city, models, later } = globalThis.__city.model;
      for (const { id } of later) {
        const { groups, model } = lent.get(id).made;
        assert(groups.every((g) => g.parent === city) && (!model || models.has(id)), `Let in without all of it: ${id}.`);
      }
    },
    /** The page is left: nothing of its town goes on, and it had `errors` to report. */
    async leaves(errors = 0) {
      it.api.dispose();
      await pass(3000);
      assert(!page.jobs.size && !mount.children.length, 'The page left, something of its town still runs.');
      assert.equal(page.errors.length, errors, `The town reported: ${page.errors.map((e) => e?.stack ?? e).join('; ') || 'nothing'}.`);
    },
  });
}

const [only = ''] = process.argv.slice(2),
  found = [];
/** One case (`node scripts/check-opening.mjs <part of its name>` runs it alone); what it found, for the last line. */
async function check(name, run) {
  if (!name.includes(only)) return;
  try {
    found.push(`${name}: ${await run()}`);
  } catch (error) {
    log(`The opening fails in this case: ${name}.`);
    throw error;
  }
}

/** The lamps that are in the town, and in every lit surface's shader with it. */
const lamps = () => globalThis.__city.scene.children.filter((o) => o.isSpotLight);
/** The next `ms`, each frame of the town's own taking `cost`: how long the longest is held; and when the lamps have joined the town, or left it, how bright they are then, and the longest from that one on. */
async function held(it, ms, cost = () => 0) {
  const began = page.clock,
    had = lamps().length;
  let { frameIndex } = it.state(),
    from = began,
    longest = 0,
    changed = Infinity,
    bright = 0,
    after = 0;
  await goOn(() => {
    const now = it.state().frameIndex;
    if (now > frameIndex) {
      longest = Math.max(longest, page.clock - from);
      if (changed < Infinity) after = Math.max(after, page.clock - from);
      from = page.clock;
      page.busy = Math.max(page.busy, from + cost(now));
    }
    frameIndex = now;
    if (lamps().length !== had && changed === Infinity) {
      changed = page.clock - began;
      bright = lamps()[0]?.intensity ?? 0;
    }
    return false;
  }, ms);
  return { longest, changed, bright, after };
}

for (const night of [0, 1])
  await check(`a quiet browser${night ? ' by night' : ''}`, async () => {
    const it = visit({ night }),
      at = await it.opens(5000);
    assert(!page.asks.length && !page.held, `The page is held up by the GPU: ${page.asks.length} outright asks, ${page.held} ms for a program.`);
    await it.stands(5000);
    assert(!page.asks.length && !page.held, `The page is held up by the GPU while the islands go up: ${page.asks.length} outright asks, ${page.held} ms for a program.`);
    await pass(200);
    const frame = it.state().frameIndex;
    await pass(200);
    assert(it.state().frameIndex > frame + 5, 'The town is not drawn.');
    // (The GPU knows every shader by heart, as on a later visit: the lamps come with the dusk, and go with it.)
    await pass(3000);
    it.api.setSky(skyAt(1 - night));
    const { changed } = await held(it, 2000);
    assert(changed < (night ? 1700 : 250), `The lamps ${night ? 'leave' : 'join'} the town ${changed} ms after ${night ? 'Day' : 'Night'} is pressed.`);
    await it.leaves();
    return `the town after ${at}, never held up by the GPU, all ${ISLANDS.length} islands after it, the lamps ${Math.round(changed)} ms after ${night ? 'Day' : 'Night'}`;
  });
await check('by an address in the city', async () => {
  const at = [];
  let coming;
  // (The second visitor's line is slow, and the computer as well until the town is ready: the zoo's file has been sent for longer ago by then than a view waits, and is waited for all the same.)
  const slowly = (own) => (coming ??= new Promise((come) => (setTimeout(() => (page.gpu.link = 60), 1500), setTimeout(come, 3000))).then(own));
  for (const given of [{}, { gpu: { link: 1700 }, file: slowly }]) {
    const it = visit({ city: true, ...given });
    at.push(await it.opens(5000));
    assert(!it.state().awaited.length, 'A page opened in City mode shows the town before its islands.');
    await it.leaves();
  }
  return `${at.join(', ')}, the islands with it`;
});

// A browser whose GPU process is busy tells the page nothing until it is asked outright. It is, late, and
// once that has proved needed nothing is waited for any more. The town on the page, the browser tells again,
// and is waited for again.
await check('a busy browser, told only when it asks outright', async () => {
  const ats = [];
  for (const [ms, gpu] of [[2000, { tells: 'asked' }], [2000, { tells: 'asked', late: 120 }], [4500, {}]]) {
    const it = visit({ gpu });
    // (One that says when a program is linked, but no longer when a draw is done, the studio light once baked.)
    if (!gpu.tells) await goOn(() => page.fence?.seen, 5000);
    page.gpu.fences = 'asked';
    ats.push(await it.opens(ms));
    assert(page.asks.length <= 3, `Still asked outright after that has proved needed: ${page.asks.length} times.`);
    page.gpu.tells = page.gpu.fences = 'soon';
    page.held = 0;
    await it.stands(10000);
    assert(!page.held, `The town on the page, an island's program is used ${page.held} ms too soon.`);
    await it.leaves();
  }
  return ats.join(', ');
});
// One that never tells: the waits have an end, all of them together.
for (const [name, how] of [
  ['never told', { gpu: { tells: 'never', ask: 200, first: 60 } }],
  ['never told, in a browser without the parallel compile and idle time', { gpu: { tells: 'never', ask: 200, first: 60 }, bare: true }],
])
  await check(name, async () => {
    const it = visit(how),
      at = await it.opens(12000),
      gaps = page.asks.slice(1).map((ask, i) => ask - page.asks[i]);
    assert(Math.min(...gaps) > 1000, `Asked outright every ${Math.min(...gaps)} ms, for 200 ms each, though it brings nothing.`);
    await it.stands(20000);
    // (Nor do the lamps wait for its word on every shader they need: then the frames say when it is through.)
    await pass(4000);
    it.api.setSky(skyAt(1));
    const { longest, changed } = await held(it, 6000);
    assert(changed < 6000, 'Night brings no lamps.');
    assert(longest < 220, `Night holds a frame for ${longest} ms.`);
    await it.leaves();
    return at;
  });
// Safari, where to set a fence holds the page until the GPU is through with all that came before it, and what is
// drawn first waits for every shader still being compiled. On a first visit the page stands still for one thing
// at a time all the same, the studio light or a draw, never for the whole village; where the shaders take longer
// than anything is waited for (a slow phone), for one of them; and with the context lost in that wait the town
// comes.
await check('Safari, where a fence holds the page', async () => {
  const ats = [];
  for (const [each, most, lost] of [[200, 80], [900, 900], [200, Infinity, true]]) {
    const it = visit({ phone: true, bare: true, gpu: { parallel: true, holds: true, link: each, each, bake: 80, done: 50 } });
    if (lost) {
      await goOn(() => page.context, 1000);
      await pass(1500);
      page.context.lose();
      page.context.restore();
    }
    ats.push(await it.opens(40000));
    await it.stands(40000);
    // (The lamps' shaders too, the town on the page.)
    await pass(16000);
    assert(page.held < most + 10, `Shaders linked one every ${each} ms: the page stands still for ${Math.round(page.held)} ms.`);
    await it.leaves();
  }
  return ats.join(', ');
});
// A GPU truly at work (a first visit's shaders) is waited for, and the page not held up by it: neither by a
// program used before it is linked, nor by asking often; and an ask answered by chance changes nothing. Nor,
// the town on the page, by the lamps' shaders, however long they take in all.
await check('a GPU at work', async () => {
  const ats = [];
  for (const [link, done, bake] of [[440, 100, 1900], [540, 8, 8], [540, 180, 180], [640, 8, 8], [640, 240, 240], [1700, 8, 8]]) {
    const it = visit({ gpu: { link, each: 40, done, bake } });
    ats.push(await it.opens(12000));
    // (The first is about a slow phone's first visit.)
    assert(link !== 440 || !page.asks.length, `Asked outright on a first visit: ${page.asks.length} times.`);
    await it.stands(20000);
    if (link === 1700) {
      Object.assign(page.gpu, { link: 4000, each: 4000 });
      await pass(16000);
    }
    assert(!page.held, `Programs linked after ${link} ms, ${done} ms for each draw: one is used ${page.held} ms too soon, after ${page.asks.length} outright asks.`);
    await it.leaves();
  }
  return ats.join(', ');
});
// Everything in, and a moment for the shaders of the lights the town may yet stand in: from then on no press
// is the first to need one, which would hold its frame until the browser has linked it. Nor does one, on a first
// visit, hold it for all those it changes, linked long since, while the GPU draws with each for the first time
// (firstVisit): the lamps change every lit surface's. So on the first dusk they join the town, and on the first
// dawn they leave it, once each has been drawn with unseen, one after the other. (In Inspect by night they stay,
// unlit.) And what holds up the frames meanwhile is no cost of the town's own, for which a machine that just keeps
// up, as this one does, would get a coarser picture from then on.
const keepsUp = (frame) => (frame % 3 ? 32 : 16);
for (const night of [0, 1])
  await check(`the first of each view and light, ${night ? 'on a phone by night' : 'by day'}`, async () => {
    const it = visit({ night, phone: !!night, gpu: { first: 60 } }),
      programs = () => globalThis.__city.renderer.info.programs.length;
    await it.opens(5000);
    await it.stands(5000);
    await pass(3000);
    const had = programs();
    let dark = night;
    for (const [press, call] of Object.entries({
      Inspect: () => it.api.enter('town-hall'),
      'the town again': () => it.api.select(null),
      [night ? 'Day' : 'Night']: () => it.api.setSky(skyAt((dark = 1 - night))),
      Rain: () => it.api.setRain(true),
      City: () => (it.api.setCityMode(true), it.api.overview(true)),
      'Plan view': () => it.api.setPlan(true),
      [`${night ? 'Night' : 'Day'} in Plan view`]: () => it.api.setSky(skyAt((dark = night))),
    })) {
      call();
      const { longest } = await held(it, /^(Day|Night)$/.test(press) ? 3500 : 1500, keepsUp);
      assert(programs() === had && !page.held, `The first press of ${press} needs ${programs() - had} shaders of its own, and holds its frame ${page.held} ms for one.`);
      assert(longest < 100, `The first press of ${press} holds a frame for ${longest} ms on a first visit.`);
      const lit = press !== 'Inspect' && dark;
      assert(lit ? lamps()[0]?.intensity > 12 : !lamps().some((l) => l.intensity > 0.01), `After ${press} the lamps are ${lit ? 'not lit' : 'lit'}.`);
      assert.equal(it.state().quality, 0, `After ${press} the town is drawn coarser.`);
    }
    assert.equal(!!lamps().length, !!night, night ? 'By night the lamps are not in the town.' : 'By day the lamps cost every surface their shader.');
    await it.leaves();
    return `${had} programs do for all`;
  });
// Pressed as the town comes, Night finds none of those shaders linked: they are waited for, but by no frame (only
// the lighthouse's beam, in its own first one, has it wait for its small one). An island that lands on the way is
// drawn with too before the lamps join; and one that lands later, by day, has not been drawn in their light, so
// they wait for it once more. And where a slow machine's picture gives up the lamps' shadow, that comes one shader
// after the other as well.
await check('Night as the town comes', async () => {
  const [first, ...others] = ISLANDS,
    come = [],
    waits = (id) =>
      function* () {
        while (!come.includes(id)) yield WAITING;
      },
    it = visit({ gpu: { first: 100, link: 440 }, islands: Object.fromEntries(ISLANDS.map((id) => [id, waits(id)])) });
  await it.opens(9000);
  it.api.setCityMode(true);
  it.api.overview(true);
  it.api.setSky(skyAt(1));
  await held(it, 1200);
  come.push(first);
  const { longest, changed, bright, after } = await held(it, 5000);
  assert(changed < 3500 && bright < 4 && lamps()[0]?.intensity > 12, changed < 3500 ? `The lamps come with ${bright.toFixed(1)} of their light, and then have ${lamps()[0].intensity.toFixed(1)}.` : 'The lamps do not come.');
  assert(longest < 400 && after < 50, `The lamps on their way, a frame is held for ${longest} ms, and one for ${after} ms once they have joined the town.`);
  it.api.setSky(skyAt(0));
  await pass(2000);
  come.push(...others);
  await it.stands(5000);
  await pass(2000);
  it.api.setSky(skyAt(1));
  const again = await held(it, 2000);
  assert(again.longest < 130 && again.after < 50, `Night pressed again, a frame is held for ${again.longest} ms, and one for ${again.after} ms once the lamps have joined the islands that landed by day.`);
  const slow = await held(it, 9000, () => 45);
  assert(it.state().quality > 1 && !lamps()[0].castShadow, `At quality ${it.state().quality} the lamps ${lamps()[0].castShadow ? 'cast' : 'do not cast'} a shadow.`);
  assert(slow.longest < 160, `As the lamps lose their shadow, a frame is held for ${slow.longest} ms.`);
  await it.leaves();
  return `the lamps after ${Math.round(1200 + changed)} ms`;
});
// Night pressed in Inspect, which is left before they are ready, and the copy of its building with it: nothing
// counts as drawn for that copy's sake.
await check('Night in Inspect, and back at once', async () => {
  const it = visit({ gpu: { first: 60 } });
  await it.opens(5000);
  await it.stands(5000);
  await pass(3000);
  it.api.enter('town-hall');
  await pass(800);
  it.api.setSky(skyAt(1));
  await pass(100);
  it.api.select(null);
  const { longest, changed } = await held(it, 4000);
  assert(changed < 4000 && lamps()[0]?.intensity > 12, 'Night brings no lamps.');
  assert(longest < 100, `Back in the town, the lamps hold a frame for ${longest} ms.`);
  await it.leaves();
  return `the lamps after ${Math.round(changed)} ms`;
});
// A machine too slow for the finest picture finds that out by night as it does by day, though the lamps are being
// made ready: only the frames held up by their draws are no measure of it. (All of them excused, it found out
// later, and took a step back up on the way.)
await check('a slow machine by night', async () => {
  const it = visit({ night: 1, gpu: { first: 60 }, idle: false }),
    steps = [0];
  await it.opens(20000);
  const began = page.clock;
  await goOn(() => {
    const { quality } = it.state();
    page.slow = 200 * [1, 0.8, 0.7, 0.55, 0.45][quality];
    if (quality !== steps.at(-1)) steps.push(quality);
    return quality === 4;
  }, 60000);
  const after = (page.clock - began) / 1000;
  assert.deepEqual(steps, [0, 1, 2, 3, 4], `By night, at 200 ms a frame, the picture goes through these steps: ${steps.join(', ')}.`);
  assert(after < 17, `By night, at 200 ms a frame, the picture is at its coarsest only after ${after.toFixed(1)} s.`);
  await it.leaves();
  return `at its coarsest picture after ${after.toFixed(1)} s`;
});
// Something hidden in the town that can't be drawn at all comes to light as the lamps get ready: they come all
// the same, and it is reported once.
await check('Night, and something that cannot be drawn', async () => {
  const it = visit();
  await it.opens(5000);
  await it.stands(5000);
  const { scene, model } = globalThis.__city,
    broken = model.city.getObjectByProperty('isMesh', true).clone();
  broken.visible = false;
  broken.geometry = broken.geometry.clone().setAttribute('own', broken.geometry.attributes.position);
  broken.onBeforeRender = () => {
    throw new Error('This cannot be drawn, as it is meant to in this check.');
  };
  scene.add(broken);
  it.api.setSky(skyAt(1));
  const { changed } = await held(it, 4000);
  assert(page.errors.length, 'It is never drawn: this checks nothing.');
  assert(changed < 4000, 'Night brings no lamps.');
  await it.leaves(1);
  return `the lamps after ${Math.round(changed)} ms`;
});
// A context lost and given back between two looks: what the old one was asked for means nothing to the new.
// (And one lost for a while, in the very task it was made in: it can't even say what it is.)
await check('a context lost and given back', async () => {
  const ats = [];
  for (const when of ['at once', 0, 20, 40, 60, 100, 200, 400, 'a fence is out']) {
    const it = visit();
    await goOn(() => page.context, 1000);
    if (when >= 0) await pass(when);
    else if (when !== 'at once') await goOn(() => page.fence, 5000);
    page.context.lose();
    if (when === 'at once') await pass(300);
    page.context.restore();
    ats.push(await it.opens(3000));
    await it.stands(5000);
    await it.leaves();
  }
  return ats.join(', ');
});

// One lost before the town is on the page, and not given back: the page is told so soon after (it says so in
// the town's place), and once it is back.
await check('a context lost for long', async () => {
  const it = visit();
  await goOn(() => page.fence, 5000);
  page.context.lose();
  const at = await it.opens(5000);
  await pass(5000);
  assert.deepEqual(it.told, [true], 'The page shows an empty stage and is not told that the graphics are gone.');
  page.context.restore();
  assert.deepEqual(it.told, [true, false], 'The page is not told that the graphics are back.');
  await it.stands(5000);
  await it.leaves();
  return at;
});

// The town may be built before the page is said to have drawn anything: in a tab put away as it opens (no
// frame is drawn there), or where timers wait for a font that comes late (Firefox's, while a page loads).
await check('a tab put away at once', async () => {
  const ats = [];
  for (const ms of [10, 60, 150, 300]) {
    const it = visit();
    await pass(ms);
    page.hidden = true;
    ats.push(await it.opens(20000));
    page.hidden = false;
    await it.stands(5000);
    await it.leaves();
  }
  return ats.join(', ');
});
await check('timers that wait for the page to load', async () => {
  const it = visit({ loads: 3000 }),
    at = await it.opens(5000);
  await it.stands(5000);
  await it.leaves();
  return at;
});

// A page that is never idle (a machine whose frames take all its time): the islands go up all the same.
await check('a page that is never idle', async () => {
  const it = visit({ idle: false }),
    at = await it.opens(5000);
  await it.stands(20000);
  await it.leaves();
  return at;
});

// Something in the town's own code fails. The rehearsal only saves time: the town comes without it. An
// island that can't be built, whether before the town is on the page or after, stays away: the town, the
// other islands and the calls that wait for them all do not; and it is reported once.
/** An island that never comes. */
function* forever() {
  for (;;) yield WAITING;
}
/** A file that never does. */
const never = () => new Promise(() => {});
const fails = (what) =>
  function* () {
    for (let i = 0; i < 400; i++) yield;
    throw new Error(`${what} fails, as it is meant to in this check.`);
  };
await check('a rehearsal that fails', async () => {
  const it = visit({ rehearse: fails('The rehearsal') }),
    at = await it.opens(5000);
  await it.stands(5000);
  await it.leaves(1);
  return at;
});
for (const id of ISLANDS)
  for (const city of [false, true])
    await check(`${id} fails, ${city ? 'by an address in the city' : 'on the reading page'}`, async () => {
      const it = visit({ city, islands: { [id]: fails(id) } }),
        at = await it.opens(5000);
      if (!city) {
        it.api.setCityMode(true);
        it.api.overview(true);
        assert(it.state().kept, 'City mode waits for no island: this checks nothing.');
      }
      assert(await goOn(() => !it.state().awaited.length, 5000), `Still waited for after 5 s: ${it.state().awaited.join(', ')}.`);
      await pass(FRAME);
      assert(!it.state().kept, 'City mode still waits, for an island that failed.');
      await pass(3000);
      const shown = it.shown();
      assert.deepEqual(shown, ISLANDS.filter((other) => other !== id), `In City mode, ${shown.includes(id) ? 'the island that failed is shown' : 'others are missing as well'}.`);
      assert.deepEqual(it.missing, [id], 'The page is not told which island is missing, or not once.');
      await it.leaves(1);
      return at;
    });

// A visitor faster than the islands: City mode asked for while they still go up, and in it a building to
// inspect that stands on one of them. The calls are made as the islands come in, before they are shown.
const inspected = () => {
  let drawn = 0;
  globalThis.__city.scene.children.find((o) => o.userData.exteriorBounds)?.traverseVisible((o) => (drawn += o.isMesh ? 1 : 0));
  return drawn;
};
for (const night of [0, 1])
  await check(`Inspect in the wait${night ? ', by night' : ''}`, async () => {
    const it = visit({ night });
    await it.opens(5000);
    it.api.setCityMode(true);
    it.api.select('tropic-island');
    it.api.enter('tropic-island');
    assert(it.state().kept, 'City mode waits for no island: this checks nothing.');
    await it.stands(5000);
    await pass(500);
    const drawn = inspected(),
      { scene, renderer } = globalThis.__city;
    assert(drawn && !globalThis.__city.model.city.visible, `Inspect opens on ${drawn} of the building's meshes.`);
    // It stands on nothing but its shadow, through which the page is seen: a shade of it by day, and by night,
    // when the page is darker than that shade, black. And its canvas is one whose colours are already times
    // their alpha, as the ink writes them (check-hover): an iPhone's Safari takes any canvas for one, and the
    // shadow was a pale green patch there, by day and by night.
    const shade = Math.max(...scene.children.find((o) => o.material?.isShadowMaterial).material.color.toArray());
    assert(night ? !shade : shade > 0.01, `The building's shadow by ${night ? 'night is lighter than the page it lies on' : 'day is black'}.`);
    assert(renderer.getContextAttributes().premultipliedAlpha, 'The canvas is not made for colours that are already times their alpha.');
    await it.leaves();
    return `${drawn} of the building's meshes`;
  });
// Their hand on the map never waits, whatever it does there: the wheel and one finger are the map's as soon
// as City mode is asked for. The first gesture has the calls that wait made, and the view is the hand's.
const touch = (type, x) => Object.assign(new Event(type), { pointerType: 'touch', pointerId: 1, button: 0, clientX: x, clientY: 300, pageX: x, pageY: 300 });
const notch = (deltaY, x, y) => Object.assign(new Event('wheel', { cancelable: true }), { deltaY, ctrlKey: false, metaKey: false, clientX: x, clientY: y });
const hand = {
  wheel(canvas) {
    for (let i = 0; i < 4; i++) canvas.dispatchEvent(notch(-100, 700, 400));
  },
  'one finger'(canvas) {
    canvas.dispatchEvent(touch('pointerdown', 300));
    for (const x of [270, 230, 180]) canvas.dispatchEvent(touch('pointermove', x));
    canvas.dispatchEvent(touch('pointerup', 180));
  },
};
for (const [name, moves] of Object.entries(hand))
  await check(`${name} in the wait`, async () => {
    const it = visit({ phone: name === 'one finger' });
    await it.opens(5000);
    await pass(100);
    const [canvas] = it.mount.children,
      { camera } = globalThis.__city,
      from = camera.position.clone();
    assert.equal(canvas.style.touchAction, 'pan-y', 'On the reading page a finger on the town no longer scrolls the page.');
    it.api.setCityMode(true);
    it.api.overview(true);
    assert(it.state().kept, 'City mode waits for no island: this checks nothing.');
    assert.equal(canvas.style.touchAction, 'none', 'In City mode a finger on the map scrolls the page while the view waits for the islands.');
    moves(canvas);
    assert(!it.state().kept, 'The first gesture does not have the calls that wait made.');
    await pass(100);
    const by = camera.position.distanceTo(from);
    assert(by > 0.3, `The map does not move (by ${by.toFixed(2)}).`);
    await it.stands(5000);
    await pass(1000);
    assert(camera.zoom >= 1, `The view flies out to the overview after all (zoom ${camera.zoom.toFixed(2)}).`);
    await it.leaves();
    return `the map is the hand's (zoom ${camera.zoom.toFixed(2)}, ${by.toFixed(1)} away)`;
  });
// An island that is long in coming: no view waits for it longer than 2.5 s, from the moment the visitor asks
// for City mode, or the town itself is ready for a page opened there. The view goes without it, has the
// frames to itself, and the island fades in once it is there. Inspect of its building opens then, unless the
// visitor has left it.
for (const city of [false, true])
  await check(`an island long in coming, ${city ? 'by an address in the city' : 'on the reading page'}`, async () => {
    // (The town itself is ready when it comes to a page that waits for no island.)
    const reading = visit();
    await reading.opens(5000);
    await reading.leaves();
    let there = false;
    const it = visit({
      city,
      islands: {
        *'tropic-island'() {
          while (!there) yield WAITING;
        },
      },
    });
    await it.opens(20000);
    let waited = it.at - reading.at;
    if (!city) {
      await pass(1000);
      const asked = page.clock;
      it.api.setCityMode(true);
      it.api.overview(true);
      it.api.enter('tropic-island');
      await goOn(() => globalThis.__city.camera.zoom < 1, 20000);
      waited = page.clock - asked;
    }
    assert(waited > 2400 && waited < 2700, `The view waits ${(waited / 1000).toFixed(1)} s for an island that does not come.`);
    const { tasks } = page;
    await pass(3000);
    // (Work in a hurry goes from task to task, else it waits for idle time.)
    assert(page.tasks < tasks + 50, 'The view gone without it, the island still goes up in a hurry.');
    assert(it.shown().join() === 'sky-island' && globalThis.__city.camera.zoom < 0.7, 'City mode is not entered with the island that stands and without the others.');
    if (city) it.api.enter('tropic-island');
    it.api.zoom(1.1);
    assert(!it.state().kept, 'After that the next call waits again.');
    if (city) it.api.select('sky-island');
    await pass(3000);
    there = true;
    // (The wheel takes the view out of that file to the whole town, which tips back for a while after it.)
    if (city) for (let i = 0; i < 20; i++) it.mount.children[0].dispatchEvent(notch(100, 200, 400));
    if (city) await it.fades(ISLANDS, 5000);
    await it.stands(5000);
    await pass(500);
    assert.deepEqual(it.shown(), ISLANDS, 'Once it is there, the island is not shown, or the one after it is missing.');
    assert.equal(inspected() > 0, !city, city ? 'Inspect opens though the visitor had left it.' : 'Inspect does not open once the building stands.');
    await it.leaves();
    return `the view waits ${(waited / 1000).toFixed(1)} s`;
  });
// The zoo's code is a file of its own, and a file may be late, or fail, or say nothing at all. No view waits for
// it longer than for an island. While it is on the line the page looks for it some twenty times a second, not
// every few milliseconds, nor, in a tab put away, as often as it can. The zoo's own file has the whole town in
// view until the zoo stands; where it does not come the page is told so, once, after 20 s at the latest.
const LINE = {
  'says nothing': [Infinity, 20],
  'is 6 s late': [6000],
  'fails at once': [0, 0],
  'fails after 4 s': [4000, 4],
};
for (const [how, [ms, missed]] of Object.entries(LINE))
  for (const city of [false, true])
    await check(`the zoo's file ${how}, ${city ? 'by the address of its own' : 'on the reading page'}`, async () => {
      const reading = visit();
      await reading.opens(5000);
      await reading.leaves();
      let sent = 0;
      const it = visit({
          city,
          file: (own) =>
            (it.coming ??= new Promise((come, fail) => {
              sent = page.clock;
              if (ms < Infinity) later('task', page.clock + ms, () => (missed === undefined ? own().then(come, fail) : fail(new Error('The line drops the file.'))));
            })),
        }),
        { state } = it,
        at = await it.opens(6000),
        { camera } = globalThis.__city,
        inFile = () => {
          it.api.setCityMode(true);
          it.api.select('cuy-island');
        };
      assert(sent || !city, 'By an address in the city the file is not sent for as the page opens.');
      if (city) assert(it.at - reading.at < 2700, `The town waits ${((it.at - reading.at) / 1000).toFixed(1)} s for the zoo's file.`);
      else {
        assert(await goOn(() => sent, 1000), 'On the reading page the file is not sent for as the town shows.');
        await goOn(() => !state().awaited.includes('tropic-island'), 5000);
      }
      const asked = page.clock;
      inFile();
      await goOn(() => !state().kept, 5000);
      assert(page.clock - asked < 2700 && !state().kept, `Its file waits ${((page.clock - asked) / 1000).toFixed(1)} s for the zoo.`);
      if (ms >= 6000) {
        await pass(1500);
        assert(state().awaited.join() === 'cuy-island' && camera.zoom < 0.7, `The zoo not there yet, its file shows the sea where it belongs, or the town no better (zoom ${camera.zoom.toFixed(2)}).`);
      }
      if (ms === Infinity) {
        // (The lamps' shaders, which do not wait for it, are made ready by then: what runs is the frames, and the wait.)
        await pass(4000);
        for (const hidden of [false, true]) {
          page.hidden = hidden;
          const { turn } = page;
          await pass(1000);
          const looks = page.turn - turn - (hidden ? 0 : 1000 / FRAME);
          assert(looks < 80, `The page ${hidden ? 'put away ' : ''}wakes ${Math.round(looks)} times a second for a file on the line.`);
        }
        page.hidden = false;
      }
      assert(await goOn(() => !state().awaited.length, 30000), 'The zoo is waited for without an end.');
      const after = (page.clock - sent) / 1000;
      if (missed === undefined) {
        await pass(3000);
        assert.deepEqual([it.shown(), it.missing], [ISLANDS, []], 'The zoo came late, and is not shown, or the page is told that it is missing.');
        assert(camera.zoom > 1.2, `The zoo came late, and its file does not go to it (zoom ${camera.zoom.toFixed(2)}).`);
      } else {
        assert(Math.abs(after - missed) < 2.5, `The zoo is given up ${after.toFixed(1)} s after its file was sent for.`);
        await pass(3000);
        assert.deepEqual([it.shown(), it.missing], [OTHERS, ['cuy-island']], 'Without the zoo the town is not as it should be, or the page is not told, or not once.');
        assert(camera.zoom < 0.7, `Without the zoo its file shows the sea where it belongs (zoom ${camera.zoom.toFixed(2)}).`);
      }
      await it.leaves(missed === undefined ? 0 : 1);
      return `${at}${missed === undefined ? '' : `, given up after ${after.toFixed(0)} s`}`;
    });

// Whoever asks for City mode when the town has long been there does not wait another 2.5 s for that file: it has had
// them, though its island's turn may only come now. The islands that stand are in City mode's first picture then, as
// they are on any later day; but where the visitor already waits, they fade in before it sets off (a phone shows
// both). For an island whose code is here, and that only goes up late, the view does wait.
const slow = function* () {
  for (const end = page.clock + 3000; page.clock < end; ) yield WAITING;
};
for (const [what, { after, late, least, most, ...given }] of Object.entries({
  "the zoo's file still on the line": { file: never, after: 3000, late: 1, least: 0, most: 0.1 },
  "the zoo's file still on the line, and the sky island about to land": { file: never, islands: { 'sky-island': slow }, after: 2600, late: 3, least: 0.5, most: 1.3 },
  'the zoo still going up': { islands: { 'cuy-island': forever }, after: 3000, late: 1, least: 2.5, most: 2.9 },
}))
  await check(`City mode long after the town, ${what}`, async () => {
    const it = visit({ phone: true, ...given });
    await it.opens(5000);
    await pass(after);
    assert.equal(it.state().awaited.length, late, 'Not those islands are late: this checks nothing.');
    const asked = page.clock;
    it.api.setCityMode(true);
    it.api.overview(true);
    if (least) await it.fades(OTHERS, 1000 * most);
    await goOn(() => !it.state().kept, 5000);
    const waited = (page.clock - asked) / 1000;
    assert(waited >= least && waited < most, `The view waits ${waited.toFixed(1)} s.`);
    await pass(FRAME);
    assert.deepEqual([it.shown(), it.state().veil], [OTHERS, false], 'City mode sets off without the islands that stand, or only with a fade.');
    await it.leaves();
    return `the view waits ${waited.toFixed(1)} s`;
  });

// On a phone City mode has the whole screen round the town at once, and the islands' places in it: they fade in
// before the camera sets off. So do those that stand where it sets off without one that is late, or fails.
for (const [how, { come, within, ...given }] of Object.entries({
  'and all come': { come: ISLANDS, within: 1.5 },
  'and one is late': { islands: { 'tropic-island': forever }, come: ['sky-island'], within: 2.9 },
  'and the last one fails': { islands: { 'cuy-island': fails('cuy-island') }, come: OTHERS, within: 1.5 },
  "and the zoo's file is late": { file: never, come: OTHERS, within: 2.9 },
  'and all are late': { islands: { 'sky-island': forever }, come: [], within: 2.6 },
}))
  await check(`City mode on a phone, ${how}`, async () => {
    const it = visit({ phone: true, ...given });
    await it.opens(5000);
    // (The town drifts, as the page has it do: that is no movement to wait for, and it is never quicker than at first.)
    it.api.setDrift(true);
    const asked = page.clock;
    it.api.setCityMode(true);
    it.api.overview(true);
    if (come.length) await it.fades(come, 2700);
    assert(it.state().kept, 'The camera sets off before the islands have come.');
    assert(await goOn(() => !it.state().kept, 3000), 'The camera does not set off.');
    const waited = (page.clock - asked) / 1000;
    assert(waited < within, `The camera sets off after ${waited.toFixed(1)} s.`);
    await it.leaves(how === 'and the last one fails' ? 1 : 0);
    return `sets off after ${waited.toFixed(1)} s, with ${come.join(' and ') || 'none'}`;
  });
// Nor does one pop up, or fade in, over a view that moves: not under the hand that takes it over in the wait, be
// the finger still for a moment, or the wheel between two notches; nor over a town that turns, glides or swings
// back to its idle drift, from the very frame on in which it sets off. What stands and what lands meanwhile (the
// zoo: once `it.zoo` is set) fades in when the view is at rest.
const moving = {
  async 'a finger on the map'(it, asks, still) {
    const at = (type, x) => it.mount.children[0].dispatchEvent(touch(type, x));
    await asks();
    at('pointerdown', 100);
    it.zoo = true;
    // (There and back, so that the islands' places stay in the frame.)
    await still(100, (i) => (i < 20 || i > 80) && at('pointermove', i < 20 ? 100 + 2 * i : 300 - 2 * i));
    at('pointerup', 102);
    await it.fades(ISLANDS, 2000);
  },
  async 'the wheel on the map'(it, asks, still) {
    const turns = (i) => i % 6 || it.mount.children[0].dispatchEvent(notch(i % 12 ? 100 : -100, 195, 422));
    await asks();
    await still(60, turns);
    await it.fades(OTHERS, 2000);
    await goOn(() => !it.state().veil, 1000);
    // (What is in view by now stays there, whether the hand or the end of the wait has the next calls made.)
    for (const ends of [() => turns(0), () => {}]) {
      it.api.zoom(1.1);
      assert(it.state().kept, 'The next call waits for no island: this checks nothing.');
      ends();
      await goOn(() => !it.state().kept || it.state().veil, 2500);
      await pass(FRAME);
      assert(!it.state().veil && it.shown().join() === OTHERS.join(), 'An island that is in view goes, or fades in once more.');
    }
    it.zoo = true;
    await it.fades(ISLANDS, 2000);
  },
  async 'a town that turns'(it, asks, still) {
    // (Its last quarter turn begins as the wait ends.)
    for (let i = 0; i < 8; i++) it.api.rotate();
    await pass(2000);
    await asks();
    await still(160);
    assert(!it.state().kept, 'City mode waits longer than 2.5 s, for the town to stand still.');
    await it.fades(OTHERS, 4000);
    await goOn(() => !it.state().veil, 1000);
    it.zoo = true;
    // (The town stands still as the island lands: the glide begins with the next frame.)
    await goOn(() => it.state().landed.length, 5000);
    it.api.zoom(0.3);
    await it.fades(ISLANDS, 4000);
  },
  async 'the phone turned as an island lands'(it, asks) {
    await asks();
    await it.fades(OTHERS, 3000);
    await pass(1500);
    it.zoo = true;
    await goOn(() => it.state().landed.length, 5000);
    // (The town is framed anew: the glide begins with the frame in which the island would come.)
    page.size = [844, 390];
    page.resized();
    await it.fades(ISLANDS, 4000);
  },
  async 'a town that drifts back to its course'(it, asks, still) {
    // (After 22 s of its slow swing it has the farthest to go.)
    it.zoo = true;
    it.api.setDrift(true);
    globalThis.__city.setTime(22);
    await asks();
    await still(60);
    await it.fades(ISLANDS, 2000);
  },
};
for (const [how, goes] of Object.entries(moving))
  await check(`City mode on a phone, and ${how}`, async () => {
    const it = visit({
      phone: true,
      islands: {
        *'cuy-island'() {
          while (!it.zoo) yield WAITING;
        },
      },
    });
    await it.opens(5000);
    await goes(
      it,
      async () => {
        it.api.setCityMode(true);
        it.api.overview(true);
        await goOn(() => it.state().awaited.length === 1, 1000);
        // (Long enough for a view at rest to count as that.)
        await pass(300);
      },
      async (frames, each = () => {}) => {
        for (let i = 0; i < frames; i++) {
          each(i);
          await pass(FRAME);
          assert(!it.shown().length && !it.state().veil, `Over a view that moves there comes ${it.shown().join(' and ') || 'a fade'}.`);
        }
        assert(it.state().landed.length, 'No island is there yet: this checks nothing.');
      },
    );
    await it.leaves();
    return 'what stands fades in once the view is at rest';
  });

// The page itself (page.tsx) on its town. Its buttons are let go as the town comes, and one pressed at once
// is not undone by what the page still has to say to the town then: what the page calls it, the town shows.
for (const [name, { press, shown }] of Object.entries({
  Inspect: { press: (ctl) => ctl.inspectBuilding(), shown: inspected },
  'Plan view': { press: (ctl) => ctl.togglePlan(), shown: () => globalThis.__city.scene.getObjectByName('districts').visible },
}))
  await check(`${name} pressed as the town comes`, async () => {
    const it = visit({ address: '#city/town-hall' });
    await it.opens(5000);
    it.press(press);
    await pass(500);
    assert(shown(), `The page says ${name}, and the town does not show it.`);
    await it.leaves();
    return 'there';
  });
// Whatever is pressed on an Inspect, page and town agree on whether it is over: on one that still waits for
// its island (it opens once that stands, unless it was left), and on an open one.
const presses = [
  (ctl) => ctl.reset(),
  (ctl) => ctl.zoom(1.25),
  (ctl) => ctl.rotate(),
  (ctl) => ctl.cycleSky(),
  (ctl) => ctl.togglePause(),
  (ctl) => ctl.togglePanel(),
  (ctl) => ctl.toggleSheet(),
  (ctl) => ctl.toggleDirectory(),
  (ctl) => ctl.togglePlan(),
  (ctl) => ctl.exitInspection(),
  () => dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' })),
  (ctl) => ctl.tourStop(2),
  (ctl) => ctl.select('airport'),
  (ctl) => ctl.openPark(),
  (ctl) => ctl.navigate('city', 'overview'),
  (ctl) => ctl.navigate('reading', 'people'),
];
await check('Inspect on the page and in the town', async () => {
  let there = false;
  const it = visit({
      address: '#city/tropic-island',
      islands: {
        *'tropic-island'() {
          while (!there) yield WAITING;
        },
      },
    }),
    inspect = () => {
      it.press((ctl) => ctl.navigate('city', 'tropic-island'));
      it.press((ctl) => ctl.inspectBuilding());
    };
  await it.opens(20000);
  for (const when of ['that waits for its island', 'that is open']) {
    for (const press of presses) {
      inspect();
      it.press(press);
      await pass(50);
      assert.equal(!!(inspected() || it.state().studyDue), it.ctl.inspect, `After ${String(press)} on an Inspect ${when}, the page ${it.ctl.inspect ? 'still says Inspect, and the town is over it' : 'has left it, and the town has not'}.`);
    }
    inspect();
    there = true;
    await it.stands(5000);
    await pass(50);
    assert(inspected(), 'Inspect does not open once its island stands.');
  }
  await it.leaves();
  return `one, after ${2 * presses.length} presses`;
});
// Pressed in a phone's file pulled up to read in full, Inspect folds the file: it lay over the building.
await check('Inspect in a file pulled up in full', async () => {
  const it = visit({ address: '#city/town-hall', phone: true });
  await it.opens(5000);
  it.press((ctl) => ctl.toggleSheet());
  assert(it.ctl.sheetFull, 'The file is not pulled up: this checks nothing.');
  it.press((ctl) => ctl.inspectBuilding());
  await pass(500);
  assert(inspected() && !it.ctl.sheetFull, 'Inspect opens behind the file, which still covers the screen.');
  await it.leaves();
  return 'the file folds';
});
await check('Inspect on an island that fails', async () => {
  let there = false;
  const it = visit({
    address: '#city/tropic-island',
    islands: {
      *'tropic-island'() {
        while (!there) yield WAITING;
        yield* fails('tropic-island')();
      },
    },
  });
  await it.opens(20000);
  it.press((ctl) => ctl.inspectBuilding());
  there = true;
  await pass(1000);
  assert(!it.ctl.inspect && it.ctl.missing && !it.state().studyDue, 'The page still says Inspect, or offers it, though the building will never stand; or the town still means to open it.');
  await it.leaves(1);
  return 'over, and offered no more';
});

// (Its building is in the town before the last of its island is: whether Inspect is pressed just then, or waits
// with City mode's other calls, it opens neither on an island that has not landed nor on one that failed.)
for (const [how, waits] of Object.entries({ 'pressed just before that': false, 'waiting with City mode': true }))
  await check(`Inspect on an island that fails at the last, ${how}`, async () => {
    if (!lent.has('tropic-island')) {
      const first = visit();
      await first.opens(20000);
      await first.stands(20000);
      await first.leaves();
    }
    const { made } = lent.get('tropic-island'),
      object = made.groups[0],
      inspects = () => it.press((ctl) => ctl.inspectBuilding());
    let there = false,
      pressed = waits;
    const it = visit({
        address: waits ? '#read/overview' : '#city/tropic-island',
        islands: {
          *'tropic-island'() {
            while (!there) yield WAITING;
          },
        },
      }),
      last = [
        () => {
          if (!pressed) inspects();
          pressed = true;
        },
        () => {
          throw new Error('The last of the tropic island fails, as it is meant to in this check.');
        },
      ];
    made.animated.push(...last.map((update) => ({ object, update })));
    await it.opens(20000);
    if (waits) {
      it.press((ctl) => ctl.navigate('city', 'tropic-island'));
      inspects();
      assert(it.state().kept, 'Nothing waits for the island: this checks nothing.');
    }
    there = true;
    await pass(1500);
    made.animated.length -= last.length;
    assert(pressed && it.ctl.missing, 'Nothing was pressed, or nothing failed: this checks nothing.');
    assert.equal(it.ctl.inspect, inspected() > 0, 'The page has left the Inspect of an island that failed, and the town shows its building alone.');
    await it.leaves(1);
    return 'over, on the page and in the town';
  });
// (And of that island alone: whoever looks at another building in Inspect meanwhile stays there.)
await check('another building in Inspect as an island fails', async () => {
  let there = false;
  const it = visit({
    address: '#city/town-hall',
    islands: {
      *'tropic-island'() {
        while (!there) yield WAITING;
        yield* fails('tropic-island')();
      },
    },
  });
  await it.opens(20000);
  it.press((ctl) => ctl.inspectBuilding());
  await goOn(inspected, 5000);
  there = true;
  await goOn(() => !it.state().awaited.includes('tropic-island'), 5000);
  await pass(500);
  assert(it.ctl.inspect && inspected(), 'The page leaves the Inspect of a building that stands, because an island failed.');
  await it.leaves(1);
  return 'stays open';
});

assert(found.length, `No case has "${only}" in its name.`);
log(`Opening checks passed. ${found.join('; ')}.`);
