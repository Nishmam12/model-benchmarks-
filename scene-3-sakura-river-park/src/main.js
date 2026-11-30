import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';

import { wind } from './wind.js';
import { createTextures } from './textures.js';
import { createLighting } from './lighting.js';
import { createTile } from './tile.js';
import { createGrass } from './grass.js';
import { createWater } from './water.js';
import { createTrees } from './trees.js';
import { createBridge } from './bridge.js';
import { createPromenade } from './promenade.js';
import { createFurniture } from './furniture.js';
import { createProps } from './props.js';
import { createPetals } from './petals.js';
import { createPost } from './post.js';
import { createControlPanel } from './ui.js';
import { createDayNight } from './daynight.js';

// ---- Quality presets (?q=low|med|high, default high) ----
const QUALITY = {
  low:  { grass: 60000,  petals: 1000, shadow: 2048, pixelRatio: 1,   ssao: false, blossomsPerTree: 900 },
  med:  { grass: 100000, petals: 2000, shadow: 2048, pixelRatio: 1.5, ssao: true,  blossomsPerTree: 1400 },
  high: { grass: 150000, petals: 3000, shadow: 4096, pixelRatio: 2,   ssao: true,  blossomsPerTree: 2000 },
};

// ---- Look presets (?look=golden|natural|moody, default golden) ----
const LOOKS = {
  golden:  { sunAz: 245, sunEl: 24,   sunColor: 0xFFC890, sun: 4.0, hemiSky: 0xFFEEDD, hemiGround: 0x9A8A5E, hemi: 0.65, env: 0.4, bg: [0.50, 0.27, 0.16], warmth: 0.03, saturation: -0.06, contrast: 0.04, brightness: 0.02, bloom: 0.35, bloomThreshold: 0.85, vignette: 0.28, ssao: 2.0 },
  natural: { sunAz: 261, sunEl: 37.5, sunColor: 0xFFEBD6, sun: 3.4, hemiSky: 0xEAF2FF, hemiGround: 0xB8C9A0, hemi: 0.5,  env: 0.5, bg: [0.62, 0.45, 0.34], warmth: 0.0,  saturation: -0.04, contrast: 0.08, brightness: 0.0,  bloom: 0.25, bloomThreshold: 1.0,  vignette: 0.18, ssao: 2.0 },
  moody:   { sunAz: 261, sunEl: 37.5, sunColor: 0xFFEBD6, sun: 3.4, hemiSky: 0xEAF2FF, hemiGround: 0xB8C9A0, hemi: 0.15, env: 0.15, bg: [0.40, 0.24, 0.16], warmth: 0.0,  saturation: 0.0,  contrast: 0.08, brightness: 0.0,  bloom: 0.25, bloomThreshold: 1.0,  vignette: 0.18, ssao: 1.0 },
};

const query = new URLSearchParams(window.location.search);
const quality = QUALITY[query.get('q')] ?? QUALITY.high;
const initialLookName = LOOKS[query.get('look')] ? query.get('look') : 'golden';
const initialLook = LOOKS[initialLookName];

// ---- Renderer / scene / camera ----
const canvas = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const bgColor = new THREE.Color().setRGB(...initialLook.bg);
scene.background = bgColor;
scene.fog = new THREE.Fog(bgColor, 90, 260);

const camera = new THREE.PerspectiveCamera(20, window.innerWidth / window.innerHeight, 0.5, 300);
camera.position.set(-35.53, 22.97, 35.53);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.6, 0);
controls.enableDamping = true;
controls.minPolarAngle = THREE.MathUtils.degToRad(15);
controls.maxPolarAngle = THREE.MathUtils.degToRad(70);
controls.minDistance = 25;
controls.maxDistance = 70;

// ---- Debug hook (needs scene/renderer/camera) ----
if (query.has('debug')) {
  window.__debug = { scene, renderer, camera };
}

const sunDir = new THREE.Vector3();
const sunState = { azimuth: 0, elevation: 0 };
let lightingModule = null;
function setSunAngles(azDeg, elDeg) {
  const az = azDeg * Math.PI / 180;
  const el = elDeg * Math.PI / 180;
  sunState.azimuth = azDeg;
  sunState.elevation = elDeg;
  sunDir.set(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    Math.cos(el) * Math.cos(az)
  );
  if (lightingModule) lightingModule.sun.position.copy(sunDir).multiplyScalar(45);
}

setSunAngles(initialLook.sunAz, initialLook.sunEl);

const textures = createTextures(renderer);

const gui = new GUI();

// ---- Stats readout (read-only, refreshed twice a second) ----
const stats = { fps: 0, calls: 0, triangles: 0 };
const statsFolder = gui.addFolder('Stats');
statsFolder.add(stats, 'fps').listen().name('fps').disable();
statsFolder.add(stats, 'calls').listen().name('draw calls').disable();
statsFolder.add(stats, 'triangles').listen().name('triangles').disable();

const advancedFolder = gui.addFolder('Advanced (per module)');

// ---- Modules (adding one = one line here) ----
const moduleList = [
  ['Lighting', createLighting],
  ['Tile', createTile],
  ['Grass', createGrass],
  ['Water', createWater],
  ['Trees', createTrees],
  ['Bridge', createBridge],
  ['Promenade', createPromenade],
  ['Furniture', createFurniture],
  ['Props', createProps],
  ['Petals', createPetals],
];

const baseCtx = { THREE, scene, renderer, camera, quality, wind, textures, sunDir, look: initialLook };
const updateFns = [];
const lamps = [];
for (const [name, factory] of moduleList) {
  const ctx = { ...baseCtx, gui: advancedFolder.addFolder(name) };
  const result = factory(ctx);
  if (result && result.object) scene.add(result.object);
  if (result && typeof result.update === 'function') updateFns.push(result.update);
  if (result && Array.isArray(result.lamps)) lamps.push(...result.lamps);
  if (result) baseCtx[name.toLowerCase()] = result;
  if (name === 'Lighting') lightingModule = result;
}

const post = createPost({ ...baseCtx, gui: advancedFolder.addFolder('Post') });

const dayNight = createDayNight({ scene, lighting: baseCtx.lighting, post, setSunAngles, gui, lamps, base: initialLook });

// ---- Simulation clock / screenshot state ----
const sim = { paused: false, timeScale: 1 };
let simTime = 0;
let screenshotPending = false;
function requestScreenshot() {
  screenshotPending = true;
}

// ---- Look switching ----
let ui = null;
function applyLook(name) {
  const look = LOOKS[name] ?? LOOKS.golden;
  setSunAngles(look.sunAz, look.sunEl);
  const lighting = baseCtx.lighting;
  lighting.sun.color.setHex(look.sunColor);
  lighting.sun.intensity = look.sun;
  lighting.hemi.color.setHex(look.hemiSky);
  lighting.hemi.groundColor.setHex(look.hemiGround);
  lighting.hemi.intensity = look.hemi;
  scene.environmentIntensity = look.env;
  scene.background.setRGB(...look.bg);
  if (scene.fog) scene.fog.color.copy(scene.background);
  post.effects.warmth.uniforms.get('warmth').value = look.warmth;
  post.effects.hueSaturation.saturation = look.saturation;
  post.effects.brightnessContrast.contrast = look.contrast;
  post.effects.brightnessContrast.brightness = look.brightness;
  post.effects.bloom.intensity = look.bloom;
  post.effects.bloom.luminanceMaterial.threshold = look.bloomThreshold;
  post.effects.vignette.darkness = look.vignette;
  if (post.effects.ssao) post.effects.ssao.intensity = look.ssao;
  dayNight.setBase(look);
  ui?.refresh();
}

const lookState = { look: initialLookName };

applyLook(initialLookName);

ui = createControlPanel({
  gui,
  scene,
  renderer,
  camera,
  controls,
  sunDir,
  sunState,
  setSunAngles,
  lighting: baseCtx.lighting,
  post,
  wind,
  modules: baseCtx,
  looks: LOOKS,
  applyLook,
  lookState,
  sim,
  requestScreenshot,
  advancedFolder,
  statsFolder,
});

// ---- H key toggles the GUI (starts visible) ----
let guiVisible = true;
window.addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') {
    guiVisible = !guiVisible;
    if (guiVisible) gui.show(); else gui.hide();
  }
  if (e.key === 'l' || e.key === 'L') {
    const order = ['golden', 'natural', 'moody'];
    const next = order[(order.indexOf(lookState.look) + 1) % order.length];
    lookState.look = next;
    applyLook(next);
    ui?.refresh();
  }
  if (e.key === 'n' || e.key === 'N') dayNight.toggleNight();
});

// ---- Resize ----
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  post.setSize(window.innerWidth, window.innerHeight);
});

// ---- Render loop ----
const timer = new THREE.Timer();
let frames = 0;
let statsAccum = 0;

function animate(timestamp) {
  requestAnimationFrame(animate);
  renderer.info.reset();
  timer.update(timestamp);
  const rawDt = timer.getDelta();
  const dt = sim.paused ? 0 : Math.min(rawDt, 0.05) * sim.timeScale;
  simTime += dt;

  controls.update();
  wind.update(simTime);
  for (const update of updateFns) update(dt, simTime);
  dayNight.update(dt);

  post.render(dt);

  if (screenshotPending) {
    screenshotPending = false;
    const url = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `sakura-river-park-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  frames++;
  statsAccum += rawDt;
  if (statsAccum >= 0.5) {
    stats.fps = Math.round((frames / statsAccum) * 10) / 10;
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    window.__stats = {
      fps: stats.fps,
      calls: stats.calls,
      triangles: stats.triangles,
    };
    frames = 0;
    statsAccum = 0;
  }
}
requestAnimationFrame(animate);
