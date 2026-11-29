import * as THREE from 'three';
import { POND_SDF_GLSL, CAUSTIC_GLSL } from './shaders/chunks.js';

export function pondSdf(x, z) {
  const c1 = [-3.0, 3.2];
  const r = [6.8, 4.6];
  const dx = (x - c1[0]) / r[0];
  const dz = (z - c1[1]) / r[1];
  const e = (Math.hypot(dx, dz) - 1.0) * 4.5;
  const a = [-4.4, 1.8];
  const b = [-6.3, -1.9];
  const abx = b[0] - a[0], abz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz)));
  const ax = a[0] + abx * t, az = a[1] + abz * t;
  const arm = Math.hypot(x - ax, z - az) - 1.3;
  return Math.min(e, arm);
}

export function pondDepth(x, z) {
  const sdf = pondSdf(x, z);
  const t = THREE.MathUtils.clamp((-sdf + 0.4) / 2.4, 0, 1);
  return (t * t * (3 - 2 * t)) * 1.1;
}

function groundNoise(x, z) {
  return (
    Math.sin(x * 0.55 + z * 0.35) * 0.045 +
    Math.sin(x * 1.4 - z * 0.9 + 1.7) * 0.035 +
    Math.sin(x * 2.9 + z * 2.3 + 4.0) * 0.02
  );
}

export function groundHeight(x, z) {
  const sdf = pondSdf(x, z);
  const base = groundNoise(x, z);
  if (sdf > 0.4) return base;
  const depth = pondDepth(x, z);
  const bank = THREE.MathUtils.smoothstep(sdf, 0.4, -0.9);
  return THREE.MathUtils.lerp(base, -0.28 - depth, bank);
}

function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeGrassGroundTexture() {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5d8f46';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const g = 60 + Math.random() * 60;
      ctx.fillStyle = `rgba(${40 + Math.random() * 30},${g},${35 + Math.random() * 25},0.35)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = `rgba(${150 + Math.random() * 60},${180 + Math.random() * 40},80,0.16)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  });
}

function makeSoilTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#2e2318');
    grad.addColorStop(0.16, '#3a2c1c');
    grad.addColorStop(0.62, '#6b4c30');
    grad.addColorStop(1.0, '#a8895e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const lam = 0.04 + Math.random() * 0.05;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(30,20,12,${lam})` : `rgba(190,160,120,${lam})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1 + Math.random() * 3);
    }
    for (let i = 0; i < 120; i++) {
      const y = h * (0.18 + Math.random() * 0.6);
      const r = 2 + Math.random() * 4;
      ctx.fillStyle = `rgba(${140 + Math.random() * 60},${120 + Math.random() * 40},${90 + Math.random() * 30},0.9)`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * w, y, r, r * 0.6, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,14,8,0.85)';
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w;
      const len = 6 + Math.random() * 16;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 6, len * 0.6, x + (Math.random() - 0.5) * 8, len);
      ctx.stroke();
    }
  });
}

export function createTile() {
  const group = new THREE.Group();

  // ---- slab ----
  const soilTex = makeSoilTexture();
  soilTex.repeat.set(6, 1);
  const slabSide = new THREE.MeshStandardMaterial({ map: soilTex, roughness: 0.95, metalness: 0 });
  const slabTop = new THREE.MeshStandardMaterial({ color: 0x4a6b38, roughness: 1.0 });
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1.2, 20),
    [slabSide, slabSide, slabTop, slabSide, slabSide, slabSide]
  );
  slab.position.y = -0.6;
  slab.receiveShadow = true;
  slab.castShadow = true;
  group.add(slab);

  // ---- terrain ----
  const SEG = 170;
  const plane = new THREE.PlaneGeometry(20, 20, SEG, SEG);
  plane.rotateX(-Math.PI / 2);
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  }
  plane.computeVertexNormals();

  const grassTex = makeGrassGroundTexture();
  grassTex.repeat.set(3, 3);
  const terrainMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, metalness: 0 });
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = vWorldPos.xz;
        float n1 = sin(wp.x * 1.7 + wp.y * 1.1) * 0.5 + 0.5;
        float n2 = sin(wp.x * 4.3 - wp.y * 3.1 + 2.0) * 0.5 + 0.5;
        diffuseColor.rgb *= 0.88 + 0.22 * n1 * n2;
      `);
  };
  const terrain = new THREE.Mesh(plane, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // ---- pond bed ----
  const bedCanvas = document.createElement('canvas');
  bedCanvas.width = bedCanvas.height = 512;
  {
    const ctx = bedCanvas.getContext('2d');
    ctx.fillStyle = '#b89a6e';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(140,115,80,0.5)' : 'rgba(210,190,150,0.5)';
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const bedTex = new THREE.CanvasTexture(bedCanvas);
  bedTex.colorSpace = THREE.SRGBColorSpace;
  bedTex.wrapS = bedTex.wrapT = THREE.RepeatWrapping;
  bedTex.repeat.set(5, 5);

  const bedMat = new THREE.MeshStandardMaterial({ map: bedTex, roughness: 0.9, metalness: 0 });
  const bedGeo = new THREE.PlaneGeometry(19.2, 19.2, 120, 120);
  bedGeo.rotateX(-Math.PI / 2);
  {
    const p = bedGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const depth = pondDepth(x, z);
      const sdf = pondSdf(x, z);
      const edge = THREE.MathUtils.smoothstep(sdf, 0.8, -0.5);
      const jitter = (Math.sin(x * 7.3 + z * 5.1) * 0.5 + 0.5) * 0.12;
      p.setY(i, -0.34 - depth * 0.85 + jitter * edge);
    }
    bedGeo.computeVertexNormals();
  }
  bedMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = 'varying vec3 vWorldPos;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = ('varying vec3 vWorldPos;\nuniform float uTime;\n' + POND_SDF_GLSL + CAUSTIC_GLSL) + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `
      {
        float sD = pondSdf(vWorldPos.xz);
        if (sD > 0.28) discard;
        float depth = clamp((-sD + 0.4) / 2.2, 0.0, 1.0);
        vec2 cp = vWorldPos.xz;
        float caust = causticPattern(cp * 0.9, uTime);
        vec3 algae = vec3(0.16, 0.32, 0.10);
        float algaeMask = smoothstep(-0.4, 0.2, sD) * 0.7 + 0.12;
        vec3 bedCol = mix(diffuseColor.rgb, algae, algaeMask * 0.7);
        float wet = smoothstep(0.28, 0.02, abs(sD - 0.06));
        bedCol = mix(bedCol, bedCol * 0.42, wet * 0.75);
        bedCol += vec3(0.9, 0.98, 1.0) * caust * depth * 0.5;
        diffuseColor.rgb = bedCol;
      }
      #include <clipping_planes_fragment>`
    );
    bedMat.userData.shader = shader;
  };
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.receiveShadow = true;
  group.add(bed);

  return {
    group,
    slab,
    terrain,
    bed,
    update(t) {
      if (bedMat.userData.shader) bedMat.userData.shader.uniforms.uTime.value = t;
    }
  };
}
