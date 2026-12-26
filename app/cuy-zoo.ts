import type * as T from 'three';
import type { Steps, TownContext } from './town-shared';
import { groundAt } from './cuy-land';
import { createCuyHouse, terracePots } from './cuy-house';
import { createCuyBuilt } from './cuy-built';
import { createCuyTown } from './cuy-town';
import { plantSteps } from './cuy-plants';
import { MATIAS_DAY, placeMatiasSteps } from './cuy-figure';
import { animalsSteps } from './cuy-herd';

/**
 * The zoo on its island: its house (cuy-house), what else is built (cuy-built, cuy-town), the planting (cuy-plants),
 * the keeper (cuy-figure), and the animals (cuy-herd), who live by his day. All of it is a file of its own (70 kB
 * to fetch), which sets out as the town comes on screen (town-build's fetchZoo), so that nobody on a slow line
 * waits for it to see the town. Nothing that loads with the scene may import any of these, then (check-pages):
 * what the scene has of the island is its plans (cuy-plan, cuy-planting) and its ground (cuy-land).
 */
export function createCuyZoo(ctx: TownContext) {
  /** The whole zoo into g and the keeper into `figures` (his root, returned), a part at a time: he goes before the animals, so that his day is worked out in steps and theirs reads it for nothing. */
  function* cuyZooSteps(g: T.Group, figures: T.Group): Steps<T.Group[]> {
    const perch = yield* createCuyBuilt(ctx).cuyBuiltSteps(g);
    yield* createCuyTown(ctx).cuyTownSteps(g);
    yield* plantSteps(ctx, g, groundAt, terracePots());
    const { root } = yield* placeMatiasSteps(ctx, figures);
    yield;
    yield* animalsSteps(ctx, g, perch, MATIAS_DAY);
    return [root];
  }
  return { cuyHouseSteps: createCuyHouse(ctx).buildCuyHouseSteps, cuyZooSteps };
}
