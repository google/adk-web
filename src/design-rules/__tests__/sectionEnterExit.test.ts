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

// Guards `[section enter exit]` (`../rules/section-enter-exit.md`): a section that leaves or joins a view's stack moves
// on one role, on the compositor's properties only, and the rule keeps the designer's words. The behavior itself is tested on
// the stack (`features/fleet/home/__tests__/sectionEnterExit.test.tsx`).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC } from '../../../test/sourceIndex.ts';
import { ACC_ACCORDION, ACC_SECTION_ROOM, sectionRoomMs } from '../../ui/shared/canvasMotion.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(SRC, rel), 'utf8');

describe('[section enter exit]', () => {
  it("starts from the fold's open clock, stays within 450ms, and grows with the travel", () => {
    expect(ACC_SECTION_ROOM.minMs).toBe(Math.round(Number(ACC_ACCORDION.duration) * 1000));
    expect(ACC_SECTION_ROOM.maxMs).toBeLessThanOrEqual(450);
    expect(sectionRoomMs(0)).toBe(ACC_SECTION_ROOM.minMs);
    expect(sectionRoomMs(673)).toBeGreaterThan(sectionRoomMs(100));
    expect(sectionRoomMs(5000)).toBe(ACC_SECTION_ROOM.maxMs);
    expect(sectionRoomMs(-673)).toBe(sectionRoomMs(673));
  });

  it('moves on the symmetric ease-in-out, the curve for content on screen moving to a new place', () => {
    expect(ACC_SECTION_ROOM.easing).toBe('cubic-bezier(0.45, 0, 0.55, 1)');
  });

  it('animates only transform and opacity, and never a height, in the movement', () => {
    const source = read('features/fleet/home/sectionRoom.ts');
    const keyframes = [...source.matchAll(/\.animate\(\s*\[([\s\S]*?)\]\s*,/g)].map((m) => m[1]);
    expect(keyframes.length).toBeGreaterThanOrEqual(5);
    for (const frames of keyframes) {
      const props = [...frames.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
      expect(props.every((p) => p === 'transform' || p === 'opacity'), frames).toBe(true);
    }
    expect(source).not.toMatch(/style\.height\s*=/);
    expect(source).not.toMatch(/scrollTop\s*[+-]?=/);
  });

  it('is played by the one stack, and requested from the delete owner', () => {
    expect(read('features/fleet/home/HomeGroupStack.tsx')).toContain('<StackMotion');
    const del = read('platform/views/sectionDelete.tsx');
    expect(del).toContain('requestSectionExit(viewId, id)');
    expect(del).toContain('requestSectionEnter(viewId, d.id)');
  });
});
