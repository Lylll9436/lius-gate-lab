import * as T from 'three';
import { joinedSteps } from './town-batch';
import type { Lamp, Steps } from './town-shared';

/**
 * The glass of the lamps that never move (the street lamps, the pier's and the causeway's, the
 * forecourt's globes and the lighthouse's lantern) as one mesh under `city`, 'lamp-glass': one look, lit
 * alike by the night loop, and never batched with the windows' glass (town-batch.ts). In each lamp's place
 * stays an anchor, with its parent, its transform and its glass but nothing drawn, that takes its entry in
 * `lamps`: the night loop lights the mesh through the glass they share, and the plaza's spotlights, and
 * whoever asks where the lamps stand, find them there. The lamps under a moving part (`moving`), or outside
 * `grounds` (a building's; a neighbour island's, which come and go with it), stay as they are.
 */
export function* mergeLampGlass(city: T.Object3D, grounds: T.Object3D[], lamps: Lamp[], moving: Set<T.Object3D>): Steps {
  const look = ({ material: m, castShadow, receiveShadow }: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>) => [m.type, m.color.getHex(), m.emissive.getHex(), m.roughness, m.metalness, castShadow, receiveShadow].join(),
    still = lamps.filter((lamp): lamp is T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> => {
      let on = false;
      for (let o: T.Object3D | null = lamp; o; o = o.parent) {
        if (moving.has(o)) return false;
        on ||= grounds.includes(o);
      }
      return on;
    }),
    alike = still.filter((lamp) => look(lamp) === look(still[0]));
  if (alike.length < 2) return;
  const [{ material, castShadow, receiveShadow }] = alike,
    glass = new T.Mesh(yield* joinedSteps(alike), material);
  glass.name = 'lamp-glass';
  Object.assign(glass, { castShadow, receiveShadow });
  for (const lamp of alike) {
    const anchor = Object.assign(new T.Object3D(), { material });
    anchor.name = 'lamp-place';
    anchor.applyMatrix4(lamp.matrix);
    lamp.parent!.add(anchor);
    anchor.updateMatrixWorld();
    lamp.removeFromParent();
    lamps[lamps.indexOf(lamp)] = anchor;
  }
  city.add(glass);
  glass.updateMatrixWorld();
}
