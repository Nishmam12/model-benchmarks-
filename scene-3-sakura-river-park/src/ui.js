// Scene control panel for the sakura river park scene.
// Built on top of the shared lil-gui instance.

const DEG = Math.PI / 180;

export function createControlPanel(opts) {
  const {
    gui,
    scene,
    renderer,
    camera,
    controls,
    sunDir,
    sunState,
    setSunAngles,
    lighting,
    post,
    wind,
    modules,
    looks,
    applyLook,
    lookState,
    sim,
    requestScreenshot,
    advancedFolder,
    statsFolder,
  } = opts;

  // ---- Styles (injected once) ----
  if (!document.getElementById('scene-ui-style')) {
    const style = document.createElement('style');
    style.id = 'scene-ui-style';
    style.textContent = `
      .lil-gui.root {
        position: fixed;
        top: 0;
        right: 0;
        width: 340px;
        max-height: 100vh;
        overflow-y: auto;
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        z-index: 1000;
      }
      .lil-gui {
        --background-color: rgba(18, 20, 26, 0.82);
        --widget-color: rgba(255, 255, 255, 0.10);
        --hover-color: rgba(255, 255, 255, 0.16);
        --focus-color: rgba(244, 151, 184, 0.35);
        --number-color: #F7A9C4;
        --string-color: #A8E6CF;
        --title-background-color: rgba(216, 67, 47, 0.85);
        --title-text-color: #ffffff;
        --font-size: 12px;
        --widget-height: 22px;
        --padding: 6px;
        --name-width: 42%;
      }
    `;
    document.head.appendChild(style);
  }

  gui.title('Scene Controls');

  // ---- a) Look ----
  const lookFolder = gui.addFolder('Look');
  lookFolder
    .add(lookState, 'look', Object.keys(looks))
    .name('Look')
    .onChange((v) => applyLook(v));
  const resetLookBtn = {
    resetLook: () => applyLook(lookState.look),
  };
  lookFolder.add(resetLookBtn, 'resetLook').name('Reset look');

  // ---- b) Sun ----
  const sunFolder = gui.addFolder('Sun');
  sunFolder
    .add(sunState, 'azimuth', 0, 360, 1)
    .name('Azimuth')
    .onChange(() => setSunAngles(sunState.azimuth, sunState.elevation));
  sunFolder
    .add(sunState, 'elevation', 5, 85, 1)
    .name('Elevation')
    .onChange(() => setSunAngles(sunState.azimuth, sunState.elevation));
  sunFolder.add(lighting.sun, 'intensity', 0, 8, 0.05).name('Intensity');
  sunFolder.addColor(lighting.sun, 'color').name('Colour');
  sunFolder.add(lighting.sun, 'castShadow').name('Shadows');

  // ---- c) Sky & Ambient ----
  const skyFolder = gui.addFolder('Sky & Ambient');
  skyFolder.add(lighting.hemi, 'intensity', 0, 2, 0.01).name('Hemisphere intensity');
  skyFolder.addColor(lighting.hemi, 'color').name('Sky colour');
  skyFolder.addColor(lighting.hemi, 'groundColor').name('Ground bounce');
  skyFolder.add(scene, 'environmentIntensity', 0, 2, 0.01).name('Environment');
  skyFolder.addColor(scene, 'background').name('Background colour');
  const fog = scene.fog;
  if (fog) {
    const fogState = { fog: true };
    skyFolder.add(fogState, 'fog').name('Fog').onChange((v) => {
      scene.fog = v ? fog : null;
    });
    skyFolder.add(fog, 'near', 10, 200, 1).name('Fog near');
    skyFolder.add(fog, 'far', 50, 400, 1).name('Fog far');
  }

  // ---- d) Post FX ----
  const { ssao, bloom, brightnessContrast, hueSaturation, vignette } = post.effects;
  const postFolder = gui.addFolder('Post FX');
  postFolder.add(bloom, 'intensity', 0, 2, 0.01).name('Bloom intensity');
  const bloomThreshold = {
    get threshold() { return bloom.luminanceMaterial.threshold; },
    set threshold(v) { bloom.luminanceMaterial.threshold = v; },
  };
  postFolder
    .add(bloomThreshold, 'threshold', 0, 2, 0.01)
    .name('Bloom threshold');
  postFolder.add(vignette, 'darkness', 0, 1, 0.01).name('Vignette');
  if (ssao) postFolder.add(ssao, 'intensity', 0, 3, 0.05).name('SSAO');
  postFolder.add(brightnessContrast, 'brightness', -0.3, 0.3, 0.01).name('Brightness');
  postFolder.add(brightnessContrast, 'contrast', -0.3, 0.1, 0.01).name('Contrast');
  postFolder.add(hueSaturation, 'saturation', -0.5, 0.5, 0.01).name('Saturation');

  // ---- e) Wind ----
  const windFolder = gui.addFolder('Wind');
  windFolder.add(wind.uniforms.uWindStrength, 'value', 0, 3, 0.01).name('Strength');
  const windDir0 = wind.uniforms.uWindDir.value;
  const windParams = {
    direction: Math.round(((Math.atan2(windDir0.x, windDir0.y) / DEG) + 360) % 360),
  };
  windFolder
    .add(windParams, 'direction', 0, 360, 1)
    .name('Direction')
    .onChange((v) => {
      const a = v * DEG;
      wind.uniforms.uWindDir.value.set(Math.sin(a), Math.cos(a));
    });

  // ---- f) Animation ----
  const animFolder = gui.addFolder('Animation');
  animFolder.add(sim, 'paused').name('Pause');
  animFolder.add(sim, 'timeScale', 0, 2, 0.05).name('Time scale');

  // ---- g) Camera ----
  const camFolder = gui.addFolder('Camera');
  camFolder.add(controls, 'autoRotate').name('Auto-rotate');
  camFolder.add(controls, 'autoRotateSpeed', 0, 5, 0.1).name('Rotate speed');
  const fovParams = { fov: camera.fov };
  const fovCtrl = camFolder
    .add(fovParams, 'fov', 10, 45, 0.5)
    .name('FOV')
    .onChange((v) => {
      camera.fov = v;
      camera.updateProjectionMatrix();
    });
  const resetViewBtn = {
    resetView: () => {
      camera.position.set(-35.53, 22.97, 35.53);
      controls.target.set(0, 0.6, 0);
      camera.fov = 20;
      camera.updateProjectionMatrix();
      controls.update();
      fovParams.fov = 20;
      fovCtrl.updateDisplay();
    },
  };
  camFolder.add(resetViewBtn, 'resetView').name('Reset view');

  // ---- h) Objects ----
  const objFolder = gui.addFolder('Objects');
  const moduleEntries = [
    ['Trees', modules?.trees],
    ['Grass', modules?.grass],
    ['Water', modules?.water],
    ['Bridge', modules?.bridge],
    ['Promenade', modules?.promenade],
    ['Furniture', modules?.furniture],
    ['Props', modules?.props],
    ['Petals', modules?.petals],
  ];
  for (const [name, mod] of moduleEntries) {
    const obj = mod?.object;
    if (obj) objFolder.add(obj, 'visible').name(name);
  }

  // ---- i) Capture & Quality ----
  const capFolder = gui.addFolder('Capture & Quality');
  const screenshotBtn = {
    screenshot: () => requestScreenshot(),
  };
  capFolder.add(screenshotBtn, 'screenshot').name('Screenshot (PNG)');
  const qualityOptions = ['low', 'med', 'high'];
  const currentQ = new URLSearchParams(window.location.search).get('q');
  const qParams = { quality: qualityOptions.includes(currentQ) ? currentQ : 'high' };
  capFolder
    .add(qParams, 'quality', qualityOptions)
    .name('Quality')
    .onChange((v) => {
      const params = new URLSearchParams(window.location.search);
      params.set('q', v);
      window.location.search = params.toString();
    });

  // ---- Move Stats + Advanced to the end of the panel; close Advanced ----
  if (statsFolder) gui.$children.appendChild(statsFolder.domElement);
  if (advancedFolder) {
    gui.$children.appendChild(advancedFolder.domElement);
    advancedFolder.close();
  }

  return {
    refresh() {
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    },
  };
}
