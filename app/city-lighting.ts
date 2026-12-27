import * as T from 'three';

/** How dark it is as the lamps come on (night, 0 to 1). */
export const LAMPS_FROM = 0.04;
/**
 * Real downward light cones attached to lantern apertures.
 * They only join the scene after dusk: during the day every spotlight would still
 * cost shader work for every lit pixel, for no visible light.
 */
export function createStreetLighting(
  scene: T.Scene,
  lamps: T.Object3D[],
  options: { shadows?: number; shadowSize?: number } = {},
) {
  const shadows = options.shadows ?? 1,
    shadowSize = options.shadowSize ?? 512;
  const lights = lamps.map((lamp, i) => {
    const light = new T.SpotLight('#ffcc86', 0, 5.2, 1.0, 0.7, 2);
    lamp.getWorldPosition(light.position);
    // Just below the lantern's middle and 0.6 out in front of it: clear of the shaft, so the post
    // casts an ordinary shadow instead of blacking out half of the cone, and far enough off the
    // ironwork under the lantern (its tray, bell collar, ladder bar and scrolls) that the iron
    // falls in the cone's soft edge or outside it. Lit from 0.3 away, it shone cream.
    light.position.y -= 0.12;
    light.position.z += 0.6;
    light.target.position.copy(light.position);
    light.target.position.y = 0.12;
    light.castShadow = i < shadows;
    light.shadow.mapSize.set(shadowSize, shadowSize);
    light.shadow.bias = -0.0002;
    light.shadow.normalBias = 0.016;
    return light;
  });
  let attached = false;
  function setAttached(on: boolean) {
    if (on === attached) return;
    attached = on;
    for (const light of lights)
      if (on) scene.add(light, light.target);
      else scene.remove(light, light.target);
  }
  return {
    lights,
    /**
     * Call `run` with the lights as one of their states sets them (in the scene or not; with the
     * first one's shadow on or off), then put them back as they were: for compiling the
     * shaders each state needs, and drawing with them, before it first comes on.
     */
    asIf(inScene: boolean, shadow: boolean, run: () => void) {
      const was = attached,
        casting = lights.map((light) => light.castShadow);
      setAttached(inScene);
      lights.forEach((light, i) => (light.castShadow = i === 0 && shadow));
      try {
        run();
      } finally {
        lights.forEach((light, i) => (light.castShadow = casting[i]));
        setAttached(was);
      }
    },
    /**
     * Their light at `night`: none in Inspect, nor a shadow of theirs on its ground. By themselves they are in
     * the scene from dusk on, but for Inspect; or in one of their states (asIf), as the town has it.
     */
    update(night: number, inspecting: boolean, [inScene, shadow]: readonly [boolean, boolean] = [night > LAMPS_FROM && !inspecting, !!lights[0]?.castShadow]) {
      setAttached(inScene);
      for (const [i, light] of lights.entries()) {
        light.castShadow = i === 0 && shadow;
        light.shadow.intensity = inspecting ? 0 : 1;
        light.intensity = inspecting ? 0 : night * 13;
      }
    },
    dispose() {
      setAttached(false);
      for (const light of lights) light.dispose();
    },
  };
}
