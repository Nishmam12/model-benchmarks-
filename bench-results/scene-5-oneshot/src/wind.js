import * as THREE from 'three';

// Shared wind state + GLSL chunk (used by grass, blossoms, azalea, petals)
export const windUniforms = {
  uTime: { value: 0 },
  uGust: { value: 0.75 },
  uWindDir: { value: new THREE.Vector3(0.83, 0, 0.55).normalize() }
};

export const WIND_GLSL = `
uniform float uTime;
uniform float uGust;
uniform vec3 uWindDir;
vec2 windBend(vec3 worldPos, float t, float amp, float freq, float phase) {
  float dirLen = length(uWindDir.xz);
  vec2 dir = length(uWindDir.xz) > 0.0001 ? normalize(uWindDir.xz) : vec2(1.0, 0.0);
  float wave = sin(dot(worldPos.xz, dir) * freq - uTime * 1.6 + phase);
  float flutter = sin(uTime * 6.5 + dot(worldPos.xz, vec2(3.3, 2.1)) + phase * 6.0);
  float amp_ = amp * t * t * (0.55 + 0.45 * wave);
  float f = flutter * 0.10 * t * t * uGust;
  vec2 side = vec2(-dir.y, dir.x);
  return dir * amp_ + side * f;
}
`;

// Injects a wind-bend into any mesh that has USE_INSTANCING and a blade-like uv channel.
export function injectWind(mat, { amp = 0.15, freq = 0.55, timeScale = 1.0 } = {}) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = `
      uniform float uTime;
      uniform float uGust;
      uniform vec3 uWindDir;
      attribute float aRand;
      varying float vRand;
      varying vec2 vBladeUv;
      ${WIND_GLSL}
    ` + shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec2 vBladeUv; varying float vRand;')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vRand = aRand;
        vBladeUv = uv;
        #ifdef USE_INSTANCING
          vec3 wpos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vec3 wpos = transformed;
        #endif
        float bladeT = clamp(uv.y, 0.0, 1.0);
        vec2 bend = windBend(wpos, bladeT, ${amp.toFixed(3)}, ${freq.toFixed(3)}, vRand * 6.2831);
        transformed.x += bend.x;
        transformed.z += bend.y;
      `);
  };
  mat.customProgramCacheKey = () => 'wind_' + amp + '_' + freq + '_' + timeScale;
  return mat;
}
