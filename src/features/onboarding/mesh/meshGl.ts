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
 * Fail-soft WebGL helpers for the welcome shader, adapted from an earlier WebGL
 * engine: one context, one program, one full-screen quad. Every function returns `null` rather than
 * throwing, so a refused context or a shader that fails to compile falls back to the CSS mesh, never a blank modal.
 */

export type GL = WebGLRenderingContext | WebGL2RenderingContext;

/**
 * The drawing buffer's DPR cap. The mesh is soft and the sparks are 5px shapes on an 8px grid, so 1.5 keeps them crisp
 * on a Retina screen at about 56% of the fragments of 2x.
 */
export const MESH_MAX_DPR = 1.5;

const ATTRS: WebGLContextAttributes = {
  alpha: true,
  // The fragment shader writes premultiplied colour, which is what the page compositor expects.
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: 'low-power',
};

/** A WebGL context on `canvas` (WebGL2 first, then WebGL1), or `null`. */
export function createMeshContext(canvas: HTMLCanvasElement): GL | null {
  try {
    return (canvas.getContext('webgl2', ATTRS) as WebGL2RenderingContext | null) ?? (canvas.getContext('webgl', ATTRS) as WebGLRenderingContext | null);
  } catch {
    return null;
  }
}

/** Releases a context at once rather than waiting for garbage collection (browsers cap live contexts at about 16). */
export function loseMeshContext(gl: GL | null): void {
  try {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* already lost */
  }
}

let probed: boolean | null = null;
/**
 * Whether this browser can give the welcome a WebGL context: one throwaway context, released at once, and the answer
 * cached for the page's life. jsdom returns `null` here (`test/setup.ts`), so every unit test takes the CSS fallback.
 */
export function canUseMeshShader(): boolean {
  if (probed !== null) return probed;
  if (typeof document === 'undefined') return (probed = false);
  const gl = createMeshContext(document.createElement('canvas'));
  probed = !!gl;
  loseMeshContext(gl);
  return probed;
}

function compile(gl: GL, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    console.warn('[acc welcome shader] compile failed, using the CSS mesh:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/** Compiles and links the program, or `null` (the caller falls back to the CSS mesh). */
export function createMeshProgram(gl: GL, vs: string, fs: string): WebGLProgram | null {
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  if (!v || !f) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, v);
  gl.attachShader(prog, f);
  gl.linkProgram(prog);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('[acc welcome shader] link failed, using the CSS mesh:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

/** Binds two triangles over clip space to the program's `a_position`, so the fragment shader runs once per pixel. */
export function bindFullscreenQuad(gl: GL, prog: WebGLProgram): WebGLBuffer | null {
  const buf = gl.createBuffer();
  if (!buf) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_position');
  if (loc < 0) return null;
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  return buf;
}

/** Sizes the drawing buffer to the canvas's CSS box at the capped DPR; returns the DPR used. */
export function fitMeshCanvas(canvas: HTMLCanvasElement, gl: GL, cssW: number, cssH: number, maxDpr = MESH_MAX_DPR): number {
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  gl.viewport(0, 0, w, h);
  return dpr;
}

/** Which backdrop the welcome draws: the shader, or the CSS fields (no WebGL, a failed program, a lost context, reduced motion). */
export type MeshRenderer = 'shader' | 'css';
export const chooseMeshRenderer = ({ reduce, webgl, failed }: { reduce: boolean; webgl: boolean; failed: boolean }): MeshRenderer =>
  !reduce && webgl && !failed ? 'shader' : 'css';
