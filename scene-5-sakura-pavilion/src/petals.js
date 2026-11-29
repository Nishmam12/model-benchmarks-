import * as THREE from 'three';
import { WATER_LEVEL, terrainHeight, pondSDF, mulberry32 } from './layout.js';

const PETAL_W = 0.035;
const PETAL_L = 0.045;
const TILT_GROUND = 0.14;

function buildPetalGeometry() {
  const L = PETAL_L, half = PETAL_W / 2;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(half * 1.25, L * 0.02, half * 1.25, L * 0.55, half * 0.55, L * 0.85);
  s.bezierCurveTo(half * 0.42, L * 0.95, half * 0.22, L * 0.99, half * 0.08, L * 0.97);
  s.lineTo(0, L * 0.70);          // V-notch dip at the outer tip
  s.lineTo(-half * 0.08, L * 0.97);
  s.bezierCurveTo(-half * 0.22, L * 0.99, -half * 0.42, L * 0.95, -half * 0.55, L * 0.85);
  s.bezierCurveTo(-half * 1.25, L * 0.55, -half * 1.25, L * 0.02, 0, 0);

  const geo = new THREE.ShapeGeometry(s, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const tt = y / L;
    pos.setZ(i, 0.25 * tt * tt * L); // gentle cup
  }
  geo.computeVertexNormals();
  geo.center();
  return geo;
}

export function createPetals(ctx) {
  const N = ctx.quality.petals;

  const geometry = buildPetalGeometry();

  const material = new THREE.MeshStandardMaterial({
    color: '#F7C6D6',
    roughness: 0.6,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: ctx.sunDir };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPetalWorldPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 petalWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          petalWp = instanceMatrix * petalWp;
        #endif
        petalWp = modelMatrix * petalWp;
        vPetalWorldPos = petalWp.xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPetalWorldPos;\nuniform vec3 uSunDir;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 petalViewDir = normalize(cameraPosition - vPetalWorldPos);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(max(dot(petalViewDir, uSunDir), 0.0), 2.0) * 0.6;`);
  };

  const mesh = new THREE.InstancedMesh(geometry, material, N);
  mesh.frustumCulled = false;
  mesh.castShadow = N >= 3000;
  mesh.receiveShadow = true;

  // Per-instance colour jitter between #FFFFFF and #FFD9E6 (set once).
  const rngCol = mulberry32(777);
  const cA = new THREE.Color('#FFFFFF');
  const cB = new THREE.Color('#FFD9E6');
  const tmpColor = new THREE.Color();
  for (let i = 0; i < N; i++) {
    tmpColor.copy(cA).lerp(cB, rngCol());
    mesh.setColorAt(i, tmpColor);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  // ---- State (allocated once) ----
  const pos = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const rot = new Float32Array(N * 3);
  const angVel = new Float32Array(N * 3);
  const phase = new Float32Array(N);
  const freq = new Float32Array(N);
  const state = new Uint8Array(N);
  const timer = new Float32Array(N);
  const scale = new Float32Array(N);
  const term = new Float32Array(N);

  const crowns = ctx.trees.crowns;
  const rng = mulberry32(20240);
  const windDir = new THREE.Vector2(0.8, 0.6).normalize();
  const tmpVec2 = new THREE.Vector2();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpObj = new THREE.Object3D();

  function spawn(i, startupSpread) {
    const crown = crowns[Math.floor(rng() * crowns.length)];
    const az = rng() * Math.PI * 2;
    let yNorm = rng() * 2 - 1;
    if (rng() < 0.65) yNorm = -Math.abs(yNorm); // bias to the lower half
    const horizScale = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const rr = Math.sqrt(rng()) * horizScale;
    const x = crown.center.x + Math.cos(az) * rr * crown.radius;
    const z = crown.center.z + Math.sin(az) * rr * crown.radius;
    const y = crown.center.y + yNorm * crown.radiusY;

    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = 0; vel[i * 3 + 1] = 0; vel[i * 3 + 2] = 0;

    rot[i * 3] = rng() * Math.PI * 2;
    rot[i * 3 + 1] = rng() * Math.PI * 2;
    rot[i * 3 + 2] = rng() * Math.PI * 2;
    angVel[i * 3] = (rng() * 2 - 1) * 0 + (rng() * 2 - 1) * 5;
    angVel[i * 3 + 1] = (rng() * 2 - 1) * 5;
    angVel[i * 3 + 2] = (rng() * 2 - 1) * 5;
    // enforce magnitude 2..5 per axis
    for (let a = 0; a < 3; a++) {
      let v = angVel[i * 3 + a];
      if (Math.abs(v) < 2) v = (v < 0 ? -1 : 1) * (2 + rng() * 3);
      angVel[i * 3 + a] = v;
    }

    phase[i] = rng() * Math.PI * 2;
    freq[i] = 1.5 + rng() * 1.5;
    scale[i] = 0.8 + rng() * 0.4;
    term[i] = 0.35 + rng() * 0.25;
    timer[i] = 0;
    state[i] = 0;

    if (startupSpread) {
      const ground = pondSDF(x, z) < 0 ? WATER_LEVEL : terrainHeight(x, z) + TILT_GROUND;
      const top = pos[i * 3 + 1];
      if (top > ground + 0.1) {
        pos[i * 3 + 1] = ground + rng() * (top - ground);
      }
    }
  }

  for (let i = 0; i < N; i++) spawn(i, true);

  function respawn(i) { spawn(i, false); }

  function update(dt, t) {
    const windDirV = ctx.wind.uniforms.uWindDir.value;
    windDir.copy(windDirV);
    const perpX = -windDir.y;
    const perpZ = windDir.x;

    for (let i = 0; i < N; i++) {
      const ix = i * 3;
      let x = pos[ix], y = pos[ix + 1], z = pos[ix + 2];
      let vx = vel[ix], vy = vel[ix + 1], vz = vel[ix + 2];
      let st = state[i];

      if (st === 0 || st === 3) {
        // terminal fall ease
        vy += (-term[i] - vy) * Math.min(1, dt * 2.5);
        // wind drift
        ctx.wind.sample(x, z, t, tmpVec2);
        vx += (tmpVec2.x * 0.6 - vx) * Math.min(1, dt * 2.0);
        vz += (tmpVec2.y * 0.6 - vz) * Math.min(1, dt * 2.0);
        // side-to-side flutter perpendicular to wind
        const flutter = 0.25 * Math.sin(2 * Math.PI * freq[i] * t + phase[i]);
        vx += perpX * flutter * dt * 8;
        vz += perpZ * flutter * dt * 8;

        x += vx * dt; y += vy * dt; z += vz * dt;

        // tumbling rotation
        rot[ix] += angVel[ix] * dt;
        rot[ix + 1] += angVel[ix + 1] * dt;
        rot[ix + 2] += angVel[ix + 2] * dt;

        if (st === 0 && (Math.abs(x) > 10 || Math.abs(z) > 10)) st = 3;
        if (st === 3 && y < -6) { state[i] = 0; respawn(i); continue; }

        if (st === 0 && y < 0.35) {
          const inPond = pondSDF(x, z) < 0;
          const ground = inPond ? WATER_LEVEL + 0.004 : terrainHeight(x, z) + TILT_GROUND;
          if (y <= ground) {
            y = ground;
            if (inPond) {
              ctx.water.addRipple(x, z, 0.6);
              st = 2;
              timer[i] = 6 + rng() * 4;
            } else {
              st = 1;
              timer[i] = 2 + rng() * 2;
            }
            vel[ix] = 0; vel[ix + 1] = 0; vel[ix + 2] = 0;
          }
        }
      } else if (st === 1) {
        // resting on grass: stay still, lie flat, shrink in last 0.6 s
        timer[i] -= dt;
        const flat = Math.min(1, dt * 6);
        rot[ix] += (-Math.PI / 2 - rot[ix]) * flat;
        rot[ix + 2] += (0 - rot[ix + 2]) * flat;
        if (timer[i] <= 0) { state[i] = 0; respawn(i); continue; }
      } else if (st === 2) {
        // floating on water: slow drift + slow yaw, lie flat, shrink last 1 s
        timer[i] -= dt;
        ctx.wind.sample(x, z, t, tmpVec2);
        x += tmpVec2.x * 0.08 * dt;
        z += tmpVec2.y * 0.08 * dt;
        rot[ix] += (-Math.PI / 2 - rot[ix]) * Math.min(1, dt * 4);
        rot[ix + 2] += (0 - rot[ix + 2]) * Math.min(1, dt * 4);
        rot[ix + 1] += dt * 0.15; // slow yaw
        if (timer[i] <= 0) { state[i] = 0; respawn(i); continue; }
      }

      pos[ix] = x; pos[ix + 1] = y; pos[ix + 2] = z;
      vel[ix] = vx; vel[ix + 1] = vy; vel[ix + 2] = vz;
      state[i] = st;

      // fade near end of rest
      let displayScale = scale[i];
      if (st === 1 && timer[i] < 0.6) displayScale = scale[i] * Math.max(0, timer[i] / 0.6);
      if (st === 2 && timer[i] < 1.0) displayScale = scale[i] * Math.max(0, timer[i] / 1.0);

      tmpObj.position.set(x, y, z);
      tmpObj.rotation.set(rot[ix], rot[ix + 1], rot[ix + 2]);
      tmpObj.scale.setScalar(displayScale);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { object: mesh, update };
}
