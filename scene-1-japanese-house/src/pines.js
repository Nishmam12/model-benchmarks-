import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight, mulberry32 } from './layout.js';

function toNI(geo) {
  return geo.index ? geo.toNonIndexed() : geo;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function hashPos(x, y, z) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** Move each vertex toward/away from its ring centre so its distance equals radiusFn(t). */
function taperTube(tube, curve, tubularSegs, radialSegs, radiusFn) {
  const pos = tube.attributes.position;
  const ringSize = radialSegs + 1;
  const ringCount = tubularSegs + 1;
  const centers = [];
  for (let i = 0; i < ringCount; i++) centers.push(curve.getPointAt(i / tubularSegs));

  for (let i = 0; i < pos.count; i++) {
    const ring = Math.floor(i / ringSize);
    const center = centers[ring];
    const t = ring / tubularSegs;
    const r = radiusFn(t);
    const dx = pos.getX(i) - center.x;
    const dy = pos.getY(i) - center.y;
    const dz = pos.getZ(i) - center.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    pos.setXYZ(i, center.x + (dx / len) * r, center.y + (dy / len) * r, center.z + (dz / len) * r);
  }
  pos.needsUpdate = true;
  tube.computeVertexNormals();
}

const cDark = new THREE.Color('#1F3D1E');
const cLight = new THREE.Color('#3E6B34');

function colorizeGeometry(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = smoothstep(-0.4, 0.6, nor.getY(i));
    const jitter = 0.9 + 0.2 * hashPos(pos.getX(i), pos.getY(i), pos.getZ(i));
    colors[i * 3] = (cDark.r + (cLight.r - cDark.r) * t) * jitter;
    colors[i * 3 + 1] = (cDark.g + (cLight.g - cDark.g) * t) * jitter;
    colors[i * 3 + 2] = (cDark.b + (cLight.b - cDark.b) * t) * jitter;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function buildPine(entry) {
  const { h, seed } = entry;
  const rng = mulberry32(seed);

  const pts = [new THREE.Vector3(0, 0, 0)];
  const heights = [0.35, 0.65, 0.92];
  for (let i = 0; i < 3; i++) {
    pts.push(new THREE.Vector3(
      (rng() - 0.5) * 0.35 * h,
      heights[i] * h,
      (rng() - 0.5) * 0.35 * h
    ));
  }
  const trunkCurve = new THREE.CatmullRomCurve3(pts);

  const woodGeos = [];
  const foliageGeos = [];

  // Trunk
  const trunkTube = new THREE.TubeGeometry(trunkCurve, 24, 1, 10, false);
  taperTube(trunkTube, trunkCurve, 24, 10, t => 0.075 * h * (1 - 0.65 * t));
  woodGeos.push(toNI(trunkTube));

  // Branches
  const branchEnds = [];
  for (let k = 0; k < 5; k++) {
    const tK = 0.38 + 0.13 * k;
    const start = trunkCurve.getPointAt(tK);
    const az = k * 2.4 + rng() * 0.6;
    const rise = (15 + rng() * 15) * Math.PI / 180;
    const L = (0.28 + rng() * 0.18) * h;
    const dirX = Math.cos(az);
    const dirZ = Math.sin(az);
    const end = new THREE.Vector3(
      start.x + dirX * Math.cos(rise) * L,
      start.y + Math.sin(rise) * L,
      start.z + dirZ * Math.cos(rise) * L
    );
    const mid = new THREE.Vector3(
      (start.x + end.x) * 0.5 - dirZ * (rng() - 0.5) * 0.2 * h,
      (start.y + end.y) * 0.5,
      (start.z + end.z) * 0.5 + dirX * (rng() - 0.5) * 0.2 * h
    );
    const bCurve = new THREE.CatmullRomCurve3([start, mid, end]);
    const bTube = new THREE.TubeGeometry(bCurve, 10, 1, 8, false);
    taperTube(bTube, bCurve, 10, 8, t => (0.03 * (1 - t) + 0.012 * t) * h);
    woodGeos.push(toNI(bTube));
    branchEnds.push(end);
  }

  // Foliage pads: one at each branch end + one at trunk top
  const padCenters = [...branchEnds, trunkCurve.getPointAt(1)];
  for (let pIdx = 0; pIdx < padCenters.length; pIdx++) {
    const centre = padCenters[pIdx];
    const padScale = pIdx === padCenters.length - 1 ? 1.3 : 1.0;
    for (let j = 0; j < 7; j++) {
      const geo = new THREE.IcosahedronGeometry(1, 2);
      geo.scale(
        (0.16 + rng() * 0.06) * h,
        (0.07 + rng() * 0.02) * h,
        (0.16 + rng() * 0.06) * h
      );
      geo.translate(
        (rng() - 0.5) * 0.28 * h,
        (rng() - 0.5) * 0.06 * h,
        (rng() - 0.5) * 0.28 * h
      );
      colorizeGeometry(geo);
      const m = new THREE.Matrix4().makeScale(padScale, padScale, padScale);
      m.setPosition(centre.x, centre.y, centre.z);
      geo.applyMatrix4(m);
      foliageGeos.push(toNI(geo));
    }
  }

  return { woodGeos, foliageGeos };
}

export function createPines(ctx) {
  const group = new THREE.Group();
  group.name = 'pines';

  const pbr = ctx.textures.pbr('bark_brown_02', 1);
  const woodMaterial = new THREE.MeshStandardMaterial({
    color: '#4A3B30',
    roughness: 0.9,
    map: pbr.map,
    normalMap: pbr.normalMap,
    roughnessMap: pbr.roughnessMap
  });
  const foliageMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85
  });

  const pivots = [];

  for (const entry of OBJECTS.pines) {
    const { x, z, h, seed } = entry;
    const baseY = terrainHeight(x, z) - 0.02;
    const { woodGeos, foliageGeos } = buildPine(entry);

    const woodMesh = new THREE.Mesh(mergeGeometries(woodGeos, false), woodMaterial);
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;

    const foliageMesh = new THREE.Mesh(mergeGeometries(foliageGeos, false), foliageMaterial);
    foliageMesh.castShadow = true;
    foliageMesh.receiveShadow = true;

    const root = new THREE.Group();
    root.position.set(x, baseY, z);

    const pivot = new THREE.Group();
    pivot.add(foliageMesh);
    root.add(woodMesh);
    root.add(pivot);
    group.add(root);

    pivots.push({ pivot, seed });
  }

  function update(dt, t) {
    for (let i = 0; i < pivots.length; i++) {
      const p = pivots[i];
      p.pivot.rotation.z = 0.006 * Math.sin(t * 0.9 + p.seed);
      p.pivot.rotation.x = 0.004 * Math.sin(t * 0.7 + p.seed);
    }
  }

  return { object: group, update };
}
