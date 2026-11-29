import * as THREE from 'three';

/** Half side length of the 20 m × 20 m tile. */
export const TILE_HALF = 10;
/** Thickness of the soil slab under the whole tile (1.2 m). */
export const SLAB_DEPTH = 1.2;
/** Water surface height. */
export const WATER_LEVEL = -0.12;

/** Raw closed pond outline control points ([x, z]). */
export const POND_POINTS = [
  [-1.2, 0.0], [0.4, 0.5], [1.8, 1.6], [2.6, 3.0], [2.6, 4.4], [1.6, 5.2],
  [0.0, 5.6], [-2.0, 5.9], [-4.0, 6.0], [-6.0, 5.5], [-7.6, 5.4], [-8.9, 4.9],
  [-9.5, 3.8], [-9.2, 2.6], [-8.0, 1.6], [-6.9, 0.9], [-6.7, -0.6], [-6.6, -1.8],
  [-6.0, -2.6], [-5.3, -2.5], [-5.0, -1.6], [-4.9, -0.8], [-4.2, -0.1], [-2.4, 0.0],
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

/** Pond bed depth in metres (0 outside, max 1.1 m at the deepest). */
export function pondDepth(x, z) {
  const sdf = pondSDF(x, z);
  if (sdf >= 0) return 0;
  return 1.1 * smoothstep(0, 1.8, -sdf);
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

/** Grass surface height: fbm micro-undulation minus pond basin + bank. */
export function terrainHeight(x, z) {
  const sdf = pondSDF(x, z);
  const depth = sdf < 0 ? 1.1 * smoothstep(0, 1.8, -sdf) : 0;
  // Bank lowers the ground smoothly from 0 at sdf = 0.35 to WATER_LEVEL - 0.05 at sdf = 0.
  const bank = -(WATER_LEVEL - 0.05) * (1 - smoothstep(0, 0.35, sdf));
  return fbm(x, z) - (depth + bank);
}

/** Plain data for every placed object. */
export const OBJECTS = {
  pavilion: { x: -1, z: -5.5, deck: 4, deckTop: 0.9, ridge: 5 },
  path: [[-1, -3.0], [-1.1, -2.3], [-0.9, -1.6], [-1.1, -0.9], [-1.0, -0.3]],
  bridge: { x: -5.4, z: -1.6, yaw: -Math.PI / 4, length: 3.5, rise: 0.5, width: 1.0 },
  lilyPads: [[-2.2, 2.6, 0.45], [-0.6, 3.8, 0.38], [-3.6, 4.4, 0.42]],
  lantern: { x: 2.9, z: 5 },
  rocks: [
    { x: 2.3, z: 0.2, r: 0.95, seed: 1 },
    { x: -7.6, z: -1.8, r: 0.6, seed: 2 },
    { x: 1, z: 5.6, r: 0.55, seed: 3 },
    { x: -7, z: 6, r: 0.6, seed: 4 },
    { x: -8, z: -8.4, r: 0.6, seed: 5 },
  ],
  lawnStones: [[-2, 7.8], [-9, -3.4]],
  azalea: { x: -5.6, z: 7, r: 0.8 },
  trees: [
    { x: -6.2, z: -8.4, h: 6.8, seed: 11 },
    { x: -7, z: -4.8, h: 5.2, seed: 12 },
    { x: 4.4, z: -3.4, h: 6.2, seed: 13 },
    { x: 6.2, z: -6, h: 7.5, seed: 14 },
    { x: 7, z: -1.3, h: 6.4, seed: 15 },
    { x: 6.9, z: 2.4, h: 6.0, seed: 16 },
    { x: 4.4, z: 7.2, h: 5.6, seed: 17 },
    { x: 8, z: 7.6, h: 6.0, seed: 18 },
  ],
};

/** 0..1 grass density at (x, z); 0 inside pond, on paths/slabs/stones/deck/rocks/azalea/lantern/outside tile. */
export function grassDensity(x, z) {
  if (Math.abs(x) > TILE_HALF || Math.abs(z) > TILE_HALF) return 0;
  const sdf = pondSDF(x, z);
  if (sdf < 0.1) return 0;
  const d = smoothstep(0.1, 0.8, sdf);

  const pav = OBJECTS.pavilion;
  const half = pav.deck / 2 + 0.3;
  if (Math.abs(x - pav.x) < half && Math.abs(z - pav.z) < half) return 0;

  for (const [px, pz] of OBJECTS.path) {
    const dx = x - px, dz = z - pz;
    if (dx * dx + dz * dz < 0.45 * 0.45) return 0;
  }
  for (const [lx, lz] of OBJECTS.lawnStones) {
    const dx = x - lx, dz = z - lz;
    if (dx * dx + dz * dz < 0.4 * 0.4) return 0;
  }
  for (const r of OBJECTS.rocks) {
    const rr = r.r * 0.9;
    const dx = x - r.x, dz = z - r.z;
    if (dx * dx + dz * dz < rr * rr) return 0;
  }
  {
    const dx = x - OBJECTS.lantern.x, dz = z - OBJECTS.lantern.z;
    if (dx * dx + dz * dz < 0.45 * 0.45) return 0;
  }
  {
    const dx = x - OBJECTS.azalea.x, dz = z - OBJECTS.azalea.z;
    if (dx * dx + dz * dz < OBJECTS.azalea.r * OBJECTS.azalea.r) return 0;
  }
  return d;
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
