// Shared GLSL helpers (valid GLSL ES 3.0 / WebGL2)

export const POND_SDF_GLSL = `
float pondSdf(vec2 p) {
  vec2 c1 = vec2(-3.0, 3.2);
  vec2 r = vec2(6.8, 4.6);
  vec2 d = (p - c1) / r;
  float e = (length(d) - 1.0) * 4.5;
  vec2 a = vec2(-4.4, 1.8);
  vec2 b = vec2(-6.3, -1.9);
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  float arm = length(p - (a + ab * t)) - 1.3;
  return min(e, arm);
}
`;

export const CAUSTIC_GLSL = `
float causticPattern(vec2 p, float time) {
  float t = time * 0.55;
  vec2 q = p * 1.6 + vec2(sin(t * 0.7 + p.y * 0.9), cos(t * 0.6 + p.x * 0.8));
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 pq = vec2(q.x + fi * 1.7, q.y + fi * 0.6);
    float s = sin(pq.x * 2.2 + t * 1.4) * sin(pq.y * 2.2 - t * 1.1);
    c += 1.0 - abs(s);
  }
  c /= 3.0;
  c = pow(c, 3.5) * 2.2;
  return clamp(c, 0.0, 1.0);
}
`;

export const NOISE_GLSL = `
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.1;
    a *= 0.5;
  }
  return v;
}
`;
