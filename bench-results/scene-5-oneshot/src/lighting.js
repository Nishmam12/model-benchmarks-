export function createLighting(scene){
  const sun = new THREE.DirectionalLight(0xfff1dd, 3.2);
  sun.position.set(-16, 28, -18);
  sun.castShadow = true;
  shadow camera: left/right/top/bottom ±18; near 5 far 80; mapSize 4096; bias -0.0005; normalBias 0.5? normalBias 0.05.
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6a7a4f, 0.75);
  pmrem RoomEnvironment: environment intensity — set scene.environment, and environmentIntensity? three r160 supports scene.environmentIntensity? No (r163+). Use default; add 0.5 ambient? Use HemisphereLight + environment.
  return { sun, hemi };
}
