// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * The welcome's backdrop as one fragment shader: the veil, the four corner fields of the UI kit glow-blue mesh, the pointer's pool and
 * sparks, and the post-pick unified radial wipe, in one pass over the page. GLSL ES 1.00 (WebGL1 and WebGL2 both take it).
 *
 * 1. The veil: the page's surface, whole inside 62% of a 760 x 560px-radius ellipse at the window's centre, then down to
 *    its strength (88%, 92% in dark) at the ellipse's edge and beyond.
 * 2. The four corner fields in the CSS fallback's paint order and profile.
 * 3. The pool: a soft light in the mesh's accent stop following the damped pointer.
 * 4. The pointer bokeh dots (soft glowing circles on an 8px grid) in accent-fixed while the pointer moves and
 *    for 1.4s after.
 * 5. The unified gradient wipe: sweeps upward from the bottom edge on the exact same radial wave geometry as
 *    `.acc-load-reveal` underneath it, infusing its crest with `u_pool` as it dissolves into the glow-blue ink-tinting ring.
 */

export const MESH_VERTEX = /* glsl */ `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

export const MESH_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec2 u_res;       // drawing buffer, px
uniform float u_dpr;      // buffer px per CSS px
uniform float u_time;     // wall clock, s (only the sparks read it, while they show)
uniform vec4 u_field[4];  // sRGB colour and strength: top left, top right, bottom right, bottom left
uniform vec4 u_veil;      // the page's surface (sRGB) and the veil's strength at its edge
uniform vec3 u_pool;      // the pool's colour, sRGB
uniform vec4 u_spark;     // accent-fixed (sRGB) and the sparks' opacity
uniform float u_poolPeak; // the pool's coverage at full strength
uniform float u_in;       // the backdrop's entrance fade, 0 -> 1
uniform vec4 u_ptr;       // pool centre x, y (buffer px), pool strength, wake
uniform vec2 u_ptrVel;    // pool velocity, buffer px/s
uniform float u_reveal;   // the sparks' reveal radius round the pointer, CSS px
uniform vec4 u_wipe;      // wave centre x, y, r100 (buffer px), crest strength; r100 < 0 is off

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float profile(float t) {
  if (t >= 1.0) return 0.0;
  if (t < 0.34) return mix(1.0, 0.72, t / 0.34);
  if (t < 0.60) return mix(0.72, 0.38, (t - 0.34) / 0.26);
  if (t < 0.82) return mix(0.38, 0.12, (t - 0.60) / 0.22);
  return mix(0.12, 0.0, (t - 0.82) / 0.18);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 css = px / u_dpr;
  vec2 win = u_res / u_dpr;
  float sMin = min(u_res.x, u_res.y);

  // 1. The veil (premultiplied).
  float tv = length((css - 0.5 * win) / vec2(760.0, 560.0));
  float va = mix(1.0, u_veil.a, clamp((tv - 0.62) / 0.38, 0.0, 1.0));
  vec3 C = u_veil.rgb * va;
  float A = va;

  // The pointer's light, wide and soft: the pool (3) takes its shape.
  vec2 dp = (px - u_ptr.xy) / sMin;
  float pd2 = dot(dp, dp);
  float shape = 0.55 * exp(-pd2 / 0.045) + 0.45 * exp(-pd2 / 0.16);

  // 2. The fields, "over", in the fallback's paint order.
  vec2 rad = vec2(0.75, 0.7) * win;
  vec2 corner[4];
  corner[0] = vec2(0.0, 0.0);
  corner[1] = vec2(win.x, 0.0);
  corner[2] = win;
  corner[3] = vec2(0.0, win.y);
  for (int i = 0; i < 4; i++) {
    float pr = profile(length((css - corner[i]) / rad));
    float a = min(u_field[i].a * pr, 1.0);
    C = u_field[i].rgb * a + C * (1.0 - a);
    A = a + A * (1.0 - a);
  }

  // 3. The pool: more coverage of the accent stop round the damped pointer.
  float ap = u_poolPeak * u_ptr.z * shape;
  C = u_pool * ap + C * (1.0 - ap);
  A = ap + A * (1.0 - ap);

  // 4. The sparks, round the pointer only, in accent-fixed.
  vec2 pc = css - u_ptr.xy / u_dpr;
  float dist = length(pc);
  if (u_ptr.w > 0.002 && dist < u_reveal * 1.6) {
    float ang = atan(pc.y, pc.x);
    vec2 vel = u_ptrVel / u_dpr;
    float spd = min(length(vel) / 900.0, 1.0);
    float dir = atan(vel.y, vel.x + 1e-5);
    float Reff = u_reveal * (1.0 + 0.18 * sin(2.0 * ang - u_time * 0.6) + 0.108 * sin(3.0 * ang + u_time * 0.9) + 0.26 * spd * cos(ang - dir));
    float en = clamp(1.0 - dist / Reff, 0.0, 1.0);
    float vis = en * en * (3.0 - 2.0 * en) * u_ptr.w;
    vec2 drift = vec2(sin(u_time * 1.34 + css.y * 0.012) * 6.0, sin(u_time * 0.8 + css.x * 0.01) * 3.0);
    vec2 g = (css + drift) / 8.0;
    vec2 f = (fract(g) - 0.5) * 8.0;
    vec2 cc = (floor(g) + 0.5) * 8.0 - drift;
    float hgt = 0.5 + 0.28 * sin(cc.x * 0.022 + u_time * 0.4) * cos(cc.y * 0.0198 - u_time * 0.3)
      + 0.16 * sin((cc.x + cc.y) * 0.0132 + u_time * 0.5) + 0.1 * cos((cc.x - cc.y) * 0.0286 - u_time * 0.35);
    float cov = smoothstep(0.0, 1.0, clamp(hgt * 0.9, 0.0, 1.0));
    float size = 5.0 * (0.55 + 0.45 * cov) * (1.0 + 0.5 * vis);
    vec2 sp = f / (0.5 * size);
    float s = length(sp);
    float aa = 3.2 / (size * u_dpr);
    float spark = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, s);
    float sa = clamp(spark * vis * (0.55 + 0.45 * cov) * u_spark.a, 0.0, 1.0);
    C = u_spark.rgb * sa + C * (1.0 - sa);
    A = sa + A * (1.0 - sa);
  }

  // 5. The unified gradient wipe: sweeps upward on the same radial wave as .acc-load-reveal,
  //    infusing the moving crest with the mesh's glow-blue pool as it dissolves into the ink-tinting ring.
  float k = 1.0;
  if (u_wipe.z > 0.0) {
    float rNorm = length(px - u_wipe.xy) / u_wipe.z;
    k = smoothstep(0.062, 0.138, rNorm);
    float crest = sin(3.14159265 * clamp((rNorm - 0.055) / 0.0875, 0.0, 1.0)) * u_wipe.w;
    float boost = 0.55 * crest;
    C = mix(C, u_pool * max(A, 0.92), boost);
    A = max(A, boost);
  }

  float alpha = clamp(A * u_in * k, 0.0, 1.0);
  vec3 col = C / max(A, 1e-4);
  col += (hash12(floor(px)) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}
`;
