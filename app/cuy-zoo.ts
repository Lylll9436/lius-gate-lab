import * as T from 'three';
import type { TownContext } from './town-shared';
import type { Kit } from './town-kit';
import { groundAt, type CuyLand } from './cuy-land';
import { TERRACE_POTS } from './cuy-house';
import { createCuyAnimals } from './cuy-animals';
import { matiasStill } from './cuy-figure-look';
import { plantAll } from './cuy-plants';
import { createCuyBuilt, cuyDeck, cuyLine, onLine } from './cuy-built';
import { createCuyTown } from './cuy-town';
import { finish, type Steps } from './cuy-mason';
import * as C from './cuy-plan';
import type { XZ } from './cuy-plan';

const { cos, sin, atan2 } = Math;

/** The zoo on its island: what is built (cuy-built, cuy-town), the planting, the animals and the keeper. */
export function createCuyZoo(ctx: TownContext, kit: Kit, _land?: CuyLand) {
  /* ---- the animals and the keeper ---- */
  function animals(g: T.Object3D, perch: ((t: number) => { x: number; y: number; z: number })[]) {
    const zoo = createCuyAnimals(ctx, kit),
      put = (m: T.Object3D, x: number, z: number, ry: number, y = groundAt(x, z) + 0.02) => {
        m.position.set(x, y, z);
        m.rotation.y = ry;
        g.add(m);
      };
    type Coat = 'caramel' | 'chocolate' | 'cream' | 'silver' | 'tricolour';
    const coats: Coat[] = ['caramel', 'chocolate', 'cream', 'tricolour', 'silver'];
    let seed = 1;
    // The line walking home over the bridge, the last a pup.
    const L0 = C.lengthOf(cuyLine),
      count = 9;
    for (let k = 0; k < count; k++) {
      const t = 0.965 - (k * 0.575) / L0 - (k === count - 1 ? -0.03 : 0),
        p = onLine(cuyLine, t);
      put(zoo.cuy({ coat: coats[(k * 2 + 1) % 5], pose: 'trot', seed: seed++, ...(k === 1 ? { poncho: 'crimson' } : k === 6 ? { poncho: 'teal' } : {}), scale: k === count - 1 ? 0.66 : 1 }), p.x, p.z, p.ry, cuyDeck(t) + 0.004);
    }
    // In the town: on the streets, at the doors, round the fountain, on the ramp.
    const town: [number, number, number, Coat, string, number?, string?][] = [
      [-0.26, 5.24, 1.5, 'cream', 'nibble'], [0.02, 5.18, -0.6, 'caramel', 'upright'], [0.05, 5.66, 0.9, 'chocolate', 'stand'],
      [0.36, 5.16, -1.35, 'silver', 'trot'], [0.56, 5.2, 0.4, 'tricolour', 'stand', 1, 'mustard'], [0.72, 5.12, -1.2, 'caramel', 'nibble'],
      [-0.1, 6.62, 1.3, 'silver', 'stand'], [0.09, 6.62, 0.1, 'caramel', 'popcorn'], [0.33, 6.66, -1.4, 'cream', 'trot', 1, 'crimson'], [0.5, 6.62, 0.5, 'chocolate', 'nibble'], [0.66, 6.95, -0.7, 'cream', 'sleep'], [0.4, 5.3, -1.5, 'cream', 'stand', 0.62],
    ];
    for (const [phi, r, turn, coat, pose, scale, poncho] of town) {
      const [x, z] = C.polar(phi, r);
      put(zoo.cuy({ coat, pose: pose as 'stand', seed: seed++, scale: scale ?? 1, ...(poncho ? { poncho: poncho as 'crimson' } : {}) }), x, z, C.inward(phi) + turn);
    }
    // Round the keeper on their meadow: noses to the greens, one asking on its hind legs, one arriving.
    const K = C.KEEPER.feed,
      near = (ahead: number, left: number): XZ => [K.at[0] + ahead * sin(K.ry) + left * cos(K.ry), K.at[1] + ahead * cos(K.ry) - left * sin(K.ry)],
      facing = (p: XZ, q: XZ) => atan2(q[0] - p[0], q[1] - p[1]);
    const greens = near(0.55, 0.03);
    for (const [ahead, left, coat, pose] of [[0.88, 0.12, 'caramel', 'upright'], [0.72, -0.36, 'chocolate', 'nibble'], [0.64, 0.5, 'cream', 'nibble'], [1.3, 0.55, 'tricolour', 'trot'], [0.05, 0.8, 'silver', 'stand']] as const) {
      const p = near(ahead, left);
      put(zoo.cuy({ coat, pose, seed: seed++ }), p[0], p[1], facing(p, greens));
    }
    // Alpacas on the meadow.
    for (const [phi, r, ry, tone, grazing] of [[0.03, 9.9, 0.9, 'cream', false], [0.3, 9.75, -0.5, 'fawn', true], [-0.155, 9.6, 1.5, 'fawn', false]] as const) {
      const [x, z] = C.polar(phi, r);
      put(zoo.alpaca({ tone, grazing, seed: seed++ }), x, z, ry);
    }
    // Humboldt penguins on the pool's rocks and its sand.
    const P = C.poolPoint;
    for (const [a, o, ry, pose, y] of [[-2.15, -0.98, 0.7, 'stand', null], [-2.55, -1.15, 1.3, 'flap', null], [-0.82, 0.62, 0.5, 'stand', 0.27], [-0.5, 0.5, 1.3, 'turn', 0.2], [1.75, -1.15, -0.3, 'stand', null], [2.1, -0.95, 0.7, 'turn', null]] as const) {
      const [x, z] = P(a, o);
      put(zoo.penguin({ pose, seed: seed++, scale: 1.12 }), x, z, ry, y ?? groundAt(x, z) + 0.01);
    }
    // Macaws on their perches.
    for (const [i, t, ry, kind] of [[1, 0, 0.1, 'scarlet'], [2, 0, 0.9, 'blue'], [3, 0, 1.3, 'blue'], [4, 0, 0.75, 'scarlet']] as const) {
      const p = perch[i](t);
      put(zoo.macaw({ kind, seed: seed++, scale: 1.25 }), p.x, p.z, ry, p.y);
    }
  }
  /** The keeper in his three places, one shown at a time (the group's userData.show). */
  function keeper(figures: T.Group) {
    const stills: T.Group[] = [];
    for (const kind of ['feed', 'bass', 'camera'] as const) {
      const K = C.KEEPER[kind],
        g = new T.Group();
      g.name = 'cuy-keeper-' + kind;
      g.add(matiasStill(ctx.material, kind));
      g.position.set(K.at[0], groundAt(...K.at) + 0.02, K.at[1]);
      g.rotation.y = K.ry;
      g.visible = kind === 'feed';
      figures.add(g);
      stills.push(g);
    }
    return stills;
  }

  /** The whole zoo into g and the keeper into `figures` (his places' groups, returned), a part at a time. */
  function* cuyZooSteps(g: T.Group, figures: T.Group): Steps<T.Group[]> {
    const perch = yield* createCuyBuilt(ctx).cuyBuiltSteps(g);
    yield* createCuyTown(ctx).cuyTownSteps(g);
    plantAll(ctx, g, groundAt, TERRACE_POTS);
    yield;
    animals(g, perch);
    yield;
    return keeper(figures);
  }
  return { cuyZooSteps, cuyZoo: (g: T.Group, figures: T.Group) => finish(cuyZooSteps(g, figures)) };
}
