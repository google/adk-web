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

// The five product resize edges on the SDK's `useResize`: the side panel's edge, the nav rail's edge, the
// canvas gutter, a table column's edge and the traces split. Each one, driven by pointer and keys, saves the same
// value as before the move (a controlled edge saves the size it moved to), keeps the old keys
// (16px or its own step, Shift no further, Home, End, Enter to the default every time), and puts the size back on
// Escape mid drag. A source guard keeps hand-built pointer code out of the five files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { drag, press } from '../../../sdk/testing/input.ts';
import { fire } from '../../../sdk/core/drag/__tests__/dragHarness.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { PanelResizeHandle, usePanelWidth } from '../PanelResize.tsx';
import { NavRailResizeEdge } from '../../navigation-rail/NavRailResizeEdge.tsx';
import { NAV_RAIL_WIDTH_STORAGE_KEY, getNavRailWidth, resetNavRailWidth } from '../../navigation-rail/navRailWidth.ts';
import { CanvasResizeHandle } from '../canvas/CanvasResizeHandle.tsx';
import { ColumnResizeHandle } from '../table/ColumnResizeHandle.tsx';
import type { ColumnHandle } from '../table/useTableColumns.ts';
import { SPLIT_DEFAULT, SPLIT_KEY, useSplit } from '../../../features/traces/trajectory/useSplit.ts';

const run = (step: () => Promise<void>) => act(step);
const PANEL_KEY = 'test.panel-width';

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
const keys = async (...names: string[]) => {
  edge().focus();
  const seen: number[] = [];
  for (const name of names) {
    await press(document, name, run);
    seen.push(now());
  }
  return seen;
};
const dragBy = async (dx: number) => drag(edge(), [0, 1, 2, 3, 4].map((i) => ({ x: 200 + (dx * i) / 4, y: 10 })), {}, run);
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

describe('the side panel edge (PanelResizeHandle, usePanelWidth)', () => {
  const Host: React.FC = () => {
    const panel = usePanelWidth({ storageKey: PANEL_KEY });
    return (
      <div data-testid="host" data-resizing={panel.resizing || undefined}>
        <PanelResizeHandle id="panel-edge" panel={panel} />
      </div>
    );
  };

  it('runs on useResize: the SDK separator, its id and name, the old grip', () => {
    render(<Host />);
    expect(edge().id).toBe('panel-edge');
    expect(edge().getAttribute('data-sdk-resize')).toBe('start');
    expect([edge().getAttribute('aria-valuenow'), edge().getAttribute('aria-valuemin'), edge().getAttribute('aria-valuemax')]).toEqual(['340', '320', '560']);
    expect(edge().querySelector('span.h-8.w-1')).not.toBeNull();
  });

  it('saves the width after a drag and after each key, as before the move', async () => {
    render(<Host />);
    await dragBy(-40);
    expect([now(), localStorage.getItem(PANEL_KEY)]).toEqual([380, '380']);
    expect(await keys('ArrowRight', 'ArrowLeft', 'ArrowLeft', 'Shift+ArrowLeft')).toEqual([364, 380, 396, 412]);
    expect(localStorage.getItem(PANEL_KEY)).toBe('412');
    expect(await keys('End', 'Home')).toEqual([560, 320]);
    expect(localStorage.getItem(PANEL_KEY)).toBe('320');
    // Enter goes to the default every time; the default is saved as text, as before.
    expect(await keys('Enter', 'Enter')).toEqual([340, 340]);
    expect(localStorage.getItem(PANEL_KEY)).toBe('340');
  });

  it('marks the host resizing only while the pointer drags, and puts the width back on Escape', async () => {
    render(<Host />);
    await escapeMidDrag(-30);
    expect(now()).toBe(340);
    expect(screen.getByTestId('host').hasAttribute('data-resizing')).toBe(false);
    await run(async () => void fireEvent.doubleClick(edge()));
    expect(now()).toBe(340);
  });
});

describe('the nav rail edge (NavRailResizeEdge)', () => {
  it('saves after a drag (never during it) and after each key; Enter goes to 240', async () => {
    render(<NavRailResizeEdge />);
    expect(edge().id).toBe('nav-rail-resize-edge');
    expect(edge().getAttribute('data-sdk-resize')).toBe('end');
    await run(async () => void fire(edge(), 'pointerdown', { x: 200, y: 10 }));
    await run(async () => {
      fire(window, 'pointermove', { x: 240, y: 10 });
      await nextFrame();
    });
    expect([getNavRailWidth(), localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)]).toEqual([280, null]);
    await run(async () => void fire(window, 'pointerup', { x: 240, y: 10 }));
    expect(localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('280');
    expect(await keys('ArrowRight', 'ArrowLeft', 'Shift+ArrowLeft', 'End', 'Home')).toEqual([296, 280, 264, 480, 128]);
    expect(localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('128');
    await keys('End');
    expect(await keys('Enter', 'Enter')).toEqual([240, 240]);
    expect(localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('240');
  });

  it('keeps the press from the rail under it', async () => {
    const outer = vi.fn();
    render(
      <div onPointerDown={outer}>
        <NavRailResizeEdge />
      </div>,
    );
    await dragBy(16);
    expect(outer).not.toHaveBeenCalled();
    expect(getNavRailWidth()).toBe(256);
  });
});

describe('the canvas gutter (CanvasResizeHandle)', () => {
  const Host: React.FC<{ defaultValue?: number; onDrag?: (on: boolean) => void }> = ({ defaultValue, onDrag }) => {
    const [width, setWidth] = useState(600);
    return <CanvasResizeHandle value={width} min={360} max={772} onChange={setWidth} onDragStateChange={onDrag} defaultValue={defaultValue} />;
  };

  it('steps 24px, follows a drag, tells the page when the drag starts and stops', async () => {
    const onDrag = vi.fn();
    render(<Host onDrag={onDrag} />);
    expect(edge().id).toBe('canvas-resize');
    expect(onDrag).not.toHaveBeenCalled();
    await dragBy(-40);
    expect(now()).toBe(560);
    expect(onDrag.mock.calls).toEqual([[true], [false]]);
    expect(await keys('ArrowRight', 'ArrowLeft', 'Shift+ArrowLeft', 'End', 'Home')).toEqual([584, 560, 536, 772, 360]);
  });

  it('has no reset without a default, and goes to its default on Enter and a double click with one', async () => {
    render(<Host />);
    expect(await keys('ArrowRight', 'Enter')).toEqual([624, 624]);
    cleanup();
    render(<Host defaultValue={640} />);
    expect(await keys('Home', 'Enter', 'Enter')).toEqual([360, 640, 640]);
    await keys('End');
    await run(async () => void fireEvent.doubleClick(edge()));
    expect(now()).toBe(640);
  });
});

describe('a table column edge (ColumnResizeHandle)', () => {
  /** A column handle over a width in state, recording what the edge asked for. */
  const Host: React.FC<{ log: string[] }> = ({ log }) => {
    const [width, setWidth] = useState(200.4);
    const handle: ColumnHandle = {
      key: 'agent',
      width,
      min: 160,
      max: 472.6,
      start: () => log.push('start'),
      drag: (delta) => (log.push(`drag ${delta}`), setWidth(Math.max(160, 200.4 + delta))),
      end: () => log.push('end'),
      step: (delta) => (log.push(`step ${delta}`), setWidth((w) => Math.min(472.6, Math.max(160, w + delta)))),
      fit: () => (log.push('fit'), setWidth(239)),
    };
    return (
      <div onClick={() => log.push('header click')} onPointerDown={() => log.push('header press')}>
        <ColumnResizeHandle id="col-edge" handle={handle} column="Agent" />
      </div>
    );
  };

  it('asks the table for the drag it saw, once per drag, and ends it', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    expect([edge().getAttribute('aria-valuenow'), edge().getAttribute('aria-valuemin'), edge().getAttribute('aria-valuemax')]).toEqual(['200', '160', '473']);
    await dragBy(40);
    expect(log.filter((entry) => entry === 'start')).toHaveLength(1);
    expect(log.at(-2)).toBe('drag 40');
    expect(log.at(-1)).toBe('end');
    expect(log).not.toContain('header press');
  });

  it('keeps asking past the column least on a drag, so the columns before it can give room', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    await dragBy(-200);
    expect(log.at(-2)).toBe('drag -200');
  });

  it('steps 16px on arrows (Shift too), goes to the least and most on Home and End, and fits on Enter and a double click', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    await keys('ArrowRight', 'ArrowLeft', 'Shift+ArrowRight', 'Home', 'End');
    expect(log).toEqual(['step 16', 'step -16', 'step 16', `step ${160 - 216.4}`, `step ${472.6 - 160}`]);
    log.length = 0;
    await keys('Enter', 'Enter');
    await run(async () => void fireEvent.doubleClick(edge()));
    expect(log).toEqual(['fit', 'fit', 'fit']);
  });

  it('puts the widths back on Escape mid drag and keeps nothing', async () => {
    const log: string[] = [];
    render(<Host log={log} />);
    await escapeMidDrag(30);
    expect(log).toEqual(['start', 'drag 30', 'drag 0']);
    expect(now()).toBe(200);
  });
});

describe('the traces split (useSplit)', () => {
  const Host: React.FC<{ persist?: boolean }> = ({ persist = true }) => {
    const [frac, grid, handle] = useSplit(persist);
    return (
      <div ref={grid} data-testid="grid">
        <div style={{ flex: `${frac} 1 0%` }} />
        <div role="separator" aria-orientation="vertical" aria-valuemin={30} aria-valuemax={70} aria-valuenow={Math.round(frac * 100)} tabIndex={0} {...handle} />
      </div>
    );
  };

  it('keeps its percent values and saves three digits of the share after each key, none at the default', async () => {
    render(<Host />);
    expect([edge().getAttribute('aria-valuenow'), edge().getAttribute('aria-valuemin'), edge().getAttribute('aria-valuemax')]).toEqual(['57', '30', '70']);
    expect(await keys('ArrowRight', 'ArrowLeft', 'ArrowLeft', 'Shift+ArrowLeft')).toEqual([59, 57, 55, 53]);
    expect(localStorage.getItem(SPLIT_KEY)).toBe(String(Math.round((SPLIT_DEFAULT - 0.04) * 1000) / 1000));
    expect(await keys('End', 'Home')).toEqual([70, 30]);
    expect(localStorage.getItem(SPLIT_KEY)).toBe('0.3');
    expect(await keys('Enter', 'Enter')).toEqual([57, 57]);
    expect(localStorage.getItem(SPLIT_KEY)).toBeNull();
  });

  it('sets the share under the pointer on a drag, as before the move, and saves it on release', async () => {
    render(<Host />);
    const grid = screen.getByTestId('grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1012, height: 400, right: 1012, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
    // (406 - 6) / (1012 - 12) = 0.4
    await drag(edge(), [{ x: 586, y: 10 }, { x: 500, y: 10 }, { x: 406, y: 10 }], {}, run);
    expect(now()).toBe(40);
    expect(localStorage.getItem(SPLIT_KEY)).toBe('0.4');
  });

  it('reads the saved share at mount and saves nothing when it does not persist', async () => {
    localStorage.setItem(SPLIT_KEY, '0.42');
    render(<Host />);
    expect(now()).toBe(42);
    cleanup();
    localStorage.clear();
    render(<Host persist={false} />);
    await keys('ArrowRight');
    expect(localStorage.getItem(SPLIT_KEY)).toBeNull();
  });
});

describe('guard: the five edges hold no hand-built resize code', () => {
  const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const FILES = [
    'src/ui/shared/PanelResize.tsx',
    'src/ui/navigation-rail/NavRailResizeEdge.tsx',
    'src/ui/shared/canvas/CanvasResizeHandle.tsx',
    'src/ui/shared/table/ColumnResizeHandle.tsx',
    'src/features/traces/trajectory/useSplit.ts',
  ];
  it('each runs on useResize, with no pointer capture, pointer-move handler or page cursor of its own', () => {
    const offenders = FILES.flatMap((file) => {
      const text = fs.readFileSync(path.join(UI, file), 'utf8');
      const found = [/setPointerCapture/, /onPointerMove/, /body\.style\.cursor/, /role="separator"/].filter((re) => re.test(text)).map(String);
      if (!/\buseResize\(/.test(text)) found.push('no useResize');
      return found.map((what) => `${file}: ${what}`);
    });
    expect(offenders).toEqual([]);
  });
});
