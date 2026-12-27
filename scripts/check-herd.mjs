import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as T from 'three';
import { timeSteps } from './pace.mjs';

// The cuy island's animals (app/cuy-animals.ts: what they look like; app/cuy-herd.ts: the eight that go about,
// with app/cuy-feeding.ts: what goes on round their keeper's hand; and app/cuy-company.ts: all those that stay,
// where they are and what they do), held to the island as it is built:
// - their weight: 18,000 triangles and 9 meshes at most, each of the eight cuys that go about one mesh and all
//   those that stay one; built in steps, none longer than 8 ms;
// - the eight's day: pure and periodic; over their bridge when he sits down to play, and home until he stops;
//   back over it the other way round; both ways strung out unevenly, one stopping to look at the water and the
//   pup late, at a run;
// - while he feeds them, all eight round him by the twelfth second: three or four at the leaves at any time and
//   each in its turn, something begun every few seconds and never two things in one half second, once a rest in
//   which only noses move; those at the leaves nibble each to its own beat, those behind chew on nothing;
// - while he plays: the five nearest turned half to him and their heads farther, one come up to listen, which
//   nods to his tune now and then;
// - his day's start, which is the zoo's still too: two or three at his feet, and the others on the bridge in one
//   file, unevenly, no two of the eight alike;
// - their motion, a sixtieth of a second at a time, the day round: how fast they go and turn, and no jump in
//   how a body or a head is held; on their way two paws or more always down, and none farther from its body than
//   it goes; and where one stays its paws stay;
// - no two of them overlap, nor one of them and one of the ten that stay;
// - on the island as it is drawn (its meshes, read back from the town): every paw on the ground, the bridge
//   and the ramp included, and nothing in their way; those that stay on the ground too, and clear of what
//   stands by them; the alpacas of an alpaca's size, each hoof on the slope under it, no two coats alike;
//   and no clay jar that seems to stand on a cuy's head, from the file's camera or a Rotate stop;
// - as the town batches them: a paw that is down stays where it is; a nose goes where the day has it; no part of
//   a cuy jumps;
// - those that stay do something small, one at a time in each company of them and never two neighbours at once, at
//   uneven times: the cuys' town is never still for longer than 6 s, nor an alpaca for 15, a macaw for 18 or a penguin
//   for 24 (5 s more for each of its kind that joins); none jumps, leans into what stands by it, or is not back as it
//   was built when the day ends;
// - held (Pause) they are at rest within 0.8 s and never move until let go, raising the frame's `moved` while
//   they do; within 0.15 s under reduced motion.
// (scripts/check-matias.mjs keeps them off him.)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  output = path.join(root, 'work', 'herd-check');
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
const H = await load('cuy-herd'),
  { STAYING, holdAt } = await load('cuy-company'),
  A = await load('cuy-animals'),
  C = await load('cuy-plan'),
  { FEED, REACH } = await load('cuy-feeding'),
  { angleDiff, chapterBearings } = await load('town-plan'),
  { animationFrame } = await load('town-shared'),
  { createCityMaterials } = await load('city-materials'),
  { buildCityModel, TOWN_PITCH } = await load('city-scene'),
  // The keeper's day; and a shorter one, that they would fit as well.
  times = (await load('cuy-figure')).MATIAS_DAY,
  shorter = { feed: [0, 30], play: [92, 130], period: 160 };
const { abs, cos, hypot, max, min, sin } = Math,
  mix = T.MathUtils.lerp,
  frame = 1 / 60,
  f3 = (v) => v.toFixed(3),
  v = new T.Vector3(),
  said = [],
  /** The most of a measure, and where: note(most, 'turn', value, 'cuy 3 at 12 s'). (A NaN is the most there is, and stays: no number after it may cover it.) */
  note = (most, key, value, at) => {
    if (!Number.isNaN(most[key]?.[0]) && !(value <= (most[key]?.[0] ?? -Infinity))) most[key] = [value, at];
  },
  told = (most, key) => (most[key] ? `${f3(most[key][0])} (${most[key][1]})` : 'none'),
  /** How far two moments of a cuy are apart, in all their numbers. */
  apart = (a, b) => max(...['x', 'y', 'z', 'pitch', 'roll', 'squash', 'nod', 'look'].map((key) => abs(a[key] - b[key])), abs(angleDiff(a.heading, b.heading)), ...a.feet.map((p, i) => abs(p - b.feet[i])));

/* ---- what they weigh, and the steps they are built in ---- */
const library = createCityMaterials(),
  trianglesOf = (o) => {
    let n = 0;
    o.traverse((m) => m.isMesh && (n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3));
    return n;
  },
  own = { group: new T.Group(), animated: [], day: null };
{
  const perch = Array.from({ length: 9 }, (_, i) => () => ({ x: 40 + i, y: 0, z: 0 }));
  // (Each step at its best of six builds, at the limits' pace: the machine may be a slower one, or busy with something else.)
  const fresh = [];
  for (let k = 0; k < 6; k++) fresh.push((await load('cuy-herd', '?build=' + k)).animalsSteps);
  const { best, built } = timeSteps(fresh.length, (k) => {
    Object.assign(own, { group: new T.Group(), animated: [] });
    return fresh[k]({ library, material: library.material, animated: own.animated, lamps: [], clocks: [], season: 'summer' }, own.group, perch, times);
  });
  own.day = built;
  const longest = max(...best),
    triangles = trianglesOf(own.group),
    herd = own.animated.filter((e) => /^cuy-herd-\d$/.test(e.object.name)),
    heavy = max(...herd.map((e) => trianglesOf(e.object)));
  assert(triangles <= 18000, `The cuy island's animals have ${triangles} triangles: 18,000 at the most.`);
  assert(own.animated.length === 9 && own.group.children.length === 9, `The cuy island's animals are ${own.group.children.length} meshes, ${own.animated.length} of them moving: 9, all of them.`);
  assert(herd.length === 8 && herd.every((e) => e.object.children.length === 1 && e.object.children[0].isMesh) && heavy <= 850, `The eight cuys that go about are not a mesh each of 850 triangles at the most (${heavy}).`);
  assert(longest <= 8, `The animals' build has a step of ${longest.toFixed(1)} ms at the limits' pace (its ${best.indexOf(longest) + 1}th): 8 at the most.`);
  said.push(`${triangles} triangles in ${own.animated.length} meshes; built in ${best.length} steps, ${Math.round(best.reduce((a, b) => a + b, 0))} ms in all at the limits' pace, the longest ${longest.toFixed(1)}`);
}

/** Those that stay: what the island keeps of each of them; and each a group of its own again, standing where it stands, in the triangles of their one mesh (at rest). */
const company = own.group.getObjectByName('cuy-company'),
  members = company.userData.members,
  groups = members.map(({ name, at, turn, scale, corners: [from, to] }) => {
    const { index, attributes } = company.children[0].geometry,
      group = new T.Group(),
      geometry = new T.BufferGeometry();
    group.name = name;
    group.position.copy(at);
    group.rotation.y = turn;
    group.scale.setScalar(scale);
    group.updateMatrixWorld(true);
    for (const key of ['position', 'normal', 'color']) geometry.setAttribute(key, new T.Float32BufferAttribute(Array.from({ length: to - from }, (_, i) => v.fromBufferAttribute(attributes[key], index.getX(from + i)).toArray()).flat(), 3));
    const back = group.matrixWorld.clone().invert();
    geometry.getAttribute('position').applyMatrix4(back);
    geometry.getAttribute('normal').applyNormalMatrix(new T.Matrix3().getNormalMatrix(back));
    group.add(new T.Mesh(geometry));
    group.updateMatrixWorld(true);
    return group;
  });
assert(members.length === 23 && members.at(-1).corners[1] === company.children[0].geometry.index.count, `Those that stay are ${members.length} animals.`);

/* ---- the eyes of the alpacas, the penguins and the macaws lie in their heads: no dome's hem stands off the skin ---- */
{
  const ray = new T.Ray(),
    hit = new T.Vector3();
  let eyes = 0,
    off = -Infinity,
    where = '';
  for (const mesh of groups.filter((o) => o.name !== 'cuy').map((o) => o.children[0])) {
    const { position, color } = mesh.geometry.attributes,
      corners = Array.from({ length: position.count }, (_, i) => new T.Vector3().fromBufferAttribute(position, i)),
      dark = (i) => color.getX(i) < 0.03;
    // An eye: seven dark triangles about one corner, its middle, and the two of its glint after them.
    for (let i = 0; i + 27 <= corners.length; i += 3) {
      const dome = corners.slice(i, i + 21);
      if (!dome.every((_, k) => dark(i + k))) continue;
      const middle = dome.find((a) => dome.filter((b) => b.distanceTo(a) < 1e-5).length === 7),
        hem = dome.filter((a, k) => a !== middle && a.distanceTo(middle ?? a) > 1e-5 && dome.findIndex((b) => b.distanceTo(a) < 1e-5) === k);
      if (!middle || hem.length !== 7) continue;
      const out = middle.clone().sub(hem.reduce((sum, a) => sum.add(a), new T.Vector3()).divideScalar(7)).normalize();
      for (const a of hem) {
        ray.set(a.clone().addScaledVector(out, 0.04), out.clone().negate());
        let skin = Infinity;
        for (let k = 0; k < corners.length; k += 3) if ((k < i || k >= i + 27) && ray.intersectTriangle(corners[k], corners[k + 1], corners[k + 2], false, hit)) skin = min(skin, hit.distanceTo(ray.origin));
        if (skin - 0.04 > off) [off, where] = [skin - 0.04, `${mesh.parent.name}, (${a.toArray().map((v) => v.toFixed(3)).join(', ')}) from its middle`];
      }
      eyes++;
      i += 24;
    }
  }
  assert(eyes >= 2 * 13 && eyes % 2 === 0, `Found ${eyes} eyes on the alpacas, the penguins and the macaws, not two on each head.`);
  assert(off <= 0, `An eye stands ${off.toFixed(4)} off its head: ${where}.`);
  said.push(`${eyes} eyes set in their heads (their hems ${(-off).toFixed(4)} under the skin or more)`);
}

/* ---- a cuy for these purposes: five round pieces, from its rump to its nose ---- */
const ROUND = [
    [-0.115, 0.108, 0.115],
    [-0.03, 0.128, 0.125],
    [0.06, 0.122, 0.125],
    [0.155, 0.082, 0.13],
    [0.2, 0.045, 0.11],
  ],
  /** Each at its place on the island (x, z, how wide, how high its middle), its head turned by `look` about its neck. */
  rounds = (x, y, z, heading, size, look = 0) =>
    ROUND.map(([ahead, r, up], k) => {
      const [neck, far] = k < 3 ? [ahead, 0] : [0.064, ahead - 0.064];
      return [x + size * (neck * sin(heading) + far * sin(heading + look)), z + size * (neck * cos(heading) + far * cos(heading + look)), r * size, y + up * size];
    }),
  roundsOf = (m, k) => rounds(m.x, m.y, m.z, m.heading, sizes[k], m.look),
  between = (a, b) => {
    let least = Infinity;
    for (const p of a) for (const q of b) least = min(least, hypot(p[0] - q[0], p[1] - q[1]) - p[2] - q[2]);
    return least;
  },
  sizes = H.HERD.map((c) => c.scale),
  K = C.KEEPER.feed,
  bridgeLong = C.lengthOf(C.cuyLine),
  /** How far along the cuys' bridge a place is, from its end on the meadow, and how far off its middle. */
  along = ({ x, z }) => {
    let [off, at, past] = [Infinity, 0, 0];
    C.cuyLine.slice(1).forEach((b, i) => {
      const a = C.cuyLine[i],
        l = hypot(b[0] - a[0], b[1] - a[1]),
        u = min(l, max(0, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / l)),
        d = hypot(x - a[0] - ((b[0] - a[0]) * u) / l, z - a[1] - ((b[1] - a[1]) * u) / l);
      if (d < off) [off, at] = [d, past + u];
      past += l;
    });
    return { at, off };
  };
/** The ten cuys that stay, as round pieces: `at` a time of the keeper's day, their heads turned as they hold them then. */
const cuys = members
  .filter((m) => m.name === 'cuy')
  .map((m, i) => {
    const { pose, scale = 1 } = STAYING[i],
      { x, y, z } = m.at,
      still = pose === 'upright' ? [[x, z, 0.14 * scale, y + 0.15 * scale]] : rounds(x, y, z, m.turn, scale);
    return {
      i,
      x,
      z,
      at: (t) => {
        if (pose === 'upright' || t === null) return still;
        return rounds(x, y, z, m.turn, scale, holdAt(m, t).hold[m.joints.findIndex((j) => j.key === 'head')][1]);
      },
    };
  });

/* ---- the eight's day, as numbers ---- */
for (const [of, day] of [['the keeper’s day', times], ['a shorter day', shorter]]) {
  const D = H.herdDay(day),
    P = day.period,
    from = day.feed[0],
    [fed, plays, played] = [day.feed[1] - from, day.play[0] - from, day.play[1] - from],
    most = {},
    least = {},
    when = (k, t) => `cuy ${k} at ${f3(t)} s`;
  // Its acts, one after another round the day; the same whenever it is asked, and a day on.
  D.acts.forEach((acts, k) => {
    acts.forEach((a, i) => assert((!i || abs(a.t0 - acts[i - 1].t1) < 1e-6) && a.t1 > a.t0, `On ${of} cuy ${k}'s day has a gap at ${f3(a.t0)} s.`));
    assert(abs(acts.at(-1).t1 - acts[0].t0 - P) < 1e-6, `On ${of} cuy ${k}'s day is ${f3(acts.at(-1).t1 - acts[0].t0)} s long, not ${P}.`);
    for (let t = 0.31; t < P; t += 5.7) {
      const then = D.day(k, from + t);
      assert(apart(then, D.day(k, from + t)) === 0, `On ${of} ${when(k, t)} is not the same twice.`);
      assert(apart(then, D.day(k, from + t + P)) < 1e-6, `On ${of} ${when(k, t)} is elsewhere a day on.`);
    }
  });
  // As he kneels down to feed them, held there too: two or three at his feet, the others one behind another on the bridge.
  for (const as of ['day', 'still']) {
    const now = H.HERD.map((_, k) => D[as](k, from)),
      far = now.map((m) => hypot(m.x - K.at[0], m.z - K.at[1])),
      here = far.filter((d) => d < 1.35).length,
      file = now.filter((_, k) => far[k] >= 1.35).map((m) => along(m)).sort((a, b) => a.at - b.at),
      gaps = file.slice(1).map((p, i) => p.at - file[i].at),
      at = `On ${of}, as he kneels down${as === 'still' ? ' and they are held' : ''},`;
    assert(here === 2 || here === 3, `${at} ${here} of the eight are at his feet, not two or three.`);
    assert(file.every((p) => p.off <= C.CUY_BRIDGE.half - 0.12 && p.at > 0.3 && p.at < bridgeLong - 0.3), `${at} one of the others is not on the boards of their bridge (${file.map((p) => `${f3(p.at)}, ${f3(p.off)} off its middle`).join('; ')}).`);
    assert(min(...gaps) >= 0.6 && max(...gaps) <= 1.3 && max(...gaps) - min(...gaps) >= 0.2, `${at} those on the bridge are not one file, unevenly strung out (${gaps.map(f3).join(', ')} apart).`);
    assert(now.filter((m, k) => far[k] >= 1.35 && D.act(k, from).act.kind === 'look' && abs(m.look) > 0.5).length === 1, `${at} none of those on the bridge has stopped to look at the water.`);
    if (as === 'day') continue;
    // Standing, every paw down; on the bridge in the middle of a stride; and no two of them alike.
    const own = now.map((m, k) => {
      const [s, c] = [sin(m.heading), cos(m.heading)];
      return [m.pitch, ...[0, 3, 6, 9].flatMap((i) => [(m.feet[i] - m.x) * c - (m.feet[i + 2] - m.z) * s, (m.feet[i] - m.x) * s + (m.feet[i + 2] - m.z) * c].map((v, j) => v / sizes[k] - H.PAWS[i / 3][j]))];
    });
    now.forEach((m, k) => {
      for (const i of [0, 3, 6, 9]) assert(abs(m.feet[i + 1] - D.floor(m.feet[i], m.feet[i + 2])) <= 0.012, `${at} cuy ${k} has a paw ${f3(m.feet[i + 1] - D.floor(m.feet[i], m.feet[i + 2]))} off the floor.`);
      assert(D.act(k, from).act.kind !== 'go' || max(...own[k].slice(1).map(abs)) > 0.045, `${at} cuy ${k} is not in its stride: it stands square.`);
      for (let j = 0; j < k; j++) {
        const off = max(...own[k].map((v, i) => abs(v - own[j][i])), abs(angleDiff(m.heading, now[j].heading)) / 6);
        assert(off > 0.02, `${at} cuys ${j} and ${k} stand alike (${f3(off)} apart in all they do).`);
        const clear = between(roundsOf(m, k), roundsOf(now[j], j));
        assert(clear > 0.01, `${at} cuys ${j} and ${k} stand ${f3(clear)} apart.`);
      }
    });
  }
  const walks = D.over.map(({ home, back }) => [home, back].map(([t0, t1]) => ({ t0, t1 }))),
    home = max(...walks.map(([w]) => w.t1)),
    away = min(...walks.map(([, w]) => w.t0)),
    back = max(...walks.map(([, w]) => w.t1)) - P,
    /** How far from him a cuy is at a time of its day. */
    off = (k, t) => ((m) => hypot(m.x - K.at[0], m.z - K.at[1]))(D.day(k, from + t));
  assert(back <= 12, `On ${of} the last is in its place ${f3(back)} s after he begins to feed them.`);
  // While he feeds them: all with him, three or four of them at the leaves (and the pup squeezed in between two), each in its turn; something always about to happen, one thing after another, and once a rest.
  {
    const doing = D.acts.flatMap((acts, k) => acts.filter((a) => a.kind !== 'stay' && a.t1 > 0 && a.t0 < fed).map((a) => ({ k, kind: a.kind, t0: a.t0, t1: a.t1 }))).sort((a, b) => a.t0 - b.t0),
      starts = doing.filter((a) => a.t0 > 0),
      // (A shorter feeding goes the same way, sooner.)
      haste = min(1, fed / FEED),
      turn = H.HERD.map(() => 0);
    const quiet = [];
    let until = 0;
    for (const a of doing) {
      if (a.t0 > until) quiet.push(a.t0 - until);
      until = max(until, a.t1);
    }
    quiet.push(fed - until);
    for (let t = 0; t < fed; t += 0.1) {
      // (Once it is there: they come past his side.)
      const at = H.HERD.map((_, k) => t >= walks[k][1].t1 - P && off(k, t) < REACH),
        n = at.filter(Boolean).length;
      at.forEach((is, k) => (turn[k] += is ? 0.1 : 0));
      assert(n >= 3 && n <= (at[7] ? 5 : 4), `On ${of} ${n} of them are at the leaves ${f3(t)} s after he has knelt down: three or four, and the pup.`);
      for (const k of H.HERD.keys()) if (t > walks[k][1].t1 - P) assert(off(k, t) < (k === 7 ? 1.8 : 1.35), `On ${of} ${when(k, t)} is ${f3(off(k, t))} from him who feeds them.`);
    }
    assert(min(...turn) >= 3 * haste, `On ${of} cuy ${turn.indexOf(min(...turn))} is at the leaves for ${f3(min(...turn))} s: each has its turn.`);
    if (day === times) starts.slice(1).forEach((a, i) => assert(a.t0 - starts[i].t0 >= 0.5, `On ${of} cuys ${starts[i].k} and ${a.k} start in the same half second, ${f3(a.t0)} s after he has knelt down.`));
    assert(max(...quiet) <= 4 && (day !== times || max(...quiet) >= 3), `On ${of} only noses move for ${f3(max(...quiet))} s at the longest while he feeds them: three or so, once.`);
    const kinds = ['go', 'pull', 'sit', 'look', 'hop'].map((kind) => doing.filter((a) => a.kind === kind).length);
    assert(starts.length >= 18 && kinds.every(Boolean) && kinds[1] >= 6, `On ${of} the eight do ${starts.length} things while he feeds them (${kinds.join(', ')} ways, pulls, sittings back, looks at a neighbour and hops).`);
    // At the leaves they nibble, each to a beat of its own; those behind them do not chew on nothing.
    const beats = H.HERD.map((_, k) => {
      const [ups, tops, long] = [[], { true: -9, false: -9 }, { true: 0, false: 0 }];
      for (const a of D.acts[k].filter((q) => q.kind === 'stay' && q.t1 > 0.5 && q.t0 < fed)) {
        const [t0, t1] = [max(a.t0, 0) + 0.5, min(a.t1, fed) - 0.5],
          near = t1 > t0 && off(k, t0) < REACH,
          nod = Array.from({ length: max(0, Math.floor((t1 - t0) * 120)) }, (_, i) => D.day(k, from + t0 + i / 120).nod);
        tops[near] = max(tops[near], ...nod);
        long[near] += nod.length / 120;
        if (near) nod.slice(1, -1).map((n, i) => (n > nod[i] && n >= nod[i + 2] && n > 0.07 ? i : null)).filter((i) => i !== null).forEach((i, n, all) => n && ups.push((i - all[n - 1]) / 120));
      }
      assert((tops.true > 0.07 || long.true < 2) && tops.false < 0, `On ${of} cuy ${k} ${tops.true > 0.07 ? `behind the others chews on nothing (its nose down by ${f3(tops.false)})` : 'at the leaves does not nibble'}.`);
      return ups.length > 2 ? 1 / ups.sort((a, b) => a - b)[Math.floor(ups.length / 2)] : null;
    }).filter(Boolean);
    assert(beats.length >= 5, `On ${of} only ${beats.length} of them nibble for a while.`);
    for (const [k, a] of beats.entries()) for (const b of beats.slice(0, k)) assert(max(a, b) / min(a, b) > 1.03, `On ${of} two of them nibble in step (${beats.map((n) => n.toFixed(2)).join(', ')} times a second).`);
    if (day === times) said.push(`while he feeds them ${starts.length} things done by the eight, all of them at the leaves for ${min(...turn).toFixed(0)} s or more, nothing but noses for ${max(...quiet).toFixed(1)} s at the longest, nibbling ${min(...beats).toFixed(1)} to ${max(...beats).toFixed(1)} times a second`);
  }
  // Home, all of them, for his playing; the nearest turned half to him, and one come up to listen, nodding to his tune.
  assert(walks.every(([w]) => w.t0 >= plays) && home <= plays + 24, `On ${of} they are home ${f3(home - plays)} s after he sits down to play.`);
  assert(away >= played, `On ${of} the first leaves home ${f3(played - away)} s before he stops playing.`);
  {
    const [bx, bz] = C.KEEPER.bass.at,
      near = H.HERD.map((_, k) => {
        const when = Array.from({ length: 40 }, (_, i) => mix(home, played, (i + 0.5) / 40)).map((t) => {
            const m = D.day(k, from + t),
              to = Math.atan2(bx - m.x, bz - m.z);
            return { far: hypot(bx - m.x, bz - m.z), body: abs(angleDiff(m.heading, to)), head: abs(angleDiff(m.heading + m.look, to)), shown: abs(angleDiff(m.heading, chapterBearings['cuy-island'])) };
          }),
          of = (key) => when.map((w) => w[key]).sort((a, b) => a - b)[20];
        return { k, far: of('far'), body: of('body'), head: of('head'), shown: of('shown') };
      }).sort((a, b) => a.far - b.far),
      deg = (a) => Math.round((a * 180) / Math.PI);
    for (const n of near.slice(0, 5)) assert(n.body <= 1.8 && n.head < n.body - 0.2 && n.shown <= 1.7, `On ${of} cuy ${n.k}, ${f3(n.far)} from him as he plays, is turned ${deg(n.body)} degrees from him, its head ${deg(n.head)}, and ${deg(n.shown)} from who looks from the file's camera.`);
    const beat = 60 / C.ZOO_TEMPO,
      [on, off] = [0, 0.5].map((u) => {
        const n = Math.ceil((home + 1 - plays) / beat);
        return Array.from({ length: Math.floor((played - 1.5 - plays) / beat) - n }, (_, i) => max(...near.slice(0, 5).map(({ k }) => D.day(k, from + plays + (n + i + u) * beat).nod)));
      }),
      nods = on.filter((v, i) => v > off[i] + 0.15).length;
    assert(nods >= 10 && nods < on.length - 4, `On ${of} ${nods ? `one nods to ${nods} of the ${on.length} beats of his tune` : 'none nods to his tune'}: now and then, a good ten times.`);
    if (day === times) said.push(`the five nearest him as he plays ${near.slice(0, 5).map((n) => deg(n.body)).join(', ')} degrees off him, one nodding to ${nods} beats of ${on.length}`);
  }
  // Nor is their town a model of one while they are in it: never long without a step of one of the eight. (A hop or a turn on the spot is none.)
  {
    const tread = (t) => H.HERD.some((_, k) => hypot(...['x', 'z'].map((c) => D.day(k, from + t + 0.1)[c] - D.day(k, from + t)[c])) > 0.01),
      steps = Array.from({ length: Math.floor((away - home) * 10) }, (_, i) => home + i / 10).filter(tread),
      rest = max(...[...steps, away].map((t, i) => t - (i ? steps[i - 1] + 0.1 : home)));
    assert(rest <= 4, `On ${of} none of the eight takes a step in their town for ${f3(rest)} s: four at the most.`);
    if (day === times) said.push(`in their town one of the eight on its way for ${Math.round((10 * steps.length) / (away - home))} seconds of 100, none for ${rest.toFixed(1)} s at the longest`);
  }
  // Over the bridge one after another, and the other way round as they come back: strung out as animals are, one stopping to look at the water, the pup late and at a run.
  const mid = [0, 1].map((i) => (C.CUY_BRIDGE.line[1][i] + C.CUY_BRIDGE.line[2][i]) / 2),
    past = [0, 1].map((n) =>
      walks
        .map((w, k) => {
          let [d, at] = [Infinity, 0];
          for (let t = w[n].t0; t < w[n].t1; t += 0.05) {
            const m = D.day(k, from + t),
              off = hypot(m.x - mid[0], m.z - mid[1]);
            if (off < d) [d, at] = [off, t];
          }
          return { k, at };
        })
        .sort((a, b) => a.at - b.at),
    ),
    apartBy = past.map((list) => list.slice(1).map((p, i) => p.at - list[i].at));
  assert.deepEqual(past.map((list) => list.map((p) => p.k)), [[0, 1, 2, 3, 4, 5, 6, 7], [6, 5, 7, 4, 3, 2, 1, 0]], `On ${of} the eight do not go over the bridge in their order.`);
  for (const gaps of apartBy) assert(min(...gaps) >= 0.7, `On ${of} two are ${f3(min(...gaps))} s one behind the other on the bridge.`);
  for (const [way, gaps] of [['home', apartBy[0].slice(0, 6)], ['back', apartBy[1].slice(3)]]) assert(max(...gaps) <= 2.4 && max(...gaps) - min(...gaps) >= 0.8, `On ${of} they go ${way} over the bridge like beads on a string (${gaps.map(f3).join(', ')} s between them).`);
  D.over.forEach((ways, k) => {
    for (const [way, [t0, t1]] of Object.entries(ways)) {
      const [halt, ...more] = D.acts[k].filter((a) => a.kind === 'look' && a.t0 > t0 && a.t1 < t1);
      assert(!more.length && (k === { home: 3, back: 2 }[way]) === !!halt, `On ${of} cuy ${k} ${halt ? 'stops' : 'does not stop'} on its way ${way}.`);
      if (!halt) continue;
      const m = D.day(k, from + (halt.t0 + halt.t1) / 2),
        out = [1, 0.5].map((l) => along({ x: m.x + l * sin(m.heading + m.look), z: m.z + l * cos(m.heading + m.look) }).off);
      assert(abs(m.look) > 0.5 && out[0] > 0.45 && out[1] > 0.2 && halt.t1 - halt.t0 >= 0.6, `On ${of} cuy ${k}, stopped on its way ${way}, does not look at the water (its head turned ${f3(m.look)}).`);
    }
  });
  // How they move.
  for (let k = 0; k < 8; k++) {
    let was = D.day(k, from - frame),
      stood = null;
    for (let n = 0; n <= Math.ceil(P / frame); n++) {
      const t = n * frame,
        now = D.day(k, from + t),
        at = when(k, t),
        { act } = D.act(k, from + t);
      note(most, k === 7 ? 'run' : 'speed', hypot(now.x - was.x, now.z - was.z) / frame, at);
      note(most, k === 7 ? 'spin' : 'turn', abs(angleDiff(now.heading, was.heading)) / frame, at);
      note(most, 'nod', abs(now.nod - was.nod) + abs(now.look - was.look), at);
      note(most, act.kind === 'hop' ? 'hop' : k === 7 ? 'bound' : 'jump', abs(now.y - was.y) + abs(now.pitch - was.pitch) + abs(now.roll - was.roll) + abs(now.squash - was.squash), at);
      for (let f = 0; f < 4; f++) {
        const [x, z] = H.PAWS[f].map((p) => p * sizes[k]),
          s = [sin(now.heading), cos(now.heading)];
        note(most, 'reach', hypot(now.feet[f * 3] - now.x - x * s[1] - z * s[0], now.feet[f * 3 + 2] - now.z + x * s[0] - z * s[1]) / sizes[k], at);
      }
      // (Where it stays, a paw stays where it was put down: whatever else it does there, but that it sits back on its hind paws.)
      if (act.kind === 'go' || act.kind === 'hop') stood = null;
      else {
        if (stood?.act !== act) stood = { act, feet: now.feet };
        for (const i of act.kind === 'sit' ? [3, 9] : [0, 3, 6, 9]) note(most, 'glide', hypot(...[0, 1, 2].map((c) => now.feet[i + c] - stood.feet[i + c])), at);
      }
      // (Down: not moving just before, or just after: one two take over from the other two in no time.)
      if (act?.kind === 'go' && n % 3 === 0) {
        const down = max(...[-1e-4, 1e-4].map((d) => D.day(k, from + t + d).feet).map((feet) => [0, 3, 6, 9].filter((i) => hypot(feet[i] - now.feet[i], feet[i + 1] - now.feet[i + 1], feet[i + 2] - now.feet[i + 2]) < 1e-9).length));
        note(least, 'down', -down, at);
      }
      was = now;
    }
  }
  // (The pup, late, runs.)
  assert(most.speed[0] <= 0.72 && most.run[0] <= 1 && most.run[0] >= 0.85, `On ${of} ${most.speed[1]} goes ${f3(most.speed[0])} a second, and the pup ${told(most, 'run')}.`);
  assert(most.turn[0] <= 4.5 && most.spin[0] <= 6, `On ${of} ${most.turn[1]} turns ${f3(most.turn[0])} radians a second, and the pup ${told(most, 'spin')}.`);
  assert(most.jump[0] <= 0.1 && most.bound[0] <= 0.13 && most.hop[0] <= 0.15, `On ${of} a body jumps: ${told(most, 'jump')}, the pup's ${told(most, 'bound')}, in a hop ${told(most, 'hop')}.`);
  assert(most.nod[0] <= 0.1, `On ${of} a head jumps: ${told(most, 'nod')}.`);
  assert(most.reach[0] <= 0.115, `On ${of} a paw is ${f3(most.reach[0])} from its place under its body: ${most.reach[1]}.`);
  assert(most.glide[0] <= 0.002, `On ${of} a cuy glides about where it stays: a paw goes ${told(most, 'glide')}.`);
  assert(-least.down[0] >= 2, `On ${of} ${least.down[1]} has ${-least.down[0]} paws down on its way.`);
  // None in another's place.
  const close = { herd: [Infinity], stay: [Infinity] };
  for (let t = 0; t < P; t += 0.05) {
    const about = H.HERD.map((_, k) => roundsOf(D.day(k, from + t), k));
    about.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const d = between(a, about[j]);
        if (d < close.herd[0]) close.herd = [d, `${j} and ${i} at ${f3(t)} s`];
      }
      for (const c of cuys) {
        const d = hypot(a[1][0] - c.x, a[1][1] - c.z) < 0.9 ? between(a, c.at(day === times ? (from + t) % P : null)) : Infinity;
        if (d < close.stay[0]) close.stay = [d, `${i} and still ${c.i} at ${f3(t)} s`];
      }
    });
  }
  assert(close.herd[0] >= 0.01 && close.stay[0] >= 0, `On ${of} two cuys overlap: ${told(close, 'herd')}, one that stays and one that goes ${told(close, 'stay')}.`);
  said.push(
    `on ${of} (${P.toFixed(1)} s): all home ${(home - plays).toFixed(1)} s after he sits down, the first away again ${(away - played).toFixed(1)} s after he stops, the last in its place ${back.toFixed(1)} s after he has knelt down to feed them; at most ${f3(most.speed[0])} a second, turning ${most.turn[0].toFixed(1)} radians a second; two never nearer than ${f3(close.herd[0])}, or than ${f3(close.stay[0])} to one that stays`,
  );
}

/* ---- the island as it is drawn, in its own frame, but for what goes about on it ---- */
const model = await buildCityModel(),
  town = model.city,
  D = H.herdDay(times),
  P = times.period,
  movers = H.HERD.map((_, k) => town.getObjectByName(`cuy-herd-${k}`));
assert(movers.every(Boolean) && new Set(movers.map((o) => o.parent)).size === 1, 'The eight cuys are not in the town, in the cuy island’s group.');
town.updateMatrixWorld(true);
const isle = movers[0].parent.getWorldPosition(new T.Vector3()),
  R = 13.5,
  corners = [],
  meshOf = [],
  meshes = [],
  /** The mesh of those that stay, as the town draws it. */
  drawnCompany = town.getObjectByName('cuy-company');
town.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !m.geometry.attributes.position) return;
  for (let p = m; p; p = p.parent) if (!p.visible || (p.userData.keepSeparate && p !== town && p !== drawnCompany)) return;
  if (/water|sea|foam|pool|cloud|rain|glow|hit/i.test(m.name) || m.material.transparent) return;
  const { index, attributes } = m.geometry,
    q = attributes.position,
    at = [0, 0, 0].map(() => new T.Vector3()),
    before = meshOf.length;
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld);
  if (hypot(s.center.x - isle.x, s.center.z - isle.z) - s.radius > R) return;
  for (let i = 0; i < (index?.count ?? q.count); i += 3) {
    at.forEach((p, k) => p.fromBufferAttribute(q, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld).sub(isle));
    if (at.some((p) => hypot(p.x, p.z) > R) || at.every((p) => p.y < -0.5)) continue;
    for (const p of at) corners.push(p.x, p.y, p.z);
    meshOf.push(meshes.length);
  }
  if (meshOf.length > before) meshes.push({ name: `${m.name || m.parent.name || 'a mesh'} (${m.material.userData.surfaceKind ?? m.material.name})`, leaf: ['foliage', 'bark'].includes(m.material.userData.surfaceKind), theirs: m.parent === drawnCompany });
});
const tris = Float32Array.from(corners),
  count = meshOf.length,
  cell = 0.2,
  N = Math.ceil((2 * R) / cell),
  grid = Array.from({ length: N * N }, () => []),
  cellOf = (p) => min(N - 1, max(0, Math.floor((p + R) / cell)));
for (let t = 0; t < count; t++) {
  const o = t * 9,
    [x0, x1] = [min(tris[o], tris[o + 3], tris[o + 6]), max(tris[o], tris[o + 3], tris[o + 6])],
    [z0, z1] = [min(tris[o + 2], tris[o + 5], tris[o + 8]), max(tris[o + 2], tris[o + 5], tris[o + 8])];
  for (let i = cellOf(x0); i <= cellOf(x1); i++) for (let j = cellOf(z0); j <= cellOf(z1); j++) grid[i * N + j].push(t);
}
/** Which of it are the animals that stay: as they were built, when the day begins. */
const theirs = Uint8Array.from(meshOf, (m) => +meshes[m].theirs);
assert.equal(theirs.reduce((n, t) => n + t, 0), company.children[0].geometry.index.count / 3, 'Not all the animals that stay are drawn.');
/** Where one of those that stay has its corners now (on the island), in the town's mesh. */
const cornersOf = ({ from, rest }) => Array.from({ length: rest.length / 3 }, (_, i) => new T.Vector3().fromBufferAttribute(drawnCompany.children[0].geometry.attributes.position, from + i)),
  stays = town.getObjectByName('cuy-company').userData.members,
  live = model.animated.find((e) => e.object === drawnCompany);
assert(live && stays.every((m) => cornersOf(m).every((p, i) => hypot(p.x - m.rest[i * 3], p.y - m.rest[i * 3 + 1], p.z - m.rest[i * 3 + 2]) < 1e-4)), 'Those that stay are not in the town’s mesh of them as they were built, and in the animated list.');
/** The highest surface drawn at (x, z), no higher than `top`, but the animals' own. */
function drawn(x, z, top) {
  let best = -Infinity;
  for (const t of grid[cellOf(x) * N + cellOf(z)]) {
    if (theirs[t]) continue;
    const o = t * 9,
      [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.subarray(o, o + 9),
      d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (abs(d) < 1e-9) continue;
    const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d,
      b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (a < -1e-6 || b < -1e-6 || a + b > 1 + 1e-6) continue;
    const y = a * ay + b * by + (1 - a - b) * cy;
    if (y <= top && y > best) best = y;
  }
  return best;
}
/** The ground a paw has under it: the highest of what is drawn about it (a deck has seams). */
const ground = (x, z, top) => max(...[[0, 0], [0.018, 0], [-0.018, 0], [0, 0.018], [0, -0.018]].map(([a, b]) => drawn(x + a, z + b, top)));
const tri = new T.Triangle(),
  close = new T.Vector3();
/** The nearest of what is drawn within `far` of a point, but the ground (more than 0.05 over the floor there, and over `top`) and, unless `alsoThem`, the animals that stay: its distance, where and what it is. */
function nearest(p, far, top, alsoThem = false) {
  let best = null;
  for (let i = cellOf(p.x - far); i <= cellOf(p.x + far); i++)
    for (let j = cellOf(p.z - far); j <= cellOf(p.z + far); j++)
      for (const t of grid[i * N + j]) {
        if (theirs[t] && !alsoThem) continue;
        const o = t * 9,
          within = best?.d ?? far;
        if (min(tris[o + 1], tris[o + 4], tris[o + 7]) > p.y + within || max(tris[o + 1], tris[o + 4], tris[o + 7]) < p.y - within) continue;
        tri.a.fromArray(tris, o);
        tri.b.fromArray(tris, o + 3);
        tri.c.fromArray(tris, o + 6);
        const d = tri.closestPointToPoint(p, close).distanceTo(p);
        if (d < within && close.y > max(top, D.floor(close.x, close.z) + 0.05)) best = { d, x: close.x, y: close.y, z: close.z, of: meshes[meshOf[t]] };
      }
  return best;
}

/* ---- the eight on it: the ground under every paw, and nothing in their way ---- */
{
  const most = {},
    off = [];
  D.acts.forEach((acts, k) => {
    for (const act of acts) {
      const still = act.kind !== 'go';
      // (And as they stand when they are held as he kneels down.)
      for (const t of [...(act === D.act(k, times.feed[0]).act ? [null] : []), ...Array.from({ length: still ? 1 : Math.ceil((act.t1 - act.t0 - 0.02) / 0.1) }, (_, i) => act.t0 + 0.02 + 0.1 * i)]) {
        const at = times.feed[0] + (t ?? 0),
          m = t === null ? D.still(k, at) : D.day(k, at),
          soon = t === null ? m : D.day(k, at + 0.01);
        for (let f = 0; f < 4; f++) {
          const [x, y, z] = m.feet.slice(f * 3, f * 3 + 3);
          if (hypot(soon.feet[f * 3] - x, soon.feet[f * 3 + 1] - y, soon.feet[f * 3 + 2] - z) > 1e-9) continue;
          const d = y - ground(x, z, y + 0.1);
          off.push(abs(d));
          note(most, d > 0 ? 'over' : 'under', abs(d), `cuy ${k}'s paw at ${f3(t ?? 0)} s, (${x.toFixed(2)}, ${z.toFixed(2)})`);
        }
        for (const [x, z, r, y] of roundsOf(m, k)) {
          const near = nearest(v.set(x, y, z), r, -Infinity, true);
          if (near) note(most, 'touch', r - near.d, `cuy ${k} at ${f3(t ?? 0)} s, ${near.of.name} at (${near.x.toFixed(2)}, ${near.y.toFixed(2)}, ${near.z.toFixed(2)})`);
        }
      }
    }
  });
  off.sort((a, b) => a - b);
  // (The turf is soft at the plaza's kerb; and a paw on one of the ramp's battens, 0.044 thick, is in it.)
  assert(most.over[0] <= 0.03 && (most.under?.[0] ?? 0) <= 0.048, `A cuy's paw is off the ground drawn under it: over it ${told(most, 'over')}, in it ${told(most, 'under')}. (FLOOR in cuy-plan.ts is what the island's ground and buildings lay where they go.)`);
  assert(off[Math.floor(0.95 * off.length)] <= 0.012, `The floor the cuys walk on is not the one drawn: of their paws one in twenty is ${f3(off[Math.floor(0.95 * off.length)])} off it.`);
  assert((most.touch?.[0] ?? 0) <= 0.05, `Something stands in a cuy's way: it goes ${told(most, 'touch')} into it.`);
  said.push(`their paws on the ground drawn (95 in 100 to ${f3(off[Math.floor(0.95 * off.length)])}, the most ${f3(max(most.over[0], most.under?.[0] ?? 0))}), their coats touching what stands by their ways by ${f3(most.touch?.[0] ?? 0)} at the most`);
}
/* ---- and those that stay, as they were built and in all they do ---- */
{
  const most = {};
  let postures = 0;
  stays.forEach((m, i) => {
    const name = `${m.name} ${i}, (${m.at.x.toFixed(2)}, ${m.at.z.toFixed(2)})`,
      rest = cornersOf(m),
      low = min(...rest.map((p) => p.y)),
      /** Every corner of it clear of what stands there. (Grass and leaves may touch it; a macaw is on its perch.) */
      clear = (q, when) => {
        for (const p of q) {
          const near = nearest(p, 0.03, low + 0.06);
          if (near && !near.of.leaf) note(most, 'near', 0.03 - near.d, `${name}${when}, ${near.of.name} at (${near.x.toFixed(2)}, ${near.y.toFixed(2)}, ${near.z.toFixed(2)})`);
        }
      };
    if (m.name === 'macaw') return;
    // Its lowest corners are its feet (a sleeper's, its belly): the lowest of them on the ground, none far in it.
    const gaps = rest.filter((p) => p.y < low + 0.012).map((p) => p.y - ground(p.x, p.z, p.y + 0.1));
    note(most, 'over', min(...gaps), name);
    note(most, 'under', -min(...gaps), name);
    clear(rest, '');
    // And halfway through each thing it does, and as that leaves it: no part of it that has moved in the ground either.
    for (const { t0, long } of m.turns)
      for (const t of [t0 + long / 2, t0 + long]) {
        live.update(t, 0, 0);
        const now = cornersOf(m).filter((p, k) => p.distanceTo(rest[k]) > 0.01);
        for (const p of now) note(most, 'nose', D.floor(p.x, p.z) - p.y, `${name} at ${f3(t)} s`);
        clear(now, ` at ${f3(t)} s`);
        postures++;
      }
  });
  live.update(0, 0, 0);
  assert(most.over[0] <= 0.02 && most.under[0] <= 0.05, `An animal that stays is off the ground drawn under it: over it ${told(most, 'over')}, in it ${told(most, 'under')}.`);
  assert(most.nose[0] <= 0.03, `An animal that stays puts its nose into the ground: ${told(most, 'nose')}.`);
  assert((most.near?.[0] ?? 0) <= 0.025, `An animal that stays stands in something: ${most.near?.[1]}.`);
  said.push(`those that stay on the ground (${f3(max(0, most.over[0]))} over it, ${f3(max(0, most.under[0]))} in it at the most) and clear of what is by them, in ${postures} postures too`);
}
/* ---- the alpacas: alpacas and no llamas, three coats of wool, every hoof on the ground drawn under it ---- */
{
  const off = [],
    coats = [],
    /** How crumpled a coat is: of the edges in the skin of its trunk and its neck (its first triangles, and all that hang together with them) how many are folded inward by 0.2 or more, and how far the light turns along the edge a tenth of them are over. */
    crumpled = (at, normals) => {
      const key = (p) => p.toArray().map((v) => Math.round(v * 2e4)).join(),
        keys = at.map(key),
        corners = new Map();
      keys.forEach((k, i) => (corners.get(k) ?? corners.set(k, []).get(k)).push(Math.floor(i / 3)));
      const skin = new Set([0]);
      for (const t of skin) for (const i of [0, 1, 2]) for (const u of corners.get(keys[t * 3 + i])) skin.add(u);
      const edges = new Map(),
        turns = [];
      for (const t of skin) {
        const q = [0, 1, 2].map((i) => at[t * 3 + i]),
          face = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize();
        for (const i of [0, 1, 2]) {
          const [a, b] = [t * 3 + i, t * 3 + ((i + 1) % 3)],
            e = keys[a] < keys[b] ? keys[a] + '|' + keys[b] : keys[b] + '|' + keys[a];
          (edges.get(e) ?? edges.set(e, []).get(e)).push({ face, on: at[a], over: q[(i + 2) % 3] });
          turns.push(normals[a].angleTo(normals[b]));
        }
      }
      turns.sort((a, b) => b - a);
      return { edges: edges.size, folds: [...edges.values()].filter((e) => e.length === 2 && e[1].over.clone().sub(e[0].on).dot(e[0].face) > 0 && e[0].face.angleTo(e[1].face) > 0.2).length, light: turns[Math.floor(turns.length / 10)] };
    },
    wool = [],
    withers = groups
      .filter((o) => o.name === 'alpaca')
      .map((o, i) => {
        const [mesh] = o.children,
          { position, color } = mesh.geometry.attributes,
          at = Array.from({ length: position.count }, (_, c) => new T.Vector3().fromBufferAttribute(position, c)),
          on = at.map((p) => p.clone().applyMatrix4(mesh.matrixWorld)),
          /** How far over the ground drawn there each of its corners is that `are` says. */
          over = (are) => on.filter((_, c) => are(at[c])).map((p) => p.y - drawn(p.x, p.z, p.y + 0.1));
        // A foot's sole: the lowest corners of each quarter of it.
        for (const x of [-1, 1])
          for (const z of [-1, 1]) {
            const mine = (p) => p.x * x > 0 && (p.z + 0.055) * z > 0 && p.z < 0.3,
              low = min(...at.filter(mine).map((p) => p.y));
            for (const d of over((p) => mine(p) && p.y < low + 0.02)) off.push([abs(d), `alpaca ${i}'s ${z > 0 ? 'fore' : 'hind'} foot`]);
          }
        // The one that grazes has its mouth in the grass.
        const head = over((p) => p.z > 0.5);
        if (head.length && min(...head) < 0.2) assert(abs(min(...head)) <= 0.015, `The grazing alpaca's mouth is ${f3(min(...head))} over the grass.`);
        wool.push(crumpled(at, at.map((_, c) => new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.normal, c))));
        coats.push(Array.from({ length: color.count }, (_, c) => 0.21 * color.getX(c) + 0.72 * color.getY(c) + 0.07 * color.getZ(c)).reduce((a, b) => a + b, 0) / color.count);
        return max(...on.filter((_, c) => abs(at[c].x) < 0.06 && at[c].z > -0.15 && at[c].z < 0.05).map((p) => p.y)) - o.position.y;
      }),
    worst = off.reduce((a, b) => (b[0] > a[0] ? b : a));
  // (An alpaca is 0.8 to 0.95 m at the withers, a llama 1.1 and more; the keeper is 1.0 here for 1.75 m, and the fleece stands 0.1 over the back.)
  assert(withers.length > 2 && withers.every((h) => h >= 0.5 && h <= 0.62), `The alpacas are ${withers.map(f3).join(', ')} at the withers: 0.5 to 0.62 each, or they are llamas.`);
  assert(worst[0] <= 0.01, `${worst[1]} is ${f3(worst[0])} off the ground drawn under it: 0.01 at the most.`);
  coats.sort((a, b) => a - b);
  assert(coats.every((c, i) => !i || c > 1.5 * coats[i - 1]), `Two of the alpacas have the same coat (${coats.map(f3).join(', ')} bright).`);
  // (Fleece, and no crumpled foil: with a crease round each of many small lumps 78 to 117 of these edges were folded in, and the light turned by a radian.)
  assert(wool.every((c) => c.edges > 500 && c.folds <= 45 && c.light <= 0.75), `An alpaca's fleece is crumpled: ${wool.map((c) => `${c.folds} of its ${c.edges} edges folded in, the light turning ${f3(c.light)} from corner to corner`).join('; ')}.`);
  said.push(`three alpacas of three coats (${wool.map((c) => c.folds).join(', ')} folds in their fleece), ${withers.map(f3).join(', ')} at the withers, their hooves within ${f3(worst[0])} of the ground`);
}

/* ---- no jar on a cuy's head: the queue's camera, the file's own way, saw one stand there like a hat ---- */
{
  const g = new T.Group(),
    steps = (await load('cuy-town')).createCuyTown({ library, material: library.material, season: 'summer' }).cuyTownSteps(g);
  while (!steps.next().done);
  // The town's jars: the pieces of its masonry (corners in one place are one) as high as a jar and as wide.
  const { index, attributes } = g.getObjectByName('cuy-town').geometry,
    at = (i) => new T.Vector3().fromBufferAttribute(attributes.position, i),
    of = new Map(),
    root = (key) => {
      while (of.get(key) !== key) key = of.get(key);
      return key;
    },
    pieces = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const keys = [0, 1, 2].map((k) => at(index.getX(i + k)).toArray().map((n) => Math.round(n * 1e4)).join());
    for (const key of keys) if (!of.has(key)) of.set(key, key);
    for (const key of keys) of.set(root(key), root(keys[0]));
  }
  for (const key of of.keys()) pieces.set(root(key), (pieces.get(root(key)) ?? new T.Box3()).expandByPoint(new T.Vector3(...key.split(',').map((n) => n / 1e4))));
  const jars = [...pieces.values()].filter((b) => abs(b.max.y - b.min.y - 0.145) < 0.004 && [b.max.x - b.min.x, b.max.z - b.min.z].every((w) => w > 0.09 && w < 0.125)),
    corners = (o, name) => {
      const list = [];
      o.updateMatrixWorld(true);
      o.traverse((m) => m.isMesh && list.push(...Array.from({ length: m.geometry.attributes.position.count }, (_, i) => new T.Vector3().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld))));
      return { name, list };
    },
    // Those that stay, and each of the eight wherever it rests for two seconds or more, halfway through that.
    resting = groups.filter((o) => o.name === 'cuy').map((o) => corners(o, 'one that stays')),
    from = times.feed[0];
  for (const [k, acts] of D.acts.entries()) {
    const e = own.animated.find((q) => q.object.name === `cuy-herd-${k}`);
    for (const a of acts.filter((q) => q.kind !== 'go' && q.t1 - q.t0 >= 2)) {
      e.update(from + (a.t0 + a.t1) / 2, 0, 0);
      resting.push(corners(e.object, `cuy ${k} from ${a.t0.toFixed(1)} s`));
    }
    e.update(from, 0, 0);
  }
  let near = Infinity;
  for (let stop = 0; stop < 4; stop++) {
    const b = chapterBearings['cuy-island'] + (stop * Math.PI) / 2,
      across = new T.Vector3(cos(b), 0, -sin(b)),
      up = new T.Vector3(-sin(b) * sin(TOWN_PITCH), cos(TOWN_PITCH), -cos(b) * sin(TOWN_PITCH)),
      toward = new T.Vector3().crossVectors(across, up);
    for (const jar of jars) {
      const mid = jar.getCenter(new T.Vector3()),
        [foot, neck] = [jar.min.y, jar.max.y].map((y, i) => new T.Vector3(mid.x, y, mid.z).dot(up) + (i ? 0.038 : -0.03) * sin(TOWN_PITCH));
      for (const { name, list } of resting) {
        if (max(...list.map((p) => p.dot(toward))) < mid.dot(toward)) continue;
        const top = max(-Infinity, ...list.filter((p) => abs(p.dot(across) - mid.dot(across)) < 0.05).map((p) => p.dot(up)));
        if (top < neck) near = min(near, foot - top);
        assert(top < foot - 0.05 || top > neck, `From ${stop ? `Rotate stop ${stop}` : 'the file’s camera'} the jar at ${mid.x.toFixed(2)}, ${mid.z.toFixed(2)} stands on ${name}, ${f3(top - foot)} of it hidden.`);
      }
    }
  }
  assert(jars.length >= 3 && resting.length > 20, `The town has ${jars.length} jars, and ${resting.length} places where a cuy rests.`);
  said.push(`none of the town's ${jars.length} jars on the head of a cuy that rests there, from the file's camera or a Rotate stop (${f3(near)} over the nearest)`);
}

/* ---- as the town batches them, frame by frame ---- */
const entries = movers.map((o) => model.animated.find((e) => e.object === o)),
  zoo = A.createCuyAnimals({ library, material: library.material }),
  walkers = H.HERD.map((c) => zoo.walker({ coat: c.coat, poncho: c.poncho, seed: c.seed, scale: c.scale })),
  legs = walkers.map((w) => w.legs),
  /** The tip of each one's nose: which of its head's corners it is. */
  tips = walkers.map(({ head: { rest } }) => Array.from({ length: rest.length / 3 }, (_, i) => rest[i * 3 + 2]).reduce((best, z, i, all) => (z > all[best] ? i : best), 0)),
  /** Where a cuy's four paws are in its mesh as it is drawn now (their middles), the tip of its nose, and three places on its body (its rump's top, its flanks). */
  drawnCuy = (k) => {
    const o = movers[k],
      p = o.children[0].geometry.attributes.position,
      at = [];
    o.updateMatrixWorld(true);
    for (const { from, goes } of legs[k]) {
      const first = goes.lastIndexOf(0) + 1,
        sum = new T.Vector3();
      for (let i = first; i < goes.length; i++) sum.add(v.fromBufferAttribute(p, from + i));
      at.push(sum.divideScalar(goes.length - first).applyMatrix4(o.matrixWorld).sub(isle));
    }
    at.push(new T.Vector3().fromBufferAttribute(p, walkers[k].head.from + tips[k]).applyMatrix4(o.matrixWorld).sub(isle));
    for (const place of [[0, 0.24, -0.1], [0.13, 0.12, 0], [-0.13, 0.12, 0]]) at.push(new T.Vector3(...place).applyMatrix4(o.matrixWorld).sub(isle));
    return at;
  };
assert(entries.every(Boolean), 'A cuy that goes about is not in the animated list.');
assert(movers.every((o, k) => o.children.length === 1 && o.children[0].geometry.attributes.position.count * 3 >= legs[k][3].from * 3 + legs[k][3].rest.length), 'The town does not batch each cuy into one mesh, its vertices in their order.');
{
  const most = {},
    from = times.feed[0];
  movers.forEach((_, k) => {
    let was = null,
      before = null,
      feet = null;
    const stood = [null, null, null, null];
    for (let n = 0; n <= Math.ceil(P / frame) + 1; n++) {
      const t = n * frame,
        at = `cuy ${k} at ${f3(t)} s`;
      entries[k].update(from + t, 0, 0);
      const now = drawnCuy(k),
        day = D.day(k, from + t),
        delta = was && now.map((p, i) => p.clone().sub(was[i])),
        // Its head as the day holds it: nodded and turned on its neck.
        { rest, lit, ...head } = walkers[k].head,
        nose = rest.slice();
      A.bend(nose, lit.slice(), head, [day.nod, day.look, 0, 0]);
      note(most, 'nose', movers[k].localToWorld(new T.Vector3().fromArray(nose, tips[k] * 3)).sub(isle).distanceTo(now[4]), at);
      for (let f = 0; f < 4; f++) {
        const place = day.feet.slice(f * 3, f * 3 + 3);
        note(most, 'off', hypot(now[f].x - place[0], now[f].z - place[2]), at);
        if (feet && hypot(...place.map((p, i) => p - feet[f * 3 + i])) < 1e-9) {
          stood[f] ??= now[f];
          note(most, 'slide', now[f].distanceTo(stood[f]), at);
        } else stood[f] = null;
      }
      if (delta) {
        // (A hop of joy goes off with a kick, and comes down with a bump.)
        const hop = [-2, 2].some((f) => D.act(k, from + t + f * frame).act.kind === 'hop') ? 'hop' : '';
        for (let i = 4; i < 8; i++) {
          note(most, hop || i > 4 ? hop + 'body' : 'tip', delta[i].length(), at);
          if (before) note(most, hop + 'pop', delta[i].distanceTo(before[i]), at);
        }
      }
      [was, before, feet] = [now, delta, day.feet];
    }
    entries[k].update(from, 0, 0);
  });
  assert(most.off[0] <= 0.025, `The town's cuys go on stiff legs: a paw ${told(most, 'off')} from where the day puts it.`);
  assert(most.nose[0] <= 2e-3, `The town's cuys hold their heads stiff: a nose ${told(most, 'nose')} from where the day puts it.`);
  // (It turns on the spot with its body, so its middle goes a little round.)
  assert(most.slide[0] <= 0.014, `A cuy skates: a paw that is down moves ${told(most, 'slide')}.`);
  assert(most.body[0] <= 0.03 && most.tip[0] <= 0.034 && most.pop[0] <= 0.02, `A cuy jumps: it moves ${told(most, 'body')} in a sixtieth of a second, its nose ${told(most, 'tip')}, its motion changing by ${told(most, 'pop')}.`);
  assert(most.hopbody[0] <= 0.055 && most.hoppop[0] <= 0.045, `A cuy's hop is too quick: it moves ${told(most, 'hopbody')} in a sixtieth of a second, its motion changing by ${told(most, 'hoppop')}.`);
  said.push(`a paw that is down moving ${f3(most.slide[0])} at the most until it is lifted, a body ${f3(most.body[0])} a frame, a nose ${f3(most.tip[0])}, and its motion never changing by more than ${f3(most.pop[0])} (in a hop ${f3(most.hopbody[0])} and ${f3(most.hoppop[0])})`);
}

/* ---- held, and under reduced motion ---- */
{
  const from = times.feed[0];
  let moments = 0;
  for (const cut of [false, true]) {
    let rested = 0,
      where = '';
    for (let t0 = 0.41; t0 < P; t0 += cut ? 9.3 : 5.9) {
      moments++;
      movers.forEach((_, k) => {
        const { update } = entries[k],
          name = `cuy ${k} held at ${f3(t0)} s`;
        for (let n = 5; n >= 0; n--) update(from + t0 - n * frame, 0, 0, n === 5 ? undefined : animationFrame(false, cut, frame));
        let was = drawnCuy(k),
          last = 0;
        const next = (held, n) => {
          const now = drawnCuy(k),
            by = max(...now.map((p, i) => p.distanceTo(was[i])));
          if (held && by > 1e-7) {
            last = n;
            assert(held.moved, `${name} moves without raising the frame's moved (its shadow would lag).`);
          }
          // (A paw off its place steps to it.)
          assert(by <= (cut ? 0.08 : 0.055), `${name}${held ? '' : ' and let go'}, a part of it moves ${f3(by)} in a frame.`);
          was = now;
        };
        for (let n = 1; n <= (cut ? 24 : 72); n++) {
          const now = animationFrame(true, cut, frame);
          update(from + t0, 0, 0, now);
          next(now, n);
        }
        if (last > rested) [rested, where] = [last, name];
        for (let n = 1; n <= 54; n++) {
          update(from + t0 + n * frame, 0, 0, animationFrame(false, cut, frame));
          next(null, n);
        }
      });
    }
    assert(rested <= (cut ? 10 : 49), `${where}${cut ? ' under reduced motion' : ''} is still moving ${rested} frames in.`);
    said.push(cut ? `within ${(rested / 60).toFixed(2)} s under reduced motion` : `held at ${moments} moments they are at rest within ${(rested / 60).toFixed(2)} s`);
  }
  // And however often the town is held they stay in step with their keeper: each clock falls behind by its own settling at every Pause.
  const his = model.animated.find((e) => e.object.name === 'matias'),
    // (The first that sets off to be fed again: he is on his way too all that while.)
    k = D.acts.reduce((a, acts, i) => (acts.at(-1).t0 < D.acts[a].at(-1).t0 ? i : a), 0),
    at = from + D.acts[k].at(-1).t0 + 3,
    behind = [his, entries[k]].map(({ object, update }) => {
      // Its way with no Pause, and where on it it is after ten.
      const way = Array.from({ length: 900 }, (_, n) => (update(at + n * frame, 0, 0), object.position.clone()));
      let n = 0;
      update(at, 0, 0);
      for (let pause = 0; pause < 10; pause++) {
        for (let held = 0; held < 60; held++) update(at + n * frame, 0, 0, animationFrame(true, false, frame));
        for (let go = 0; go < 60; go++) update(at + ++n * frame, 0, 0, animationFrame(false, false, frame));
      }
      const far = way.map((p) => p.distanceTo(object.position));
      return (n - far.indexOf(min(...far))) * frame;
    });
  assert(behind.every((s) => s > 1) && abs(behind[0] - behind[1]) < 0.04, `After ten Pauses the cuys are ${f3(behind[1])} s behind and their keeper ${f3(behind[0])} (cuy-plan's ZOO_HOLD is for both).`);
  // (Those that stay too: they stand as they do at the moment he has come to.)
  const coat = drawnCompany.children[0].geometry.attributes.position;
  for (let start = 7; start < P; start += 23) {
    let n = 0;
    live.update(start, 0, 0);
    for (let pause = 0; pause < 10; pause++) {
      for (let held = 0; held < 60; held++) live.update(start + n * frame, 0, 0, animationFrame(true, false, frame));
      for (let go = 0; go < 60; go++) live.update(start + ++n * frame, 0, 0, animationFrame(false, false, frame));
    }
    const after = coat.array.slice();
    live.update(start + n * frame - behind[0], 0, 0);
    const off = after.reduce((d, v, i) => max(d, abs(v - coat.array[i])), 0);
    assert(off < 0.03, `After ten Pauses those that stay are not where their keeper is in the day (${f3(off)} off, from ${start} s).`);
  }
  live.update(0, 0, 0);
  said.push(`after ten Pauses still in step with their keeper (${f3(abs(behind[0] - behind[1]))} s)`);
  for (const e of [...entries, his]) e.update(from, 0, 0);
}

/* ---- out of view nothing is sent to the card: what waits to be sent does not grow (nobody draws here) ---- */
{
  const lists = [drawnCompany, ...movers].flatMap((o) => Object.values(o.children[0].geometry.attributes)).map((a) => (a.clearUpdateRanges(), a.updateRanges));
  for (let n = 0; n < 1200; n++) for (const e of [live, ...entries]) e.update(times.feed[0] + n * frame, 0, 0, animationFrame(false, false, frame));
  assert(max(...lists.map((l) => l.length)) <= stays.length, `Out of view for 20 s the zoo's animals keep ${max(...lists.map((l) => l.length))} things to send to the card.`);
  for (const e of [live, ...entries]) e.update(times.feed[0], 0, 0);
}

/* ---- what those that stay do, a sixtieth of a second at a time, the day round ---- */
{
  const p = drawnCompany.children[0].geometry.attributes.position.array,
    most = {},
    /** Each one's doings: from when to when its corners move, and how far they have gone from where they were. */
    doings = stays.map(() => []),
    far = (m, a, b) => {
      let d = 0;
      for (let i = m.from * 3; i < m.from * 3 + m.rest.length; i += 3) d = max(d, (a[i] - b[i]) ** 2 + (a[i + 1] - b[i + 1]) ** 2 + (a[i + 2] - b[i + 2]) ** 2);
      return d ** 0.5;
    };
  live.update(0, 0, 0);
  const built = p.slice(),
    was = p.slice(),
    before = p.slice();
  for (let n = 1; n <= Math.ceil(P / frame) + 1; n++) {
    const t = n * frame;
    live.update(t, 0, 0, animationFrame(false, false, frame));
    stays.forEach((m, k) => {
      const by = far(m, p, was);
      if (by < 1e-5) return;
      note(most, 'step', by, `${m.name} ${k} at ${f3(t)} s`);
      let own = doings[k].at(-1);
      if (!own || t - own[1] > 0.2) {
        doings[k].push((own = [t - frame, t, 0]));
        before.set(was.subarray(m.from * 3, m.from * 3 + m.rest.length), m.from * 3);
      }
      own[1] = t;
      own[2] = max(own[2], far(m, p, before));
    });
    was.set(p);
  }
  assert(stays.every((m) => far(m, p, built) < 1e-4), 'Those that stay do not end the day as they began it.');
  assert(most.step[0] <= 0.02, `One that stays jumps by ${told(most, 'step')}.`);
  // Enough to be seen from the file's camera (0.05 is a pixel there), a second or two at a time, and one after another.
  const all = doings.flatMap((list, k) => list.map(([from, to, by]) => ({ k, from, to, by }))).sort((a, b) => a.from - b.from),
    small = all.reduce((a, b) => (b.by < a.by ? b : a)),
    long = all.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  assert(small.by >= 0.05 && long.to - long.from <= 2.1, `One that stays moves by only ${f3(small.by)} (${stays[small.k].name} ${small.k} at ${f3(small.from)} s), or for ${f3(long.to - long.from)} s (${stays[long.k].name} ${long.k} at ${f3(long.from)} s).`);
  for (const a of all) for (const b of all) assert(a.k === b.k || a.from > b.from || a.to <= b.from || stays[a.k].at.distanceTo(stays[b.k].at) > 2, `Two neighbours that stay move at once: ${stays[a.k].name} ${a.k} and ${stays[b.k].name} ${b.k} at ${f3(b.from)} s.`);
  /** How long none of some of them moves, each time, the day round. */
  const pauses = (are) => {
      const list = all.filter(({ k }) => are(stays[k], k));
      return list.map(({ from }, i) => from - (i ? list[i - 1].to : list.at(-1).to - P));
    },
    companies = [
      { name: 'the cuys’ town', are: (m) => m.name === 'cuy' && m.at.z < -2, limit: 6 },
      { name: 'the meadow', are: (m) => m.name === 'cuy' && m.at.z > -2, limit: 12 },
      ...['alpaca', 'penguin', 'macaw'].map((kind) => ({ name: `the ${kind}s`, are: (m) => m.name === kind, limit: 12 })),
    ].map(({ name, are, limit }) => {
      const list = pauses(are);
      assert(min(...list) > 0.3, `In ${name} two move at once, or one straight after another (${f3(min(...list))} s).`);
      assert(max(...list) <= limit, `In ${name} nothing moves for ${f3(max(...list))} s: ${limit} at the most.`);
      assert(max(...list) > 1.8 * min(...list), `In ${name} they take their turns like clockwork: from ${f3(min(...list))} to ${f3(max(...list))} s between two.`);
      return `${name} ${max(...list).toFixed(1)}`;
    }),
    // (Each limit is for so many of a kind; with one more of them its turn comes round later, and it may take 5 s longer.)
    waits = [['alpaca', 3, 15], ['macaw', 4, 18], ['penguin', 6, 24]].map(([kind, many, limit]) => {
      const each = stays.flatMap((m, k) => (m.name === kind ? [{ k, still: max(...pauses((_, i) => i === k)) }] : [])),
        stillest = each.reduce((a, b) => (b.still > a.still ? b : a)),
        allowed = limit + 5 * max(0, each.length - many);
      assert(stillest.still <= allowed, `${kind} ${stillest.k} does nothing for ${f3(stillest.still)} s: ${allowed} at the most.`);
      return `${kind === 'alpaca' ? 'an' : 'a'} ${kind} for ${stillest.still.toFixed(1)}`;
    });
  said.push(`the ${stays.length} that stay do ${all.length} small things a day, one at a time, ${f3(most.step[0])} a frame at the most, still for no longer than (seconds) ${companies.join(', ')}; ${waits.join(', ')}`);
  // The same at a time however it was come to; and held, they stay just as they are, and go on from there.
  const [one, other] = [all[7], all[60]].map(({ from, to }) => mix(from, to, 0.4));
  live.update(one, 0, 0);
  const then = p.slice();
  live.update(other, 0, 0);
  live.update(one, 0, 0);
  assert(p.every((x, i) => abs(x - then[i]) < 1e-6), 'Those that stay are not the same twice at a time.');
  live.update(one, 0, 0, animationFrame(false, false, frame));
  for (let n = 0; n < 72; n++) live.update(one, 0, 0, animationFrame(true, false, frame));
  assert(p.every((x, i) => abs(x - then[i]) < 1e-6), 'Held, those that stay move.');
  for (let n = 1; n <= 90; n++) {
    was.set(p);
    live.update(one + n * frame, 0, 0, animationFrame(false, false, frame));
    for (const m of stays) assert(far(m, p, was) <= 0.02, 'Let go, one that stays jumps.');
  }
  assert(p.some((x, i) => abs(x - then[i]) > 1e-3), 'Let go, those that stay do not go on.');
  // No leaf in a macaw's way (the climber on their pergola least of all): none within 0.06 of the room it takes on its perch, whatever it does there.
  let leaves = 0;
  for (const m of stays.filter((q) => q.name === 'macaw')) {
    const room = new T.Box3();
    for (const t of [0, ...m.turns.flatMap(({ t0, long }) => [0.3, 0.5, 0.7, 1].map((u) => t0 + u * long))]) {
      live.update(t, 0, 0);
      for (const q of cornersOf(m)) room.expandByPoint(q);
    }
    room.expandByScalar(0.06);
    for (let t = 0; t < count; t++) {
      if (!meshes[meshOf[t]].leaf) continue;
      tri.a.fromArray(tris, t * 9);
      tri.b.fromArray(tris, t * 9 + 3);
      tri.c.fromArray(tris, t * 9 + 6);
      if (tri.a.distanceTo(m.at) < 1.5) leaves++;
      assert(!room.intersectsTriangle(tri), `A leaf is in a macaw's way at (${tri.a.x.toFixed(2)}, ${tri.a.y.toFixed(2)}, ${tri.a.z.toFixed(2)}).`);
    }
  }
  live.update(0, 0, 0);
  assert(leaves > 300, `Only ${leaves} leaves are drawn about the macaws: the climber on their pergola is not among them.`);
}

console.log(`Herd checks passed: ${said.join('; ')}.`);
