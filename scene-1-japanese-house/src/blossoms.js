import * as THREE from 'three';
import { windGLSL } from './wind.js';
import { mulberry32, OBJECTS } from './layout.js';

const CELL = 512;        // px per atlas cell
const ATLAS = 1024;      // 2x2 cells
const SCALE = 1 / 2;     // fraction of the atlas per cell

const PALETTES = [
  ['#FFE1EB', '#F8B3CB'],  // soft
  ['#FFD0DF', '#F497B8'],  // rich
  ['#FFF0F5', '#FAC6D7'],  // pale
];

const FOLIAGE = {
  green: ['#7DB04A', '#3E7A2A'],
  darkgreen: ['#4E8A3A', '#1F4F22'],
  red: ['#E8502E', '#A51E16'],
  yellow: ['#F5C838', '#D08A10'],
  magenta: ['#F77AB8', '#C42A7A'],
};

const LEAF_TYPES = ['green', 'darkgreen', 'red', 'yellow'];

function drawFlower(g, cx, cy, L, rng) {
  const nPetals = 5;
  for (let i = 0; i < nPetals; i++) {
    const ang = (i / nPetals) * Math.PI * 2 + (rng() - 0.5) * 0.22;
    const len = L * (0.88 + rng() * 0.24);
    const w = L * 0.44;
    g.save();
    g.translate(cx, cy);
    g.rotate(ang);
    const grad = g.createRadialGradient(0, 0, L * 0.05, 0, 0, len);
    grad.addColorStop(0, '#F9C2D4');
    grad.addColorStop(0.6, '#FFE9F0');
    grad.addColorStop(1, '#FFFFFF');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-w * 1.0, -len * 0.28, -w * 0.72, -len * 0.72, -w * 0.30, -len * 0.92);
    g.lineTo(0, -len * 0.74);           // V-notch at the outer tip
    g.lineTo(w * 0.30, -len * 0.92);
    g.bezierCurveTo(w * 0.72, -len * 0.72, w * 1.0, -len * 0.28, 0, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  // centre disc
  g.beginPath();
  g.arc(cx, cy, L * 0.22, 0, Math.PI * 2);
  g.fillStyle = '#D23F74';
  g.fill();
  // stamens
  const nst = 5 + Math.floor(rng() * 4); // 5..8
  for (let i = 0; i < nst; i++) {
    const a = rng() * Math.PI * 2;
    const r = L * (0.05 + rng() * 0.12);
    g.beginPath();
    g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, L * 0.035 + 1.5, 0, Math.PI * 2);
    g.fillStyle = '#F6D365';
    g.fill();
  }
}

function drawLeaf(g, cx, cy, L, ang) {
  g.save();
  g.translate(cx, cy);
  g.rotate(ang);
  const w = L * 0.36;
  const grad = g.createLinearGradient(0, 0, 0, -L);
  grad.addColorStop(0, '#C8C8C8');
  grad.addColorStop(1, '#FFFFFF');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(-w, -L * 0.45, 0, -L);
  g.quadraticCurveTo(w, -L * 0.45, 0, 0);
  g.closePath();
  g.fill();
  // midrib
  g.strokeStyle = 'rgba(80, 80, 80, 0.5)';
  g.lineWidth = Math.max(1.5, L * 0.02);
  g.beginPath();
  g.moveTo(0, -L * 0.06);
  g.lineTo(0, -L * 0.94);
  g.stroke();
  g.restore();
}

function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, ATLAS, ATLAS); // transparent background

  // Cells 0..2: blossom clusters
  for (let cell = 0; cell < 3; cell++) {
    const rng = mulberry32(900 + cell * 17);
    const ox = (cell % 2) * CELL;
    const oy = Math.floor(cell / 2) * CELL;
    const nFlowers = 3 + Math.floor(rng() * 3); // 3..5
    for (let i = 0; i < nFlowers; i++) {
      const L = 55 + rng() * 50;
      const margin = L * 1.05 + 8;
      const cx = ox + margin + rng() * (CELL - 2 * margin);
      const cy = oy + margin + rng() * (CELL - 2 * margin);
      drawFlower(g, cx, cy, L, rng);
    }
  }

  // Cell 3: young leaves
  {
    const rng = mulberry32(1234);
    const ox = (3 % 2) * CELL;
    const oy = Math.floor(3 / 2) * CELL;
    const nLeaves = 3 + Math.floor(rng() * 2); // 3..4
    for (let i = 0; i < nLeaves; i++) {
      const L = 110 + rng() * 70;
      const margin = L * 0.55 + 10;
      const cx = ox + margin + rng() * (CELL - 2 * margin);
      const cy = oy + margin + rng() * (CELL - 2 * margin);
      drawLeaf(g, cx, cy, L, rng() * Math.PI * 2);
    }
  }

  return canvas;
}

function buildTexture(ctx) {
  const canvas = buildAtlas();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const maxAniso = ctx.renderer && ctx.renderer.capabilities
    ? ctx.renderer.capabilities.getMaxAnisotropy()
    : 1;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBlossoms(ctx, trees) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const atlas = buildTexture(ctx);

  const perTree = Math.round(1.6 * ctx.quality.blossomsPerTree);
  const total = Math.max(1, trees.length * perTree);

  const cellArr = new Float32Array(total);
  const crownCArr = new Float32Array(total * 3);
  const crownRArr = new Float32Array(total * 2);
  const clumpCArr = new Float32Array(total * 3);
  const clumpRArr = new Float32Array(total);
  const phaseArr = new Float32Array(total);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _off = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _scale = new THREE.Vector3();
  const _color = new THREE.Color();
  const _leafGreen = new THREE.Color('#8FC05A');
  const _filler = new THREE.Color('#D97A9C');
  const _identity = new THREE.Quaternion();

  // Depth material (shadows) with the same atlas remap.
  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: atlas,
    alphaTest: 0.5,
  });
  depthMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aCell;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
       vMapUv = vMapUv * ${SCALE.toFixed(1)} + vec2(mod(aCell, 2.0), floor(aCell / 2.0)) * ${SCALE.toFixed(1)};`
    );
  };

  const material = new THREE.MeshStandardMaterial({
    map: atlas,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.wind.uniforms.uTime;
    shader.uniforms.uWindDir = ctx.wind.uniforms.uWindDir;
    shader.uniforms.uWindStrength = ctx.wind.uniforms.uWindStrength;
    shader.uniforms.uSunDir = { value: ctx.sunDir };

    shader.vertexShader = `
      attribute float aCell;
      attribute vec3 aCrownC;
      attribute vec2 aCrownR;
      attribute vec3 aClumpC;
      attribute float aClumpR;
      attribute float aPhase;
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      ${windGLSL}
      varying vec3 vBlossomWorld;
      varying float vBlossomAO;
    ` + shader.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv = vMapUv * ${SCALE.toFixed(1)} + vec2(mod(aCell, 2.0), floor(aCell / 2.0)) * ${SCALE.toFixed(1)};`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.xy += vec2(sin(uTime * 5.0 + aPhase), cos(uTime * 4.3 + aPhase)) * 0.04;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        vec3 blossomC = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 blossomRel = blossomC - aCrownC;
        vec3 blossomSize = vec3(aCrownR.x, aCrownR.y, aCrownR.x);
        vec3 blossomDir = blossomRel / blossomSize;
        vec3 crownDome = normalize(blossomDir);
        vec3 clumpRel = blossomC - aClumpC;
        float clumpLen = length(clumpRel);
        vec3 clumpDir = clumpLen > 1e-6 ? clumpRel / clumpLen : vec3(0.0, 1.0, 0.0);
        vec3 blendedNormal = normalize(0.75 * clumpDir + 0.25 * crownDome);
        vBlossomWorld = blossomC;
        float clumpTerm = mix(0.62, 1.0, 0.5 + 0.5 * clumpDir.y);
        float crownTerm = mix(0.7, 1.0, clamp(0.5 + 0.5 * crownDome.y, 0.0, 1.0));
        vBlossomAO = aClumpR >= 0.0 ? clumpTerm * crownTerm : 0.55;
        transformedNormal = normalize(mat3(viewMatrix) * blendedNormal);`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec2 blossomWind = windAt(aCrownC);
        mvPosition.xyz += mat3(viewMatrix) * vec3(blossomWind.x, 0.0, blossomWind.y) * 0.06;
        gl_Position = projectionMatrix * mvPosition;`);

    shader.fragmentShader = `
      uniform vec3 uSunDir;
      varying vec3 vBlossomWorld;
      varying float vBlossomAO;
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vBlossomAO;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #ifdef DOUBLE_SIDED
          normal *= faceDirection;
          nonPerturbedNormal *= faceDirection;
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float back = pow(clamp(dot(normalize(vBlossomWorld - cameraPosition), uSunDir), 0.0, 1.0), 2.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * back * 0.8;`);
  };

  // Fill instances.
  const mesh = new THREE.InstancedMesh(geometry, material, total);
  mesh.customDepthMaterial = depthMaterial;

  let idx = 0;
  for (let ti = 0; ti < trees.length; ti++) {
    const tree = trees[ti];
    const foliage = OBJECTS.trees[ti]?.foliage ?? 'blossom';
    const isLeafType = LEAF_TYPES.includes(foliage);
    const isMagenta = foliage === 'magenta';
    const rng = mulberry32(5000 + ti * 977);
    const { tips, crown } = tree;
    const nTips = tips.length;

    const trunkBaseY = tree.branches[0].points[0].y;
    const crownTop = crown.center.y + crown.radiusY;
    const minCrownY = trunkBaseY + 0.33 * (crownTop - trunkBaseY);

    // --- Build clumps for this tree (farthest-point sampling over tips). ---
    const K = Math.max(7, Math.min(14, Math.round(nTips / 6)));
    const chosen = []; // indices into tips
    {
      let best = -1, first = 0;
      for (let i = 0; i < nTips; i++) {
        const d = tips[i].position.distanceTo(crown.center);
        if (d > best) { best = d; first = i; }
      }
      chosen.push(first);
      while (chosen.length < K && chosen.length < nTips) {
        let bestMin = -1, bestTip = -1;
        for (let i = 0; i < nTips; i++) {
          if (chosen.indexOf(i) !== -1) continue;
          let minD = Infinity;
          for (const j of chosen) {
            const d = tips[i].position.distanceTo(tips[j].position);
            if (d < minD) minD = d;
          }
          if (minD > bestMin) { bestMin = minD; bestTip = i; }
        }
        if (bestTip < 0) break;
        chosen.push(bestTip);
      }
    }
    const clumps = [];
    for (const i of chosen) {
      const tip = tips[i];
      const center = tip.position.clone().sub(crown.center).multiplyScalar(1.12).add(crown.center);
      const radius = crown.radius * (0.30 + rng() * 0.12);
      const minY = minCrownY + 0.6 * radius;
      if (center.y < minY) center.y = minY;
      clumps.push({ center, radius });
    }

    // Cumulative radius² weights for proportional clump selection.
    const cumW = [];
    let totalW = 0;
    for (const c of clumps) {
      totalW += c.radius * c.radius;
      cumW.push(totalW);
    }

    const pal = isMagenta || isLeafType ? FOLIAGE[foliage] : PALETTES[ti % 3];
    const cLight = new THREE.Color(pal[0]);
    const cDeep = new THREE.Color(pal[1]);

    for (let i = 0; i < perTree; i++) {
      // Reference tip for card sizing.
      const sizeTip = tips[Math.floor(rng() * nTips)];

      const isFiller = rng() < 0.12;

      let clumpCenter = null;
      let clumpRadius = 0;

      if (isFiller) {
        // Random point inside the crown ellipsoid shell (0.2..0.6 scale).
        _dir.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
        if (_dir.lengthSq() < 1e-6) _dir.set(1, 0, 0);
        _dir.normalize();
        const shell = 0.2 + rng() * 0.4;
        _pos.set(
          crown.center.x + _dir.x * crown.radius * shell,
          crown.center.y + _dir.y * crown.radiusY * shell,
          crown.center.z + _dir.z * crown.radius * shell
        );
        clumpCenter = crown.center;
        clumpRadius = crown.radius;
      } else {
        // Weighted pick of a clump (probability proportional to radius²).
        const r = rng() * totalW;
        let pick = cumW.length - 1;
        for (let ci = 0; ci < cumW.length; ci++) {
          if (r <= cumW[ci]) { pick = ci; break; }
        }
        const cl = clumps[pick];
        clumpCenter = cl.center;
        clumpRadius = cl.radius;

        // Random unit direction; distance 0.55..1.0 of clump radius.
        _dir.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
        if (_dir.lengthSq() < 1e-6) _dir.set(0, 1, 0);
        _dir.normalize();
        const dist = cl.radius * (0.55 + 0.45 * rng());
        const ox = _dir.x * dist;
        const oy = _dir.y * dist;
        const oz = _dir.z * dist;
        _pos.set(cl.center.x + ox, cl.center.y + oy * 0.8, cl.center.z + oz);
      }

      // Enforce minimum clearance above the ground.
      if (_pos.y < minCrownY) _pos.y = minCrownY + rng() * 0.3;

      // Card size.
      const s = (0.75 + rng() * 0.45) * sizeTip.size;
      _scale.set(s, s, 1);

      // Random orientation.
      _q.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
      if (_q.lengthSq() < 1e-6) _q.copy(_identity); else _q.normalize();

      // Cell + colour.
      let cell;
      let isLeaf = false;
      if (isLeafType) {
        cell = 3.0;
      } else {
        isLeaf = !isFiller && rng() < 0.10;
        cell = isLeaf ? 3.0 : Math.floor(rng() * 3);
      }
      cellArr[idx] = cell;
      phaseArr[idx] = rng() * Math.PI * 2;
      crownCArr[idx * 3] = crown.center.x;
      crownCArr[idx * 3 + 1] = crown.center.y;
      crownCArr[idx * 3 + 2] = crown.center.z;
      crownRArr[idx * 2] = crown.radius;
      crownRArr[idx * 2 + 1] = crown.radiusY;
      clumpCArr[idx * 3] = clumpCenter.x;
      clumpCArr[idx * 3 + 1] = clumpCenter.y;
      clumpCArr[idx * 3 + 2] = clumpCenter.z;
      clumpRArr[idx] = isFiller ? -clumpRadius : clumpRadius;

      _m.compose(_pos, _q, _scale);
      mesh.setMatrixAt(idx, _m);

      if (isLeaf) {
        _color.copy(_leafGreen);
      } else if (isFiller) {
        if (isLeafType) {
          _color.copy(cDeep).multiplyScalar(0.6);
        } else if (isMagenta) {
          _color.copy(cDeep).multiplyScalar(0.7);
        } else {
          _color.copy(_filler);
        }
      } else if (isLeafType) {
        _color.copy(cLight).lerp(cDeep, rng()).multiplyScalar(0.9 + 0.2 * rng());
      } else {
        _color.copy(cLight).lerp(cDeep, rng());
      }
      mesh.setColorAt(idx, _color);

      idx++;
    }
  }

  geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cellArr, 1));
  geometry.setAttribute('aCrownC', new THREE.InstancedBufferAttribute(crownCArr, 3));
  geometry.setAttribute('aCrownR', new THREE.InstancedBufferAttribute(crownRArr, 2));
  geometry.setAttribute('aClumpC', new THREE.InstancedBufferAttribute(clumpCArr, 3));
  geometry.setAttribute('aClumpR', new THREE.InstancedBufferAttribute(clumpRArr, 1));
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phaseArr, 1));

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  return {
    object: mesh,
    update: () => {},
  };
}
