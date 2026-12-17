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

// The Playground's chat column beside the canvas: its limits and the width it opens at.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { ADK_CANVAS_READ, ADK_CHAT_READ, canvasDefault, useChatWidth } from '../useChatWidth.ts';

afterEach(cleanup);

describe('useAdkChatWidth', () => {
  it('opens where the thread and the canvas read best, within their minimums', () => {
    const { result, rerender } = renderHook(({ root }) => useChatWidth(root, 28), { initialProps: { root: 1066 } });
    // Short of both reading widths (768 + 640): both shrink in that proportion.
    expect(result.current).toMatchObject({ width: 566, min: 360, max: 638 });
    // Just past them: the column keeps the thread's full measure, the canvas takes the rest.
    rerender({ root: 1464 });
    expect(result.current.width).toBe(768);
    // Wide: the canvas stops at half, the column grows past 768.
    rerender({ root: 2000 });
    expect(result.current).toMatchObject({ width: 986, max: 1572 });
    // Narrow: never under 360, even where the canvas would drop under its 400px.
    rerender({ root: 700 });
    expect(result.current).toMatchObject({ width: 360, max: 360 });
  });

  it('never opens the canvas wider than the column once both read at their measure', () => {
    for (let room = ADK_CHAT_READ + ADK_CANVAS_READ; room <= 4000; room += 50) {
      const canvas = canvasDefault(room);
      expect(canvas).toBeGreaterThanOrEqual(ADK_CANVAS_READ);
      expect(room - canvas).toBeGreaterThanOrEqual(ADK_CHAT_READ);
      expect(canvas).toBeLessThanOrEqual(Math.max(ADK_CANVAS_READ, room / 2));
    }
  });

  it('keeps a set width while the workspace changes, as the rail layout pins it', () => {
    const { result, rerender } = renderHook(({ root }) => useChatWidth(root, 28), { initialProps: { root: 1066 } });
    act(() => result.current.setWidth(result.current.width));
    rerender({ root: 1100 });
    expect(result.current.width).toBe(566);
  });
});
