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

// The welcome shader's fail-soft switch: the shader only when WebGL works, the program
// compiles, the context lives and motion is welcome; otherwise the CSS fields.
import { describe, expect, it } from 'vitest';
import { MESH_MAX_DPR, canUseMeshShader, chooseMeshRenderer } from '../mesh/meshGl.ts';
import { MESH_FRAGMENT, MESH_VERTEX } from '../mesh/meshShader.ts';

describe('chooseMeshRenderer', () => {
  it('draws the shader only when every condition holds', () => {
    expect(chooseMeshRenderer({ reduce: false, webgl: true, failed: false })).toBe('shader');
    expect(chooseMeshRenderer({ reduce: true, webgl: true, failed: false })).toBe('css');
    expect(chooseMeshRenderer({ reduce: false, webgl: false, failed: false })).toBe('css');
    expect(chooseMeshRenderer({ reduce: false, webgl: true, failed: true })).toBe('css');
  });

  it('finds no WebGL in jsdom, so every unit test takes the CSS fallback', () => {
    expect(canUseMeshShader()).toBe(false);
  });

  it('caps the drawing buffer at 1.5x', () => {
    expect(MESH_MAX_DPR).toBe(1.5);
  });
});

describe('the shader source', () => {
  it('is one full-screen pass that writes premultiplied colour and holds no CSS colour literal', () => {
    expect(MESH_VERTEX).toMatch(/attribute vec2 a_position/);
    expect(MESH_FRAGMENT).toMatch(/gl_FragColor = vec4\([^;]*\* alpha, alpha\)/);
    expect(`${MESH_VERTEX}${MESH_FRAGMENT}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/);
  });
});
