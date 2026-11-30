import * as THREE from 'three';

export const wind = {
  uniforms: {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
    uWindStrength: { value: 1.0 }
  },
  update(t) {
    this.uniforms.uTime.value = t;
  },
  sample(x, z, t, out) {
    const dir = this.uniforms.uWindDir.value;
    const strength = this.uniforms.uWindStrength.value;
    const phase = (x * dir.x + z * dir.y) * 0.18 - t * 1.3;
    const gust = 0.55 + 0.45 * Math.sin(phase) * Math.sin(phase * 0.37 + 1.7);
    const turbulence = 0.25 * Math.sin(x * 0.9 + t * 2.3) * Math.cos(z * 0.8 - t * 1.9);
    const w = (gust + turbulence) * strength;
    out.set(dir.x * w, dir.y * w);
    return out;
  }
};

export const windGLSL = `
vec2 windAt(vec3 worldPos) {
  float phase = dot(worldPos.xz, uWindDir) * 0.18 - uTime * 1.3;
  float gust = 0.55 + 0.45 * sin(phase) * sin(phase * 0.37 + 1.7);
  float turbulence = 0.25 * sin(worldPos.x * 0.9 + uTime * 2.3) * cos(worldPos.z * 0.8 - uTime * 1.9);
  return uWindDir * (gust + turbulence) * uWindStrength;
}
`;
