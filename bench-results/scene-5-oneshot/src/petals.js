import * as THREE from 'three';
import { groundHeight, pondSdf } from './tile.js';

const WATER_Y = -0.21;

function makePetalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.055, 0.03, 0.075, 0.075, 0.018, 0.125);
  s.quadraticCurveTo(0, 0.095, -0.018, 0.125);
  s.bezierCurveTo(-0.075, 0.075, -0.055, 0.03, 0, 0);
  const geo = new THREE.ShapeGeometry(s, 10);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.abs(x) * 1.1 + y * y * 0.5);
  }
  geo.computeVertexNormals();
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function createPetals(canopies, count) {
  const geo = makePetalGeometry();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f6b8cf'),
    roughness: 0.55,
    metalness: 0,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#3f1626'),
    emissiveIntensity: 0.28
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const petals = [];

  function spawn(p) {
    const canopy = canopies[Math.floor(Math.random() * canopies.length)];
    const theta = Math.random() * Math.PI * 2;
    const r = canopy.radius * (0.4 + Math.random() * 0.7);
    p.x = canopy.center.x + Math.cos(theta) * r;
    p.z = canopy.center.z + Math.sin(theta) * r;
    p.y = canopy.center.y + canopy.radius * (0.2 + Math.random() * 0.7);
    p.rot = Math.random() * Math.PI * 2;
    p.rotAxis = Math.random() * 2 - 1;
    p.rotSpeed = 0.8 + Math.random() * 2.2;
    p.phase = Math.random() * Math.PI * 2;
    p.state = 'fall';
    p.timer = 2 + Math.random() * 4;
    p.scale = 0.75 + Math.random() * 0.5;
    p.alpha = 1;
  }

  for (let i = 0; i < count; i++) {
    const p = { x: 0, y: -999, z: 0, rot: 0, rotAxis: 0, rotSpeed: 1, phase: 0, state: 'fall', timer: 0, scale: 1, alpha: 1 };
    spawn(p);
    p.y = canopyRandomY(p, canopies);
    petals.push(p);
    col.setHSL(0.97 + Math.random() * 0.03, 0.55 + Math.random() * 0.2, 0.66 + Math.random() * 0.14);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  function canopyRandomY(p, canopies) {
    // scatter across heights of canopies so the shower looks continuous
    const canopy = canopies[Math.floor(Math.random() * canopies.length)];
    return canopy.center.y + Math.random() * canopy.radius;
  }

  const ripples = [];
  const rippleGeo = new THREE.RingGeometry(0.42, 0.5, 24);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e8fbff'),
      transparent: true,
      opacity: 0,
      depthWrite: false
    }));
    m.visible = false;
    m.renderOrder = 3;
    ripples.push({ mesh: m, t: 1 });
  }
  let rippleCursor = 0;
  function spawnRipple(x, z) {
    const r = ripples[rippleCursor++ % ripples.length];
    r.t = 0;
    r.mesh.position.set(x, WATER_Y + 0.015, z);
    r.mesh.visible = true;
  }

  const wind = { x: 0.83, z: 0.55 * (0.4 + 0.6 * Math.random()) };
  const windX = 0.7, windZ = 0.45;

  const group = new THREE.Group();
  group.add(mesh);

  const groundPetalGeo = geo;
  const groundMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f4b1cc'),
    roughness: 0.6,
    side: THREE.DoubleSide
  });
  const groundPetalCount = 320;
  const groundPetals = new THREE.InstancedMesh(groundPetalGeo, groundMat, groundPetalCount);
  for (let i = 0; i < groundPetalCount; i++) {
    // scatter under canopy ellipses + general lawn
    let x, z;
    if (Math.random() < 0.72) {
      const canopy = canopies[Math.floor(Math.random() * canopies.length)];
      const theta = Math.random() * Math.PI * 2;
      const r = canopy.radius * Math.sqrt(Math.random());
      x = canopy.center.x + Math.cos(theta) * r;
      z = canopy.center.z + Math.sin(theta) * r;
    } else {
      x = (Math.random() * 2 - 1) * 9.4;
      z = (Math.random() * 2 - 1) * 9.4;
    }
    if (Math.abs(x) > 9.7 || Math.abs(z) > 9.7) { x = -x * 0.6; z = -z * 0.6; }
    const y = groundHeight(x, z) + 0.03;
    dummy.position.set(x, y, z);
    dummy.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.35, 0, Math.random() * Math.PI * 2);
    dummy.scale.setScalar(0.9 + Math.random() * 0.7);
    dummy.updateMatrix();
    groundPetals.setMatrixAt(i, dummy.matrix);
    const c = new THREE.Color().setHSL(0.97 + Math.random() * 0.02, 0.45 + Math.random() * 0.2, 0.6 + Math.random() * 0.16);
    groundPetals.setColorAt(i, c);
  }
  if (groundPetals.instanceColor) groundPetals.instanceColor.needsUpdate = true;
  group.add(groundPetals);

  let elapsed = 0;
  function update(dt) {
    elapsed += dt;
    const t = elapsed;
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      if (p.state === 'fall') {
        p.y -= (0.55 + Math.sin(t * 0.6 + p.phase) * 0.18) * dt;
        p.x += (windX * 0.85 + Math.sin(t * 2.6 + p.phase) * 0.55) * dt;
        p.z += (windZ * 0.85 + Math.cos(t * 2.1 + p.phase) * 0.55) * dt;
        p.rot += p.rotSpeed * dt;
        p.rotAxis += Math.sin(t * 1.3 + p.phase) * dt * 1.4;
        const ground = groundHeight(p.x, p.z);
        const sdf = pondSdf(p.x, p.z);
        if (sdf < -0.05 && p.y <= WATER_Y + 0.02) {
          p.state = 'float';
          p.timer = 10 + Math.random() * 8;
          p.y = WATER_Y + 0.02;
          spawnRipple(p.x, p.z);
        } else if (p.y <= ground + 0.02) {
          p.state = 'rest';
          p.timer = 5 + Math.random() * 6;
          p.y = ground + 0.02;
        }
      } else if (p.state === 'rest') {
        p.timer -= dt;
        if (p.timer < 1.2) p.alpha = Math.max(0, p.timer / 1.2);
        if (p.timer <= 0) spawn(p);
      } else if (p.state === 'float') {
        p.y = WATER_Y + 0.02 + Math.sin(t * 1.4 + p.phase) * 0.025;
        p.x += windX * 0.18 * dt;
        p.z += windZ * 0.18 * dt;
        p.rot += dt * 0.15;
        p.timer -= dt;
        if (p.timer < 2) p.alpha = Math.max(0, p.timer / 2);
        if (p.timer <= 0) spawn(p);
      } else {
        spawn(p);
      }

      const fade = p.state === 'fall' ? Math.min(1, (p.y - groundHeight(p.x, p.z)) * 0.6 + 0.4) : p.alpha;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(
        Math.PI / 2 + Math.sin(p.rotAxis) * 0.6,
        p.rot,
        Math.sin(p.rot * 0.7) * 0.4
      );
      dummy.scale.setScalar(p.scale * (0.6 + 0.4 * fade));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;

    for (const r of ripples) {
      if (r.t >= 1) { r.mesh.visible = false; continue; }
      r.t += dt * 0.85;
      const s = 0.3 + r.t * 1.9;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = Math.max(0, 0.65 * (1 - r.t));
    }
  }

  return { group, update };
}
