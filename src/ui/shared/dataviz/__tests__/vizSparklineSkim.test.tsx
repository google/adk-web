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

// `VizSparkline` skim treatment: the guideline and ringed dot match the Monitoring chart card's pointer line, and
// `onSkim` lets a host show the readout in its own caption slot instead of a float.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ACC_CARD_FILL } from '../../card.ts';
import { VizSparkline } from '../VizParts.tsx';
import { VIZ_DOT_R, VIZ_INK } from '../viz.ts';

const LABEL = 'Trend';
const WIDTH = 80;
const VALUES = [1, 3, 2];
const POINTS = ['Mon 1', 'Tue 3', 'Wed 2'];

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, right: WIDTH, bottom: 32, width: WIDTH, height: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderSpark = (props: Partial<React.ComponentProps<typeof VizSparkline>> = {}) =>
  render(
    <ThemeProvider>
      <VizSparkline values={VALUES} label={LABEL} {...props} />
    </ThemeProvider>,
  );

describe('VizSparkline skim', () => {
  it('draws a baseline-ink guideline and a ringed dot at the skimmed bucket, and removes both on mouse leave', () => {
    renderSpark({ points: POINTS });
    const img = screen.getByRole('img', { name: LABEL });
    expect(img.querySelector('[data-viz-skim-guide]')).toBeNull();
    fireEvent.mouseMove(img, { clientX: 40 });
    const guide = img.querySelector('[data-viz-skim-guide]') as SVGLineElement;
    expect(guide).toBeTruthy();
    expect(guide.style.stroke).toBe(VIZ_INK.baseline);
    expect(guide.getAttribute('stroke-width')).toBe('1');
    expect(guide.getAttribute('y1')).toBe('0');
    expect(guide.getAttribute('y2')).toBe('32');
    expect(guide.getAttribute('x1')).toBe(guide.getAttribute('x2'));
    const dot = img.querySelector('[data-viz-skim-dot]') as SVGCircleElement;
    expect(dot.getAttribute('r')).toBe(String(VIZ_DOT_R));
    expect(dot.style.fill).toBe(VIZ_INK.accent);
    expect(dot.style.stroke).toBe(ACC_CARD_FILL);
    expect(dot.getAttribute('stroke-width')).toBe('2');
    // The guide sits under the dots.
    const order = Array.from(img.querySelectorAll('svg > *'));
    expect(order.indexOf(guide)).toBeLessThan(order.indexOf(dot));
    fireEvent.mouseLeave(img);
    expect(img.querySelector('[data-viz-skim-guide]')).toBeNull();
    expect(img.querySelector('[data-viz-skim-dot]')).toBeNull();
  });

  it('reports the skimmed index through onSkim, then null when the skim ends', () => {
    const onSkim = vi.fn();
    renderSpark({ onSkim });
    const img = screen.getByRole('img', { name: LABEL });
    fireEvent.mouseMove(img, { clientX: 40 });
    expect(onSkim).toHaveBeenLastCalledWith(1);
    fireEvent.mouseMove(img, { clientX: 80 });
    expect(onSkim).toHaveBeenLastCalledWith(2);
    fireEvent.mouseLeave(img);
    expect(onSkim).toHaveBeenLastCalledWith(null);

    const spy = vi.spyOn(img, 'matches').mockImplementation((sel) => sel === ':focus-visible');
    fireEvent.focus(img);
    expect(onSkim).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(img, { key: 'ArrowLeft' });
    expect(onSkim).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(img, { key: 'Home' });
    expect(onSkim).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(img, { key: 'End' });
    expect(onSkim).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(img, { key: 'Escape' });
    expect(onSkim).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(img, { key: 'ArrowRight' });
    fireEvent.blur(img);
    expect(onSkim).toHaveBeenLastCalledWith(null);
    spy.mockRestore();
  });

  it('opens no float with only onSkim, and keeps the float with points', () => {
    renderSpark({ onSkim: vi.fn() });
    const img = screen.getByRole('img', { name: LABEL });
    expect(img.getAttribute('tabindex')).toBe('0');
    fireEvent.mouseMove(img, { clientX: 40 });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(img.querySelector('[data-viz-skim-guide]')).toBeTruthy();
    cleanup();

    renderSpark({ points: POINTS, onSkim: vi.fn() });
    const withPoints = screen.getByRole('img', { name: LABEL });
    fireEvent.mouseMove(withPoints, { clientX: 40 });
    expect(screen.getByRole('tooltip').textContent).toBe(POINTS[1]);
  });

  it('stays still without points or onSkim', () => {
    renderSpark();
    const img = screen.getByRole('img', { name: LABEL });
    expect(img.getAttribute('tabindex')).toBeNull();
    fireEvent.mouseMove(img, { clientX: 40 });
    expect(img.querySelector('[data-viz-skim-guide]')).toBeNull();
  });

  it('renders isolated defined points as dots across undefined gaps and respects overIsBad', () => {
    render(
      <ThemeProvider>
        <VizSparkline values={[undefined, 0.2, undefined, 0.01, 0.02]} reference={0.05} overIsBad min={0} label={LABEL} />
      </ThemeProvider>,
    );
    const img = screen.getByRole('img', { name: LABEL });
    const dots = [...img.querySelectorAll('[data-viz-isolated-dot]')];
    expect(dots).toHaveLength(1);
    expect(dots[0].getAttribute('r')).toBe('2');
    expect((dots[0] as SVGElement).style.fill).toBe(VIZ_INK.bad);
  });

  it('suppresses degenerate < 3-point sparklines and draws constant non-zero series calmly without wash', () => {
    const twoPt = render(
      <ThemeProvider>
        <VizSparkline values={[1, 3]} label={LABEL} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('img', { name: LABEL }).querySelector('svg')).toBeNull();
    twoPt.unmount();

    render(
      <ThemeProvider>
        <VizSparkline values={[5, 5, 5, 5]} min={0} height={32} label={LABEL} />
      </ThemeProvider>,
    );
    const img = screen.getByRole('img', { name: LABEL });
    const svg = img.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(img.querySelector('[data-viz-wash]')?.getAttribute('d')).toBe('');
    expect(svg!.querySelector('circle')?.getAttribute('cy')).toBe('16');
  });
});
