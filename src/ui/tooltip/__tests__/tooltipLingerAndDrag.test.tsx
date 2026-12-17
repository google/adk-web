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

// Plain hover tooltips never linger on hover-away, never stack across rapid sweeps
// or section/card drag reorder, dismiss on pointerdown / active buttons / pointer-events:none / anchor displacement,
// and do not reopen from pointer-initiated focus.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ACC_STATUS_MOVE_TIP } from '../../../copy.ts';
import { GripIcon, StatusGrid } from '../../../platform/shared/calm/StatusGrid.tsx';
import { HeaderIconButton } from '../../shared/HeaderIconButton.tsx';
import { Tooltip } from '../Tooltip.tsx';
import { resetHoverQuietForTests } from '../hoverQuiet.ts';
import { activeTooltipCount, resetTooltipsForTests } from '../tooltipWarmth.ts';

const LABEL_FLEET = 'Move Fleet map';
const LABEL_A = 'Move A';
const LABEL_B = 'Move B';
const LABEL_SECTION = 'Move section';
const LABEL_OUTSIDE = 'outside';

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

describe('Tooltip instant dismissal and drag-reorder hardening (`[tooltip instant leave]`)', () => {
  beforeEach(() => {
    resetHoverQuietForTests();
    resetTooltipsForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    resetTooltipsForTests();
  });

  it('dismisses plain hover tooltips synchronously in the same frame on mouseLeave and pointerLeave (0ms linger)', () => {
    render(
      <ThemeProvider>
        <Tooltip content={ACC_STATUS_MOVE_TIP}>
          <button id="grip-1" type="button">
            {LABEL_FLEET}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = document.getElementById('grip-1')!;
    fireEvent.mouseEnter(btn, { clientX: 120, clientY: 80, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);

    // Synchronous assertion with zero timers/waitFor: the tooltip is already gone in frame 0.
    fireEvent.mouseLeave(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(activeTooltipCount()).toBe(0);

    fireEvent.mouseEnter(btn, { clientX: 120, clientY: 80, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    fireEvent.pointerLeave(btn, { pointerType: 'mouse' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(activeTooltipCount()).toBe(0);
  });

  it('never strands zombie tooltips when mouseEnter and mouseLeave fire in the same unbatched tick across 6 grips', () => {
    const ids = ['fleet', 'kpis', 'inventory', 'cost', 'issues', 'governance'];
    render(
      <ThemeProvider>
        <div>
          {ids.map((id) => (
            <HeaderIconButton
              key={id}
              id={`${id}-move`}
              icon={<GripIcon />}
              label={`Move ${id}`}
              tooltip={ACC_STATUS_MOVE_TIP}
            />
          ))}
        </div>
      </ThemeProvider>,
    );

    // Rapid synchronous sweep: enter + leave in the same act() frame on all six grips.
    act(() => {
      for (const id of ids) {
        const g = document.getElementById(`${id}-move`)!;
        g.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 980, clientY: 120 }));
        g.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, clientX: 600, clientY: 120 }));
      }
    });

    expect(screen.queryAllByRole('tooltip')).toHaveLength(0);
    expect(activeTooltipCount()).toBe(0);

    // Hovering across grips one after another without leaving between them never shows more than 1 tooltip.
    for (const id of ids) {
      const g = document.getElementById(`${id}-move`)!;
      fireEvent.mouseEnter(g, { clientX: 980, clientY: 120, buttons: 0 });
      expect(screen.getAllByRole('tooltip')).toHaveLength(1);
      expect(activeTooltipCount()).toBe(1);
    }

    fireEvent.mouseLeave(document.getElementById('governance-move')!);
    expect(screen.queryAllByRole('tooltip')).toHaveLength(0);
    expect(activeTooltipCount()).toBe(0);
  });

  it('dismisses on pointerDown without reopening on pointer-caused focus, and refuses to open while dragging (buttons !== 0)', () => {
    render(
      <ThemeProvider>
        <div id="stack">
          <Tooltip content={ACC_STATUS_MOVE_TIP}>
            <button id="a-move" type="button">
              {LABEL_A}
            </button>
          </Tooltip>
          <Tooltip content={ACC_STATUS_MOVE_TIP}>
            <button id="b-move" type="button">
              {LABEL_B}
            </button>
          </Tooltip>
        </div>
      </ThemeProvider>,
    );

    const a = document.getElementById('a-move')!;
    const b = document.getElementById('b-move')!;

    fireEvent.mouseEnter(a, { clientX: 100, clientY: 40, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);

    // Pressing down to drag dismisses immediately, and browser focus from the press does not reopen it.
    fireEvent.pointerDown(a, { button: 0, buttons: 1, pointerType: 'mouse' });
    fireEvent.mouseDown(a, { button: 0, buttons: 1 });
    fireEvent.focus(a);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Dragging across sibling grip B with button held (`buttons: 1`) or inside `[data-home-dragging]` never opens B's tip.
    fireEvent.mouseEnter(b, { clientX: 100, clientY: 90, buttons: 1 });
    expect(screen.queryByRole('tooltip')).toBeNull();

    document.getElementById('stack')!.setAttribute('data-home-dragging', '');
    fireEvent.mouseEnter(b, { clientX: 100, clientY: 90, buttons: 0 });
    expect(screen.queryByRole('tooltip')).toBeNull();
    document.getElementById('stack')!.removeAttribute('data-home-dragging');

    // Keyboard focus (Tab) still opens cleanly and closes immediately on blur.
    fireEvent.blur(a);
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.focus(b);
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    fireEvent.blur(b);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('dismisses on window pointermove outside the anchor and when the anchor moves away from a stationary pointer', () => {
    let anchorTop = 200;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'moving-grip') return rect(900, anchorTop, 36, 36);
      return rect(0, 0, 120, 28);
    });

    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    render(
      <ThemeProvider>
        <div id="outside">{LABEL_OUTSIDE}</div>
        <Tooltip content={ACC_STATUS_MOVE_TIP}>
          <button id="moving-grip" type="button">
            {LABEL_SECTION}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );

    const grip = document.getElementById('moving-grip')!;
    const outside = document.getElementById('outside')!;

    // 1. Open on pointer enter, then move pointer onto `outside` without dispatching mouseLeave on `grip`.
    fireEvent.mouseEnter(grip, { clientX: 918, clientY: 218, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    act(() => {
      outside.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 400, clientY: 218, buttons: 0 }));
    });
    expect(screen.queryByRole('tooltip')).toBeNull();

    // 2. Open on pointer enter, then displace anchor (e.g. section collapse/expand) while pointer stays at (918, 218).
    rafCallbacks.length = 0;
    fireEvent.mouseEnter(grip, { clientX: 918, clientY: 218, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    anchorTop = 480;
    act(() => {
      const next = rafCallbacks.shift();
      next?.(16);
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('dismisses open grip tooltip immediately when starting an AccStatusGrid card drag', () => {
    render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            { id: 'c-1', title: 'Agents', value: '27' },
            { id: 'c-2', title: 'Projects', value: '11' },
          ]}
          onReorder={() => {}}
        />
      </ThemeProvider>,
    );

    const grip1 = document.getElementById('c-1-move')!;
    fireEvent.mouseEnter(grip1, { clientX: 260, clientY: 24, buttons: 0 });
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);

    fireEvent.pointerDown(grip1, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 260, clientY: 24 });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
