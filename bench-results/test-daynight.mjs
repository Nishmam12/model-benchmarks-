// Grader test for src/daynight.js (written from the N-DN spec before seeing the worker's code).
// Run: node test-daynight.mjs   (from scene-5-sakura-pavilion, so `three` resolves)
import * as THREE from 'three';
import { computeDayNight, lampLevel, createDayNight } from './src/daynight.js';

let fails = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.log('FAIL:', msg); } }
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
const colNear = (c, d, e = 2e-3) => near(c.r, d.r, e) && near(c.g, d.g, e) && near(c.b, d.b, e);

const LOOKS = {
  golden: { sunAz: 245, sunEl: 30, sunColor: 0xFFDDB0, sun: 4.0, hemiSky: 0xFFEEDD, hemiGround: 0x9A8A5E, hemi: 0.65, env: 0.4, bg: [0.92, 0.84, 0.74], bloom: 0.35, bloomThreshold: 0.85, vignette: 0.28 },
  natural: { sunAz: 261, sunEl: 37.5, sunColor: 0xFFEBD6, sun: 3.4, hemiSky: 0xEAF2FF, hemiGround: 0xB8C9A0, hemi: 0.5, env: 0.5, bg: [0.80, 0.86, 0.92], bloom: 0.25, bloomThreshold: 1.0, vignette: 0.18 },
  s3golden: { sunAz: 245, sunEl: 24, sunColor: 0xFFC890, sun: 4.0, hemiSky: 0xFFEEDD, hemiGround: 0x9A8A5E, hemi: 0.65, env: 0.4, bg: [0.50, 0.27, 0.16], bloom: 0.35, bloomThreshold: 0.85, vignette: 0.28 },
};

// 1. 15:00 reproduces each base look
for (const [name, b] of Object.entries(LOOKS)) {
  const d = computeDayNight(15, b);
  ok(near(d.lightAz, b.sunAz), `${name} az ${d.lightAz}`);
  ok(near(d.lightEl, b.sunEl), `${name} el ${d.lightEl}`);
  ok(!d.isMoon, `${name} isMoon at 15`);
  ok(near(d.night, 0), `${name} night ${d.night}`);
  ok(colNear(d.sunColor, new THREE.Color(b.sunColor)), `${name} sunColor`);
  ok(near(d.sunIntensity, b.sun), `${name} sunI ${d.sunIntensity}`);
  ok(colNear(d.hemiSky, new THREE.Color(b.hemiSky)), `${name} hemiSky`);
  ok(colNear(d.hemiGround, new THREE.Color(b.hemiGround)), `${name} hemiGround`);
  ok(near(d.hemiIntensity, b.hemi), `${name} hemiI`);
  ok(near(d.env, b.env), `${name} env`);
  ok(colNear(d.bg, new THREE.Color().setRGB(...b.bg)), `${name} bg`);
  ok(near(d.bloom, b.bloom) && near(d.bloomThreshold, b.bloomThreshold) && near(d.vignette, b.vignette), `${name} post`);
}

// 2. midnight = moon, full night
{
  const d = computeDayNight(0, LOOKS.golden);
  ok(d.isMoon, 'midnight isMoon');
  ok(near(d.night, 1), `midnight night ${d.night}`);
  ok(near(d.lightEl, 35, 1e-2), `midnight moon el ${d.lightEl}`);
  ok(near(d.sunIntensity, 0.6, 1e-3), `midnight moon I ${d.sunIntensity}`);
  ok(colNear(d.sunColor, new THREE.Color(0xA9BEFF)), 'moon colour');
  ok(near(d.hemiIntensity, 0.55), 'night hemi');
  ok(near(d.env, 0.12), 'night env');
  ok(near(d.bloom, 0.9) && near(d.bloomThreshold, 0.5) && near(d.vignette, 0.42), 'night post');
}

// 3. light elevation never below 10 deg; wrap
for (let h = 0; h < 24; h += 0.25) {
  const d = computeDayNight(h, LOOKS.golden);
  ok(d.lightEl >= 10 - 1e-9, `lightEl ${d.lightEl} at ${h}`);
  ok(d.sunIntensity >= 0, `sunI >= 0 at ${h}`);
}
ok(near(computeDayNight(24, LOOKS.golden).lightAz, computeDayNight(0, LOOKS.golden).lightAz), 'wrap 24 = 0');
ok(near(computeDayNight(-1, LOOKS.golden).hour, 23), 'wrap -1 = 23');
{ // dusk tint at sunset
  const d = computeDayNight(18, LOOKS.golden);
  ok(near(d.dusk, 1, 1e-6), `dusk at 18 = ${d.dusk}`);
  ok(near(d.sunIntensity, 0, 1e-6), 'sun off at horizon');
}

// 4. lampLevel
const M = (on, brightness, auto) => ({ on, brightness, auto });
ok(lampLevel({ on: false, brightness: 1 }, M(true, 1, true), 1) === 0, 'lamp off');
ok(lampLevel({ on: true, brightness: 1 }, M(false, 1, true), 1) === 0, 'master off');
ok(near(lampLevel({ on: true, brightness: 2 }, M(true, 1.5, true), 1), 3), 'auto night');
ok(near(lampLevel({ on: true, brightness: 1 }, M(true, 1, true), 0), 0.25), 'auto day');
ok(near(lampLevel({ on: true, brightness: 1 }, M(true, 1, false), 0), 1), 'no auto');

// 5. createDayNight with mocks
function mockGui() {
  const ctrl = () => { const c = { name: () => c, listen: () => c, onChange: () => c, step: () => c }; return c; };
  const g = { add: () => ctrl(), addColor: () => ctrl(), addFolder: () => mockGui(), close: () => g, open: () => g };
  return g;
}
const scene = new THREE.Scene();
scene.background = new THREE.Color(1, 1, 1);
scene.fog = new THREE.Fog(0xffffff, 10, 20);
const lighting = { sun: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight() };
const post = { effects: { bloom: { intensity: 0, luminanceMaterial: { threshold: 0 } }, vignette: { darkness: 0 } } };
const angles = [];
const setSunAngles = (az, el) => angles.push([az, el]);
const mk = (n) => ({ name: `L${n}`, light: new THREE.PointLight('#FFB45E', 6, 7, 2), glow: [new THREE.MeshStandardMaterial()], color: '#FFB45E', intensity: 6, emissive: 2 });
const lamps = [mk(1), mk(2)];
lamps.forEach((l) => scene.add(l.light));
const nLights = () => { let n = 0; scene.traverse((o) => { if (o.isLight) n++; }); return n; };
const before = nLights();
const dn = createDayNight({ scene, lighting, post, setSunAngles, gui: mockGui(), lamps, base: LOOKS.golden });
dn.update(0);
ok(angles.length === 1 && near(angles[0][0], 245) && near(angles[0][1], 30), `apply on first update ${JSON.stringify(angles)}`);
ok(near(lighting.sun.intensity, 4.0), 'sun intensity applied');
ok(near(post.effects.bloom.intensity, 0.35), 'bloom applied');
ok(near(lamps[0].light.intensity, 6 * 0.25), `day lamp ${lamps[0].light.intensity}`);
ok(near(lamps[0].glow[0].emissiveIntensity, 2 * 0.25), 'day glow');
dn.update(0);
ok(angles.length === 1, 'no re-apply when clean');
dn.setHour(22); dn.update(0);
ok(near(lamps[1].light.intensity, 6), `night lamp ${lamps[1].light.intensity}`);
ok(colNear(scene.fog.color, scene.background) && scene.background.r < 0.1, 'night bg + fog');
ok(lamps.every((l) => l.light.visible), 'visible untouched');
ok(nLights() === before, 'light count constant');
dn.toggleNight(); dn.update(0);
ok(near(dn.params.hour, 15), `toggle night->15 got ${dn.params.hour}`);
dn.toggleNight(); dn.update(0);
ok(near(dn.params.hour, 22), 'toggle day->22');
dn.params.hour = 10; dn.params.cycle = true; dn.params.dayLength = 1;
dn.update(2.5);
ok(near(dn.params.hour, 11), `cycle advance ${dn.params.hour}`);
dn.params.cycle = false;
dn.setBase(LOOKS.natural); dn.setHour(15); dn.update(0);
ok(near(lighting.sun.intensity, 3.4), 'setBase natural');

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
