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

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BuilderLifecycleCard, ONB_BUILDER_STAGES } from '../BuilderLifecycleCard.tsx';
import { ONB_EDGE, onbFill, onbInk } from '../onboardPaint.ts';
import type { RingStagePaint } from '../../agent/overview/ring/ringPaint.ts';

afterEach(() => {
  cleanup();
});

const STAGE_PAINTS: readonly RingStagePaint[] = ['soft', 'soft', 'lit', 'hollow'];

/** A segment's fill shape: not a clip path's shape, an edge, the highlight outline or the hover layer. */
const fillOf = (part: Element) =>
  [...part.querySelectorAll('path')].find(
    (p) =>
      p.parentElement?.localName.toLowerCase() !== 'clippath' &&
      !['data-ring-hollow', 'data-ring-outline', 'data-ring-hover'].some((a) => p.hasAttribute(a)),
  );

describe('BuilderLifecycleCard illustration', () => {
  it('draws the 4-stage flywheel with matching paints and label ink on the loop row', () => {
    render(<BuilderLifecycleCard hasAgents />);
    const body = document.querySelector('[data-onb-builder-body]')!;
    expect(ONB_BUILDER_STAGES.map((s) => s.id)).toEqual(['Build', 'Evaluate', 'Ship', 'Operate']);
    ONB_BUILDER_STAGES.forEach(({ id }, i) => {
      const paint = STAGE_PAINTS[i]!;
      const seg = body.querySelector(`[data-ring-segment="${id}"]`)!;
      expect(fillOf(seg)?.getAttribute('fill'), id).toBe(onbFill(paint));
      expect(seg.querySelector('[data-ring-hollow]')?.getAttribute('stroke') ?? null, id).toBe(
        paint === 'hollow' ? ONB_EDGE : null,
      );
      expect(body.querySelector<HTMLElement>(`[data-ring-glyph="${id}"] > span`)!.style.color, id).toBe(
        onbInk(paint, false),
      );
    });
    expect(body.querySelector('[data-onb-improve-loop]')).toBeNull();
  });
});
