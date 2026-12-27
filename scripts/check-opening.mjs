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
// Two of the scene's modules hand one function each to the case at hand (`stand` below): the town's
// builder and the rehearsal, which can then be given another one, or one that fails.
const stood = { 'town-build': 'buildTownInSteps', 'city-opening': 'rehearse' };
for (const file of await fs.readdir(path.join(root, 'app'))) {
  if (!file.endsWith('.ts')) continue;
  const name = file.slice(0, -3),
    { outputText } = ts.transpileModule(await fs.readFile(path.join(root, 'app', file), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
  await fs.writeFile(path.join(output, stood[name] ? `${name}.own.mjs` : `${name}.mjs`), outputText.replace(/(['"])\.\/([\w-]+)\1/g, "'./$2.mjs'").replace("'../content/lab.json'", "'./lab.json'"));
}
for (const [name, given] of Object.entries(stood))
  await fs.writeFile(path.join(output, `${name}.mjs`), `import { ${given} as own } from './${name}.own.mjs';\nexport * from './${name}.own.mjs';\nexport const ${given} = (...given) => globalThis.stand.${given}(own, ...given);\n`);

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
  page = { clock: 0, turn: 0, tasks: 0, hidden: false, loaded: 0, jobs: new Set(), errors: [] };
// (What the town reports is for the case to judge; three's word that a context was lost, for nobody.)
console.log = () => {};
console.error = (error) => page.errors.push(error);
/** The moment a job is due: a timer once the page has `loaded`; and in a tab put away no frame is drawn, and timers wake once a second. */
function due({ kind, at }) {
  if (kind === 'timer') return Math.max(page.loaded, page.hidden ? Math.ceil(at / 1000) * 1000 : at);
  return page.hidden && kind !== 'task' ? Infinity : at;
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
      page.clock = end;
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
  getContext(kind) {
    return kind === '2d' ? { drawImage() {} } : (this.gl ??= graphics(this));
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
  document: Object.assign(new EventTarget(), { createElement: (tag) => new Part(tag), createElementNS: (_, tag) => new Part(tag) }),
  location: { search: '?debug', hash: '', href: 'http://localhost/?debug' },
  devicePixelRatio: 1,
  setTimeout: timer,
  clearTimeout: drop,
  requestAnimationFrame: (run) => later('frame', (Math.floor(page.clock / FRAME) + 1) * FRAME, run),
  cancelAnimationFrame: drop,
  MessageChannel: class {
    port1 = {};
    port2 = { postMessage: () => (page.tasks++, later('task', page.clock, () => this.port1.onmessage({}))) };
  },
  matchMedia: (query) => Object.assign(new EventTarget(), { matches: /coarse/.test(query) && page.coarse }),
  ResizeObserver: class {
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
const idle = (run) => later('idle', page.clock + 4, () => run({ didTimeout: false, timeRemaining: () => 8 }));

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
 * same answer twice.
 */
function graphics(canvas) {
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
      getContextAttributes: () => ({ alpha: true, depth: true, premultipliedAlpha: false }),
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
        const value = /^[A-Z][A-Z0-9_]*$/.test(name) ? constants++ : name.startsWith('create') ? () => (lost ? null : {}) : () => {};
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
  };
  return Object.setPrototypeOf(own, rest);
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
    return { ...town, later: town.later.map((place) => ({ ...place, build: () => island(place.id, place.build) })) };
  },
  rehearse: (own, ...given) => (page.rehearse ?? own)(...given),
};
/** An island's steps, after whatever the case has it do first (`page.islands`). */
function* island(id, build) {
  yield* page.islands[id]?.() ?? [];
  return yield* once(id, build());
}
const { createCity } = await load('city-scene'),
  { WAITING } = await load('city-opening');
const NOON = { night: 0, elevation: 40, azimuth: 180, hours: 12 };
/**
 * A visitor opens the page, as page.tsx does: on the reading page, or by an address in the city (`city`).
 * `gpu` is how the graphics answers (graphics), `bare` a browser that lacks what some do (no parallel
 * compile, no idle callback), `loads` when one that holds its timers back until the page has loaded lets
 * them go (ms), `islands` and `rehearse` what goes wrong with those.
 */
function visit({ gpu = {}, city = false, phone = false, bare = false, loads = 0, islands = {}, rehearse } = {}) {
  Object.assign(page, { hidden: false, loaded: page.clock + loads, coarse: phone, size: phone ? [390, 844] : [1440, 900], gpu: { link: 60, each: 0, bake: 8, done: 8, ask: 40, late: 0, tells: 'soon', parallel: !bare, ...gpu }, asks: [], held: 0, errors: [], context: null, fence: null, islands, rehearse });
  if (bare) delete globalThis.requestIdleCallback;
  else globalThis.requestIdleCallback = idle;
  const began = page.clock,
    mount = new Part('div').appendChild(new Part('div')),
    it = { mount, city, api: null, failed: null, ready: 0, at: 0 };
  // (Whether the first view shows the islands is asked once the town itself is ready.)
  createCity(mount, () => {}, () => {}, { night: () => 0, neighbours: () => ((it.ready ||= page.clock - began), it.city) }).then(
    (api) => Object.assign(it, { api, at: page.clock - began }),
    (error) => (it.failed = error),
  );
  return Object.assign(it, {
    /** The page goes on until the town is on it, within `ms`, and makes its first calls. */
    async opens(ms) {
      await goOn(() => it.api || it.failed, ms);
      assert(!it.failed, `The city could not load: ${it.failed?.stack}`);
      assert(it.api, `No town after ${ms / 1000} s.`);
      it.api.setDrift(false);
      it.api.setCityMode(it.city);
      it.api.setSky(NOON);
      if (it.city) it.api.overview(true);
      else it.api.reset();
      it.api.setFrameShift(0);
      return `${Math.round(it.at)} ms`;
    },
    /** What the scene says of itself (city-scene's `?debug`). */
    state: () => globalThis.__city.state(),
    /** Every island is in the town within `ms`, with its building if it has one. */
    async stands(ms) {
      assert(await goOn(() => !it.state().awaited.length, ms), `Still waited for after ${ms / 1000} s: ${it.state().awaited.join(', ')}.`);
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

await check('a quiet browser', async () => {
  const it = visit(),
    at = await it.opens(5000);
  assert(!page.asks.length && !page.held, `The page is held up by the GPU: ${page.asks.length} outright asks, ${page.held} ms for a program.`);
  await it.stands(5000);
  assert(!page.asks.length && !page.held, `The page is held up by the GPU while the islands go up: ${page.asks.length} outright asks, ${page.held} ms for a program.`);
  await pass(200);
  const frame = it.state().frameIndex;
  await pass(200);
  assert(it.state().frameIndex > frame + 5, 'The town is not drawn.');
  await it.leaves();
  return `the town after ${at}, never held up by the GPU, both islands after it`;
});
await check('by an address in the city', async () => {
  const it = visit({ city: true }),
    at = await it.opens(5000);
  assert(!it.state().awaited.length, 'A page opened in City mode shows the town before its islands.');
  await it.leaves();
  return `${at}, the islands with it`;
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
  ['never told', { gpu: { tells: 'never', ask: 200 } }],
  ['never told, in a browser without the parallel compile and idle time', { gpu: { tells: 'never', ask: 200 }, bare: true }],
])
  await check(name, async () => {
    const it = visit(how),
      at = await it.opens(12000),
      gaps = page.asks.slice(1).map((ask, i) => ask - page.asks[i]);
    assert(Math.min(...gaps) > 1000, `Asked outright every ${Math.min(...gaps)} ms, for 200 ms each, though it brings nothing.`);
    await it.stands(20000);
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
// A context lost and given back between two looks: what the old one was asked for means nothing to the new.
await check('a context lost and given back', async () => {
  const ats = [];
  for (const ms of [0, 20, 40, 60, 100, 200, 400, 'a fence is out']) {
    const it = visit();
    await goOn(() => page.context, 1000);
    if (ms >= 0) await pass(ms);
    else await goOn(() => page.fence, 5000);
    page.context.lose();
    page.context.restore();
    ats.push(await it.opens(3000));
    await it.stands(5000);
    await it.leaves();
  }
  return ats.join(', ');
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

// Something in the town's own code fails. The rehearsal only saves time: the town comes without it. An
// island that can't be built, whether before the town is on the page or after, stays away: the town, the
// other island and the calls that wait for both do not; and it is reported once.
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
for (const [id, other] of [['sky-island', 'tropic-island'], ['tropic-island', 'sky-island']])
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
      assert(!it.state().kept, 'City mode still waits, for an island that failed.');
      await pass(3000);
      const { skyShown, tropicShown } = it.state(),
        shown = { 'sky-island': skyShown, 'tropic-island': tropicShown };
      assert(shown[other] && !shown[id], `In City mode, ${shown[other] ? 'the island that failed is shown' : `${other} is missing as well`}.`);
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
await check('Inspect in the wait', async () => {
  const it = visit();
  await it.opens(5000);
  it.api.setCityMode(true);
  it.api.select('tropic-island');
  it.api.enter('tropic-island');
  assert(it.state().kept, 'City mode waits for no island: this checks nothing.');
  await it.stands(5000);
  await pass(500);
  const drawn = inspected();
  assert(drawn && !globalThis.__city.model.city.visible, `Inspect opens on ${drawn} of the building's meshes.`);
  await it.leaves();
  return `${drawn} of the building's meshes`;
});
// Their hand on the map never waits, whatever it does there: the wheel and one finger are the map's as soon
// as City mode is asked for. The first gesture has the calls that wait made, and the view is the hand's.
const hand = {
  wheel(canvas) {
    for (let i = 0; i < 4; i++) canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaY: -100, ctrlKey: false, metaKey: false, clientX: 700, clientY: 400 }));
  },
  'one finger'(canvas) {
    const at = (type, x) => Object.assign(new Event(type), { pointerType: 'touch', pointerId: 1, button: 0, clientX: x, clientY: 300, pageX: x, pageY: 300 });
    canvas.dispatchEvent(at('pointerdown', 300));
    for (const x of [270, 230, 180]) canvas.dispatchEvent(at('pointermove', x));
    canvas.dispatchEvent(at('pointerup', 180));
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
    let waited = it.at - it.ready;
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
    assert(it.state().skyShown && !it.state().tropicShown && globalThis.__city.camera.zoom < 0.7, 'City mode is not entered with the island that stands and without the other.');
    if (city) it.api.enter('tropic-island');
    it.api.zoom(1.1);
    assert(!it.state().kept, 'After that the next call waits again.');
    if (city) it.api.overview(true);
    await pass(2000);
    there = true;
    assert(!city || (await goOn(() => it.state().veil, 5000)), 'Once it is there, the island does not fade in.');
    await it.stands(5000);
    await pass(500);
    assert(it.state().tropicShown, 'Once it is there, the island is not shown.');
    assert.equal(inspected() > 0, !city, city ? 'Inspect opens though the visitor had left it.' : 'Inspect does not open once the building stands.');
    await it.leaves();
    return `the view waits ${(waited / 1000).toFixed(1)} s`;
  });

assert(found.length, `No case has "${only}" in its name.`);
log(`Opening checks passed. ${found.join('; ')}.`);
