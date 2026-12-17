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

// Guard for instant tooltip leave: plain hover tooltips never reintroduce grace/exit/travel delays,
// `claimTooltip` always sweeps every prior active holder, and drag owners dismiss tooltips at gesture start.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TOOLTIP_EXIT_MS,
  TOOLTIP_GRACE_MS,
  TOOLTIP_TRAVEL_MS,
  activeTooltipCount,
  claimTooltip,
  dismissTooltip,
  forgetTooltip,
  resetTooltipsForTests,
} from '../tooltipWarmth.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

describe('Tooltip non-lingering & drag-suppression guard (`[tooltip instant leave]`)', () => {
  afterEach(() => {
    resetTooltipsForTests();
  });

  it('pins plain tooltip grace, exit fade, and travel durations to 0ms', () => {
    expect(TOOLTIP_GRACE_MS).toBe(0);
    expect(TOOLTIP_EXIT_MS).toBe(0);
    expect(TOOLTIP_TRAVEL_MS).toBe(0);
  });

  it('sweeps every prior holder in claimTooltip and dismissTooltip so two tooltips never coexist', () => {
    const d1 = vi.fn();
    const d2 = vi.fn();
    const d3 = vi.fn();
    const t1 = Symbol('t1');
    const t2 = Symbol('t2');
    const t3 = Symbol('t3');

    claimTooltip(t1, d1, () => null);
    expect(activeTooltipCount()).toBe(1);

    claimTooltip(t2, d2, () => null);
    expect(d1).toHaveBeenCalledTimes(1);
    expect(activeTooltipCount()).toBe(1);

    claimTooltip(t3, d3, () => null);
    expect(d2).toHaveBeenCalledTimes(1);
    expect(activeTooltipCount()).toBe(1);

    dismissTooltip();
    expect(d3).toHaveBeenCalledTimes(1);
    expect(activeTooltipCount()).toBe(0);

    forgetTooltip(t3);
    expect(activeTooltipCount()).toBe(0);
  });

  it('keeps drag-start dismissal and pointer-press focus suppression wired in Tooltip and reorder hosts', () => {
    const tooltipSrc = read('ui/tooltip/Tooltip.tsx');
    expect(tooltipSrc).toContain('pointerPressRef');
    expect(tooltipSrc).toContain('buttons: e.buttons');
    expect(tooltipSrc).toContain('onPointerLeave');

    const handoffSrc = read('ui/tooltip/useTooltipHandoff.ts');
    expect(handoffSrc).toContain('openSourceRef');
    expect(handoffSrc).toContain('e.buttons !== 0');

    const groupStackSrc = read('features/fleet/home/HomeGroupStack.tsx');
    expect(groupStackSrc).toContain('dismissTooltip()');

    const metricGridSrc = read('sdk/patterns/metric-grid/MetricGrid.tsx');
    expect(metricGridSrc).toContain('dismissTooltip()');

    const connectedCardsSrc = read('sdk/patterns/connected-cards/ConnectedCards.tsx');
    expect(connectedCardsSrc).toContain('dismissTooltip()');
  });
});
