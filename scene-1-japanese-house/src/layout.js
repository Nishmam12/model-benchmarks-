import * as THREE from 'three';

/** Half side length of the 20 m × 20 m tile. */
export const TILE_HALF = 10;
/** Thickness of the soil slab under the whole tile (8.0 m). */
export const SLAB_DEPTH = 8.0;
/** Water surface height. */
export const WATER_LEVEL = -0.15;

/** Raw closed pond outline control points ([x, z]). */
export const POND_POINTS = [
  [-5.5, 0.4], [-2.2, -1.8], [0.9, -0.5], [3.0, -0.4], [4.2, 0.4], [3.6, 1.6],
  [2.4, 3.0], [1.2, 4.9], [0.9, 7.5], [0.5, 10.6], [-3.6, 10.6], [-4.2, 4.8],
  [-5.0, 2.8],
];

// Build the smoothed closed outline once at import.
const _curve = new THREE.CatmullRomCurve3(
  POND_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  true, 'centripetal'
);
let _spaced = _curve.getSpacedPoints(160);
const _first = _spaced[0], _last = _spaced[_spaced.length - 1];
if (Math.abs(_first.x - _last.x) < 1e-6 && Math.abs(_first.z - _last.z) < 1e-6) _spaced.pop();
// Clamp to the tile so the pond reaches the front edge flush.
_spaced = _spaced.map(p => [p.x, Math.max(-TILE_HALF, Math.min(TILE_HALF, p.z))]);
/** Smoothed pond outline as [x, z] pairs (160 points, closed). */
export const pondOutline = _spaced;

// Precompute segment endpoints as typed arrays for fast distance queries.
const _N = pondOutline.length;
const _segAx = new Float32Array(_N), _segAz = new Float32Array(_N);
const _segBx = new Float32Array(_N), _segBz = new Float32Array(_N);
for (let i = 0; i < _N; i++) {
  const j = (i + 1) % _N;
  _segAx[i] = pondOutline[i][0]; _segAz[i] = pondOutline[i][1];
  _segBx[i] = pondOutline[j][0]; _segBz[i] = pondOutline[j][1];
}

/** Smoothstep between edge0 and edge1. */
export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Even-odd point-in-polygon test against the pond outline. */
function _insidePond(x, z) {
  let inside = false;
  for (let i = 0, j = _N - 1; i < _N; j = i++) {
    const xi = pondOutline[i][0], zi = pondOutline[i][1];
    const xj = pondOutline[j][0], zj = pondOutline[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Signed distance in metres to the pond outline; negative inside the pond. */
export function pondSDF(x, z) {
  let minD2 = Infinity;
  for (let i = 0; i < _N; i++) {
    const ax = _segAx[i], az = _segAz[i], bx = _segBx[i], bz = _segBz[i];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t, pz = az + dz * t;
    const ddx = x - px, ddz = z - pz;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 < minD2) minD2 = d2;
  }
  const d = Math.sqrt(minD2);
  return _insidePond(x, z) ? -d : d;
}

/** Pond bed depth in metres (0 outside, max 0.9 m at the deepest). */
export function pondDepth(x, z) {
  const sdf = pondSDF(x, z);
  if (sdf >= 0) return 0;
  return 0.9 * smoothstep(0, 1.3, -sdf);
}

/** Deterministic integer-lattice value noise hash → [0, 1). */
function _hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** First-order value noise with smooth interpolation. */
function _valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = smoothstep(0, 1, fx), sz = smoothstep(0, 1, fz);
  const a = _hash2(ix, iz), b = _hash2(ix + 1, iz);
  const c = _hash2(ix, iz + 1), d = _hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** 4-octave deterministic value-noise fbm; stays within ±0.08 m. */
export function fbm(x, z) {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const f = 0.35 * (1 << i);
    const amp = [0.08, 0.04, 0.02, 0.02][i];
    sum += (_valueNoise(x * f, z * f) - 0.5) * amp;
  }
  return sum;
}

/** Grass surface height: scaled fbm micro-undulation minus pond basin + bank. */
export function terrainHeight(x, z) {
  const sdf = pondSDF(x, z);
  const depth = pondDepth(x, z);
  // Bank lowers the ground smoothly from 0 at sdf = 0.35 to WATER_LEVEL - 0.05 at sdf = 0.
  const bank = -(WATER_LEVEL - 0.05) * (1 - smoothstep(0, 0.35, sdf));
  return fbm(x, z) * 0.6 - (depth + bank);
}

/** Plain data for every placed object. */
export const OBJECTS = {
  house: {
    x: 0.4, z: -5.6, yaw: -Math.PI / 4,
    w: 8.0, d: 5.0, stilt: 0.7,
    wall1: 2.6, w2: 4.8, d2: 3.2, wall2: 2.2,
  },
  waterfall: { x: 5.8, z: 0.6, height: 3.0, width: 1.0 },
  trees: [
    { x: -8.6, z: -8.6, h: 6.5, seed: 61, foliage: 'green' },
    { x: -6.0, z: -9.2, h: 7.0, seed: 62, foliage: 'darkgreen' },
    { x: -3.2, z: -9.3, h: 6.5, seed: 63, foliage: 'green' },
    { x: -9.2, z: -5.8, h: 5.5, seed: 64, foliage: 'darkgreen' },
    { x: -1.0, z: -9.4, h: 6.0, seed: 65, foliage: 'green' },
    { x: 5.0, z: -9.0, h: 5.5, seed: 66, foliage: 'red' },
    { x: 7.6, z: -8.4, h: 6.5, seed: 67, foliage: 'red' },
    { x: 6.6, z: -9.4, h: 7.2, seed: 68, foliage: 'yellow' },
    { x: 9.0, z: -5.6, h: 5.6, seed: 69, foliage: 'red' },
    { x: -7.2, z: -5.4, h: 4.6, seed: 70, foliage: 'magenta' },
    { x: -4.6, z: -3.6, h: 3.2, seed: 71, foliage: 'red' },
  ],
  pines: [
    { x: -5.9, z: -3.2, h: 2.6, seed: 31 },
    { x: -4.6, z: -1.0, h: 2.2, seed: 32 },
  ],
  shrubs: [
    [5.1, 2.4, 0.9], [6.6, 3.8, 0.8], [3.4, 6.8, 0.75], [8.6, 2.0, 0.8],
    [6.6, 7.4, 0.85], [8.4, -1.4, 0.7], [-5.0, 7.8, 0.6], [4.6, 4.8, 0.6],
    [8.0, 5.4, 0.7],
  ],
  lanterns: [
    { x: 7.8, z: 6.1, type: 'tall' },
    { x: -7.7, z: -0.9, type: 'short' },
  ],
  rocks: [
    { x: -2.6, z: -1.4, r: 0.5, seed: 1 },
    { x: -0.6, z: -1.0, r: 0.45, seed: 2 },
    { x: -4.4, z: 0.0, r: 0.45, seed: 3 },
    { x: -5.6, z: 1.6, r: 0.4, seed: 4 },
    { x: -4.6, z: 4.0, r: 0.4, seed: 5 },
    { x: 3.9, z: 1.9, r: 0.55, seed: 6 },
    { x: 2.8, z: 3.6, r: 0.45, seed: 7 },
    { x: 1.5, z: 8.2, r: 0.4, seed: 8 },
    { x: -4.2, z: 9.2, r: 0.35, seed: 9 },
    { x: 4.6, z: -1.0, r: 0.6, seed: 10 },
    { x: 1.8, z: -0.9, r: 0.4, seed: 11 },
    { x: -3.0, z: -2.4, r: 0.35, seed: 12 },
  ],
  waterStones: [
    [-3.0, 5.2, 0.32], [-2.2, 5.5, 0.3], [-1.4, 5.7, 0.33],
    [-0.6, 5.85, 0.3], [0.3, 6.0, 0.32], [1.1, 6.1, 0.3],
  ],
  lilyPads: [
    [-2.6, 1.6, 0.3], [-1.0, 3.2, 0.28], [-3.0, 3.4, 0.25], [0.4, 2.0, 0.3],
  ],
  koi: { count: 5, minEdge: 0.6 },
  path: [],
  lawnStones: [],
  azalea: null,
};

/** 0..1 grass density at (x, z); 0 inside tile border / pond (+0.1 m), on the house footprint, near rocks/lanterns/shrubs/waterfall/pines. */
export function grassDensity(x, z) {
  if (Math.abs(x) > TILE_HALF || Math.abs(z) > TILE_HALF) return 0;
  const sdf = pondSDF(x, z);
  if (sdf < 0.1) return 0;
  const ramp = smoothstep(0.1, 0.6, sdf);

  const house = OBJECTS.house;
  const dx = x - house.x, dz = z - house.z;
  const lx = dx * Math.cos(house.yaw) - dz * Math.sin(house.yaw);
  const lz = dx * Math.sin(house.yaw) + dz * Math.cos(house.yaw);
  if (Math.abs(lx) < house.w / 2 + 0.4 && -house.d / 2 - 0.4 < lz && lz < house.d / 2 + 1.4) return 0;

  for (const r of OBJECTS.rocks) {
    const rr = r.r * 0.9;
    const rx = x - r.x, rz = z - r.z;
    if (rx * rx + rz * rz < rr * rr) return 0;
  }
  for (const l of OBJECTS.lanterns) {
    const lx2 = x - l.x, lz2 = z - l.z;
    if (lx2 * lx2 + lz2 * lz2 < 0.5 * 0.5) return 0;
  }
  for (const s of OBJECTS.shrubs) {
    const sx = x - s[0], sz = z - s[1];
    if (sx * sx + sz * sz < s[2] * s[2]) return 0;
  }
  const wf = OBJECTS.waterfall;
  const wfx = x - wf.x, wfz = z - wf.z;
  if (wfx * wfx + wfz * wfz < 1.8 * 1.8) return 0;

  for (const p of OBJECTS.pines) {
    const px = x - p.x, pz = z - p.z;
    if (px * px + pz * pz < 0.35 * 0.35) return 0;
  }

  return ramp;
}

/** Deterministic PRNG (mulberry32); seed → function returning [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
