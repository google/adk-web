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

// Fixes to the product resize edges: Escape mid drag puts back
// every width a column drag changed, even when the dragged column itself stayed at its least; Enter with a modifier or
// mid composition does not fit a column; the traces split follows the pointer in right-to-left text; a React handler
// above a product edge sees a key the edge took as handled.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { drag, press } from '../../../sdk/testing/input.ts';
import { fire } from '../../../sdk/core/drag/__tests__/dragHarness.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { PanelResizeHandle, usePanelWidth } from '../PanelResize.tsx';
import { NavRailResizeEdge } from '../../navigation-rail/NavRailResizeEdge.tsx';
import { resetNavRailWidth } from '../../navigation-rail/navRailWidth.ts';
import { CanvasResizeHandle } from '../canvas/CanvasResizeHandle.tsx';
import { ColumnResizeHandle } from '../table/ColumnResizeHandle.tsx';
import type { ColumnHandle } from '../table/useTableColumns.ts';
import { useSplit } from '../../../features/traces/trajectory/useSplit.ts';

const run = (step: () => Promise<void>) => act(step);

beforeEach(() => {
  localStorage.clear();
  resetNavRailWidth();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const edge = () => screen.getByRole('separator');
const now = () => Number(edge().getAttribute('aria-valuenow'));
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** Presses, moves `dx`, presses Escape, then lets go. */
const escapeMidDrag = async (dx: number) => {
  await run(async () => void fire(edge(), 'pointerdown', { x: 200, y: 10 }));
  await run(async () => {
    fire(window, 'pointermove', { x: 200 + dx, y: 10 });
    await nextFrame();
  });
  await run(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  await run(async () => void fire(window, 'pointerup', { x: 200 + dx, y: 10 }));
};

describe('XH-10: Escape mid drag puts back every width a column drag changed', () => {
  /**
   * A column already at its least: a drag to the start leaves its own width where it was and shrinks the column
   * before it, as `resizeAccColumns` does. `before` is that column's width.
   */
  const Host: React.FC<{ log: string[] }> = ({ log }) => {
    const [before, setBefore] = useState(303);
    const handle: ColumnHandle = {
      key: 'stage',
      width: 130,
      min: 130,
      max: 400,
      start: () => log.push('start'),
      drag: (delta) => (log.push(`drag ${delta}`), setBefore(Math.max(160, 303 + delta))),
      end: () => log.push('end'),
      step: (delta) => log.push(`step ${delta}`),
      fit: () => log.push('fit'),
    };
    return (
      <div data-before={before}>
        <ColumnResizeHandle id="col-edge" handle={handle} column="Stage" />
      </div>
    );
  };
  const beforeWidth = () => Number(document.querySelector('[data-before]')?.getAttribute('data-before'));

  it('restores the column before the clamped one, and keeps nothing', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    await escapeMidDrag(-200);
    expect(log.slice(0, 2)).toEqual(['start', 'drag -200']);
    expect(log.at(-1)).toBe('drag 0');
    // `end` keeps the widths (it saves them): a canceled drag never calls it.
    expect(log).not.toContain('end');
    expect(beforeWidth()).toBe(303);
    expect(now()).toBe(130);
  });

  it('asks for the restore once when the column itself moved too', async () => {
    const log: string[] = [];
    const Moving: React.FC = () => {
      const [width, setWidth] = useState(200);
      const handle: ColumnHandle = {
        key: 'agent',
        width,
        min: 160,
        max: 400,
        start: () => log.push('start'),
        drag: (delta) => (log.push(`drag ${delta}`), setWidth(200 + delta)),
        end: () => log.push('end'),
        step: () => undefined,
        fit: () => undefined,
      };
      return <ColumnResizeHandle id="col-edge" handle={handle} column="Agent" />;
    };
    render(<Moving />);
    await escapeMidDrag(30);
    expect(log).toEqual(['start', 'drag 30', 'drag 0']);
    expect(now()).toBe(200);
  });

  it('fits on Enter alone: not with a modifier, not mid composition', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    edge().focus();
    await press(document, 'Control+Enter', run);
    await press(document, 'Alt+Enter', run);
    await run(async () => void edge().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    expect(log).toEqual([]);
    await press(document, 'Enter', run);
    expect(log).toEqual(['fit']);
  });
});

describe('XH-10: the traces split follows the pointer in right-to-left text', () => {
  const Host: React.FC = () => {
    const [frac, grid, handle] = useSplit(false);
    return (
      <div dir="rtl">
        <div ref={grid} data-testid="grid">
          <div style={{ flex: `${frac} 1 0%` }} />
          <div {...handle} />
        </div>
      </div>
    );
  };

  it('sets the share of the steps card, which sits on the right, from the pointer', async () => {
    render(<Host />);
    const grid = screen.getByTestId('grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1012, height: 400, right: 1012, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
    // The steps card runs from the right edge: (1012 - 606 - 6) / (1012 - 12) = 0.4.
    await drag(edge(), [{ x: 426, y: 10 }, { x: 500, y: 10 }, { x: 606, y: 10 }], {}, run);
    expect(now()).toBe(40);
    // A drag to the left widens it.
    await drag(edge(), [{ x: 606, y: 10 }, { x: 500, y: 10 }, { x: 406, y: 10 }], {}, run);
    expect(now()).toBe(60);
  });
});

describe('B-04: a React handler above a product edge sees a key the edge took as handled', () => {
  const Panel: React.FC = () => {
    const panel = usePanelWidth({ storageKey: 'test.panel-width' });
    return <PanelResizeHandle id="panel-edge" panel={panel} />;
  };
  const Canvas: React.FC = () => {
    const [width, setWidth] = useState(600);
    return <CanvasResizeHandle value={width} min={360} max={900} onChange={setWidth} defaultValue={640} />;
  };
  const Split: React.FC = () => {
    const [frac, grid, handle] = useSplit(false);
    return (
      <div ref={grid}>
        <div style={{ flex: `${frac} 1 0%` }} />
        <div {...handle} />
      </div>
    );
  };

  it('ArrowRight and Enter reach the parent as handled on the panel, rail, canvas and traces split', async () => {
    for (const [name, Edge] of [
      ['panel', Panel],
      ['rail', NavRailResizeEdge],
      ['canvas', Canvas],
      ['split', Split],
    ] as const) {
      const seen: boolean[] = [];
      const { unmount } = render(
        <div onKeyDown={(event) => seen.push(event.isDefaultPrevented())}>
          <Edge />
        </div>,
      );
      edge().focus();
      await press(document, 'ArrowRight', run);
      await press(document, 'Enter', run);
      expect(seen, name).toEqual([true, true]);
      unmount();
    }
  });
});
