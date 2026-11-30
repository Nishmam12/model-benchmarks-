import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export function createTextures(renderer) {
  const cache = new Map();
  const warned = new Set();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const loader = new THREE.TextureLoader();

  function makeNeutral(kind) {
    let r, g, b;
    if (kind === 'normal') { r = 128; g = 128; b = 255; }
    else if (kind === 'map') { r = 180; g = 180; b = 180; }
    else { r = 128; g = 128; b = 128; } // rough / ao / others
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, 1, 1);
    return canvas;
  }

  function loadMap(url, kind, colorSpace, repeat) {
    const tex = loader.load(url, undefined, undefined, () => {
      if (!warned.has(url)) {
        console.warn(`[textures] failed to load ${url}; using neutral 1x1 fallback`);
        warned.add(url);
      }
      tex.image = makeNeutral(kind);
      tex.needsUpdate = true;
    });
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = maxAniso;
    if (colorSpace === THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function pbr(name, repeat = 1) {
    const key = `${name}@${repeat}`;
    if (cache.has(key)) return cache.get(key);
    const base = `/textures/${name}/`;
    const result = {
      map: loadMap(`${base}diff.jpg`, 'map', THREE.SRGBColorSpace, repeat),
      normalMap: loadMap(`${base}nor.jpg`, 'normal', THREE.NoColorSpace, repeat),
      roughnessMap: loadMap(`${base}rough.jpg`, 'rough', THREE.NoColorSpace, repeat),
      aoMap: loadMap(`${base}ao.jpg`, 'ao', THREE.NoColorSpace, repeat)
    };
    cache.set(key, result);
    return result;
  }

  function hdr(url) {
    return new Promise((resolve) => {
      const hdrLoader = new HDRLoader();
      hdrLoader.load(url, (tex) => {
        try {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const env = pmrem.fromEquirectangular(tex).texture;
          tex.dispose();
          pmrem.dispose();
          resolve(env);
        } catch (err) {
          console.warn(`[textures] PMREM failed for ${url}:`, err);
          try { tex.dispose(); } catch { /* ignore */ }
          resolve(null);
        }
      }, undefined, () => {
        console.warn(`[textures] failed to load HDR ${url}`);
        resolve(null);
      });
    });
  }

  return { pbr, hdr };
}
