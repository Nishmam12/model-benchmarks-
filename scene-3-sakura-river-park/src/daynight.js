import * as THREE from 'three';

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

function smooth(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, k) {
  return a + (b - a) * k;
}

export function computeDayNight(hour, base) {
  const h = ((hour % 24) + 24) % 24;
  const elMax = base.sunEl * Math.SQRT2;
  const sunElev = elMax * Math.sin(Math.PI * (h - 6) / 12);
  const sunAz = base.sunAz + 15 * (h - 15);
  const moonElev = -sunElev * 35 / elMax;
  const moonAz = sunAz + 180;
  const isMoon = sunElev < 0;
  const lightAz = isMoon ? moonAz : sunAz;
  const lightEl = Math.max(isMoon ? moonElev : sunElev, 10);
  const dayF = smooth(-6, 6, sunElev);
  const night = 1 - dayF;
  const dusk = 1 - smooth(0, 14, Math.abs(sunElev));

  const sunColor = isMoon
    ? new THREE.Color(0xA9BEFF)
    : new THREE.Color(base.sunColor).lerp(new THREE.Color(0xFF9A5A), 0.8 * dusk);

  const sunIntensity = isMoon
    ? 0.6 * smooth(0, 10, moonElev)
    : base.sun * smooth(0, 10, sunElev);

  const hemiSky = new THREE.Color(0x3A4C7A)
    .lerp(new THREE.Color(base.hemiSky), dayF)
    .lerp(new THREE.Color(0xFFB58A), 0.4 * dusk);
  const hemiGround = new THREE.Color(0x1A1F2A).lerp(new THREE.Color(base.hemiGround), dayF);
  const hemiIntensity = lerp(0.55, base.hemi, dayF);
  const env = lerp(0.12, base.env, dayF);

  const bg = new THREE.Color().setRGB(0.035, 0.05, 0.10)
    .lerp(new THREE.Color().setRGB(...base.bg), dayF)
    .lerp(new THREE.Color().setRGB(0.98, 0.62, 0.45), 0.35 * dusk);

  const bloom = lerp(base.bloom, 0.9, night);
  const bloomThreshold = lerp(base.bloomThreshold, 0.5, night);
  const vignette = lerp(base.vignette, 0.42, night);

  return {
    hour: h,
    sunElev,
    isMoon,
    lightAz,
    lightEl,
    dayF,
    night,
    dusk,
    sunColor,
    sunIntensity,
    hemiSky,
    hemiGround,
    hemiIntensity,
    env,
    bg,
    bloom,
    bloomThreshold,
    vignette,
  };
}

export function lampLevel(lampState, master, night) {
  if (!master.on || !lampState.on) return 0;
  return master.brightness * lampState.brightness * (master.auto ? 0.25 + 0.75 * night : 1);
}

export function createDayNight({ scene, lighting, post, setSunAngles, gui, lamps, base }) {
  const params = { hour: 15, cycle: false, dayLength: 4 };
  const master = { on: true, brightness: 1, auto: true };
  const lampStates = lamps.map((lamp) => ({ on: true, brightness: 1, color: lamp.color }));
  let currentBase = base;
  let dirty = true;
  let lastNight = 0;

  function applyLamps() {
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      const state = lampStates[i];
      const k = lampLevel(state, master, lastNight);
      lamp.light.color.set(state.color);
      lamp.light.intensity = lamp.intensity * k;
      for (const m of lamp.glow) {
        m.emissive.set(state.color);
        m.emissiveIntensity = lamp.emissive * k;
      }
    }
  }

  function apply() {
    const d = computeDayNight(params.hour, currentBase);
    setSunAngles(d.lightAz, d.lightEl);
    lighting.sun.color.copy(d.sunColor);
    lighting.sun.intensity = d.sunIntensity;
    lighting.hemi.color.copy(d.hemiSky);
    lighting.hemi.groundColor.copy(d.hemiGround);
    lighting.hemi.intensity = d.hemiIntensity;
    scene.environmentIntensity = d.env;
    scene.background.copy(d.bg);
    if (scene.fog) scene.fog.color.copy(d.bg);
    post.effects.bloom.intensity = d.bloom;
    post.effects.bloom.luminanceMaterial.threshold = d.bloomThreshold;
    post.effects.vignette.darkness = d.vignette;
    lastNight = d.night;
    applyLamps();
  }

  function setBase(look) {
    currentBase = look;
    dirty = true;
  }

  function setHour(h) {
    params.hour = h;
    dirty = true;
  }

  function update(dt) {
    if (params.cycle && dt > 0) {
      params.hour = (params.hour + dt * 24 / (params.dayLength * 60)) % 24;
      dirty = true;
    }
    if (dirty) {
      dirty = false;
      apply();
    }
  }

  function toggleNight() {
    setHour(lastNight > 0.5 ? 15 : 22);
  }

  // ---- GUI ----
  const timeFolder = gui.addFolder('Time of day');
  timeFolder.add(params, 'hour', 0, 24, 0.05).name('Hour').listen().onChange(() => { dirty = true; });
  timeFolder.add(params, 'cycle').name('Auto cycle');
  timeFolder.add(params, 'dayLength', 0.5, 20, 0.5).name('Day length (min)');

  const timeButtons = {
    Dawn: () => setHour(6.5),
    Noon: () => setHour(12),
    Afternoon: () => setHour(15),
    Dusk: () => setHour(18.3),
    Night: () => setHour(22),
  };
  for (const label of Object.keys(timeButtons)) {
    timeFolder.add(timeButtons, label).name(label);
  }

  const lampFolder = gui.addFolder('Lanterns');
  lampFolder.add(master, 'on').name('All on').onChange(applyLamps);
  lampFolder.add(master, 'brightness', 0, 3, 0.05).name('Master brightness').onChange(applyLamps);
  lampFolder.add(master, 'auto').name('Auto (brighter at night)').onChange(applyLamps);

  for (let i = 0; i < lamps.length; i++) {
    const lamp = lamps[i];
    const state = lampStates[i];
    const sub = lampFolder.addFolder(lamp.name);
    sub.add(state, 'on').name('On').onChange(applyLamps);
    sub.add(state, 'brightness', 0, 3, 0.05).name('Brightness').onChange(applyLamps);
    sub.addColor(state, 'color').name('Colour').onChange(applyLamps);
    sub.close();
  }

  return { update, setBase, setHour, toggleNight, params, master };
}
