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

// The float of a card lifted whole is a copy of the card without ids (SVG defs keep theirs) and without
// the corners of its place in a connected group, so it shows the card corner all round.
import { describe, expect, it } from 'vitest';
import { liftedCopyOf } from '../dragLiftCopy.ts';

describe('liftedCopyOf', () => {
  it('copies the card with no ids outside SVG defs and no group corners, and leaves the source alone', () => {
    document.body.innerHTML = `
      <div id="slot" class="flex flex-1">
        <section id="chart" class="rounded-card p-4 rounded-ss-small lg:rounded-ss-card rounded-ee-small">
          <h3 id="chart-title">Errors</h3>
          <svg><defs><linearGradient id="wash"></linearGradient></defs><path fill="url(#wash)"></path></svg>
          <canvas width="20" height="10"></canvas>
        </section>
      </div>`;
    const source = document.getElementById('slot')!;
    const copy = liftedCopyOf(source);
    expect(copy.root.textContent).toContain('Errors');
    expect([...copy.root.querySelectorAll('[id]')].map((el) => el.id)).toEqual(['wash']);
    expect(copy.root.id).toBe('');
    const card = copy.root.querySelector('section')!;
    expect(card.className.split(/\s+/)).toEqual(['rounded-card', 'p-4']);
    expect(copy.root.querySelector('canvas')!.width).toBe(20);
    // The page keeps one of each id, and the card in the page keeps its place's corners.
    expect(document.getElementById('chart')!.className).toContain('rounded-ss-small');
    // The morphs run where the browser animates and do nothing where it can't (no throw).
    expect(() => copy.lift(150, 'ease')).not.toThrow();
    expect(() => copy.land(200, 'ease')).not.toThrow();
  });
});
