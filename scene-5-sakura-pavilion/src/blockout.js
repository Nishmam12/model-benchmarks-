import { OBJECTS, WATER_LEVEL, terrainHeight } from './layout.js';

export function createBlockout(ctx) {
  const THREE = ctx.THREE;
  const object = new THREE.Group();
  object.name = 'blockout';

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({
    color,
    roughness: 0.9,
    metalness: 0.0,
    ...extra,
  });

  function addMesh(geo, material, x, y, z, parent = object) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // ---- Lily pads ----
  const lilyMat = mat('#5E8F3A', { side: THREE.DoubleSide });
  for (const [lx, lz, lr] of OBJECTS.lilyPads) {
    const geo = new THREE.CircleGeometry(lr, 24);
    geo.rotateX(-Math.PI / 2);
    addMesh(geo, lilyMat, lx, WATER_LEVEL + 0.01, lz);
  }

  // ---- Azalea ----
  const az = OBJECTS.azalea;
  const azBase = terrainHeight(az.x, az.z);
  const azMesh = addMesh(
    new THREE.SphereGeometry(az.r, 24, 16),
    mat('#C2185B'),
    az.x, azBase + az.r * 0.6, az.z
  );
  azMesh.scale.y = 0.6;

  return { object };
}
