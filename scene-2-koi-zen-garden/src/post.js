import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  NormalPass,
  SSAOEffect,
  BloomEffect,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  BrightnessContrastEffect,
  HueSaturationEffect,
  BlendFunction,
  Effect,
} from 'postprocessing';

class WarmthEffect extends Effect {
  constructor({ uniforms } = {}) {
    super('WarmthEffect', `
      uniform float warmth;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        c *= vec3(1.0 + warmth, 1.0 + warmth * 0.35, 1.0 - warmth * 0.55);
        outputColor = vec4(c, inputColor.a);
      }
    `, {
      uniforms: uniforms ?? new Map([['warmth', new THREE.Uniform(0.0)]]),
    });
  }
}

export function createPost(ctx) {
  const composer = new EffectComposer(ctx.renderer, { frameBufferType: THREE.HalfFloatType });

  composer.addPass(new RenderPass(ctx.scene, ctx.camera));

  let ssao = null;
  if (ctx.quality.ssao) {
    const normalPass = new NormalPass(ctx.scene, ctx.camera);
    composer.addPass(normalPass);
    ssao = new SSAOEffect(ctx.camera, normalPass.texture, {
      blendFunction: BlendFunction.MULTIPLY,
      samples: 16,
      rings: 4,
      radius: 0.06,
      intensity: 2.0,
      luminanceInfluence: 0.6,
      worldDistanceThreshold: 60,
      worldDistanceFalloff: 10,
      worldProximityThreshold: 0.6,
      worldProximityFalloff: 0.3,
      bias: 0.025,
      fade: 0.01,
    });
    composer.addPass(new EffectPass(ctx.camera, ssao));
  }

  const bloom = new BloomEffect({
    luminanceThreshold: 1.0,
    luminanceSmoothing: 0.2,
    intensity: 0.25,
    radius: 0.85,
    mipmapBlur: true,
  });
  composer.addPass(new EffectPass(ctx.camera, bloom));

  const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
  const vignette = new VignetteEffect({ offset: 0.45, darkness: 0.18 });
  composer.addPass(new EffectPass(ctx.camera, tone, vignette));

  const brightnessContrast = new BrightnessContrastEffect({ brightness: 0.0, contrast: 0.08 });
  const hueSaturation = new HueSaturationEffect({ hue: 0.0, saturation: -0.04 });
  const warmth = new WarmthEffect({ uniforms: new Map([['warmth', new THREE.Uniform(0.0)]]) });
  composer.addPass(new EffectPass(ctx.camera, brightnessContrast, hueSaturation, warmth));

  composer.addPass(new EffectPass(ctx.camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));

  if (ctx.gui) {
    ctx.gui.add(bloom, 'intensity', 0, 1, 0.01).name('Bloom intensity');
    ctx.gui.add(vignette, 'darkness', 0, 1, 0.01).name('Vignette darkness');
    if (ssao) ctx.gui.add(ssao, 'intensity', 0, 4, 0.05).name('SSAO intensity');
    ctx.gui.add(brightnessContrast, 'brightness', -0.3, 0.3, 0.01).name('Brightness');
    ctx.gui.add(brightnessContrast, 'contrast', -0.3, 0.1, 0.01).name('Contrast');
    ctx.gui.add(hueSaturation, 'saturation', -0.5, 0.5, 0.01).name('Saturation');
    ctx.gui.add({ warmth: 0.0 }, 'warmth', 0, 0.2, 0.01).name('Warmth').onChange((v) => {
      warmth.uniforms.get('warmth').value = v;
    });
  }

  if (window.__debug && typeof window.__debug === 'object') {
    window.__debug.post = { composer, bloom, tone, vignette, brightnessContrast, hueSaturation, warmth, ssao, modes: ToneMappingMode };
  }

  return {
    render(dt) { composer.render(dt); },
    setSize(w, h) { composer.setSize(w, h); },
    effects: { ssao, bloom, brightnessContrast, hueSaturation, warmth, vignette },
  };
}
