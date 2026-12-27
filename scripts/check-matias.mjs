import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as T from 'three';
import { timeSteps } from './pace.mjs';

// Matias Quintana on the zoo island (app/cuy-figure.ts: his day; app/cuy-figure-look.ts: his look), on the
// rig he shares with Alison and Filip and held to the island as it is built, wherever that stands:
// - his figure: fifteen meshes (his head turns on its neck) and 8,000 triangles at most with all his props, opaque and one-sided,
//   every colour on him at or under the town's figures' 0.55; built in steps, none longer than 8 ms;
// - his day: pure and periodic, the still pose of his feeding at time 0, his three activities in order (the
//   greens, the camera, the bass) with the walks between; MATIAS_DAY (the herd lives by it) is its times;
// - his motion, a sixtieth of a second at a time, his day round: Filip's bars (0.016 his root, 0.036 any
//   part, 0.02 a change of motion, 2.5 a second his heading), and for a walk whose boots are put down and
//   stay down, at 0.8 a second, what that takes: 0.019 his root, 0.044 his swinging arms, 0.075 the boot that
//   swings past, 0.026 its landing (more only where his way is steeper than 1 in 5); for his hop onto the
//   bench and his drop off it, 0.038 his root, 0.047 a leg, 0.05 as his boots leave the ground and as they come
//   to it and 0.036 in the rest of him: wherever in it a frame falls; a boot on the ground stays there (a
//   hundredth a step as a rule); his arms never straight;
// - his soles: the lower one 0.008 off his floor wherever that is level, 0.025 over a layer's edge or a
//   bridge's end; and that floor (matiasFloor) the one drawn, layer by layer (its table is printed when one
//   is off: cuy-plan's FLOOR and BRIDGES hold what is laid where);
// - his ways: 0.27 in plan from every solid but the bench he comes to and the wall before it, and all of him
//   0.01 or more from everything, everywhere, his bench under him and his bass on it apart;
// - his hands: on the greens and the stick, on the bass's neck and its strings all the while he plays, his
//   foot tapping; what he takes out and puts away comes and goes only inside his clothes or his closed hand, and
//   his camera from under his arm, not through his chest;
// - his bench: he sinks over his flat soles before he hops up, and his head goes on down as he lands; coming down
//   he slides off it, his feet on the ground first, and then his knees give; and he is on its boards, not in them;
// - his bass's strap: there all day and as long from first to last (hanging off the bench, under the bass in his
//   hands, round him), and clear of the ground;
// - held (Pause) he is at rest within a second and then never moves, raising the frame's `moved` while he
//   does; within a quarter of a second under reduced motion; from time 0 he never moves; and under reduced
//   motion with Play he goes about his day;
// - his looks: at each cuy that pulls at his greens as it does (leaning them to it, up to half a radian to either
//   side), past his camera down at their square, up from his strings at least three times; and at every turn
//   on the spot his head is ahead of his feet;
// - his greens: he takes them out of the barrow, his hand over its tub; each pull takes one leaf of them, the
//   one before the nose that pulls, till there is half of them or less; the rest he lays on the grass, and there
//   it lies, a cuy's nose at it, until it is eaten up;
// - from the island's own file view he is in sight at his three activities, and never long out of it on his ways;
//   and the ring round the house does not show through him as he walks past its front; at night he feeds them and
//   plays in a lantern's light;
// - the cuys keep off him (once the herd is on the island);
// - batched by the town he moves as he does here, his greens, his camera and his strap with him.
// What is wrong in someone else's part of the island (a leaf in his way, how the town batches him) is told at
// the end, with where it is, and fails the check as well.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  output = path.join(root, 'work', 'matias-check');
await fs.mkdir(output, { recursive: true });
await fs.copyFile(path.join(root, 'content/lab.json'), path.join(output, 'lab.json'));
const names = (await fs.readdir(path.join(root, 'app'))).filter((f) => /(?<!\.d)\.ts$/.test(f)).map((f) => f.slice(0, -3));
for (const name of names) {
  const source = await fs.readFile(path.join(root, 'app', name + '.ts'), 'utf8'),
    { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
  await fs.writeFile(path.join(output, name + '.mjs'), outputText.replace(/(['"])\.\/([\w-]+)\1/g, "'./$2.mjs'").replace("'../content/lab.json'", "'./lab.json'"));
}
/** A module of the app; with `copy`, one of its own, nothing in it worked out yet. */
const load = (name, copy = '') => import(pathToFileURL(path.join(output, name + '.mjs')).href + copy);
const F = await load('cuy-figure'),
  L = await load('cuy-figure-look'),
  R = await load('figure-rig'),
  C = await load('cuy-plan'),
  plan = await load('town-plan'),
  { animationFrame } = await load('town-shared'),
  { createCityMaterials } = await load('city-materials'),
  { buildCityModel } = await load('city-scene');
const frame = 1 / 60,
  f3 = (v) => v.toFixed(3),
  spot = (x, z) => `(${x.toFixed(2)}, ${z.toFixed(2)})`,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  v = new T.Vector3(),
  said = [],
  /** What is wrong in someone else's part of the island. */
  elsewhere = [];

/* ---- the island as it is built, in its own frame, without him and without what goes about ---- */
const model = await buildCityModel(),
  town = model.city ?? model.root ?? model.scene;
town.updateMatrixWorld(true);
const own = town.getObjectByName('matias');
assert(own, 'Matias is not in the town.');
const isle = own.parent.getWorldPosition(new T.Vector3()),
  H = 14,
  corners = [],
  greens = [],
  ofMesh = [],
  meshNames = [],
  /** The animals that stay: a mesh by itself, for their small doings, and in his way like all the rest. */
  company = town.getObjectByName('cuy-company');
assert(company, 'The animals that stay are not in the town.');
town.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || m.userData.noHit || !m.geometry.attributes.position) return;
  for (let p = m; p; p = p.parent) if (!p.visible || p === own || (p.userData.keepSeparate && p !== town && p !== company)) return;
  if (/water|sea|foam|smoke|cloud|rain|glow|hit/i.test(m.name) || m.material.transparent) return;
  const g = m.geometry,
    q = g.getAttribute('position');
  if (!g.boundingSphere) g.computeBoundingSphere();
  const s = g.boundingSphere.clone().applyMatrix4(m.matrixWorld);
  if (Math.hypot(s.center.x - isle.x, s.center.z - isle.z) - s.radius > H) return;
  const n = g.index ? g.index.count : q.count,
    colour = g.getAttribute('color'),
    at = [0, 0, 0].map(() => new T.Vector3());
  let used = false;
  for (let i = 0; i < n; i += 3) {
    at.forEach((p, k) => p.fromBufferAttribute(q, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld).sub(isle));
    if (at.every((p) => Math.hypot(p.x, p.z) > H - 0.5) || at.every((p) => p.y < -0.35)) continue;
    for (const p of at) corners.push(p.x, p.y, p.z);
    greens.push(colour && [0, 1, 2].map((k) => (g.index ? g.index.getX(i + k) : i + k)).every((c) => colour.getY(c) > 1.1 * colour.getX(c) && colour.getY(c) > 1.5 * colour.getZ(c)));
    ofMesh.push(meshNames.length);
    used = true;
  }
  if (used) meshNames.push({ name: `${m.name || m.parent.name || 'a mesh'} (${m.material.userData.surfaceKind ?? m.material.name})`, leaf: ['foliage', 'bark'].includes(m.material.userData.surfaceKind) });
});
const tris = Float32Array.from(corners),
  count = ofMesh.length;
// (Its triangles in a grid, a quarter of a unit a cell.)
const cell = 0.25,
  N = Math.ceil((2 * H) / cell),
  grid = Array.from({ length: N * N }, () => []),
  cellOf = (p) => clamp(Math.floor((p + H) / cell), 0, N - 1);
for (let t = 0; t < count; t++) {
  const o = t * 9,
    span = (a) => [Math.min(tris[o + a], tris[o + 3 + a], tris[o + 6 + a]), Math.max(tris[o + a], tris[o + 3 + a], tris[o + 6 + a])],
    [x0, x1] = span(0),
    [z0, z1] = span(2);
  for (let i = cellOf(x0); i <= cellOf(x1); i++) for (let j = cellOf(z0); j <= cellOf(z1); j++) grid[i * N + j].push(t);
}
/** The highest surface drawn at (x, z), no higher than `top`. */
function drawn(x, z, top) {
  let best = -Infinity;
  for (const t of grid[cellOf(x) * N + cellOf(z)]) {
    const o = t * 9,
      [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.subarray(o, o + 9),
      d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d,
      w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
    const y = u * ay + w * by + (1 - u - w) * cy;
    if (y <= top && y > best) best = y;
  }
  return best;
}
const tri = new T.Triangle(),
  close = new T.Vector3(),
  seen = new Int32Array(count).fill(-1);
let asked = 0;
/** The nearest of the island's triangles within `far` of a point (the island's frame), but those `skip` says (a triangle, and the point on it): its distance, that point and its mesh. */
function nearest(p, far, skip) {
  let best = null;
  asked++;
  for (let i = cellOf(p.x - far); i <= cellOf(p.x + far); i++)
    for (let j = cellOf(p.z - far); j <= cellOf(p.z + far); j++)
      for (const t of grid[i * N + j]) {
        if (seen[t] === asked) continue;
        seen[t] = asked;
        const o = t * 9,
          within = best?.d ?? far;
        if (Math.min(tris[o + 1], tris[o + 4], tris[o + 7]) > p.y + within || Math.max(tris[o + 1], tris[o + 4], tris[o + 7]) < p.y - within) continue;
        tri.a.fromArray(tris, o);
        tri.b.fromArray(tris, o + 3);
        tri.c.fromArray(tris, o + 6);
        const d = tri.closestPointToPoint(p, close).distanceTo(p);
        if (d < within && !skip?.(close, o)) best = { d, at: close.clone(), of: meshNames[ofMesh[t]] };
      }
  return best;
}

/* ---- his figure ---- */
const library = createCityMaterials(),
  parent = new T.Group(),
  animated = [];
{
  // (Each step at its best of four builds, at the limits' pace: the machine may be a slower one, or busy with something else.)
  const fresh = [];
  for (let k = 0; k < 4; k++) fresh.push((await load('cuy-figure', '?build=' + k)).placeMatiasSteps);
  const { best } = timeSteps(fresh.length, (k) => fresh[k]({ material: library.material, animated: [] }, new T.Group())),
    longest = Math.max(...best);
  assert(longest <= 8, `The longest step of Matias's build takes ${longest.toFixed(1)} ms at the limits' pace (its ${best.indexOf(longest) + 1}th): 8 at the most.`);
  said.push(`built in ${best.length} steps, ${Math.round(best.reduce((a, b) => a + b, 0))} ms in all at the limits' pace, the longest ${longest.toFixed(1)}`);
}
const { root: him, plan: D, figure } = F.placeMatias({ material: library.material, animated }, parent),
  { joints, props } = figure,
  entry = animated[0],
  S = L.MATIAS_SCALE,
  P = D.period,
  site = D.site,
  floor = site.floor,
  meshes = [];
him.traverse((o) => o.isMesh && meshes.push(o));
assert(animated.length === 1 && entry.object === him && him.name === 'matias' && him.userData.keepSeparate && him.userData.prebatched, 'Matias is not one entry in the animated list on a pivot of his own.');
{
  const triangles = meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0),
    colour = new T.Color();
  assert(meshes.length <= 15 && triangles <= 8000, `Matias is ${meshes.length} meshes and ${triangles} triangles with his props: 15 and 8,000 at the most.`);
  for (const m of meshes) {
    const c = m.geometry.getAttribute('color'),
      name = `Matias's ${m.parent.name}/${m.name}`;
    assert(['fabric', 'paint'].includes(m.material.userData.surfaceKind) && m.material.side === T.FrontSide && !m.material.transparent && m.material.opacity === 1, `${name} is not an opaque one-sided figure's surface.`);
    assert(c?.count === m.geometry.getAttribute('position').count, `${name} has no colours on its corners.`);
    for (let k = 0; k < c.count; k++) {
      colour.fromBufferAttribute(c, k).convertLinearToSRGB();
      const max = Math.max(colour.r, colour.g, colour.b),
        s = max ? (max - Math.min(colour.r, colour.g, colour.b)) / max : 0;
      assert(s <= 0.55 + 1e-4, `${name} wears a colour louder than the town's figures (#${colour.getHexString()}, ${f3(s)}).`);
    }
  }
  said.push(`${meshes.length} meshes and ${triangles} triangles with all his props`);
}

/* ---- his day ---- */
/** He has the greens in his hand: from when it closes on them in the barrow until it opens over the grass. */
const holdsGreens = (day) => day.greens > 0.48 && day.laid < 0.42;
const alike = (a, b, at = '') => {
  for (const key of Object.keys(a)) {
    const [p, q] = [a[key], b[key]];
    if (typeof p === 'number') assert(Math.abs(p - q) < 1e-6, `${at}.${key}: ${p} and ${q}`);
    else if (typeof p === 'object') alike(p, q, `${at}.${key}`);
    else assert.equal(p, q, `${at}.${key}`);
  }
};
{
  assert(P > 130 && P < 200, `Matias's day is ${P} s round.`);
  for (let t = 0.13; t < P; t += 2.71) {
    assert.deepEqual(D.day(t), D.day(t), `Matias's day at ${f3(t)} s is not the same twice.`);
    alike(D.day(t), D.day(t + P), `a day on from ${f3(t)} s`);
  }
  assert.deepEqual(D.day(0), D.still(0), 'Matias at time 0 is not a still pose.');
  const first = D.day(0);
  assert(first.station === 'feed' && first.kneel === 1 && first.offer === 1 && first.greens === 1, 'Matias at time 0 is not on his knee with the greens held out.');
  const stations = D.acts.map((a) => a.station).filter((s, i, all) => s !== all[i - 1]);
  assert.deepEqual(stations, ['feed', 'walk', 'film', 'walk', 'play', 'walk', 'feed'], `Matias's day goes ${stations.join(', ')}.`);
  const M = F.MATIAS_DAY;
  for (const key of ['feed', 'film', 'play']) assert(M[key][0] === D.times[key][0] && M[key][1] === D.times[key][1] && D.day((M[key][0] + M[key][1]) / 2).station === key, `MATIAS_DAY.${key} is not when he does it.`);
  assert(M.period === P, 'MATIAS_DAY.period is not his day\'s.');
  said.push(`his day ${P.toFixed(1)} s round (feeding ${M.feed.map((t) => t.toFixed(1)).join(' to ')}, filming ${M.film.map((t) => t.toFixed(1)).join(' to ')}, playing ${M.play.map((t) => t.toFixed(1)).join(' to ')})`);
}

/* ---- what of him is measured ---- */
/** What he does quickly: his turns on the spot, down on his knee and up, at the barrow, with his bass and on his bench. */
const quick = D.acts.filter((a) => a.kind !== 'walk' && a.t1 - a.t0 < 3);
const shows = (o) => {
    for (let p = o; p && p !== parent; p = p.parent) if (!p.visible) return false;
    return true;
  },
  step = 11,
  points = meshes.reduce((n, m) => n + Math.ceil(m.geometry.attributes.position.count / step), 0),
  /** Which mesh each point is on, and whether that is a shin or a boot, or a thigh. */
  who = meshes.flatMap((m, j) => Array.from({ length: Math.ceil(m.geometry.attributes.position.count / step) }, () => j)),
  legs = meshes.map((m) => joints.knees.includes(m.parent) || joints.legs.includes(m.parent)),
  sample = () => {
    parent.updateMatrixWorld(true);
    const at = new Float64Array(points * 3),
      vis = meshes.map(shows);
    let k = 0;
    meshes.forEach((m, j) => {
      const q = m.geometry.attributes.position,
        e = m.matrixWorld.elements;
      for (let i = 0; i < q.count; i += step, k += 3) {
        if (!vis[j]) {
          at[k] = NaN;
          continue;
        }
        const [x, y, z] = [q.getX(i), q.getY(i), q.getZ(i)];
        at[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
        at[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        at[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    });
    return { at, vis, x: him.position.x, y: him.position.y, z: him.position.z };
  },
  /** How far his root, a leg of his and any other part moved between two samples. */
  moved = (now, was) => {
    const m = { root: Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z), leg: 0, part: 0, of: '' };
    for (let k = 0; k < now.at.length; k += 3) {
      const d = Math.hypot(now.at[k] - was.at[k], now.at[k + 1] - was.at[k + 1], now.at[k + 2] - was.at[k + 2]),
        key = legs[who[k / 3]] ? 'leg' : 'part';
      // (What does not show has no place; a NaN in what does stays, and is over every bar.)
      if (d > m[key] || (Number.isNaN(d) && now.vis[who[k / 3]] && was.vis[who[k / 3]])) {
        m[key] = d;
        if (key === 'part') m.of = meshes[who[k / 3]].parent.name;
      }
    }
    return m;
  };
/** His soles: the corners under each boot. */
const soles = joints.knees.map((knee) => {
    const m = knee.children.find((c) => c.isMesh),
      q = m.geometry.attributes.position,
      under = [];
    for (let i = 0; i < q.count; i++) if (q.getY(i) < -0.135) under.push(i);
    return { m, under };
  }),
  /** How far the lowest of a boot is over his floor, and that corner. */
  low = ({ m, under }) => {
    let best = Infinity,
      id = 0;
    for (const i of under) {
      v.fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld);
      const d = v.y - floor(v.x, v.z);
      if (d < best) [best, id] = [d, i];
    }
    return { d: best, id };
  },
  corner = ({ m }, i) => new T.Vector3().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld),
  level = (x, z) => {
    const y = floor(x, z);
    for (let a = 0; a < 8; a++) if (Math.abs(floor(x + 0.24 * Math.sin((a * Math.PI) / 4), z + 0.24 * Math.cos((a * Math.PI) / 4)) - y) > 0.004) return false;
    return true;
  };

/* ---- the moments in which one thing he does ends and the next begins ---- */
// (A frame may fall on one of them exactly: in it, too, he stands on his floor.)
for (const { kind, t0 } of D.acts) {
  const [y, next] = [t0, t0 + 1e-4].map((t) => (entry.update(t, 0, 0), him.position.y));
  assert(Math.abs(next - y) < 0.01, `At ${f3(t0)} s, as his '${kind}' begins, Matias is ${f3(next - y)} lower than a moment later.`);
}

/* ---- his motion, his soles, what comes and goes ---- */
{
  const most = { root: 0, part: 0, leg: 0, pop: 0, turn: 0, reach: 0, level: 0, edge: 0 },
    // How steep his way is, a frame at a time. (Where it is steeper than 1 in 5 within a second of him he
    // may move faster: the crest walk's ends were, before the land eased them.)
    slopes = Array.from({ length: Math.ceil(P / frame) + 3 }, (_, n) => Math.abs(Math.tan(D.day(n * frame).slope))),
    slides = [],
    flips = [],
    slide = [0, 0],
    /** One frame's motion held to its bars: how far his root, a part and a leg of his went in it, and how far off the frame before's (`before`) that is. Returns it, for the next. */
    held = (now, was, before, day, prev, n, when) => {
      const m = moved(now, was),
        steep = Math.max(0, Math.max(...slopes.slice(Math.max(0, n - 60), n + 61)) - 0.2),
        walks = day.pace > 0 || prev.pace > 0,
        /** Up onto the bench, or down off it. */
        hops = (day.sit > 0 && day.sit < 1) || (prev.sit > 0 && prev.sit < 1),
        delta = now.at.map((p, k) => p - was.at[k]);
      assert(m.root <= (hops ? 0.038 : 0.019 + 0.04 * steep), `${when} Matias's root moves ${f3(m.root)} in a sixtieth of a second.`);
      assert(m.part <= (walks || hops ? 0.044 : 0.036), `${when} Matias's ${m.of} moves ${f3(m.part)} in a sixtieth of a second.`);
      assert(m.leg <= (walks ? 0.075 + 0.15 * steep : hops ? 0.047 : 0.036), `${when} a leg of Matias's moves ${f3(m.leg)} in a sixtieth of a second.`);
      if (before) {
        // (His legs', and the rest of him.)
        const pops = [
          [0, 0],
          [0, 0],
        ];
        for (let k = 0; k < delta.length; k += 3) {
          const d = Math.hypot(delta[k] - before[k], delta[k + 1] - before[k + 1], delta[k + 2] - before[k + 2]),
            its = pops[legs[who[k / 3]] ? 0 : 1];
          if (d > its[0]) [its[0], its[1]] = [d, k];
        }
        pops.forEach(([pop, of], i) => {
          assert(pop <= (walks ? 0.026 + 0.08 * steep : hops ? (i ? 0.036 : 0.05) : 0.02), `${when} Matias's ${meshes[who[of / 3]].parent.name} pops (its motion ${f3(pop)} off the frame before's).`);
          most.pop = Math.max(most.pop, pop);
        });
      }
      for (const key of ['root', 'part', 'leg']) most[key] = Math.max(most[key], m[key]);
      return delta;
    };
  entry.update(0, 0, 0);
  let was = sample(),
    before = null,
    day = D.day(0),
    lows = soles.map(low);
  for (let n = 1; n <= Math.ceil(P / frame) + 2; n++) {
    const t = n * frame,
      prev = day;
    entry.update(t, 0, 0);
    day = D.day(t);
    const now = sample(),
      walks = day.pace > 0 || prev.pace > 0,
      when = `At ${f3(t)} s (${day.station})`,
      delta = held(now, was, before, day, prev, n, when);
    const turn = Math.abs(plan.angleDiff(day.heading, prev.heading)) / frame;
    assert(turn <= 2.5, `${when} Matias turns ${f3(turn)} a second.`);
    // Out of its reach his arm would go straight: whatever he holds or takes hold of.
    for (const [k, on] of [[0, holdsGreens(day) || day.film > 0.6 || day.bass > 0.95], [1, day.kneel > 0.95 || day.bass > 0.26]])
      if (on) {
        const reach = R.figureHand(joints, k).distanceTo(joints.arms[k].position);
        assert(reach < 0.2145, `${when} Matias's ${k ? 'left' : 'right'} arm goes straight (${f3(reach)}).`);
        most.reach = Math.max(most.reach, reach);
      }
    // His soles, but while he sits: on his floor; and a boot he stands on stays where it is.
    const lowest = soles.map(low);
    if (day.sit === 0) {
      const d = Math.min(...lowest.map((l) => l.d)),
        flat = level(day.x, day.z);
      assert(Math.abs(d) <= (flat ? 0.008 : 0.025), `${when} Matias's lower sole is ${f3(d)} off his floor at ${spot(day.x, day.z)}, which is ${flat ? 'level' : 'not level'} there.`);
      most[flat ? 'level' : 'edge'] = Math.max(most[flat ? 'level' : 'edge'], Math.abs(d));
      for (const i of [0, 1])
        if (walks && day.legs[i][1] === 0 && prev.legs[i][1] === 0) {
          const at = corner(soles[i], lows[i].id),
            from = v.set(...at.toArray()).clone();
          entry.update(t - frame, 0, 0);
          parent.updateMatrixWorld(true);
          from.copy(corner(soles[i], lows[i].id));
          entry.update(t, 0, 0);
          parent.updateMatrixWorld(true);
          slide[i] += Math.hypot(at.x - from.x, at.z - from.z);
        } else if (slide[i]) {
          slides.push(slide[i]);
          slide[i] = 0;
        }
    }
    lows = lowest;
    // What comes and goes does it out of sight: inside his chest, or closed small in his hand.
    meshes.forEach((mesh, j) => {
      if (now.vis[j] === was.vis[j]) return;
      flips.push(mesh.parent.name);
      assert(Object.values(props).includes(mesh.parent), `${when} Matias's ${mesh.parent.name} comes or goes.`);
      if (!now.vis[j]) {
        entry.update(t - frame, 0, 0);
        parent.updateMatrixWorld(true);
      }
      const chest = joints.body.matrixWorld.clone().invert(),
        hands = [0, 1].map((k) => R.figureHand(joints, k).applyMatrix4(him.matrixWorld)),
        { index, attributes: { position: q } } = mesh.geometry,
        three = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
      for (let i = 0; i < (index?.count ?? q.count); i++) {
        // (A triangle drawn in to a point shows nothing.)
        if (i % 3 === 0) three.forEach((p, k) => p.fromBufferAttribute(q, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
        if (tri.set(...three).getArea() < 1e-8) continue;
        v.copy(three[i % 3]);
        const hand = Math.min(...hands.map((h) => h.distanceTo(v))),
          c = v.clone().applyMatrix4(chest),
          inside = Math.hypot(c.x / 0.165, c.z / 0.14) < 1 && c.y > 0.27 && c.y < 0.64;
        assert(inside || hand < 0.075 * S, `${when} Matias's ${mesh.parent.name} ${now.vis[j] ? 'comes' : 'goes'} in sight (${f3(hand)} from his hand).`);
      }
      entry.update(t, 0, 0);
      parent.updateMatrixWorld(true);
    });
    most.turn = Math.max(most.turn, turn);
    [was, before] = [now, delta];
  }
  // His day is as long as his ways are, so a frame may fall anywhere in what he does quickly: that again, a third and two thirds of a frame on.
  for (const act of quick)
    for (const off of [1 / 3, 2 / 3]) {
      let last = null;
      for (let n = Math.floor(act.t0 / frame) - 3; n * frame < act.t1; n++) {
        const t = (n + off) * frame;
        entry.update(t, 0, 0);
        const now = sample(),
          its = D.day(t);
        last = { now, day: its, delta: last && held(now, last.now, last.delta, its, last.day, n, `At ${f3(t)} s (${its.station})`) };
      }
    }
  assert.deepEqual([...flips].sort((a, b) => a.localeCompare(b)), ['camera', 'camera', 'greens', 'greens'], `Of Matias's things come or go: ${flips.join(', ')}.`);
  slides.sort((a, b) => a - b);
  const median = slides[slides.length >> 1];
  assert(median <= 0.01 && slides.at(-1) <= 0.075, `Matias's boot slides over the ground ${f3(median)} a step, ${f3(slides.at(-1))} at the most.`);
  said.push(`moving ${f3(most.root)} his root, ${f3(most.part)} a part and ${f3(most.leg)} a swinging boot a frame at the most, his motion never changing by more than ${f3(most.pop)} and his heading by ${most.turn.toFixed(2)} a second; ${slides.length} steps, his boot sliding ${f3(median)} on the ground as a rule (${f3(slides.at(-1))} on his tightest turn); his soles ${f3(most.level)} off his floor on the level and ${f3(most.edge)} over an edge; his arms never straight (${f3(most.reach)} of 0.215)`);
}

/* ---- his floor against the one drawn ---- */
{
  const layers = new Map(),
    B = C.BRIDGES,
    layerAt = (x, z) => {
      const { phi, r } = C.toPolar(x, z);
      for (const { from: a, to: b } of B.spans)
        if (Math.abs(r - B.r) < B.half + 0.14 && phi > a - 0.05 && phi < b + 0.05) return phi > a + 0.02 && phi < b - 0.02 ? 'bridges' : 'their ends';
      if (C.inSierra(x, z)) return C.sierraWalk(x, z) < -0.03 ? 'setts' : 'their edge';
      const hub = Math.min(C.plaza(x, z), C.forecourt(x, z), C.arrival(x, z)),
        boards = C.boardwalk(x, z);
      if (hub < -0.05) return 'paving';
      if (hub < 0.3) return 'its edge';
      if (boards < -0.03) return 'boards';
      if (C.costaWalk(x, z) < -0.03) return 'flags';
      return Math.hypot(x - C.MEADOW.x, z - C.MEADOW.z) < C.MEADOW.r ? 'turf' : 'edges';
    };
  for (const line of Object.values(site.ways)) {
    const long = plan.polylineLength(line);
    for (let d = 0; d < long; d += 0.03) {
      const p = plan.samplePolyline(line, d),
        q = plan.samplePolyline(line, Math.min(long - 1e-6, d + 0.01)),
        h = Math.atan2(q.x - p.x, q.z - p.z);
      for (const s of [-0.07, 0.07]) {
        const [x, z] = [p.x + Math.cos(h) * s, p.z - Math.sin(h) * s],
          his = floor(x, z),
          name = layerAt(x, z);
        if (!layers.has(name)) layers.set(name, []);
        layers.get(name).push(drawn(x, z, his + 0.12) - his);
      }
    }
  }
  const rows = [...layers].map(([name, off]) => {
      off.sort((a, b) => a - b);
      const at = (p) => off[Math.min(off.length - 1, Math.floor(p * off.length))];
      return { name, n: off.length, low: at(0.1), mid: at(0.5), high: at(0.9) };
    }),
    table = rows.map((r) => `  ${r.name.padEnd(11)} drawn ${r.mid >= 0 ? '+' : ''}${f3(r.mid)} over his floor (a tenth under ${f3(r.low)}, a tenth over ${f3(r.high)}; ${r.n} points)`).join('\n');
  for (const r of rows) if (!/edge|ends/.test(r.name)) assert(Math.abs(r.mid) <= 0.0125 && r.high <= 0.03, `The keeper's floor (cuy-plan's FLOOR and BRIDGES) is not the one that is drawn (${r.name}):\n${table}`);
  // And his boots on the floor as it is drawn: none sinks into it as it swings past or stands, nor stands over it.
  const deep = [],
    over = [];
  for (let t = 0; t < P; t += 0.1) {
    const day = D.day(t);
    if (day.sit > 0) continue;
    entry.update(t, 0, 0);
    parent.updateMatrixWorld(true);
    soles.forEach(({ m, under }, i) => {
      let lowest = Infinity;
      for (const [n, c] of under.entries()) {
        if (n % 3) continue;
        v.fromBufferAttribute(m.geometry.attributes.position, c).applyMatrix4(m.matrixWorld);
        lowest = Math.min(lowest, v.y - drawn(v.x, v.z, v.y + 0.09));
      }
      deep.push(-lowest);
      if (day.pace > 0 && day.legs[i][1] === 0) over.push(lowest);
    });
  }
  deep.sort((a, b) => a - b);
  over.sort((a, b) => a - b);
  const [sinks, floats] = [deep[Math.floor(0.99 * deep.length)], over[Math.floor(0.9 * over.length)]];
  assert(sinks <= 0.03 && floats <= 0.03, `Matias's boots go ${f3(sinks)} into the floor as it is drawn, and the one he stands on stays ${f3(floats)} over it.`);
  said.push(`his boots ${f3(Math.max(0, sinks))} into it at the most and the one he stands on ${f3(floats)} over it (99 and 90 in 100)`);
  said.push(`his floor the one drawn (the most a layer is off ${f3(Math.max(...rows.filter((r) => !/edge|ends/.test(r.name)).map((r) => Math.abs(r.mid))))})`);
}

/* ---- his ways and all of him clear of the island ---- */
/** A place on his bench: along it (to his left) and before it, from where he sits. */
const onBench = (x, z, { x: sx, z: sz, heading } = site.seat) => [(x - sx) * Math.cos(heading) - (z - sz) * Math.sin(heading), (x - sx) * Math.sin(heading) + (z - sz) * Math.cos(heading)];
{
  const seat = site.seat,
    /** Whether a point is of the ground he walks on (no more than `by` over his floor there: a layer's edge, a board), or a triangle of his bench. */
    ground = (q, by = 0.06) => q.y < floor(q.x, q.z) + by,
    bench = (o) => [0, 3, 6].every((k) => {
      const [across, ahead] = onBench(tris[o + k], tris[o + k + 2]);
      return Math.abs(across) < 0.9 && Math.abs(ahead + 0.035) < 0.24 && tris[o + k + 1] < seat.top + 0.03;
    }),
    /** Or a leaf of the heap in his barrow, which he puts his hand in. */
    heap = (o) => greens[o / 9] && [0, 3, 6].every((k) => Math.hypot(tris[o + k] - C.KEEPER.barrow.at[0], tris[o + k + 2] - C.KEEPER.barrow.at[1]) < 0.62),
    leaves = new Map(),
    /** A leaf in his way is the planting's: told at the end, once a plant. */
    leaf = (at, d, t, what) => {
      const key = `${Math.round(at.x * 2)} ${Math.round(at.z * 2)}`;
      if (!leaves.has(key) || leaves.get(key).d > d) leaves.set(key, { d, text: `a leaf or a stem at (${at.toArray().map((p) => p.toFixed(2)).join(', ')}) is ${f3(d)} from ${what} at ${t.toFixed(1)} s` });
    };
  // The bench is where he sits, and nothing is on it or before it.
  {
    // (The highest of it: its boards have a gap between them.)
    const under = Math.max(...[-0.13, -0.03, 0.06].map((ahead) => drawn(seat.x + Math.sin(seat.heading) * ahead, seat.z + Math.cos(seat.heading) * ahead, seat.top + 0.2)));
    assert(Math.abs(under - seat.top) < 0.013, `Matias sits ${f3(seat.top)} high, and his bench's top is ${f3(under)}.`);
  }
  // His ways, from a boot's top to the top of his head.
  let least = Infinity,
    all = Infinity;
  for (const [name, line] of Object.entries(site.ways)) {
    const long = plan.polylineLength(line);
    for (let d = 0; d <= long; d += 0.06) {
      const p = plan.samplePolyline(line, Math.min(long - 1e-6, d)),
        y = floor(p.x, p.z),
        [across, ahead] = onBench(p.x, p.z);
      // (Before the bench and the crest's wall he goes between the two; and he kneels down among what is on the meadow.)
      if ((Math.abs(across) < 1.5 && Math.abs(ahead) < 0.8) || Math.hypot(p.x - site.up[0], p.z - site.up[1]) < 0.2) continue;
      for (const up of [0.12, 0.3, 0.5, 0.7, 0.9]) {
        const near = nearest(v.set(p.x, y + up, p.z), 0.27, (q) => ground(q));
        // (A step's edge, a bank beside him: under his boots' tops.)
        if (!near || near.at.y < y + 0.1) continue;
        const off = Math.hypot(near.at.x - p.x, near.at.z - p.z);
        if (near.of.leaf) leaf(near.at, off, 0, `the line of his way ${name}`);
        else {
          assert(off >= 0.27, `Matias's way ${name} passes ${f3(off)} from ${near.of.name} at ${spot(near.at.x, near.at.z)}, ${f3(near.at.y - y)} up.`);
          least = Math.min(least, off);
        }
      }
    }
  }
  // All of him, his props too: every fifth of a second, and in what he does quickly every thirtieth.
  const times = Array.from({ length: Math.floor(P / 0.2) }, (_, n) => 0.05 + 0.2 * n);
  for (const { t0, t1 } of quick) for (let t = t0 - 0.3; t < t1 + 0.1; t += 1 / 30) times.push(t);
  for (const t of times) {
    entry.update(t, 0, 0);
    const now = sample(),
      day = D.day(t),
      seated = day.station === 'play';
    for (let k = 0; k < now.at.length; k += 3) {
      if (Number.isNaN(now.at[k])) continue;
      const m = meshes[who[k / 3]];
      // (His bass lies on the bench until he takes it, its strap over the edge of it; his seat is on it.)
      const lies = day.bass < 0.35;
      if (m.parent === props.bass && lies) continue;
      v.set(now.at[k], now.at[k + 1], now.at[k + 2]);
      // (A boot goes over a step as near as it likes: his soles are measured against the floor drawn, above.)
      const boot = joints.knees.includes(m.parent) ? 0.1 : 0.06,
        near = nearest(v, 0.06, (q, o) => ground(q, boot) || ((seated || (m.parent === props.strap && lies)) && bench(o)) || (day.greens > 0 && day.greens < 1 && heap(o)));
      if (!near) continue;
      if (near.of.leaf) {
        if (near.d < 0.02) leaf(near.at, near.d, t, `his ${m.parent.name}`);
      } else {
        assert(near.d >= 0.01, `At ${f3(t)} s (${day.station}) Matias's ${m.parent.name} is ${f3(near.d)} from ${near.of.name} at (${near.at.toArray().map(f3).join(', ')}).`);
        all = Math.min(all, near.d);
      }
    }
  }
  elsewhere.push(...[...leaves.values()].map((l) => l.text));
  said.push(`his ways ${Number.isFinite(least) ? f3(least) : '0.27 or more'} from what stands by them, and all of him ${Number.isFinite(all) ? f3(all) : '0.06 or more'} from everything`);
}

/* ---- up onto his bench, and down off it ---- */
{
  const { seat, before } = site,
    [from, to] = D.times.play,
    long = D.acts.find((a) => a.kind === 'sit').t1 - D.acts.find((a) => a.kind === 'sit').t0,
    stood = floor(...before),
    /** Its boards as they are drawn: how far before him and behind him each goes, how thick they are and how long. */
    boards = [];
  {
    const spans = [];
    let [under, half] = [0, 0];
    for (let t = 0; t < count; t++) {
      const at = [0, 3, 6].map((k) => [...onBench(tris[t * 9 + k], tris[t * 9 + k + 2]), tris[t * 9 + k + 1] - seat.top]);
      // (Not the stones they lie on: those end under them.)
      if (!at.every(([across, ahead, y]) => Math.abs(across) < 0.7 && Math.abs(ahead) < 0.35 && y < 0.02 && y > -0.12) || at.every((p) => p[2] < -0.06)) continue;
      spans.push([Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[1]))]);
      under = Math.min(under, ...at.map((p) => p[2]));
      half = Math.max(half, ...at.map((p) => Math.abs(p[0])));
    }
    for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) {
      const last = boards.at(-1);
      if (last && a < last.to + 1e-4) last.to = Math.max(last.to, b);
      else boards.push({ from: a, to: b, under, half });
    }
    assert(boards.length === 2 && boards.every((b) => b.to - b.from > 0.1), `Matias's bench has ${boards.length} boards.`);
  }
  const at = (t) => {
      entry.update(t, 0, 0);
      parent.updateMatrixWorld(true);
      const boots = soles.map(({ m, under }) => under.map((i) => corner({ m }, i).y - stood));
      return { root: him.position.y - stood, head: joints.head.getWorldPosition(new T.Vector3()).y - stood, soles: boots.map((b) => Math.min(...b)), tops: boots.map((b) => Math.max(...b)) };
    },
    every = (a, b) => Array.from({ length: Math.round((b - a) / 0.01) + 1 }, (_, n) => at(a + n * 0.01)),
    [up, down] = [every(from - long, from), every(to, to + long)],
    sat = at(from + 0.5).root,
    /** How far his heels or his toes are off the ground (a sole's own edge is a little up). */
    tipped = (p) => Math.max(...p.tops) - Math.max(...up[0].tops);
  // Up: his soles flat till he has sunk, his head on its way down when he is on the bench.
  const leaves = up.findIndex((p) => Math.max(...p.soles) > 0.012),
    sinks = Math.min(...up.slice(0, leaves).map((p) => p.root)),
    lowest = up.findIndex((p) => p.root === sinks),
    lands = up.findIndex((p, i) => i > leaves && p.root < sat && up[i - 1].root >= sat),
    nods = Math.min(...up.slice(lands).map((p) => p.head)) - up.at(-1).head;
  assert(sinks < -0.045 && up.slice(0, lowest).every((p) => tipped(p) < 0.012), `Matias hops onto his bench from ${f3(-sinks)} down, his heels ${f3(Math.max(...up.slice(0, lowest).map(tipped)))} off the ground.`);
  assert(lands > 0 && nods < -0.015, `Matias's head goes on down only ${f3(-nods)} as he lands on his bench.`);
  // Down: off its edge, no higher than he sat; his feet on the ground first, and then his knees give.
  const meets = down.findIndex((p) => Math.min(...p.soles) < 0.012),
    gives = Math.min(...down.slice(meets).map((p) => p.root)),
    rises = Math.max(...down.map((p) => p.root)) - sat;
  assert(rises < 0.01 && down[meets].root > -0.03 && gives < -0.045, `Coming down from his bench Matias goes up ${f3(rises)}, his feet meet the ground with his hips ${f3(down[meets].root)} over where they are when he stands, and his knees give ${f3(-gives)}.`);
  assert(down.slice(meets).every((p) => tipped(p) < 0.02 && Math.max(...p.soles) < 0.012), `Matias comes down from his bench on his toes or on one foot (${f3(Math.max(...down.slice(meets).map((p) => Math.max(tipped(p), ...p.soles))))}).`);
  // On its boards, not in them: his hand as he goes for the bass, the bass as he lifts it off them, and he.
  const [first, last] = [D.acts.find((a) => a.kind === 'take').t0, D.acts.findLast((a) => a.kind === 'take').t1];
  let deep = 0;
  for (let t = first; t < last; t += t > from + 1.3 && t < to - 1.3 ? 0.31 : 2 * frame) {
    entry.update(t, 0, 0);
    const now = sample(),
      lies = D.day(t).bass < 0.27;
    for (let k = 0; k < now.at.length; k += 3) {
      const y = now.at[k + 1] - seat.top;
      if (!(y < 0 && y > boards[0].under) || (lies && meshes[who[k / 3]].parent === props.bass)) continue;
      const [across, ahead] = onBench(now.at[k], now.at[k + 2]);
      for (const b of boards) {
        const d = Math.min(-y, y - b.under, ahead - b.from, b.to - ahead, b.half - Math.abs(across));
        assert(d < 0.012, `At ${f3(t)} s Matias's ${meshes[who[k / 3]].parent.name} is ${f3(d)} in the wood of his bench.`);
        deep = Math.max(deep, d);
      }
    }
  }
  said.push(`he sinks ${f3(-sinks)} before he hops onto his bench and his head goes ${f3(-nods)} on as he lands; coming down his feet meet the ground with his hips ${f3(down[meets].root)} off standing, and his knees give ${f3(-gives)}; nothing of him or his bass more than ${f3(deep)} in its wood`);
}

/* ---- his hand on the greens and on the camera's stick ---- */
{
  // (An arm that cannot reach what it goes to stops short of it, its elbow never straight: so the hand itself is measured, from when it has closed on each to when it lets go.)
  const palms = Object.fromEntries(['greens', 'camera'].map((prop) => [prop, new T.Vector3(...L.palmOf(L.MATIAS_HOLDS[prop]))])),
    most = { greens: 0, camera: 0 };
  for (let t = 0; t < P; t += 0.05) {
    const day = D.day(t),
      held = [...(holdsGreens(day) ? ['greens'] : []), ...(day.film > 0.66 ? ['camera'] : [])];
    if (!held.length) continue;
    entry.update(t, 0, 0);
    parent.updateMatrixWorld(true);
    for (const prop of held) {
      const off = props[prop].worldToLocal(R.figureHand(joints, 0).applyMatrix4(him.matrixWorld)).distanceTo(palms[prop]);
      assert(off < 2e-3, `At ${f3(t)} s (${day.station}) Matias's hand is ${f3(off)} off the ${prop}.`);
      most[prop] = Math.max(most[prop], off);
    }
  }
  said.push(`his hand on the greens and on the camera's stick (${f3(Math.max(most.greens, most.camera))} off them)`);
}

/* ---- where his camera comes from ---- */
{
  // Out from under his arm and back there: what of it goes through his waistcoat does it at his right side, and nowhere else.
  const mesh = props.camera.children.find((c) => c.isMesh),
    q = mesh.geometry.attributes.position,
    { piece } = props.camera.userData;
  let most = 0,
    out = 0;
  for (let t = 0; t < P; t += frame) {
    const { film } = D.day(t);
    if (film <= 0 || film >= 0.62) continue;
    entry.update(t, 0, 0);
    if (!props.camera.visible) continue;
    parent.updateMatrixWorld(true);
    const trunk = joints.body.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    for (let i = 0; i < q.count; i++) {
      if (piece[i] === L.PIECES.camera.fist) continue;
      v.fromBufferAttribute(q, i).applyMatrix4(trunk);
      const e = Math.hypot(v.x / 0.162, v.z / 0.143);
      if (e > 1) out++;
      // (Just under the cloth: how far round from his right side.)
      if (e > 1 || e < 0.85 || v.y < 0.27 || v.y > 0.6) continue;
      const round = Math.abs(Math.atan2(v.z, -v.x));
      assert(round < 0.95, `At ${f3(t)} s Matias's camera goes through his waistcoat ${f3(round)} round from his right side.`);
      most = Math.max(most, round);
    }
  }
  assert(most > 0 && out > 0, "Matias's camera does not come out of his waistcoat.");
  said.push(`his camera comes from under his arm (${f3(most)} round from his side at the most)`);
}

/* ---- his hands on what he plays ---- */
{
  const N = L.MATIAS_HOLDS.neck,
    [from, to] = D.times.play,
    range = { along: [Infinity, -Infinity], foot: [Infinity, -Infinity], stroke: [Infinity, -Infinity] },
    wide = (r, x) => ([r[0], r[1]] = [Math.min(r[0], x), Math.max(r[1], x)]);
  for (let t = from + 0.2; t < to - 0.1; t += 0.05) {
    entry.update(t, 0, 0);
    parent.updateMatrixWorld(true);
    const inBass = (k) => props.bass.worldToLocal(R.figureHand(joints, k).applyMatrix4(him.matrixWorld)),
      [right, left] = [inBass(0), inBass(1)],
      palm = Math.hypot(left.y - N.at[1], left.z - N.at[2]),
      strings = Math.hypot(right.x - L.MATIAS_PLUCK[0], right.y - L.MATIAS_PLUCK[1], right.z - L.MATIAS_PLUCK[2]);
    assert(palm > N.r && palm < N.r + 0.03 && left.x > 0.19 && left.x < 0.33, `At ${f3(t)} s Matias's left hand is ${f3(palm)} from the bass's neck, ${f3(left.x)} up it.`);
    assert(strings < 0.02, `At ${f3(t)} s Matias's right hand is ${f3(strings)} off the strings.`);
    assert(props.strap.visible && props.bass.visible, `At ${f3(t)} s Matias plays without his bass or its strap.`);
    wide(range.along, left.x);
    wide(range.stroke, right.y);
    wide(range.foot, joints.knees[1].rotation.x);
  }
  const span = ([a, b]) => b - a;
  assert(span(range.along) > 0.06 && span(range.stroke) > 0.008 && span(range.foot) > 0.2, `Matias hardly plays (his left hand ${f3(span(range.along))} along the neck, his right ${f3(span(range.stroke))} over the strings, his foot ${f3(span(range.foot))}).`);
  said.push(`his left hand on the neck, going ${f3(span(range.along))} along it, his right on the strings, his foot tapping`);
}

/* ---- his bass's strap ---- */
{
  // A band and not a thing that grows: its rows' middles on a line of one length, wherever the bass is.
  const mesh = props.strap.children.find((c) => c.isMesh),
    q = mesh.geometry.attributes.position,
    { piece, row } = props.strap.userData,
    band = Array.from({ length: q.count }, (_, i) => i).filter((i) => piece[i] === L.PIECES.strap.band),
    middles = Array.from({ length: L.STRAP_ROWS + 1 }, () => new T.Vector3()),
    many = middles.map((_, r) => band.filter((i) => row[i] === r).length),
    at = (t) => {
      entry.update(t, 0, 0);
      parent.updateMatrixWorld(true);
      let low = Infinity;
      for (const p of middles) p.set(0, 0, 0);
      for (const i of band) {
        v.fromBufferAttribute(q, i).applyMatrix4(mesh.matrixWorld);
        low = Math.min(low, v.y - floor(v.x, v.z));
        middles[row[i]].addScaledVector(v, 1 / many[row[i]]);
      }
      return { long: middles.reduce((sum, p, r) => sum + (r ? p.distanceTo(middles[r - 1]) : 0), 0), low };
    },
    worn = at((D.times.play[0] + D.times.play[1]) / 2).long,
    range = [Infinity, -Infinity];
  let least = Infinity;
  for (let t = 0; t < P; t += /take|sit/.test(D.acts.find((a) => t < a.t1)?.kind) ? 2 * frame : 0.71) {
    const { long, low } = at(t);
    assert(props.strap.visible && Math.abs(long / worn - 1) < 0.1, `At ${f3(t)} s the strap of Matias's bass is ${f3(long)} long, and ${f3(worn)} as he wears it.`);
    assert(low > 0.04, `At ${f3(t)} s the strap of Matias's bass hangs ${f3(low)} over the ground.`);
    [range[0], range[1], least] = [Math.min(range[0], long / worn), Math.max(range[1], long / worn), Math.min(least, low)];
  }
  said.push(`its strap ${f3(worn)} long and never less than ${f3(range[0])} or more than ${f3(range[1])} of that, ${f3(least)} or more over the ground`);
}

/* ---- held, and under reduced motion ---- */
{
  let n0 = 0;
  for (const cut of [false, true]) {
    const w = { rested: 0, at: '', travel: 0 };
    for (let t0 = 0.37; t0 < P; t0 += cut ? 4.61 : 2.93) {
      n0++;
      entry.update(t0 - 6 * frame, 0, 0);
      for (let n = 5; n >= 0; n--) entry.update(t0 - n * frame, 0, 0, animationFrame(false, cut, frame));
      const start = sample();
      let was = start,
        last = 0;
      const held = (n, now, fr) => {
        const m = moved(now, was),
          any = Math.max(m.root, m.part, m.leg);
        if (any > 1e-9) {
          if (fr) {
            last = n;
            assert(fr.moved, `Held at ${f3(t0)} s, Matias moves without raising the frame's moved (his shadow would lag).`);
          }
          // (Settling out of a stride a boot comes back to the ground as fast as it left it.)
          if (!cut) assert(m.root <= 0.02 && m.part <= 0.04 && m.leg <= 0.075, `Held or let go at ${f3(t0)} s (${D.day(t0).station}), Matias moves ${f3(m.root)} his root, ${f3(m.part)} his ${m.of} or ${f3(m.leg)} a leg in a frame.`);
        }
        was = now;
      };
      for (let n = 1; n <= (cut ? 30 : 75); n++) {
        const fr = animationFrame(true, cut, frame);
        entry.update(t0, 0, 0, fr);
        held(n, sample(), fr);
      }
      w.travel = Math.max(w.travel, Math.hypot(was.x - start.x, was.y - start.y, was.z - start.z));
      if (last > w.rested) Object.assign(w, { rested: last, at: `${f3(t0)} s (${D.day(t0).station})` });
      for (let n = 1; n <= 55; n++) {
        entry.update(t0 + n * frame, 0, 0, animationFrame(false, cut, frame));
        held(n, sample(), null);
      }
    }
    assert(w.rested <= (cut ? 15 : 60), `Held at ${w.at}${cut ? ' under reduced motion' : ''}, Matias is still moving ${w.rested} frames in.`);
    // (Coming up from his knee or down on it, what is left of it is longer than Filip's 0.25.)
    if (cut) assert(w.travel <= 0.33, `Held under reduced motion, Matias's root goes ${f3(w.travel)}.`);
    said.push(cut ? `within ${(w.rested / 60).toFixed(2)} s under reduced motion` : `held at ${n0} moments he is at rest within ${(w.rested / 60).toFixed(2)} s`);
  }
  // Held from time 0 he never moves; under reduced motion with Play he goes about his day.
  entry.update(0, 0, 0);
  const still = sample();
  for (let n = 0; n < 60; n++) {
    entry.update(0, 0, 0, animationFrame(true, true, frame));
    const m = moved(sample(), still);
    assert(m.root === 0 && m.part === 0 && m.leg === 0, 'Held from time 0, Matias moves.');
  }
  entry.update(0, 0, 0);
  for (let n = 1; n <= Math.round(P / frame); n++) {
    const t = n * frame;
    entry.update(t, 0, 0, animationFrame(false, true, frame));
    if (n % 7) continue;
    const day = D.day(t);
    assert(Math.hypot(him.position.x - day.x, him.position.z - day.z) < 1e-9 && Math.abs(plan.angleDiff(him.rotation.y, day.heading)) < 1e-9, `Under reduced motion with Play, Matias at ${f3(t)} s is not where his day has him.`);
  }
  entry.update(0, 0, 0);
}

/* ---- in sight from the island's file view ---- */
{
  const file = plan.chapterBearings['cuy-island'] ?? plan.chapterBearings['tropic-island'],
    d = new T.Vector3(Math.sin(file) * 38, 35, Math.cos(file) * 38).normalize(),
    r = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), d).normalize(),
    u = new T.Vector3().crossVectors(d, r),
    px = 1 / 40,
    W = 1200,
    depth = new Float32Array(W * W).fill(-1e9),
    a = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  for (let t = 0; t < count; t++) {
    const q = a.map((p, k) => {
        p.fromArray(tris, t * 9 + k * 3);
        return [p.dot(r) / px + W / 2, p.dot(u) / px + W / 2, p.dot(d)];
      }),
      area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    if (Math.abs(area) < 1e-9) continue;
    const span = (i) => [Math.max(0, Math.floor(Math.min(q[0][i], q[1][i], q[2][i]))), Math.min(W - 1, Math.ceil(Math.max(q[0][i], q[1][i], q[2][i])))],
      [x0, x1] = span(0),
      [y0, y1] = span(1),
      edge = (i, j, X, Y) => ((q[j][0] - q[i][0]) * (Y - q[i][1]) - (q[j][1] - q[i][1]) * (X - q[i][0])) / area;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const w0 = edge(1, 2, x + 0.5, y + 0.5),
          w1 = edge(2, 0, x + 0.5, y + 0.5),
          w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * q[0][2] + w1 * q[1][2] + w2 * q[2][2];
        if (z > depth[y * W + x]) depth[y * W + x] = z;
      }
  }
  const part = { feed: 1, film: 1, play: 1 };
  let run = 0,
    worst = { run: 0, at: null },
    out = 0,
    all = 0;
  for (let t = 0; t < P; t += 0.25) {
    entry.update(t, 0, 0);
    const now = sample(),
      day = D.day(t);
    let open = 0,
      n = 0;
    for (let k = 0; k < now.at.length; k += 3) {
      if (Number.isNaN(now.at[k]) || (meshes[who[k / 3]].parent === props.bass && day.bass <= 0)) continue;
      v.set(now.at[k], now.at[k + 1], now.at[k + 2]);
      const at = Math.floor(v.dot(u) / px + W / 2) * W + Math.floor(v.dot(r) / px + W / 2);
      n++;
      if (depth[at] < v.dot(d) + 0.05) open++;
    }
    const share = open / n;
    if (day.station !== 'walk') part[day.station] = Math.min(part[day.station], share);
    else {
      all++;
      if (share < 0.2) out++;
    }
    run = share < 0.2 ? run + 0.25 : 0;
    if (run > worst.run) worst = { run, at: spot(day.x, day.z), t };
  }
  const seenAt = Object.entries(part).map(([key, s]) => `${key} ${Math.round(100 * s)}%`).join(', ');
  assert(part.feed >= 0.9 && part.film >= 0.9 && part.play >= 0.9, `From the island's file too little of Matias is in sight (the least of him: ${seenAt}).`);
  assert(worst.run <= 6, `From the island's file Matias is out of sight for ${worst.run} s, to ${worst.at} at ${worst.t} s.`);
  said.push(`from the file view the least of him in sight ${seenAt}; on his ways out of it ${Math.round((100 * out) / all)}% of the time, ${worst.run} s at the longest`);
}

/* ---- the ring round the house, and he before it ---- */
{
  // (A ring is drawn round the pixels where its place is in front, by city-ink's test. That test's slack grows
  // with a face's slope, and along a face that stands edge-on to the camera it has no end: such a face shows
  // through whoever is before it, however far. The cheeks of the house's base stones did, as gold bars in his
  // hair, and further round the chamfers of the porch's posts. This is that test on him, a pixel at a time, at
  // the file's zoom and the closest, and in the file on a phone, whose picture is coarser (as a weak machine's
  // is) and lets more through: from the file's bearing, and a degree apart all the way the page sways by
  // itself. (It may stand anywhere there as he goes by: the sway slips against his day a little every round,
  // and holds where it is while the visitor touches the map.) A few from three stops on, where he is seen
  // before the front too.)
  const { INK_BIAS, INK_SLOPE } = await load('city-ink'),
    file = plan.chapterBearings['cuy-island'],
    house = [],
    him3 = [],
    /** How far the page sways either way (city-scene's idle drift), in degrees. */
    SWAY = (0.16 * 180) / Math.PI,
    /** The camera's 380 units of depth, and where in a pixel it is asked for: its four samples and its middle. */
    RANGE = 380,
    ASKED = [[0.5, 0.5], [0.375, 0.125], [0.875, 0.375], [0.125, 0.625], [0.625, 0.875]],
    /** A pixel's side in the scene's units: at the file's zoom and at the closest on a sharp screen (900 tall, two to one), and in the file on a phone (30.5 units across its 390 points, three to two). */
    PIXELS = [53 / 900 / 1.675 / 2, 53 / 900 / 4 / 2, 30.5 / 390 / 1.5],
    NAMED = ["at the file's zoom", 'at the closest zoom', "in a phone's file"],
    /** From the island's frame to what is seen: pixels across and up, units toward the eye. */
    seenFrom = (bearing, px) => {
      const d = new T.Vector3(Math.sin(bearing) * 38, 35, Math.cos(bearing) * 38).normalize(),
        r = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), d).normalize();
      return new T.Matrix4().makeBasis(r, new T.Vector3().crossVectors(d, r), d).transpose().premultiply(new T.Matrix4().makeScale(1 / px, 1 / px, 1));
    },
    /** A mesh's corners, three to a triangle. */
    cornersOf = (m, into, off) => {
      const q = m.geometry.attributes.position,
        index = m.geometry.index;
      for (let i = 0; i < (index?.count ?? q.count); i++) {
        v.fromBufferAttribute(q, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld).sub(off);
        into.push(v.x, v.y, v.z);
      }
    },
    a = [0, 0, 0].map(() => new T.Vector3());
  town.getObjectByName('building-cuy-island').traverse((m) => m.isMesh && cornersOf(m, house, isle));
  /** Every pixel of the window `w` a triangle turned to the eye touches, with its depth at the pixel's middle and how steeply that falls across it; nothing of one that `skip` says, by that. */
  const touched = (list, o, view, w, asked, skip, say) => {
    a.forEach((p, k) => p.fromArray(list, o + 3 * k).applyMatrix4(view));
    const [p, q, s] = a,
      area = (q.x - p.x) * (s.y - p.y) - (s.x - p.x) * (q.y - p.y);
    if (area < 1e-12) return;
    const dx = ((q.z - p.z) * (s.y - p.y) - (s.z - p.z) * (q.y - p.y)) / area,
      dy = ((s.z - p.z) * (q.x - p.x) - (q.z - p.z) * (s.x - p.x)) / area,
      steep = Math.abs(dx) + Math.abs(dy);
    if (skip?.(steep)) return;
    for (let y = Math.max(0, Math.floor(Math.min(p.y, q.y, s.y)) - w.y); y <= Math.min(w.h - 1, Math.floor(Math.max(p.y, q.y, s.y)) - w.y); y++)
      for (let x = Math.max(0, Math.floor(Math.min(p.x, q.x, s.x)) - w.x); x <= Math.min(w.w - 1, Math.floor(Math.max(p.x, q.x, s.x)) - w.x); x++)
        for (const [i, j] of asked) {
          const [X, Y] = [w.x + x + i, w.y + y + j],
            f = ((q.x - X) * (s.y - Y) - (s.x - X) * (q.y - Y)) / area,
            g = ((s.x - X) * (p.y - Y) - (p.x - X) * (s.y - Y)) / area;
          if (f < 0 || g < 0 || f + g > 1) continue;
          say(y * w.w + x, p.z + dx * (w.x + x + 0.5 - p.x) + dy * (w.y + y + 0.5 - p.y), steep);
          break;
        }
  };
  let worst = { n: 0, at: '' },
    looked = 0;
  for (let k = 0, t = 43.6; t < 54.5; k++, t += 0.25) {
    entry.update(t, 0, 0);
    parent.updateMatrixWorld(true);
    him3.length = 0;
    for (const m of meshes) if (shows(m)) cornersOf(m, him3, v.set(0, 0, 0).clone());
    const views = PIXELS.map((_, n) => [0, n]);
    // (Each moment a little on from the last, so that nothing falls between two bearings all the while.)
    for (let j = 0, off = -SWAY + ((k * 0.382) % 1); off < SWAY; j++, off++) views.push([off, (j + k) % 3]);
    for (const j of [0, 1]) views.push([270 + SWAY * (((k * 0.382 + j / 2) % 1) * 2 - 1), (j + k) % 3]);
    for (const [off, n] of views) {
      looked++;
      const bearing = file + (off * Math.PI) / 180,
        view = seenFrom(bearing, PIXELS[n]),
        [x, y] = [[Infinity, -Infinity], [Infinity, -Infinity]];
      for (let i = 0; i < him3.length; i += 3) {
        v.fromArray(him3, i).applyMatrix4(view);
        [x[0], x[1], y[0], y[1]] = [Math.min(x[0], v.x), Math.max(x[1], v.x), Math.min(y[0], v.y), Math.max(y[1], v.y)];
      }
      const w = { x: Math.floor(x[0]), y: Math.floor(y[0]) };
      [w.w, w.h] = [Math.floor(x[1]) - w.x + 1, Math.floor(y[1]) - w.y + 1];
      const depth = new Float64Array(w.w * w.h).fill(-Infinity),
        through = new Set();
      for (let i = 0; i < him3.length; i += 9) touched(him3, i, view, w, ASKED.slice(0, 1), null, (at, z) => (depth[at] = Math.max(depth[at], z)));
      // (Nothing of the house is nearer behind him than 0.15.)
      for (let i = 0; i < house.length; i += 9) touched(house, i, view, w, ASKED, (steep) => INK_SLOPE * steep < 0.15, (at, z, steep) => depth[at] > z && depth[at] - z <= RANGE * INK_BIAS + INK_SLOPE * steep && through.add(at));
      if (through.size > worst.n) worst = { n: through.size, at: `${f3(t)} s, seen from ${off.toFixed(1)} degrees round from the file's bearing ${NAMED[n]}` };
    }
  }
  assert(worst.n <= 3, `The ring round the house shows through Matias as he walks past it: ${worst.n} pixels of it at ${worst.at}. A face of the house stands edge-on to the camera behind him.`);
  said.push(`the house's ring through him in ${worst.n} pixels at the most as he passes, in ${looked} views over all the page's sway`);
  entry.update(0, 0, 0);
}

/* ---- his two scenes at night ---- */
{
  // (How strong the lamps' light is on the ground at a place, as cuy-built's poolLight lays it: 0.42 by a lamp's foot, nothing past its reach.)
  const pools = town.getObjectByName('cuy-lamp-pools'),
    { position, uv, strength } = pools.geometry.attributes,
    { WASH_PEAK } = await load('city-materials'),
    [a, b, c] = [0, 1, 2].map(() => new T.Vector3()),
    light = (x, z) => {
      let sum = 0;
      for (let i = 0; i < position.count; i += 3) {
        [a, b, c].forEach((p, k) => p.fromBufferAttribute(position, i + k).applyMatrix4(pools.matrixWorld).sub(isle));
        const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z),
          f = ((b.x - x) * (c.z - z) - (c.x - x) * (b.z - z)) / area,
          g = ((c.x - x) * (a.z - z) - (a.x - x) * (c.z - z)) / area;
        if (!(f >= 0 && g >= 0 && f + g <= 1)) continue;
        const of = (q, n) => f * q.getComponent(i, n) + g * q.getComponent(i + 1, n) + (1 - f - g) * q.getComponent(i + 2, n),
          u = WASH_PEAK + (0.85 - WASH_PEAK) * Math.hypot(of(uv, 0), of(uv, 1)),
          e = clamp((u - 0.2) / 0.65, 0, 1);
        sum += of(strength, 0) * (1 - e * e * (3 - 2 * e)) * (0.5 + 0.5 / (1 + 3 * u));
      }
      return sum;
    },
    lit = [F.MATIAS_DAY.feed, F.MATIAS_DAY.play].map(([from, to]) => {
      entry.update((from + to) / 2, 0, 0);
      return light(him.position.x, him.position.z);
    });
  const { object: lamps, update: dusk } = model.animated.find((e) => e.object === pools.parent),
    shines = [0, 0.5, 1].map((n) => (dusk(0, n, 0), lamps.visible ? Math.min(...pools.material.uniforms.light.value.toArray()) : 0));
  dusk(0, 0, 0);
  assert(!shines[0] && shines[1] > 0 && shines[2] > shines[1], `The zoo's lamps do not light its ground as night falls (${shines.map(f3).join(', ')}).`);
  assert(lit.every((l) => l >= 0.12), `At night Matias is in the dark at what he does: the lamps' light is ${f3(lit[0])} where he feeds them and ${f3(lit[1])} where he plays.`);
  said.push(`at night the lamps' light ${f3(lit[0])} where he feeds them and ${f3(lit[1])} where he plays (${Math.max(...strength.array).toFixed(2)} at a lamp's foot)`);
  entry.update(0, 0, 0);
}

/* ---- where he looks ---- */
{
  const e = new T.Vector3(),
    /** Which way his face is in the island, off the way he faces (to his left), and how far down from level. */
    looks = (t) => {
      entry.update(t, 0, 0);
      parent.updateMatrixWorld(true);
      e.set(0, 0, 1).transformDirection(joints.head.matrixWorld);
      return { way: plan.angleDiff(Math.atan2(e.x, e.z), him.rotation.y), down: -Math.asin(e.y) };
    },
    /** Which way his greens point, off the way he faces. */
    points = () => {
      e.set(0, 0, 1).transformDirection(props.greens.matrixWorld);
      return plan.angleDiff(Math.atan2(e.x, e.z), him.rotation.y);
    },
    range = (a) => [Math.min(...a), Math.max(...a)];
  if (names.includes('cuy-herd')) {
    const { herdDay } = await load('cuy-herd'),
      { STIRS, PULL } = await load('cuy-feeding'),
      herd = herdDay(F.MATIAS_DAY),
      off = [],
      lean = [];
    looks(F.MATIAS_DAY.feed[0]);
    const ahead = points();
    for (const { k, t } of STIRS.filter((s) => 'pull' in s)) {
      const at = F.MATIAS_DAY.feed[0] + t + PULL / 2,
        { way } = looks(at),
        c = herd.day(k, at),
        to = plan.angleDiff(Math.atan2(c.x - him.position.x, c.z - him.position.z), him.rotation.y);
      off.push(Math.abs(way - to));
      lean.push(points() - ahead);
      assert(off.at(-1) < 0.2, `At ${f3(at)} s cuy ${k} pulls at his greens ${f3(to)} round to Matias's left, and he looks ${f3(way)} round.`);
      assert(Math.abs(lean.at(-1) - Math.max(-0.5, Math.min(0.5, to))) < 0.2, `At ${f3(at)} s cuy ${k} pulls at his greens ${f3(to)} round to Matias's left, and he holds them ${f3(lean.at(-1))} round.`);
    }
    const [a, b] = range(lean);
    assert(a < -0.4 && b > 0.4, `Matias leans his greens only ${f3(-a)} to his right and ${f3(b)} to his left.`);
    said.push(`he looks at each cuy that pulls at his greens (${f3(Math.max(...off))} off it at the most) and leans them to it, ${f3(-a)} to his right and ${f3(b)} to his left`);
  }
  // (His turns on the spot: his head goes first, and is not behind his feet at any time.)
  let least = Infinity;
  for (const a of D.acts.filter((act) => act.kind === 'turn')) {
    const way = Math.sign(plan.angleDiff(a.to, a.from)),
      ahead = [];
    for (let t = a.t0; t <= a.t1; t += 0.05) ahead.push(looks(t).way * way);
    const [behind, most] = range(ahead);
    assert(most > 0.12 && behind > -0.3, `From ${f3(a.t0)} s Matias turns on the spot with his head ${f3(most)} ahead of his feet at the most.`);
    least = Math.min(least, most);
  }
  // (Up from his strings: his face a tenth of a radian higher than it is as a rule, for a second and more.)
  const [from, to] = D.times.play,
    down = [];
  for (let t = from + 1; t < to - 1; t += 0.1) down.push(looks(t).down);
  const usual = [...down].sort((a, b) => a - b)[Math.floor(0.7 * down.length)];
  let ups = 0;
  for (let i = 0, run = 0; i < down.length; i++) {
    run = down[i] < usual - 0.1 ? run + 1 : 0;
    if (run === 10) ups++;
  }
  assert(ups >= 3, `Matias looks up from his strings ${ups} times in ${(to - from).toFixed(0)} s.`);
  said.push(`at his turns his head is ${f3(least)} ahead of his feet, and he looks up from his strings ${ups} times`);
}

/* ---- what becomes of his greens ---- */
if (names.includes('cuy-herd')) {
  const { herdDay, HERD } = await load('cuy-herd'),
    { STIRS, PULL, GREENS_GO } = await load('cuy-feeding'),
    herd = herdDay(F.MATIAS_DAY),
    mesh = props.greens.children.find((c) => c.isMesh),
    { row } = props.greens.userData,
    tips = Array.from({ length: L.LEAVES }, (_, k) => row.indexOf(k * 8 + 7)),
    /** Each leaf's tip and its root at a time, in the island; how long it is; and which way it points from his hand. */
    leaves = (t) => {
      entry.update(t, 0, 0);
      parent.updateMatrixWorld(true);
      const q = mesh.geometry.attributes.position,
        root = props.greens.localToWorld(new T.Vector3());
      return tips.map((c) => {
        const tip = props.greens.localToWorld(new T.Vector3().fromBufferAttribute(q, c));
        return { long: tip.distanceTo(root), way: Math.atan2(tip.x - root.x, tip.z - root.z) };
      });
    },
    noses = (t) => HERD.map((c, k) => {
      const m = herd.day(k, t);
      return [m.x + 0.25 * c.scale * Math.sin(m.heading + m.look), m.z + 0.25 * c.scale * Math.cos(m.heading + m.look)];
    }),
    sum = (list) => list.reduce((n, l) => n + l.long, 0);
  // Out of the barrow: his hand over its tub when they first show.
  {
    let t = P - 20;
    for (; t < P; t += frame) {
      entry.update(t, 0, 0);
      if (props.greens.visible) break;
    }
    parent.updateMatrixWorld(true);
    const { at: [bx, bz], ry } = C.KEEPER.barrow,
      h = R.figureHand(joints, 0).applyMatrix4(him.matrixWorld),
      [along, across] = [(h.x - bx) * Math.cos(ry) - (h.z - bz) * Math.sin(ry), (h.x - bx) * Math.sin(ry) + (h.z - bz) * Math.cos(ry)],
      over = h.y - floor(h.x, h.z);
    assert(Math.abs(along) < 0.31 && Math.abs(across) < 0.18 && over > 0.4 && over < 0.52, `At ${f3(t)} s the greens are in Matias's hand, and it is ${f3(along)} along his barrow and ${f3(across)} across it, ${f3(over)} up.`);
    said.push(`he takes his greens out of the barrow, his hand ${f3(Math.min(0.33 - Math.abs(along), 0.2 - Math.abs(across)))} inside its rim`);
  }
  // Eaten: a leaf a pull.
  const from = F.MATIAS_DAY.feed[0],
    whole = sum(leaves(from)),
    taken = new Set();
  for (const { k, t } of STIRS.filter((s) => 'pull' in s)) {
    const [before, after] = [leaves(from + t + 0.55 * PULL), leaves(from + t + 0.85 * PULL)],
      gone = before.map((l, i) => i).filter((i) => before[i].long - after[i].long > 0.08),
      root = props.greens.localToWorld(new T.Vector3()),
      nose = noses(from + t + 0.5 * PULL)[k],
      off = gone.length === 1 ? Math.abs(plan.angleDiff(before[gone[0]].way, Math.atan2(nose[0] - root.x, nose[1] - root.z))) : 9;
    assert(off < 0.45 && !taken.has(gone[0]), `Cuy ${k} pulls at his greens ${f3(t)} s into the feeding, and ${gone.length === 1 ? `the leaf that goes is ${f3(off)} round from its nose` : `${gone.length} leaves go`}.`);
    taken.add(gone[0]);
  }
  const left = sum(leaves(from + GREENS_GO.laid[0])) / whole;
  assert(left < 0.55, `When he lays them down there is ${f3(left)} of his greens left.`);
  // The rest: on the grass from when he has let go of it, before their noses, until it is gone.
  const lies = props.greens.position.clone();
  let far = 0,
    down = 0,
    was = null;
  for (let t = from + GREENS_GO.laid[1]; t < from + GREENS_GO.rest[1] - 0.1; t += 0.2) {
    const now = leaves(t),
      q = mesh.geometry.attributes.position,
      at = props.greens.localToWorld(lies.set(0, 0, 0.06)).clone();
    let low = Infinity;
    for (let c = 0; c < q.count; c++) {
      if (props.greens.userData.piece[c] === L.PIECES.greens.fist) continue;
      props.greens.localToWorld(v.fromBufferAttribute(q, c));
      low = Math.min(low, v.y - floor(v.x, v.z));
    }
    assert(props.greens.visible && Math.abs(low) < 0.025 && (!was || Math.hypot(at.x - was.x, at.z - was.z) < 1e-6), `At ${f3(t)} s the rest of his greens is ${f3(low)} over the grass, or moves.`);
    down = Math.max(down, Math.abs(low));
    if (t > from + GREENS_GO.rest[0]) far = Math.max(far, Math.min(...noses(t).map(([x, z]) => Math.hypot(x - at.x, z - at.z))));
    was = at;
    assert(sum(now) <= left * whole + 1e-6, `At ${f3(t)} s there is more of his greens than he laid down.`);
  }
  assert(far < 0.16, `The rest of his greens is eaten with the nearest nose ${f3(far)} from it.`);
  entry.update(from + GREENS_GO.rest[1] + 0.1, 0, 0);
  assert(!props.greens.visible, 'His greens are never eaten up.');
  said.push(`each pull takes one leaf, till there is ${f3(left)} of them; the rest lies on the grass (${f3(down)} off it), a nose within ${f3(far)} of it until it is gone`);
  entry.update(0, 0, 0);
}

/* ---- the cuys, and how the town has him ---- */
if (names.includes('cuy-herd')) {
  const { HERD, herdDay } = await load('cuy-herd'),
    herd = herdDay(F.MATIAS_DAY),
    greens = meshes.map((m) => m.parent === props.greens);
  let least = Infinity;
  for (let t = 0; t < P; t += 0.2) {
    const day = D.day(t),
      about = HERD.map((c, k) => ({ s: c.scale, ...herd.day(k, t) })).filter((c) => Math.hypot(c.x - day.x, c.z - day.z) < 1.3);
    if (!about.length) continue;
    entry.update(t, 0, 0);
    const now = sample();
    for (let k = 0; k < now.at.length; k += 3) {
      if (Number.isNaN(now.at[k]) || greens[who[k / 3]]) continue;
      // (A cuy: a round body 0.2 long about its middle and 0.105 round, at its size.)
      for (const c of about) {
        const [sin, cos] = [Math.sin(c.heading), Math.cos(c.heading)],
          along = clamp((now.at[k] - c.x) * sin + (now.at[k + 2] - c.z) * cos, -0.1 * c.s, 0.1 * c.s),
          d = Math.hypot(now.at[k] - c.x - along * sin, now.at[k + 1] - c.y - 0.115 * c.s, now.at[k + 2] - c.z - along * cos) - 0.105 * c.s;
        if (d < least) least = d;
        assert(d > 0.05, `At ${t.toFixed(1)} s a cuy is ${f3(d)} from Matias's ${meshes[who[k / 3]].parent.name}.`);
      }
    }
  }
  said.push(`the cuys never nearer him than ${f3(least)}`);
} else said.push('(no herd on the island yet)');
{
  const mine = model.animated.find((e) => e.object === own),
    inParts = own.getObjectByName('knee')?.children.some((c) => c.isMesh);
  if (!mine || !inParts) elsewhere.push("the town has Matias batched as one still thing: town-build must batch him part by part (batchFigure), as it does Alison and Filip");
  else {
    // Batched, he is where this one is, and what a pose moves on a mesh itself (movePieces) moves there too.
    const [p, q] = [new T.Vector3(), new T.Vector3()],
      count = (m) => m.geometry.index?.count ?? m.geometry.attributes.position.count,
      corner = (m, i, into) => into.fromBufferAttribute(m.geometry.attributes.position, m.geometry.index ? m.geometry.index.getX(i) : i).applyMatrix4(m.matrixWorld),
      moving = meshes.filter((m) => m.parent.userData.rest).map((m) => [m, own.getObjectByName(m.parent.name)?.children.find((c) => c.isMesh)]),
      head = own.getObjectByName('head');
    assert(head?.children.some((c) => c.isMesh), "The town's Matias has nothing on his neck.");
    assert.equal(moving.length, 3, `${moving.map(([m]) => m.parent.name).join(', ')} move on their own meshes, and not the greens, the strap and the camera.`);
    for (let t = 0; t < P; t += 0.83) {
      mine.update(t, 0, 0);
      entry.update(t, 0, 0);
      assert(own.position.distanceTo(him.position) < 1e-9 && Math.abs(own.rotation.y - him.rotation.y) < 1e-9 && head.quaternion.angleTo(joints.head.quaternion) < 1e-6, `The town's Matias is elsewhere at ${f3(t)} s, or looks elsewhere.`);
      own.updateMatrixWorld(true);
      parent.updateMatrixWorld(true);
      for (const [m, theirs] of moving) {
        if (!shows(m)) continue;
        let off = theirs && count(theirs) === count(m) ? 0 : Infinity;
        for (let i = 0; off < 1e-3 && i < count(m); i++) off = corner(theirs, i, q).sub(isle).distanceTo(corner(m, i, p));
        assert(off < 1e-3, `At ${f3(t)} s Matias's ${m.parent.name} does not move in the town as it should: the batching has to keep an indexed mesh's vertices, in their order.`);
      }
    }
  }
}
console.log(`Matias ${elsewhere.length ? 'himself passes' : 'checks passed'}: ${said.join('; ')}.`);
if (elsewhere.length) {
  console.error(`On his island ${elsewhere.length === 1 ? 'one thing is' : `${elsewhere.length} things are`} not ready for him:\n  ${elsewhere.join('\n  ')}`);
  process.exitCode = 1;
}
