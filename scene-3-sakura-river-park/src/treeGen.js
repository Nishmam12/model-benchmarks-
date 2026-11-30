import * as THREE from 'three';
import { mulberry32 } from './layout.js';

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const MAX_RADIAL = 10.8;   // allowed |x|, |z| extent (tile is 10 m half-side)
const MIN_RADIUS = 0.012;  // absolute minimum branch radius (m)
const DEG_UP_MIN = Math.sin(-20 * DEG); // never pointing down more than 20° below horizon

function lerp(a, b, t) { return a + (b - a) * t; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/** Random unit axis perpendicular to `dir` (deterministic via rng). */
function perpAxis(dir, rng) {
  for (let tries = 0; tries < 8; tries++) {
    const v = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    v.addScaledVector(dir, -v.dot(dir));
    if (v.lengthSq() > 1e-4) return v.normalize();
  }
  const v = Math.abs(dir.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  v.addScaledVector(dir, -v.dot(dir));
  return v.normalize();
}

/** Upward phototropism strength per branch level. */
const UP_BIAS = [0.10, 0.02, 0.035, 0.05];

/** Kink the direction: random 8-16° turn plus a slight upward phototropism correction. */
function kinkDir(dir, rng, level = 0) {
  const axis = perpAxis(dir, rng);
  const ang = (8 + rng() * 8) * DEG;
  const next = dir.clone().applyAxisAngle(axis, ang);
  next.addScaledVector(UP, UP_BIAS[clamp(level, 0, UP_BIAS.length - 1)]).normalize();
  return next;
}

/** Position + direction along a polyline at normalized arc-length fraction t in [0,1]. */
function pointAtFraction(points, t) {
  const n = points.length;
  const f = clamp(t, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(f), n - 2);
  const frac = f - i;
  const point = points[i].clone().lerp(points[i + 1], frac);
  const dir = points[i + 1].clone().sub(points[i]);
  if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0);
  dir.normalize();
  return { point, dir };
}

/** Linear interpolation of a radius array at normalized arc-length fraction t. */
function radiusAtFraction(radii, t) {
  const n = radii.length;
  const f = clamp(t, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(f), n - 2);
  return lerp(radii[i], radii[i + 1], f - i);
}

/** Tapering radii: start radius → 35% of it (min 0.012 m) across the polyline. */
function taperRadii(startRadius, n) {
  const endRadius = Math.max(MIN_RADIUS, 0.35 * startRadius);
  const radii = new Array(n);
  for (let i = 0; i < n; i++) radii[i] = lerp(startRadius, endRadius, i / (n - 1));
  return radii;
}

/** Build a kinked polyline of `length` starting at `start` along `dir`. */
function buildBranchPolyline(start, dir, length, nPoints, rng, level = 1) {
  const step = length / (nPoints - 1);
  const points = [start.clone()];
  let d = dir.clone().normalize();
  let pos = points[0];
  for (let i = 1; i < nPoints; i++) {
    d = kinkDir(d, rng, level);
    pos = pos.clone().addScaledVector(d, step);
    points.push(pos);
  }
  return points;
}

/**
 * Pure procedural tree skeleton generator (no rendering).
 * Fully deterministic from `seed` (mulberry32 of `seed`).
 */
export function generateTree({ x, y, z, h, seed }) {
  const rng = mulberry32(seed);
  const baseY = y;

  const branches = [];        // trunk first
  const branchPaths = [];     // { pathStart, length } parallel to branches
  const tips = [];

  // ---- Trunk -------------------------------------------------------------
  const trunkLen = 0.36 * h;
  const baseRadius = 0.045 * h;
  const trunkRadii = [];
  const N_TRUNK = 6;

  let leanAxis = new THREE.Vector3(rng() * 2 - 1, 0, rng() * 2 - 1);
  if (leanAxis.lengthSq() < 1e-6) leanAxis.set(1, 0, 0);
  leanAxis.normalize();
  const leanAngle = rng() * 8 * DEG; // ≤ 8°
  const trunkStartDir = UP.clone().applyAxisAngle(leanAxis, leanAngle);

  // Target arc distances along the trunk. The second point sits 0.25 m up.
  const flareDist = Math.min(0.25, trunkLen * 0.4);
  const targets = [0, flareDist];
  for (let i = 2; i < N_TRUNK; i++) targets.push(flareDist + (trunkLen - flareDist) * (i - 1) / (N_TRUNK - 1));

  const trunkPoints = [new THREE.Vector3(x, y, z)];
  let d = trunkStartDir.clone();
  let pos = new THREE.Vector3(x, y, z);
  let arc = 0;
  for (let i = 1; i < N_TRUNK; i++) {
    const segLen = targets[i] - arc;
    d = kinkDir(d, rng, 0);
    pos = pos.clone().addScaledVector(d, segLen);
    arc = targets[i];
    trunkPoints.push(pos);
  }

  const trunkEndR = Math.max(MIN_RADIUS, 0.35 * baseRadius);
  trunkRadii[0] = 1.7 * baseRadius;       // root flare
  trunkRadii[1] = 1.2 * baseRadius;       // 0.25 m up
  for (let i = 2; i < N_TRUNK; i++) {
    trunkRadii[i] = lerp(1.2 * baseRadius, trunkEndR, (i - 1) / (N_TRUNK - 1));
  }
  branches.push({ level: 0, points: trunkPoints, radii: trunkRadii, parent: -1, swayStart: 0, swayEnd: 0 });
  branchPaths.push({ pathStart: 0, length: trunkLen });

  // ---- Level 1 scaffolds ---------------------------------------------------
  const trunkTop = trunkPoints[N_TRUNK - 1];
  const trunkEndRadius = trunkRadii[N_TRUNK - 1];
  const level1 = [];
  const numL1 = 3 + Math.floor(rng() * 3); // 3..5
  const azimuthOffset = rng() * Math.PI * 2;

  for (let i = 0; i < numL1; i++) {
    const azimuth = azimuthOffset + (i / numL1) * Math.PI * 2 + (rng() * 2 - 1) * 20 * DEG;
    const tilt = (50 + rng() * 16) * DEG; // 50°–66° from vertical
    const horiz = Math.sin(tilt);
    const dir = new THREE.Vector3(
      Math.cos(azimuth) * horiz,
      Math.cos(tilt),
      Math.sin(azimuth) * horiz
    ).normalize();
    const len = (0.40 + rng() * 0.10) * h; // 0.40–0.50 h
    const radius0 = Math.max(MIN_RADIUS, 0.62 * trunkEndRadius);
    const nPts = 5 + Math.floor(rng() * 3); // 5..7
    const pts = buildBranchPolyline(trunkTop, dir, len, nPts, rng, 1);
    const radii = taperRadii(radius0, nPts);
    const idx = branches.length;
    branches.push({ level: 1, points: pts, radii, parent: 0, swayStart: 0, swayEnd: 0 });
    branchPaths.push({ pathStart: trunkLen, length: len });
    level1.push({ idx, points: pts, radii, length: len, pathStart: trunkLen });
  }

  // ---- Level 2 -------------------------------------------------------------
  const level2 = [];
  for (const p of level1) {
    const count = 2 + Math.floor(rng() * 3); // 2..4
    for (let j = 0; j < count; j++) {
      const t = 0.45 + rng() * 0.55; // spawn between 45% and 100% of parent length
      const { point: startP, dir: parentDir } = pointAtFraction(p.points, t);
      const axis = perpAxis(parentDir, rng);
      const tilt = (25 + rng() * 30) * DEG; // 25°–55° away from parent
      const childDir = parentDir.clone().applyAxisAngle(axis, tilt);
      if (childDir.y < DEG_UP_MIN) childDir.y = DEG_UP_MIN; // biased up/out, never >20° below horizon
      const outward = new THREE.Vector3(parentDir.x, 0, parentDir.z); // parent's horizontal direction
      if (outward.lengthSq() < 1e-6) outward.set(startP.x - x, 0, startP.z - z); // fallback: away from trunk axis
      if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
      outward.normalize();
      childDir.lerp(outward, 0.20).normalize();
      const len = (0.45 + rng() * 0.20) * p.length;
      const radius0 = Math.max(MIN_RADIUS, 0.6 * radiusAtFraction(p.radii, t));
      const nPts = 5 + Math.floor(rng() * 3);
      const pts = buildBranchPolyline(startP, childDir, len, nPts, rng, 2);
      const radii = taperRadii(radius0, nPts);
      const pathStart = p.pathStart + t * p.length;
      const idx = branches.length;
      branches.push({ level: 2, points: pts, radii, parent: p.idx, swayStart: 0, swayEnd: 0 });
      branchPaths.push({ pathStart, length: len });
      level2.push({ idx, points: pts, radii, length: len, pathStart });
    }
  }

  // ---- Level 3 twigs --------------------------------------------------------
  const level3 = [];
  for (const p of level2) {
    const count = 2 + Math.floor(rng() * 2); // 2..3
    for (let j = 0; j < count; j++) {
      const t = 0.45 + rng() * 0.55;
      const { point: startP, dir: parentDir } = pointAtFraction(p.points, t);
      const axis = perpAxis(parentDir, rng);
      const tilt = (25 + rng() * 30) * DEG;
      const childDir = parentDir.clone().applyAxisAngle(axis, tilt);
      if (childDir.y < DEG_UP_MIN) childDir.y = DEG_UP_MIN;
      childDir.normalize();
      const len = (0.4 + rng() * 0.20) * p.length;
      const radius0 = Math.max(MIN_RADIUS, 0.6 * radiusAtFraction(p.radii, t));
      const nPts = 5 + Math.floor(rng() * 3);
      const pts = buildBranchPolyline(startP, childDir, len, nPts, rng, 3);
      const radii = taperRadii(radius0, nPts);
      const pathStart = p.pathStart + t * p.length;
      const idx = branches.length;
      branches.push({ level: 3, points: pts, radii, parent: p.idx, swayStart: 0, swayEnd: 0 });
      branchPaths.push({ pathStart, length: len });
      level3.push({ idx, points: pts, radii, length: len, pathStart });
    }
  }

  // ---- Clamp ---------------------------------------------------------------
  const minPointY = baseY + 0.2;
  for (let bi = 0; bi < branches.length; bi++) {
    const b = branches[bi];
    for (let i = 0; i < b.points.length; i++) {
      const pt = b.points[i];
      if (!(bi === 0 && i === 0)) {           // trunk base excluded
        if (pt.y < minPointY) pt.y = minPointY;
      }
      pt.x = clamp(pt.x, -MAX_RADIAL, MAX_RADIAL);
      pt.z = clamp(pt.z, -MAX_RADIAL, MAX_RADIAL);
    }
  }

  // ---- Sway: hierarchical distance from the root --------------------------
  let maxPath = 0;
  for (const bp of branchPaths) maxPath = Math.max(maxPath, bp.pathStart + bp.length);
  for (let i = 0; i < branches.length; i++) {
    const bp = branchPaths[i];
    branches[i].swayStart = bp.pathStart / maxPath;
    branches[i].swayEnd = (bp.pathStart + bp.length) / maxPath;
  }

  // ---- Tips ----------------------------------------------------------------
  for (let bi = 0; bi < branches.length; bi++) {
    const b = branches[bi];
    if (b.level !== 2 && b.level !== 3) continue;
    const pts = b.points;
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    let dir = last.clone().sub(prev);
    if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0);
    dir.normalize();
    tips.push({ position: last.clone(), direction: dir.clone(), branchIndex: bi, size: 0.6 + rng() * 0.4 });
    if (b.level === 3) {
      for (const t of [0.40, 0.75]) {
        const { point, dir: td } = pointAtFraction(b.points, t);
        tips.push({ position: point.clone(), direction: td.clone(), branchIndex: bi, size: 0.6 + rng() * 0.4 });
      }
    }
  }

  // ---- Crown ---------------------------------------------------------------
  const center = new THREE.Vector3();
  for (const tip of tips) center.add(tip.position);
  center.divideScalar(tips.length);
  let radius = 0, radiusY = 0;
  for (const tip of tips) {
    const dx = tip.position.x - center.x;
    const dz = tip.position.z - center.z;
    radius = Math.max(radius, Math.hypot(dx, dz));
    radiusY = Math.max(radiusY, Math.abs(tip.position.y - center.y));
  }
  const crown = { center, radius: radius + 0.4, radiusY: radiusY + 0.3 };

  return { branches, tips, crown };
}

/** Debug helper. */
export function treeStats(tree) {
  let maxLevel = 0;
  for (const b of tree.branches) maxLevel = Math.max(maxLevel, b.level);
  return { branches: tree.branches.length, tips: tree.tips.length, maxLevel };
}
