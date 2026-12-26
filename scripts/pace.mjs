// Timed builds, for the checks that hold a build to a time. Timed once by the wall clock, a build fails
// on a busy machine (or a slower one, as a CI runner may be) with no change in its code. So a build is
// timed several times over, each run between a yardstick run just before and one just after it (fixed
// three.js work of the kind the builds do: cylinders turned and merged, their normals and box worked
// out). The machine's pace for the run is the faster of those two yardsticks over YARDSTICK (a fixed
// 12 ms, about the yardstick's time in check-town, on an Apple M5 Pro under the other lanes' load, when
// the limits were first set), and the run's ms over that pace is its time at the limits' pace. The
// fastest run at that pace is held to the build's limit. A busy or slower machine is slower at both
// alike, and passes; each limit is about three times what its build takes at that pace (MAINTENANCE.md's
// airport ground entry has the calibration), so a build five times slower fails. The faster yardstick,
// not the two's mean: a pause (the collector clearing up after a phase, the machine busy elsewhere) only
// ever slows a yardstick, and the one after a heavy phase often pays for it; paced by the mean, such a
// run looked up to twice as fast as it ran, and the fastest of three was most often that run.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export const YARDSTICK = 12;
/** The yardstick's time, in ms. */
export const yardstick = () => {
  const begin = performance.now(),
    turn = new T.Matrix4(),
    merged = mergeGeometries(Array.from({ length: 240 }, (_, i) => new T.CylinderGeometry(0.3, 0.4, 1, 18, 3).applyMatrix4(turn.makeRotationY(i * 0.7).setPosition(i % 13, i % 7, i % 11))));
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  return performance.now() - begin;
};
/** A run's time (ms) between yardsticks of `before` and `after` ms: { paced: its ms at the limits' pace, ms, pace, before, after }. */
export const atPace = (ms, before, after) => {
  const pace = Math.min(before, after) / YARDSTICK;
  return { paced: ms / pace, ms, pace, before, after };
};
/** The fastest of a build's runs (each atPace's) at the limits' pace, with all of them (`runs`). */
export const fastestOf = (runs) => ({ ...runs.reduce((a, b) => (b.paced < a.paced ? b : a)), runs });
/**
 * A build in steps, run `times` over (`begin(run)` gives each run's own): how long each of its steps takes at
 * the limits' pace, each at the fastest of the runs, and what the last run built.
 */
export function timeSteps(times, begin) {
  // (The yardstick warmed up first: cold, it is slower than what it measures.)
  for (let k = 0; k < 3; k++) yardstick();
  const best = [];
  let built;
  for (let run = 0, before = yardstick(); run < times; run++) {
    const steps = begin(run),
      took = [];
    for (;;) {
      const from = performance.now(),
        { done, value } = steps.next();
      took.push(performance.now() - from);
      if (!done) continue;
      built = value;
      break;
    }
    const after = yardstick();
    took.forEach((ms, k) => (best[k] = Math.min(best[k] ?? Infinity, atPace(ms, before, after).paced)));
    before = after;
  }
  return { best, built };
}
