import type * as T from 'three';
import type { TownContext } from './town-shared';
import { groundAt, finish, type Steps } from './cuy-land';
import { TERRACE_POTS } from './cuy-house';
import { createCuyBuilt } from './cuy-built';
import { createCuyTown } from './cuy-town';
import { plantSteps } from './cuy-plants';
import { MATIAS_DAY, placeMatiasSteps } from './cuy-figure';
import { animalsSteps } from './cuy-herd';

/** The zoo on its island: what is built (cuy-built, cuy-town), the planting (cuy-plants), the keeper (cuy-figure), and the animals (cuy-herd), who live by his day. */
export function createCuyZoo(ctx: TownContext) {
  /** The whole zoo into g and the keeper into `figures` (his root, returned), a part at a time: he goes before the animals, so that his day is worked out in steps and theirs reads it for nothing. */
  function* cuyZooSteps(g: T.Group, figures: T.Group): Steps<T.Group[]> {
    const perch = yield* createCuyBuilt(ctx).cuyBuiltSteps(g);
    yield* createCuyTown(ctx).cuyTownSteps(g);
    yield* plantSteps(ctx, g, groundAt, TERRACE_POTS);
    const { root } = yield* placeMatiasSteps(ctx, figures);
    yield;
    yield* animalsSteps(ctx, g, perch, MATIAS_DAY);
    return [root];
  }
  return { cuyZooSteps, cuyZoo: (g: T.Group, figures: T.Group) => finish(cuyZooSteps(g, figures)) };
}
