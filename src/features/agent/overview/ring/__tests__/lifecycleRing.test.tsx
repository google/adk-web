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

// The lifecycle ring figure: Spotlight
// in colour as the one design (`--acc-ring-tier-3` current, `--acc-ring-tier-2` finished, hollow ahead), stage glyphs
// always shown at the full size (filled once finished) and omitted at the medium size, pointer only when interactive,
// and the stage hub.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LifecycleRing } from '../LifecycleRing.tsx';
import { lifecycleRingViewOf } from '../lifecycleRingView.ts';
import { glyphAngle, polar, ringGeomOf } from '../ringGeometry.ts';
import { RING_HUB_LINK, RING_PAINT, ringStagePaint } from '../ringPaint.ts';
import { RING_TUNE_DEFAULTS } from '../../../../../platform/shared/ringTune.ts';
import { type OverviewFacts } from '../../../../../platform/fleet/agentOverviewModel.ts';

afterEach(cleanup);

const facts: OverviewFacts = {
  agent: 'support_agent',
  rows: [
    {
      agent: 'support_agent',
      env: 'build',
      target: 'local',
      where: 'acme',
      state: 'serving',
      you_can: ['view'],
      stage: 'Build',
      lifecycle: {
        stage: 'Evaluate',
        gates: [
          { stage: 'Build', env: null, passed: true },
          { stage: 'Evaluate', env: 'dev', passed: false, blocker: 'no-eval' },
          { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
          { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
        ],
        blockers: [],
        next_action: { label: 'Run an eval', route: 'eval-runs' },
        loop: { closes: { done: false }, lap: 0 },
      },
    },
  ],
  runs: [],
  revision: null,
  revisionEnv: null,
};

const view = lifecycleRingViewOf(facts);

const draw = (over: Partial<React.ComponentProps<typeof LifecycleRing>> = {}) =>
  render(<LifecycleRing view={view} size="full" {...over} />);

const seg = (id: string) => document.querySelector(`[data-ring-segment="${id}"]`)!;

describe('LifecycleRing ([lifecycle one design])', () => {
  it('draws a Spotlight ring sized from tune at full size and 112px at medium', () => {
    const { rerender } = draw();
    const fig = screen.getByRole('img', { name: view.name });
    expect(fig.getAttribute('data-ring-size')).toBe('full');
    expect(fig.style.width).toBe(`${RING_TUNE_DEFAULTS.size}px`);

    rerender(<LifecycleRing view={view} size="medium" />);
    expect(fig.getAttribute('data-ring-size')).toBe('medium');
    expect(fig.style.width).toBe('112px');
  });

  it('draws stage glyphs at the full size (filled once finished) and omits them at medium', () => {
    const { rerender } = draw();
    const glyphs = [...document.querySelectorAll('[data-ring-glyph]')];
    expect(glyphs).toHaveLength(view.stages.length);
    const buildGlyph = document.querySelector('[data-ring-glyph="Build"]')!;
    const shipGlyph = document.querySelector('[data-ring-glyph="Ship"]')!;
    expect(buildGlyph.getAttribute('data-glyph-filled')).toBe('true');
    expect(shipGlyph.getAttribute('data-glyph-filled')).toBe('false');

    rerender(<LifecycleRing view={view} size="medium" />);
    expect(document.querySelectorAll('[data-ring-glyph]')).toHaveLength(0);
  });

  it('paints the current stage lit (--acc-ring-tier-3), finished stages soft (--acc-ring-tier-2), and unreached hollow', () => {
    expect(RING_PAINT.lit).toBe('var(--acc-ring-tier-3)');
    expect(RING_PAINT.soft).toBe('var(--acc-ring-tier-2)');
    draw();
    for (const s of view.stages) {
      expect(ringStagePaint(s, view.current)).toBe(s.id === view.current ? 'lit' : s.state === 'done' ? 'soft' : 'hollow');
    }
    expect(seg('Build').querySelector('path')!.getAttribute('fill')).toBe(RING_PAINT.soft);
    expect(seg(view.current).querySelector('path')!.getAttribute('fill')).toBe(RING_PAINT.lit);
    expect(seg('Operate').querySelector('[data-ring-hollow]')).toBeTruthy();
  });

  it('takes pointer hover/select only when handlers are given', () => {
    const onHover = vi.fn();
    const onSelect = vi.fn();
    const { rerender } = draw();
    fireEvent.pointerEnter(seg('Build'));
    expect(onHover).not.toHaveBeenCalled();

    rerender(<LifecycleRing view={view} size="full" onHover={onHover} onSelect={onSelect} />);
    fireEvent.pointerEnter(seg('Build'));
    expect(onHover).toHaveBeenCalledWith('Build');
    fireEvent.click(seg('Evaluate'));
    expect(onSelect).toHaveBeenCalledWith('Evaluate');
  });

  it('renders the stage in the hub, its one kind', () => {
    draw();
    expect(document.querySelector('[data-ring-hub-body="stage"]')).toBeTruthy();
  });

  it('names the stage alone in the hub and links it to its segment with a dashed spoke ([ring hub link])', () => {
    const g = ringGeomOf('full', RING_TUNE_DEFAULTS, view.stages.length);
    const ends = (path: Element) => {
      const n = (path.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      return { to: [n[0]!, n[1]!] as const, from: [n[2]!, n[3]!] as const };
    };
    const fromCentre = (p: readonly [number, number]) => Math.hypot(p[0] - g.cx, p[1] - g.cy);
    const { rerender } = draw();
    const hub = document.querySelector('[data-ring-hub-body="stage"]')!;
    expect(hub.querySelector('[data-hub-main]')!.textContent).toBe(view.current);
    expect(hub.querySelector('[data-hub-sub]')).toBeNull();
    const link = document.querySelector('[data-ring-hub-link]')!;
    expect(link.getAttribute('data-ring-hub-link')).toBe(view.current);
    expect(link.closest('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(link.getAttribute('stroke')).toBe(RING_HUB_LINK.ink);
    expect(link.getAttribute('stroke-dasharray')).toBe(RING_HUB_LINK.dash);
    expect(link.getAttribute('stroke-width')).toBe('1');
    // Drawn from the segment's inner edge, at its glyph's angle, in toward the label.
    const { to, from } = ends(link);
    const at = polar(g, g.r, glyphAngle(g, view.stages.findIndex((s) => s.id === view.current)));
    expect(to[0]).toBeCloseTo(at[0], 1);
    expect(to[1]).toBeCloseTo(at[1], 1);
    expect(fromCentre(from)).toBeLessThan(g.r - 12);

    // It follows the stage the hub follows.
    rerender(<LifecycleRing view={view} size="full" hovered="Ship" onHover={() => {}} />);
    expect(document.querySelector('[data-hub-main]')!.textContent).toBe('Ship');
    expect(document.querySelector('[data-ring-hub-link]')!.getAttribute('data-ring-hub-link')).toBe('Ship');

    // None on the medium ring.
    rerender(<LifecycleRing view={view} size="medium" />);
    expect(document.querySelector('[data-hub-main]')!.textContent).toBe(view.current);
    expect(document.querySelector('[data-ring-hub-link]')).toBeNull();
  });
});
