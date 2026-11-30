import { SLAB_DEPTH } from './layout.js';

export function createLighting(ctx) {
  const THREE = ctx.THREE;
  const object = new THREE.Group();
  object.name = 'lighting';

  // --- Sun ---
  const sun = new THREE.DirectionalLight(0xFFEBD6, 3.4);
  sun.position.copy(ctx.sunDir).multiplyScalar(45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(ctx.quality.shadow, ctx.quality.shadow);
  sun.shadow.camera.left = -17;
  sun.shadow.camera.right = 17;
  sun.shadow.camera.top = 17;
  sun.shadow.camera.bottom = -17;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 8;
  sun.shadow.camera.updateProjectionMatrix();

  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(0, 0, 0);
  object.add(sunTarget);
  sun.target = sunTarget;
  object.add(sun);

  // --- Fill ---
  const hemi = new THREE.HemisphereLight(0xEAF2FF, 0xB8C9A0, 0.5);
  object.add(hemi);

  // --- IBL ---
  ctx.textures.hdr('/hdri/sky_1k.hdr').then((env) => {
    if (env) {
      ctx.scene.environment = env;
      ctx.scene.environmentIntensity = ctx.look?.env ?? 0.5;
    }
  });

  // --- Shadow catcher ---
  const catcherGeom = new THREE.PlaneGeometry(90, 90);
  const catcherMat = new THREE.ShadowMaterial({ opacity: 0.3, transparent: true });
  const catcher = new THREE.Mesh(catcherGeom, catcherMat);
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = -(SLAB_DEPTH + 0.02);
  catcher.receiveShadow = true;
  catcher.castShadow = false;
  object.add(catcher);

  // --- lil-gui controls ---
  const params = {
    sun: 3.4,
    hemi: 0.5,
    env: 0.5,
    catcher: 0.3,
  };
  ctx.gui.add(params, 'sun', 0, 6, 0.05).name('Sun intensity').onChange((v) => { sun.intensity = v; });
  ctx.gui.add(params, 'hemi', 0, 2, 0.01).name('Hemisphere intensity').onChange((v) => { hemi.intensity = v; });
  ctx.gui.add(params, 'env', 0, 2, 0.01).name('Environment intensity').onChange((v) => { ctx.scene.environmentIntensity = v; });
  ctx.gui.add(params, 'catcher', 0, 1, 0.01).name('Shadow catcher opacity').onChange((v) => { catcherMat.opacity = v; });

  return { object, sun, hemi };
}
