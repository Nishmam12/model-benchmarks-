import { EffectComposer, RenderPass, BloomEffect, SMAAEffect, ToneMappingEffect, VignetteEffect, SSAOEffect, ToneMappingMode } from 'postprocessing';
export function createPost(renderer, scene, camera, quality){
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new SSAOEffect({ radius: 0.3, samples: 12, intensity: 0.55, distanceFallOff: 0.35? }); // params: radius, distanceFalloff, intensity, color? 
