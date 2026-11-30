import * as THREE from 'three';

/** Half side length of the 20 m × 20 m tile. */
export const TILE_HALF = 10;
/** Thickness of the soil slab under the whole tile (0.6 m). */
export const SLAB_DEPTH = 0.6;
/** Water surface height. */
export const WATER_LEVEL = -0.10;

/** Raw closed pond outline control points ([x, z]). */
export const POND_POINTS = [
  [-2.2, -1.65], [0.6, -2.3], [3.3, -1.1], [5.8, 0.8], [6.0, 3.4],
  [3.9, 5.0], [0.0, 5.7], [-3.1, 4.9], [-4.3, 1.9], [-3.6, -0.2],
];

// Build the smoothed closed outline once at import.
const _curve = new THREE.CatmullRomCurve3(
  POND_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  true, 'centripetal'
);
let _spaced = _curve.getSpacedPoints(160);
const _first = _spaced[0], _last = _spaced[_spaced.length - 1];
if (Math.abs(_first.x - _last.x) < 1e-6 && Math.abs(_first.z - _last.z) < 1e-6) _spaced.pop();
/** Smoothed pond outline as [x, z] pairs (160 points, closed). */
export const pondOutline = _spaced.map(p => [p.x, p.z]);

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

/** Raw closed sand outline control points ([x, z]); NOT smoothed. */
export const SAND_POINTS = [
  [-10, -1.0], [-7.6, -3.6], [-4.8, -3.8], [-2.6, -2.6], [-1.0, -0.6],
  [0.5, 3.0], [1.5, 6.4], [3.2, 7.0], [2.6, 8.8], [1.2, 10], [-10, 10],
];

// Precompute segment endpoints as typed arrays for fast distance queries.
const _M = SAND_POINTS.length;
const _sAx = new Float32Array(_M), _sAz = new Float32Array(_M);
const _sBx = new Float32Array(_M), _sBz = new Float32Array(_M);
for (let i = 0; i < _M; i++) {
  const j = (i + 1) % _M;
  _sAx[i] = SAND_POINTS[i][0]; _sAz[i] = SAND_POINTS[i][1];
  _sBx[i] = SAND_POINTS[j][0]; _sBz[i] = SAND_POINTS[j][1];
}

/** Even-odd point-in-polygon test against the raw sand outline. */
function _insideSand(x, z) {
  let inside = false;
  for (let i = 0, j = _M - 1; i < _M; j = i++) {
    const xi = SAND_POINTS[i][0], zi = SAND_POINTS[i][1];
    const xj = SAND_POINTS[j][0], zj = SAND_POINTS[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Signed distance in metres to the raw sand polygon; negative inside the sand. */
export function sandSDF(x, z) {
  let minD2 = Infinity;
  for (let i = 0; i < _M; i++) {
    const ax = _sAx[i], az = _sAz[i], bx = _sBx[i], bz = _sBz[i];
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
  return _insideSand(x, z) ? -d : d;
}

/** Pond bed depth in metres (0 outside, max 0.8 m at the deepest). */
export function pondDepth(x, z) {
  const sdf = pondSDF(x, z);
  if (sdf >= 0) return 0;
  return 0.8 * smoothstep(0, 1.4, -sdf);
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

/** Grass surface height: scaled fbm micro-undulation (±0.04 m) minus pond basin + bank. */
export function terrainHeight(x, z) {
  const sdf = pondSDF(x, z);
  const depth = pondDepth(x, z);
  // Bank lowers the ground smoothly from 0 at sdf = 0.35 to WATER_LEVEL - 0.05 at sdf = 0.
  const bank = -(WATER_LEVEL - 0.05) * (1 - smoothstep(0, 0.35, sdf));
  return fbm(x, z) * 0.5 - (depth + bank);
}

/** Plain data for every placed object. */
export const OBJECTS = {
  waterfall: { x: 8.0, z: 2.4, height: 2.3, width: 1.1 },
  lanterns: [
    { x: -8.6, z: -6.8, type: 'tall' },
    { x: 4.8, z: -9.0, type: 'tall' },
    { x: 8.8, z: 7.8, type: 'tall' },
    { x: 6.4, z: 7.6, type: 'short' },
    { x: 7.6, z: -3.2, type: 'short', platform: true },
    { x: -8.4, z: -3.2, type: 'basin' },
  ],
  rocks: [
    { x: -1.3, z: -2.6, r: 0.45, seed: 1 },
    { x: 1.6, z: -2.4, r: 0.4, seed: 2 },
    { x: 3.6, z: -1.7, r: 0.5, seed: 3 },
    { x: 5.1, z: -0.4, r: 0.55, seed: 4 },
    { x: 4.6, z: 5.3, r: 0.45, seed: 5 },
    { x: 2.2, z: 6.1, r: 0.4, seed: 6 },
    { x: -2.6, z: -2.0, r: 0.35, seed: 7 },
    { x: -4.2, z: 3.4, r: 0.35, seed: 8 },
    { x: -3.6, z: 5.6, r: 0.3, seed: 9 },
    { x: 3.0, z: -4.4, r: 0.7, seed: 10 },
    { x: -8.0, z: -5.4, r: 0.5, seed: 11 },
    { x: 0.8, z: -7.0, r: 0.45, seed: 12 },
  ],
  shrubs: [
    [-5.8, -6.6, 0.55], [-6.8, -2.6, 0.5], [0.2, -8.0, 0.45],
    [2.4, -5.8, 0.5], [6.8, -1.6, 0.45], [5.0, 7.6, 0.45],
  ],
  path: [
    [-3.6, -8.0], [-2.9, -7.1], [-2.2, -6.3], [-1.4, -5.6],
    [-0.6, -4.9], [0.2, -4.2], [0.9, -3.4],
  ],
  lilyPads: [
    [-1.8, 1.0, 0.32], [-0.8, 3.6, 0.3], [1.2, 4.4, 0.34],
    [-2.6, 3.4, 0.28], [0.4, 0.2, 0.3], [2.6, 3.0, 0.26],
  ],
  koi: { count: 5, minEdge: 0.6 },
  trees: [
    { x: 8.0, z: -6.6, h: 6.0, seed: 21 },
    { x: -3.2, z: -8.2, h: 5.2, seed: 22 },
  ],
  pines: [
    { x: 4.4, z: -6.8, h: 1.8, seed: 31 },
    { x: 8.2, z: 5.6, h: 2.4, seed: 32 },
  ],
  lawnStones: [],
  azalea: null,
};

/** 0..1 grass density at (x, z); 0 inside pond (+0.1 m), on sand, path, rocks, lanterns, shrubs, waterfall, outside tile. */
export function grassDensity(x, z) {
  if (Math.abs(x) > TILE_HALF || Math.abs(z) > TILE_HALF) return 0;
  const sdf = pondSDF(x, z);
  if (sdf < 0.1) return 0;
  const ramp = smoothstep(0.1, 0.6, sdf);

  if (sandSDF(x, z) < 0.08) return 0;

  for (const [px, pz] of OBJECTS.path) {
    const dx = x - px, dz = z - pz;
    if (dx * dx + dz * dz < 0.45 * 0.45) return 0;
  }
  for (const r of OBJECTS.rocks) {
    const rr = r.r * 0.9;
    const dx = x - r.x, dz = z - r.z;
    if (dx * dx + dz * dz < rr * rr) return 0;
  }
  for (const l of OBJECTS.lanterns) {
    const rad = l.platform ? 1.0 : 0.5;
    const dx = x - l.x, dz = z - l.z;
    if (dx * dx + dz * dz < rad * rad) return 0;
  }
  for (const [sx, sz, sr] of OBJECTS.shrubs) {
    const dx = x - sx, dz = z - sz;
    if (dx * dx + dz * dz < sr * sr) return 0;
  }
  const wf = OBJECTS.waterfall;
  const wdx = x - wf.x, wdz = z - wf.z;
  if (wdx * wdx + wdz * wdz < 1.6 * 1.6) return 0;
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
