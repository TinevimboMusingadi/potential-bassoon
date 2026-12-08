/**
 * The Orb shader (PLAN-PRODUCT §3.1).
 * One full-canvas quad; the sphere is analytic (no raymarch), so it is cheap enough for phones:
 *  - silhouette displaced by simplex noise (breath + audio ripple)
 *  - reconstructed sphere normal → low-frequency domain-warped flow + drifting light pools mixing the 3 palette stops
 *  - inner swirl (thinking), fresnel rim, soft specular, faked bloom halo outside the sphere
 *  - listening level ring and orbiting particles (thinking), all in-shader
 * Output is premultiplied alpha on a transparent canvas, so it sits on any background (light or dark).
 */
export const orbVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const orbFragment = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform float uPx;        // 1 canvas pixel in p-space ([-1,1])
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform float uLevel;     // smoothed audio level 0..1
uniform float uRadius;    // sphere radius in p-space
uniform float uSwirl;     // inner swirl speed
uniform float uRipple;    // surface ripple amount
uniform float uGlow;      // halo intensity
uniform float uSat;       // saturation
uniform float uFlash;     // success flash
uniform float uRing;      // listening ring
uniform float uParticles; // thinking particles
uniform float uLight;     // 1 = light theme
uniform float uSeed;

// --- Ashima / Stefan Gustavson 3D simplex noise (MIT) ---
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float t = uTime + uSeed * 17.0;
  float d = length(p);
  float ang = atan(p.y, p.x);
  vec2 dir = vec2(cos(ang), sin(ang));

  // --- silhouette: slow organic wobble + audio ripple ---
  float wob = snoise(vec3(dir * 0.9, t * 0.22)) * (0.012 + 0.016 * uRipple);
  float rip = snoise(vec3(dir * 2.2, t * 1.6)) * uLevel * (0.03 + 0.05 * uRipple);
  float R = uRadius * (1.0 + wob + rip);
  float aa = uPx * 1.25;
  float inside = 1.0 - smoothstep(R - aa, R + aa, d);

  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (d < R + aa * 2.0) {
    vec2 q = p / R;
    float qq = min(dot(q, q), 1.0);
    float z = sqrt(1.0 - qq);
    vec3 N = normalize(vec3(q, z));

    // inner swirl: twist the sampling space more toward the core
    float twist = (1.0 - qq) * (0.35 + 2.2 * uSwirl);
    vec2 sq = rot(t * (0.08 + uSwirl * 0.9) + twist) * q;
    vec3 sp = vec3(sq, z * 0.6);

    // low-frequency, domain-warped flow: soft and liquid, never noisy
    float f1 = snoise(sp * 0.85 + vec3(0.0, 0.0, t * 0.09));
    float f2 = snoise(sp * 1.3 + vec3(f1 * 0.9, -f1 * 0.6, t * 0.13 + uLevel * 0.5));

    // diagonal gradient: amber top-left → magenta → violet bottom-right, warped by the flow
    float g = clamp(0.5 + 0.42 * (q.x * 0.55 - q.y * 0.75) + 0.32 * f1, 0.0, 1.0);
    vec3 base = mix(uA, uB, smoothstep(0.05, 0.6, g));
    base = mix(base, uC, smoothstep(0.45, 0.98, g + 0.18 * f2));

    // drifting light pools (aurora inside glass)
    vec2 c1 = 0.55 * vec2(sin(t * 0.37 + 1.0), cos(t * 0.29)) * rot(f2 * 0.6);
    vec2 c2 = 0.6 * vec2(cos(t * 0.23 + 2.0), sin(t * 0.31 + 0.5));
    vec2 c3 = 0.5 * vec2(sin(t * 0.41 + 4.0), cos(t * 0.19 + 3.0));
    float b1 = exp(-dot(sq - c1, sq - c1) * 3.2);
    float b2 = exp(-dot(sq - c2, sq - c2) * 2.6);
    float b3 = exp(-dot(sq - c3, sq - c3) * 4.0);
    base = mix(base, mix(uA, vec3(1.0), 0.25), b1 * 0.55);
    base = mix(base, uC, b2 * 0.45);
    base = mix(base, uB * 1.15, b3 * 0.4);

    // soft luminous bands where the flow folds (brighter with voice)
    float band = smoothstep(0.22, 0.0, abs(f2)) * (0.1 + 0.25 * uSwirl + 0.35 * uLevel);

    // emissive shading: lit core, glassy edge
    float fres = pow(1.0 - z, 2.4);
    vec2 hl = q - vec2(-0.34, 0.4);
    float sheen = exp(-dot(hl, hl) * 5.0);
    float spec = exp(-dot(hl * vec2(1.0, 1.3) - vec2(0.02, 0.0), hl * vec2(1.0, 1.3)) * 38.0);

    col = base * (0.78 + 0.32 * z);
    col += mix(uA, vec3(1.0), 0.5) * band;
    col += vec3(1.0, 0.96, 0.95) * sheen * 0.22;
    col = mix(col, mix(uB, uA, 0.4) + 0.3, fres * (0.5 + 0.25 * uGlow));
    col += vec3(1.0) * spec * 0.35;
    // a faint darker equator under the rim keeps it reading as a volume
    col *= 1.0 - 0.18 * smoothstep(0.55, 0.92, length(q - vec2(-0.12, 0.16))) * (1.0 - fres);
    // success flash
    col = mix(col, vec3(1.0, 0.97, 0.85), uFlash * 0.45 * (0.4 + 0.6 * z));
    alpha = inside;
  }

  // --- halo / fake bloom outside the body ---
  float outside = max(d - R, 0.0);
  float halo = (exp(-outside * (7.0 - 2.5 * uGlow)) * (0.2 + 0.55 * uGlow) + exp(-outside * 2.2) * 0.12 * uGlow) * (1.0 - inside);
  halo *= 0.85 + 0.15 * sin(t * 1.3);
  vec3 haloCol = mix(uB, uC, 0.5 + 0.5 * sin(ang + t * 0.35));
  haloCol = mix(haloCol, uA, 0.5 + 0.5 * sin(ang * 2.0 - t * 0.27) * 0.4);
  haloCol = mix(haloCol, vec3(1.0, 0.95, 0.8), uFlash * 0.5);
  float haloA = halo * mix(0.95, 0.7, uLight);

  // --- listening ring: thin line that ripples with the voice ---
  float ringR = R + uRadius * (0.12 + 0.06 * uLevel);
  float rr = ringR + snoise(vec3(dir * 3.0, t * 2.2)) * uRadius * 0.04 * uLevel;
  float ring = (1.0 - smoothstep(0.0, aa * 1.2 + 0.006, abs(d - rr))) * uRing * 0.9;
  ring += exp(-abs(d - rr) * 60.0) * uRing * 0.25;
  float sweep = 0.55 + 0.45 * sin(ang * 1.0 - t * 2.4);
  ring *= mix(0.35, 1.0, sweep);
  vec3 ringCol = mix(uC, vec3(1.0), 0.45);

  // --- orbiting particles (thinking) ---
  float parts = 0.0;
  if (uParticles > 0.001) {
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float spd = 1.1 + 0.23 * fi;
      float a = t * spd * (mod(fi, 2.0) < 1.0 ? 1.0 : -0.8) + fi * 2.399;
      float orbitR = uRadius * (1.16 + 0.1 * sin(fi * 1.7 + t * 0.6));
      float tilt = 0.32 + 0.12 * sin(fi * 0.9);
      vec3 o = vec3(cos(a), sin(a) * tilt, sin(a));
      o.xy = rot(fi * 0.7) * o.xy;
      vec2 pp = o.xy * orbitR;
      float front = step(0.0, o.z) + (1.0 - step(0.0, o.z)) * (1.0 - inside);
      float dd = length(p - pp);
      parts += exp(-dd * dd / (uPx * uPx * 9.0 + 0.00012)) * front * (0.6 + 0.4 * o.z);
    }
    parts *= uParticles;
  }

  // compose (premultiplied)
  vec3 outC = col * alpha;
  float outA = alpha;
  outC += haloCol * haloA * (1.0 - outA);
  outA += haloA * (1.0 - outA);
  outC += ringCol * ring * (1.0 - alpha * 0.6);
  outA = max(outA, ring);
  outC += vec3(1.0, 0.96, 0.92) * parts;
  outA = max(outA, min(parts, 1.0));

  // fade everything to zero before the canvas edge (no visible square)
  float edge = 1.0 - smoothstep(0.78, 0.99, d);
  outC *= edge;
  outA *= edge;

  // saturation (error / offline)
  float lum = dot(outC, vec3(0.299, 0.587, 0.114));
  outC = mix(vec3(lum), outC, uSat);

  gl_FragColor = vec4(min(outC, vec3(outA)), outA);
}
`;
