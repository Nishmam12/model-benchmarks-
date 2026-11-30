import { mulberry32, terrainHeight, grassDensity } from './layout.js';
import { wind, windGLSL } from './wind.js';

export function createGrass(ctx) {
  const THREE = ctx.THREE;
  const count = Math.round(ctx.quality.grass * 0.4);

  // ---------- blade geometry (built once) ----------
  const segments = 7;
  // Per-vertex normal: normalize(mix(bladeFaceNormal, (0,1,0), 0.6)), bladeFaceNormal = (0,0,1)
  const nrm = new THREE.Vector3(0, 0.6, 0.4).normalize();

  const positions = [];
  const normals = [];
  const aT = [];
  const indices = [];

  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    // Quadratic bezier, control (0, 0.5, 0.18): y goes 0->1 (y = t), z = 2(1-t)t*0.18
    const z = 0.36 * t * (1 - t);
    // Slightly wider just above the base, then tapering to the tip
    const halfW = 0.5 * Math.pow(1 - t, 0.8) * (0.85 + 0.6 * t * (1 - t));
    positions.push(-halfW, t, z, halfW, t, z);
    normals.push(nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z);
    aT.push(t, t);
  }
  // Collapsed tip row: single point at (0, 1, 0)
  const tipIndex = 2 * segments;
  positions.push(0, 1, 0);
  normals.push(nrm.x, nrm.y, nrm.z);
  aT.push(1);

  for (let i = 0; i < segments - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    indices.push(a, b, d, a, d, c);
  }
  indices.push(2 * (segments - 1), 2 * (segments - 1) + 1, tipIndex);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  geometry.setIndex(indices);

  // ---------- material ----------
  const material = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0,
  });

  const vertexPrefix = `
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
attribute float aT;
attribute vec4 aBlade;
varying float vGrassT;
varying float vGrassHue;
varying vec3 vGrassWorld;
varying vec3 vGrassN;
${windGLSL}
`;

  const bendGLSL = `
vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
vec4 rootPos = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
vec2 gust = windAt(rootPos.xyz);
float flutter = 0.12 * sin(uTime * 6.0 + aBlade.y + rootPos.x * 3.0);
float bladeHeight = length(instanceMatrix[1].xyz);
vec3 localZ = normalize(mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));
vec3 lean = localZ * aBlade.x;
vec3 bendOffset = (vec3(gust.x, 0.0, gust.y) * 0.22 + vec3(uWindDir.x, 0.0, uWindDir.y) * flutter + lean) * (aT * aT * bladeHeight);
wp.xyz += bendOffset;
wp.y -= 0.35 * dot(bendOffset, bendOffset) / max(bladeHeight, 0.01);
vGrassT = aT;
vGrassHue = aBlade.z;
vGrassWorld = wp.xyz;
vec3 worldXAxis = normalize(mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0));
vGrassN = normalize(mix(vec3(0.0, 1.0, 0.0), localZ, 0.35) + (vGrassHue - 0.5) * 0.08 * worldXAxis);
`;

  const positionGLSL = `
mvPosition = viewMatrix * wp;
gl_Position = projectionMatrix * mvPosition;
`;

  const fragmentPrefix = `
uniform vec3 uSunDir;
uniform vec3 uRoot;
uniform vec3 uMid;
uniform vec3 uTip;
uniform vec3 uDry;
varying float vGrassT;
varying float vGrassHue;
varying vec3 vGrassWorld;
varying vec3 vGrassN;
float grassHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float grassNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(grassHash(i), grassHash(i + vec2(1.0, 0.0)), u.x),
    mix(grassHash(i + vec2(0.0, 1.0)), grassHash(i + vec2(1.0, 1.0)), u.x),
    u.y);
}
`;

  const colorGLSL = `
vec3 base = mix(uRoot, uMid, smoothstep(0.0, 0.45, vGrassT));
base = mix(base, uTip, smoothstep(0.45, 1.0, vGrassT));
float clumpNoise = grassNoise(vGrassWorld.xz * 0.35);
base = mix(base, uDry, clumpNoise * 0.12);
base *= 1.0 + (vGrassHue - 0.5) * 0.05;
base *= mix(0.45, 1.0, smoothstep(0.0, 0.35, vGrassT));
diffuseColor.rgb = base;
`;

  const translucencyGLSL = `
float back = pow(clamp(dot(normalize(vGrassWorld - cameraPosition), uSunDir), 0.0, 1.0), 3.0);
reflectedLight.indirectDiffuse += diffuseColor.rgb * back * 0.3 * vGrassT;
`;

  const normalOverrideGLSL = `
normal = normalize((viewMatrix * vec4(vGrassN, 0.0)).xyz);
nonPerturbedNormal = normal;
`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uniforms.uTime;
    shader.uniforms.uWindDir = wind.uniforms.uWindDir;
    shader.uniforms.uWindStrength = wind.uniforms.uWindStrength;
    shader.uniforms.uSunDir = { value: ctx.sunDir };
    shader.uniforms.uRoot = { value: new THREE.Color(0x2A3B1E) };
    shader.uniforms.uMid = { value: new THREE.Color(0x55703A) };
    shader.uniforms.uTip = { value: new THREE.Color(0x8FA05A) };
    shader.uniforms.uDry = { value: new THREE.Color(0xB79A7A) };

    shader.vertexShader = vertexPrefix + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + bendGLSL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + positionGLSL);

    shader.fragmentShader = fragmentPrefix + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + colorGLSL)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + normalOverrideGLSL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + translucencyGLSL);
  };

  // ---------- mesh ----------
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  // ---------- instance fill (rejection sampling) ----------
  const rng = mulberry32(1234);

  // Clump centres, drawn from the same stream before the placement loop.
  const N_CLUMPS = Math.round(count / 30);
  const clumps = [];
  for (let c = 0; c < N_CLUMPS; c++) {
    let cx = 0, cz = 0, ok = false;
    for (let a = 0; a < 20; a++) {
      cx = (rng() * 2 - 1) * 9.97;
      cz = (rng() * 2 - 1) * 9.97;
      if (grassDensity(cx, cz) > 0.2) { ok = true; break; }
    }
    if (!ok) continue; // give up on this clump centre
    clumps.push({
      x: cx,
      z: cz,
      heightFactor: 0.92 + rng() * 0.18,   // 0.92 .. 1.1
      hueOffset: rng() * 0.1 - 0.05,       // -0.05 .. 0.05
    });
  }

  const maxAttempts = count * 20;
  const aBladeData = new Float32Array(count * 4);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  let i = 0, attempts = 0;
  while (i < count && attempts < maxAttempts) {
    attempts++;

    // 45% clump blade, otherwise filler between tufts
    let clump = null, offsetX = 0, offsetZ = 0, dist = 0;
    let x, z;
    if (clumps.length > 0 && rng() < 0.45) {
      clump = clumps[Math.floor(rng() * clumps.length)];
      const angle = rng() * Math.PI * 2;
      dist = 0.22 * Math.pow(rng(), 1.6); // most blades near the centre
      offsetX = Math.cos(angle) * dist;
      offsetZ = Math.sin(angle) * dist;
      x = clump.x + offsetX;
      z = clump.z + offsetZ;
    } else {
      x = (rng() * 2 - 1) * 9.97;
      z = (rng() * 2 - 1) * 9.97;
    }

    const dens = grassDensity(x, z);
    if (rng() >= dens) continue;

    const y = terrainHeight(x, z) - 0.01;

    let yaw, lean;
    if (clump) {
      // Fans outward from the clump centre
      yaw = Math.atan2(offsetX, offsetZ);
      lean = 0.08 + 0.15 * (dist / 0.22);
    } else {
      const tx = Math.abs(x), tz = Math.abs(z);
      if (tx > 9.75 || tz > 9.75) {
        // Near the edge: lean outward so the blade overhangs.
        let outX = 0, outZ = 0;
        if (tx > tz) outX = Math.sign(x); else outZ = Math.sign(z);
        yaw = Math.atan2(outX, outZ);
        lean = 0.25;
      } else {
        yaw = rng() * Math.PI * 2;
        lean = (rng() * 2 - 1) * 0.25;
      }
    }

    let height = THREE.MathUtils.lerp(0.05, 0.12, rng()) * THREE.MathUtils.lerp(0.45, 1.0, dens);
    if (clump) {
      // Taller in the middle of the tuft
      height *= clump.heightFactor * (1.06 - 0.12 * (dist / 0.22));
    }
    const width = THREE.MathUtils.lerp(0.04, 0.062, rng());

    pos.set(x, y, z);
    quat.setFromAxisAngle(up, yaw);
    scl.set(width, height, height);
    m4.compose(pos, quat, scl);
    mesh.setMatrixAt(i, m4);

    aBladeData[i * 4] = lean;
    aBladeData[i * 4 + 1] = rng() * Math.PI * 2;
    aBladeData[i * 4 + 2] = clump
      ? THREE.MathUtils.clamp(rng() + clump.hueOffset, 0, 1)
      : rng();
    aBladeData[i * 4 + 3] = dens;
    i++;
  }

  mesh.count = i;
  mesh.instanceMatrix.needsUpdate = true;

  geometry.setAttribute('aBlade', new THREE.InstancedBufferAttribute(aBladeData, 4));
  geometry.attributes.aBlade.needsUpdate = true;

  // ---------- GUI ----------
  if (ctx.gui) {
    ctx.gui.add(wind.uniforms.uWindStrength, 'value', 0, 3, 0.01).name('wind strength');
  }

  return { object: mesh };
}
