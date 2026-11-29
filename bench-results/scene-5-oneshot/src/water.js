import * as THREE from 'three';
import { POND_SDF_GLSL, CAUSTIC_GLSL, NOISE_GLSL } from './shaders/chunks.js';

export function createWater() {
  const geometry = new THREE.PlaneGeometry(19.6, 19.6, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uShallow: { value: new THREE.Color('#4FD1D9') },
    uDeep: { value: new THREE.Color('#1B7F8C') },
    uSky: { value: new THREE.Color('#cfe4ee') },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.8, -0.5).normalize() }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform vec3 uShallow, uDeep, uSky, uSunDir;
      ${POND_SDF_GLSL}
      ${NOISE_GLSL}
      ${CAUSTIC_GLSL}
      void main() {
        float sdf = pondSdf(vWorldPos.xz);
        if (sdf > 0.30) discard;

        vec2 p = vWorldPos.xz;
        float n1 = vnoise(p * 3.1 + vec2(uTime * 0.35, uTime * 0.22));
        float n2 = vnoise(p * 6.7 + vec2(-uTime * 0.45, uTime * 0.30) + 11.3);
        float n3 = vnoise(p * 11.5 + vec2(uTime * 0.55, -uTime * 0.38) + 5.1);
        vec3 N = normalize(vec3(
          (n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.12,
          1.0,
          (n2 - 0.5) * 0.35 + (n1 - 0.5) * 0.18
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(V, N), 0.0), 5.0);

        float depth = clamp((-sdf + 0.4) / 2.4, 0.0, 1.0);
        vec3 waterCol = mix(uShallow, uDeep, depth * depth * 0.9 + depth * 0.1);

        float caust = causticPattern(p * 1.4, uTime * 1.3);
        waterCol += vec3(0.35, 0.5, 0.5) * caust * 0.32 * (1.0 - depth * 0.5);

        vec3 col = mix(waterCol, uSky, clamp(fres, 0.0, 0.85));

        vec3 H = normalize(V + uSunDir);
        float spec = pow(max(dot(N, H), 0.0), 90.0);
        col += vec3(1.0, 0.97, 0.9) * spec * 1.4;

        float edge = smoothstep(0.30, 0.02, sdf);
        float alpha = 0.86 * edge + 0.10 * (1.0 - edge);

        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -0.22;
  mesh.renderOrder = 2;
  mesh.receiveShadow = true;

  return { mesh, update(t) { uniforms.uTime.value = t; } };
}
