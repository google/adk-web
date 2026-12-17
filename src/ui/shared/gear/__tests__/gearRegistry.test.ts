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
 * The gear registry and its groups: one list per lane, ids
 * unique across lanes, rows by group then `order`, ties in lane order; the Design options submenu is gone.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';
import { ACC_GEAR_GROUPS, ACC_GEAR_LANES, gearRows, gearSections, type GearEntry, type GearGroup } from '../../../../app/gear/index.ts';

const hasInternal = fs.existsSync(path.join(SRC, '_internal', 'gear.ts'));

const Row = () => null;
const entry = (id: string, order: number, group: GearGroup = 'demo'): GearEntry => ({ id, group, order, Row });

describe('gear registry', () => {
  it('has one list per ux-v2 lane', () => {
    expect(ACC_GEAR_LANES).toHaveLength(5);
  });

  it('keeps row ids unique across lanes', () => {
    const ids = ACC_GEAR_LANES.flat().map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts every row in a known group', () => {
    const groups = ACC_GEAR_GROUPS.map((g) => g.id);
    expect(ACC_GEAR_LANES.flat().filter((e) => !groups.includes(e.group)).map((e) => e.id)).toEqual([]);
  });

  it('sorts the menu by group, then by order', () => {
    expect(gearRows().map((e) => e.id)).toEqual(
      hasInternal
        ? ['sample-fleet', 'show-onboarding', 'theme', 'create-view', 'read-only', 'sign-out']
        : ['theme', 'create-view', 'sign-out'],
    );
  });

  it('keeps the demo rows on the menu and ends with the app’s own settings, with no Design options submenu', () => {
    expect(gearSections().map((s) => [s.id, Boolean(s.hairline)])).toEqual(
      hasInternal
        ? [
            ['demo', false],
            ['app', true],
          ]
        : [['app', true]],
    );
    expect(ACC_GEAR_GROUPS.map((g) => g.id)).toEqual(['demo', 'app']);
  });

  it('drops a group with no rows', () => {
    expect(gearSections([[entry('a', 100, 'app')]]).map((s) => s.id)).toEqual(['app']);
  });

  it('keeps lane order on ties (a stable sort)', () => {
    const lanes = [[entry('a', 300), entry('b', 100)], [entry('c', 300)], [entry('d', 100)]];
    expect(gearRows(lanes).map((e) => e.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('opens every popout through AccGearPopoutRow, never a MenuItem popout that covers the menu', () => {
    const rowFiles = sourcePaths(
      [
        path.join(SRC, 'app/gear'),
        path.join(SRC, 'ui/shared/gear'),
        ...(hasInternal ? [path.join(SRC, '_internal/gear')] : []),
      ],
      { ext: /\.tsx$/ },
    );
    expect(rowFiles.length).toBeGreaterThanOrEqual(hasInternal ? 4 : 3);
    const offenders = rowFiles.filter((abs) => /\bsubMenuType\b|\bsubMenuContent\b/.test(readSource(abs)));
    expect(offenders.map((abs) => path.relative(SRC, abs))).toEqual([]);
  });
});
