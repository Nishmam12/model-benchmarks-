import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, pondSDF, WATER_LEVEL, mulberry32 } from './layout.js';

/** GLSL noise used for the body's red/white patches. */
const NOISE_GLSL = `
float koiHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float koiNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = koiHash(i);
  float b = koiHash(i + vec2(1.0, 0.0));
  float c = koiHash(i + vec2(0.0, 1.0));
  float d = koiHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;

/**
 * Five koi swimming in the pond.
 * Returns { object, update }.
 */
export function createKoi(ctx) {
  const group = new THREE.Group();
  group.name = 'koi';

  const count = OBJECTS.koi.count;
  const minEdge = OBJECTS.koi.minEdge;

  // --- Shared body geometry (head at z = 0, tail at z = +0.48; centred; narrower in x) ---
  const bodyPts = [
    [0.0, 0.0], [0.030, 0.012], [0.052, 0.05], [0.064, 0.11], [0.066, 0.17],
    [0.060, 0.25], [0.045, 0.33], [0.028, 0.40], [0.014, 0.46], [0.008, 0.48],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeo = new THREE.LatheGeometry(bodyPts, 24);
  bodyGeo.rotateX(Math.PI / 2);          // head at z = 0, tail at z = +0.48
  bodyGeo.translate(0, 0, -0.24);        // centre the body
  bodyGeo.scale(0.78, 1, 1);             // narrower in x than tall

  // --- Shared fin geometry (merged, non-indexed) ---
  // Tail: forked tail in the local yz-plane; shape x -> z, shape y -> y; root at z = +0.23
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(0.12, 0.07);
  tailShape.lineTo(0.09, 0.02);
  tailShape.lineTo(0.10, 0.0);
  tailShape.lineTo(0.09, -0.02);
  tailShape.lineTo(0.12, -0.07);
  tailShape.closePath();
  const tailGeo = new THREE.ShapeGeometry(tailShape);
  tailGeo.rotateY(-Math.PI / 2);         // shape x -> z, shape y -> y
  tailGeo.translate(0, 0, 0.23);

  const finR = new THREE.PlaneGeometry(0.07, 0.05);
  finR.rotateX(-Math.PI / 2);            // lie roughly flat
  finR.rotateZ(-25 * Math.PI / 180);     // 25° downward slant, outer edge down
  finR.translate(0.055, -0.02, -0.10);

  const finL = new THREE.PlaneGeometry(0.07, 0.05);
  finL.rotateX(-Math.PI / 2);
  finL.rotateZ(25 * Math.PI / 180);      // outer edge down
  finL.translate(-0.055, -0.02, -0.10);

  const finGeo = mergeGeometries([
    tailGeo.toNonIndexed(),
    finR.toNonIndexed(),
    finL.toNonIndexed(),
  ]);

  // --- Per-fish state ---
  const fishList = [];

  for (let i = 0; i < count; i++) {
    const rng = mulberry32(700 + i * 31);

    // Pick an ellipse; accept only if all 32 points keep minEdge clearance.
    let cx = 0, cz = 0, a = 0.4, b = 0.4, phi = 0;
    let accepted = false;
    let lastInside = null;   // last centre with pondSDF < -0.8
    let best = null;         // deepest centre across all attempts (safety fallback)

    for (let attempt = 0; attempt < 300; attempt++) {
      const tx = -4 + rng() * 10;
      const tz = -2.5 + rng() * 8.5;
      const ta = 0.6 + rng() * 0.9;
      const tb = 0.5 + rng() * 0.6;
      const tp = rng() * Math.PI;
      const cP = Math.cos(tp), sP = Math.sin(tp);
      let ok = true;
      for (let k = 0; k < 32; k++) {
        const ang = (k / 32) * Math.PI * 2;
        const lx = ta * Math.cos(ang);
        const lz = tb * Math.sin(ang);
        const wx = tx + lx * cP - lz * sP;
        const wz = tz + lx * sP + lz * cP;
        if (pondSDF(wx, wz) > -(minEdge + 0.3)) { ok = false; break; }
      }
      const dCentre = pondSDF(tx, tz);
      if (dCentre < -0.8) lastInside = { x: tx, z: tz };
      if (best === null || dCentre < best.d) best = { x: tx, z: tz, d: dCentre };
      if (ok) {
        accepted = true;
        cx = tx; cz = tz; a = ta; b = tb; phi = tp;
        break;
      }
    }

    if (!accepted) {
      const centre = lastInside || best;
      cx = centre.x; cz = centre.z;
      a = 0.4; b = 0.4; phi = 0;
    }

    const speed = 0.22 + rng() * 0.18;
    const s = rng() < 0.5 ? -1 : 1;
    const theta0 = rng() * Math.PI * 2;
    const baseY = WATER_LEVEL - 0.07 - rng() * 0.03;
    const seed = rng() * 100;
    const fishScale = 1.5 + rng() * 0.4;

    // --- Body material (per fish) ---
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xFFFFFF,
      roughness: 0.3,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });
    bodyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = ctx.wind.uniforms.uTime;
      shader.uniforms.uSeed = { value: seed };
      shader.uniforms.uRed = { value: new THREE.Color('#D9452B') };
      shader.uniforms.uWhite = { value: new THREE.Color('#F4F1EA') };
      shader.vertexShader =
        'varying vec3 vKoiPos;\nuniform float uTime;\nuniform float uSeed;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          'vKoiPos = position;\ntransformed.x += sin(uTime * 7.0 - position.z * 14.0 + uSeed) * 0.03 * smoothstep(-0.12, 0.24, position.z);\n#include <project_vertex>'
        );
      shader.fragmentShader =
        'varying vec3 vKoiPos;\nuniform float uSeed;\nuniform vec3 uRed;\nuniform vec3 uWhite;\n' +
        NOISE_GLSL +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n' +
          'float koiM = koiNoise(vKoiPos.xz * 18.0 + uSeed) * 0.65 + koiNoise(vKoiPos.zy * 9.0 + uSeed * 1.7) * 0.35;\n' +
          'float koiRed = smoothstep(0.48, 0.55, koiM) * step(0.0, vKoiPos.y + 0.01);\n' +
          'diffuseColor.rgb = mix(uWhite, uRed, koiRed);'
        );
    };
    bodyMat.customProgramCacheKey = () => 'koi-body';

    // --- Fin material (per fish, shared wiggle) ---
    const finMat = new THREE.MeshStandardMaterial({
      color: 0xFFF6EE,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      roughness: 0.4,
      depthWrite: false,
    });
    finMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = ctx.wind.uniforms.uTime;
      shader.uniforms.uSeed = { value: seed };
      shader.vertexShader =
        'uniform float uTime;\nuniform float uSeed;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          'transformed.x += sin(uTime * 7.0 - position.z * 14.0 + uSeed) * 0.03 * smoothstep(-0.12, 0.24, position.z);\n#include <project_vertex>'
        );
    };
    finMat.customProgramCacheKey = () => 'koi-fin';

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = false;
    body.receiveShadow = true;
    body.scale.setScalar(fishScale);

    const fin = new THREE.Mesh(finGeo, finMat);
    fin.castShadow = false;
    fin.receiveShadow = true;

    body.add(fin);
    group.add(body);

    fishList.push({
      mesh: body,
      cx, cz, a, b,
      cosPhi: Math.cos(phi),
      sinPhi: Math.sin(phi),
      v: speed,
      s,
      theta: theta0,
      baseY,
    });
  }

  function update(dt, t) {
    for (let j = 0; j < fishList.length; j++) {
      const f = fishList[j];
      f.theta += f.s * f.v * dt / ((f.a + f.b) / 2);
      const th = f.theta;
      const lx = f.a * Math.cos(th);
      const lz = f.b * Math.sin(th);
      const x = f.cx + lx * f.cosPhi - lz * f.sinPhi;
      const z = f.cz + lx * f.sinPhi + lz * f.cosPhi;
      // Analytic velocity (unnormalised; only direction matters for facing)
      const vlx = -f.a * Math.sin(th) * f.s;
      const vlz = f.b * Math.cos(th) * f.s;
      const vx = vlx * f.cosPhi - vlz * f.sinPhi;
      const vz = vlx * f.sinPhi + vlz * f.cosPhi;
      f.mesh.position.set(x, f.baseY + 0.01 * Math.sin(t * 1.3 + j), z);
      f.mesh.rotation.y = Math.atan2(-vx, -vz);
    }
  }

  update(0, 0);

  return { object: group, update };
}
