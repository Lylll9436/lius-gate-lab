import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * The selection ring's depth test, in numbers: both of its mask passes are built from them, and
 * check-hover holds them and runs the twins below on synthetic depths. A fragment of the selected
 * building counts as in front where its depth is at most the beauty pass's plus a slack: a fixed
 * bias, and INK_SLOPE times the depth's slope across the pixel (fwidth), since the beauty pass's
 * depth is one sample's, taken off the pixel centre (at most half a pixel away, so at least 0.5;
 * at most 4, or a lamp or a tree before the building no longer counts as in front).
 */
export const INK_BIAS = 0.000015;
export const INK_SLOPE = 2;
/**
 * The centre pass keeps a pixel where at least one of the test's samples passed: their resolve is
 * the share that did (1/samples for one), so anything over half of R8's smallest step counts.
 */
export const INK_KEEP = 0.5 / 255;
/** A number as a GLSL float literal: 2 is written `2.`, 0.000015 as it is. */
const glsl = (v: number) => (Number.isInteger(v) ? `${v}.` : String(v));
/**
 * The test both mask passes share, inFront(): the fragment against the beauty pass's depth, with
 * the slack worked out before any branch (derivatives need every pixel of the quad).
 */
export const INK_DEPTH_TEST = `uniform sampler2D sceneDepth; uniform vec2 resolution; bool inFront(){float slack=${glsl(INK_BIAS)}+${glsl(INK_SLOPE)}*fwidth(gl_FragCoord.z);return gl_FragCoord.z<=texture2D(sceneDepth,gl_FragCoord.xy/resolution).r+slack;}`;
/**
 * JS twin of inFront(), for the checks: `depth` the fragment's, `scene` the beauty pass's (both in
 * the depth buffer's 0 to 1) and `fwidth` the fragment depth's slope across the pixel.
 */
export const inkInFront = (depth: number, scene: number, fwidth: number) =>
  depth <= scene + (INK_BIAS + INK_SLOPE * fwidth);
/**
 * JS twin of the centre pass, for the checks: it keeps a pixel the building covers at its centre
 * where the centre is in front (`front`) or where the test's samples found it so (`tested`, their
 * resolve: 0, or at least 1/samples).
 */
export const inkKeeps = (front: boolean, tested: number) =>
  front || tested >= INK_KEEP;
/**
 * How far (device pixels) the multisampled test's scissor reaches past the ringed meshes' own box on
 * screen: their fragments, and the samples they cover, all lie inside it.
 */
export const INK_SCISSOR_PAD = 4;
/**
 * The ringed meshes' box on a w x h target (device pixels, y up from the bottom as GL counts it, as
 * a render target's scissor takes it), INK_SCISSOR_PAD round it and clamped to the target: the
 * corners of each mesh's own bounds where `camera` draws them. Empty (no width) when none shows.
 */
export function inkScissor(meshes: T.Mesh[], camera: T.Camera, w: number, h: number, out = new T.Vector4()) {
  const corner = new T.Vector3();
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const mesh of meshes) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox!;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(mesh.matrixWorld).project(camera);
      x0 = Math.min(x0, corner.x);
      x1 = Math.max(x1, corner.x);
      y0 = Math.min(y0, corner.y);
      y1 = Math.max(y1, corner.y);
    }
  }
  if (!(x0 <= x1)) return out.set(0, 0, 0, 0);
  const left = Math.max(0, Math.floor(((x0 + 1) / 2) * w) - INK_SCISSOR_PAD),
    right = Math.min(w, Math.ceil(((x1 + 1) / 2) * w) + INK_SCISSOR_PAD),
    bottom = Math.max(0, Math.floor(((y0 + 1) / 2) * h) - INK_SCISSOR_PAD),
    top = Math.min(h, Math.ceil(((y1 + 1) / 2) * h) + INK_SCISSOR_PAD);
  return out.set(left, bottom, Math.max(0, right - left), Math.max(0, top - bottom));
}

/**
 * The final composite: a multisampled beauty pass, a soft vignette and the ring around a
 * selected building. No outlines and no screen-space occlusion: both drew ghost copies of
 * thin or floating shapes (posts, canopies). Contact darkening is baked into the model.
 * The depth-buffer approach began with AC's xi4u (MIT, see THIRD_PARTY_NOTICES.md).
 */
export function createCityInk(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.OrthographicCamera,
  samples = 4,
) {
  /** A target of the beauty pass's kind, `size` px square until it is resized. */
  const beautyTarget = (size: number) => {
    const made = new T.WebGLRenderTarget(size, size, {
      type: T.HalfFloatType,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      samples: Math.min(samples, renderer.capabilities.maxSamples),
    });
    made.depthTexture = new T.DepthTexture(size, size, T.UnsignedIntType);
    return made;
  };
  const target = beautyTarget(1);
  // The few pixels apart() works on, once it has.
  let practice: T.WebGLRenderTarget | null = null;
  let selected: T.Object3D[] = [],
    mask: T.WebGLRenderTarget | null = null,
    tested: T.WebGLRenderTarget | null = null,
    pixelWidth = 1,
    pixelHeight = 1;
  // The ring is drawn round a mask: the selected building's pixels where the beauty pass's depth
  // says it is in front. That depth is a multisampled buffer's resolve, one sample's depth taken
  // off the pixel centre, while the mask's fragments sit on the centre. So the tolerance grows
  // with the depth's slope across the pixel (fwidth): a fixed one failed on every face nearer at
  // that sample than at the centre, and the ring drew gold squiggles across the building's own
  // faces. And the test is drawn multisampled like the beauty pass, so a part that covers the
  // resolved sample but not the centre (a balcony before its wall, the coping before the lawn)
  // still has a fragment there to answer for its pixel. check-hover holds both (INK_DEPTH_TEST).
  // That test is cleared, drawn and resolved only within the ringed meshes' own box on screen
  // (inkScissor, the target's own scissor: three takes a render target's, not the renderer's): the
  // centre pass reads it only at those meshes' own pixels, and a full-screen multisampled clear and
  // resolve cost about a millisecond a frame at Retina size, whatever the place's size. The mask
  // itself is cleared whole every frame, so the last ring never stays behind.
  const vertexShader =
    'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
  const maskMaterial = new T.ShaderMaterial({
    uniforms: {
      sceneDepth: { value: target.depthTexture },
      resolution: { value: new T.Vector2(1, 1) },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `${INK_DEPTH_TEST} void main(){if(!inFront())discard;gl_FragColor=vec4(1.);}`,
  });
  // Then the pixels whose centre the building covers (all the mask ever held, so the ring outside
  // the silhouette stays where it was) and where either the test's samples or the centre itself
  // (a sliver can cover the centre and no sample) found it in front.
  const keepMaterial = new T.ShaderMaterial({
    uniforms: {
      sceneDepth: maskMaterial.uniforms.sceneDepth,
      resolution: maskMaterial.uniforms.resolution,
      tested: { value: null as T.Texture | null },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `${INK_DEPTH_TEST} uniform sampler2D tested; void main(){bool front=inFront();if(!front&&texture2D(tested,gl_FragCoord.xy/resolution).r<${glsl(INK_KEEP)})discard;gl_FragColor=vec4(1.);}`,
  });
  const material = new T.ShaderMaterial({
    uniforms: {
      colour: { value: target.texture },
      saturation: { value: 1 },

      selection: { value: target.texture },
      hasSelection: { value: 0 },
      selectionStep: { value: new T.Vector2() },
      selectionColor: { value: new T.Color('#f0b85a') },
    },
    depthTest: false,
    depthWrite: false,
    blending: T.NoBlending,
    vertexShader:
      'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      uniform sampler2D colour;
      uniform float saturation;
      uniform sampler2D selection; uniform float hasSelection; uniform vec2 selectionStep; uniform vec3 selectionColor;
      varying vec2 vUv;
      void main(){
        vec4 c=texture2D(colour,vUv);
        if(c.a<.00001){gl_FragColor=vec4(0.);return;}
        c.rgb/=c.a;
        // Colour grade: one saturation dial for the whole town, applied in linear light
        // before tone mapping, so sea, grass and buildings stay in proportion.
        c.rgb=max(mix(vec3(dot(c.rgb,vec3(.2126,.7152,.0722))),c.rgb,saturation),0.);
        gl_FragColor=c;
        float vignette=smoothstep(.5,1.08,length((vUv-.5)*vec2(1.08,1.))*1.38);
        gl_FragColor.rgb*=1.-.08*vignette;
        if(hasSelection>0.5){float center=texture2D(selection,vUv).r;float ring=0.;
          for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)ring=max(ring,texture2D(selection,vUv+vec2(float(x),float(y))*selectionStep).r);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,selectionColor,max(0.,ring-center)*.95);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // The page shows through where Inspect's building stands on nothing but its shadow, and an
        // iPhone's Safari takes any canvas's colours as already times their alpha: so they are.
        gl_FragColor.rgb*=gl_FragColor.a;
      }
    `,
  });
  const quad = new FullScreenQuad(material);
  return {
    /** 1 keeps the palette as modelled; lower values mute every colour equally. */
    setSaturation(value: number) {
      material.uniforms.saturation.value = value;
    },
    setSelection(objects: T.Object3D[]) {
      selected = objects;
    },
    resize(width: number, height: number) {
      const dpr = renderer.getPixelRatio();
      pixelWidth = Math.max(1, Math.round(width * dpr));
      pixelHeight = Math.max(1, Math.round(height * dpr));
      mask?.setSize(pixelWidth, pixelHeight);
      tested?.setSize(pixelWidth, pixelHeight);
      maskMaterial.uniforms.resolution.value.set(pixelWidth, pixelHeight);
      // A one-pixel ring just outside the silhouette of the selected building.
      material.uniforms.selectionStep.value.set(
        1.05 / Math.max(width, 1),
        1.05 / Math.max(height, 1),
      );
      target.setSize(
        Math.max(1, Math.round(width * dpr)),
        Math.max(1, Math.round(height * dpr)),
      );

    },
    /**
     * Do `work` with a few pixels of a target of the beauty pass's own kind in its place: a shader
     * compiled there is the one the beauty pass draws with (neither tone mapped nor in the screen's
     * colours, unlike one compiled for the canvas), and a mesh drawn there has everything on the GPU
     * that the beauty pass will need for it, with nothing of it on screen.
     */
    apart<R>(work: () => R): R {
      const previous = renderer.getRenderTarget();
      practice ??= beautyTarget(8);
      try {
        renderer.setRenderTarget(practice);
        return work();
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    /**
     * Ask for the ink's own shaders before they are first drawn with: the composite's, as it draws to
     * the canvas, and the ring's two masks', as they are drawn over the scene in no light (a step each).
     */
    *prepare(): Generator<void, void, void> {
      const unlit = new T.OrthographicCamera(),
        shape = new T.PlaneGeometry(),
        previous = renderer.getRenderTarget();
      unlit.layers.set(31);
      renderer.setRenderTarget(null);
      renderer.compile(new T.Mesh(shape, material), unlit);
      renderer.setRenderTarget(previous);
      for (const pass of [maskMaterial, keepMaterial]) {
        yield;
        this.apart(() => renderer.compile(new T.Mesh(shape, pass), unlit, scene));
      }
      shape.dispose();
    },
    render() {
      // The beauty depth already respects transparent smoke.
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        material.uniforms.hasSelection.value = selected.length ? 1 : 0;
        if (selected.length) {
          if (!mask || !tested) {
            // One channel: the composite reads only whether the building is there.
            mask = new T.WebGLRenderTarget(pixelWidth, pixelHeight, {
              format: T.RedFormat,
              depthBuffer: false,
              minFilter: T.NearestFilter,
              magFilter: T.NearestFilter,
            });
            // As many samples as the beauty pass, in one channel: it only holds which passed.
            tested = new T.WebGLRenderTarget(pixelWidth, pixelHeight, {
              samples: target.samples,
              format: T.RedFormat,
              depthBuffer: false,
              minFilter: T.NearestFilter,
              magFilter: T.NearestFilter,
            });
            keepMaterial.uniforms.tested.value = tested.texture;
          }
          const savedLayers = camera.layers.mask,
            savedOverride = scene.overrideMaterial,
            savedBackground = scene.background,
            savedShadow = renderer.shadowMap.autoUpdate;
          const changed: T.Object3D[] = [],
            ringed: T.Mesh[] = [];
          const clear = renderer.getClearColor(new T.Color()),
            alpha = renderer.getClearAlpha();
          try {
            selected.forEach((root) =>
              root.traverseVisible((o) => {
                if (!(o instanceof T.Mesh)) return;
                ringed.push(o);
                if (!o.layers.isEnabled(31)) {
                  o.layers.enable(31);
                  changed.push(o);
                }
              }),
            );
            inkScissor(ringed, camera, pixelWidth, pixelHeight, tested.scissor);
            tested.scissorTest = true;
            camera.layers.set(31);
            scene.background = null;
            renderer.shadowMap.autoUpdate = false;
            renderer.setClearColor(0, 0);
            scene.overrideMaterial = maskMaterial;
            renderer.setRenderTarget(tested);
            renderer.clear();
            renderer.render(scene, camera);
            scene.overrideMaterial = keepMaterial;
            renderer.setRenderTarget(mask);
            renderer.clear();
            renderer.render(scene, camera);
            material.uniforms.selection.value = mask.texture;
          } finally {
            changed.forEach((o) => o.layers.disable(31));
            camera.layers.mask = savedLayers;
            scene.overrideMaterial = savedOverride;
            scene.background = savedBackground;
            renderer.shadowMap.autoUpdate = savedShadow;
            renderer.setClearColor(clear, alpha);
          }
        }
        renderer.setRenderTarget(previous);
        quad.render(renderer);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    /**
     * A frame drawn in full and wiped off the canvas again in the same breath, before that is on the
     * page: the targets at their size, the composite's pipeline and whatever else a first frame waits
     * for are then in place for the one the visitor sees.
     */
    dress() {
      this.render();
      renderer.clear();
    },
    dispose() {
      for (const made of [target, practice]) {
        made?.depthTexture?.dispose();
        made?.dispose();
      }
      mask?.dispose();
      tested?.dispose();
      maskMaterial.dispose();
      keepMaterial.dispose();
      material.dispose();
      quad.dispose();
    },
  };
}
