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

// `physicsFrom: 'lift'` (the Key metrics grid's lean): the lean reads the pointer's speed from the first
// move, the point where the slop was passed, so the slop's own travel never shows as a lean. The default reads it from
// the press, as every other reorder site does.
import { afterEach, describe, expect, it } from 'vitest';
import { bindDragPreview } from '../dragPreview.ts';

const frames = (n: number) =>
  new Promise<void>((resolve) => {
    let left = n;
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
const rotation = (el: HTMLElement) => Math.abs(parseFloat(/rotate\((-?[\d.e-]+)deg\)/.exec(el.style.transform)?.[1] ?? '0'));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('bindDragPreview physicsFrom', () => {
  for (const from of ['press', 'lift'] as const)
    it(`${from}: ${from === 'press' ? 'the slop’s travel leans the ghost' : 'the ghost starts upright at the lift'}`, async () => {
      const ghost = document.createElement('div');
      ghost.style.width = '300px';
      ghost.style.height = '150px';
      document.body.append(ghost);
      const preview = bindDragPreview(ghost, { x: 100, y: 50 }, { adopt: true, physics: true, physicsFrom: from, origin: new DOMRect(0, 0, 300, 150) });
      // The slop is passed 10px on, at once; the pointer then holds still.
      preview.move(110, 50);
      await frames(3);
      if (from === 'press') expect(rotation(ghost)).toBeGreaterThan(0.01);
      else expect(rotation(ghost)).toBeLessThan(0.01);
      preview.remove();
    });
});
