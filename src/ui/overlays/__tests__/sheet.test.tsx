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

import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { drag } from '../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
import { Sheet, LUM_SHEET_DEFAULT_WIDTH } from '../Sheet.tsx';
import { ACC_EXT_ARIA_RESIZE, ACC_NAV_EXTENSIONS_FOOT, BUTTON_BACK } from '../../../copy.ts';

afterEach(() => {
  cleanup();
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

describe('UI kit Sheet (`src/ui/overlays/Sheet.tsx`)', () => {
  it('renders a full-height right-edge modal sheet over the UI kit scrim, dismisses on scrim/close/Escape, and returns focus', async () => {
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button id="trigger" type="button" onClick={() => setOpen(true)}>
            {ACC_NAV_EXTENSIONS_FOOT}
          </button>
          <Sheet id="test-sheet" open={open} onClose={() => setOpen(false)} title={ACC_NAV_EXTENSIONS_FOOT}>
            <button id="inside-btn" type="button">
              {BUTTON_BACK}
            </button>
          </Sheet>
        </div>
      );
    };

    render(<Harness />);
    const trigger = document.getElementById('trigger')!;
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: ACC_NAV_EXTENSIONS_FOOT });
    expect(dialog.id).toBe('test-sheet');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('data-ui-sheet')).toBe('right');
    expect(dialog.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['fixed', 'inset-y-0', 'right-0', 'h-full', 'bg-ui-surface-bright', 'shadow-ui-1', 'outline-none']),
    );
    expect(dialog.style.width).toBe(`${LUM_SHEET_DEFAULT_WIDTH}px`);
    expect(dialog.style.maxWidth).toBe('75vw');

    const scrim = document.querySelector<HTMLElement>('[data-sheet-scrim]')!;
    expect(scrim).toBeTruthy();
    expect(scrim.className).toContain('bg-ui-black/20');
    expect(scrim.className).toContain('dark:bg-ui-black/[0.32]');

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);

    // Reopen and dismiss via scrim click.
    fireEvent.click(trigger);
    await screen.findByRole('dialog');
    fireEvent.click(document.querySelector('[data-sheet-scrim]')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('supports D-83 width resizing by pointer drag, keyboard splitter keys, and double-click/Enter reset', async () => {
    const onChange = vi.fn();
    const onReset = vi.fn();

    render(
      <Sheet
        id="resizable-sheet"
        open
        onClose={() => {}}
        title={ACC_NAV_EXTENSIONS_FOOT}
        resize={{
          width: 520,
          min: 384,
          max: 900,
          defaultWidth: 520,
          label: ACC_EXT_ARIA_RESIZE,
          onChange,
          onReset,
        }}
      >
        <div />
      </Sheet>,
    );

    const splitter = screen.getByRole('separator', { name: ACC_EXT_ARIA_RESIZE });
    expect(splitter.getAttribute('aria-valuenow')).toBe('520');
    expect(splitter.getAttribute('aria-valuemin')).toBe('384');
    expect(splitter.getAttribute('aria-valuemax')).toBe('900');
    expect(splitter.className).toContain('cursor-col-resize');

    // The resize mark is opacity-0 at rest/hover and only shows on focus-visible.
    const mark = splitter.querySelector('[data-sheet-resize-mark]')!;
    expect(mark.className).toContain('opacity-0');
    expect(mark.className).toContain('group-focus-visible/sheet-resize:opacity-100');
    expect(mark.className).not.toContain('group-hover');

    // Keyboard: ArrowLeft widens (anchored right), ArrowRight narrows, Home/End jump to bounds, Enter resets.
    fireEvent.keyDown(splitter, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(536);
    fireEvent.keyDown(splitter, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(504);
    fireEvent.keyDown(splitter, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith(384);
    fireEvent.keyDown(splitter, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith(900);
    fireEvent.keyDown(splitter, { key: 'Enter' });
    expect(onReset).toHaveBeenCalledTimes(1);

    // Pointer drag left by 120px widens from 520 to 640 (the SDK resize edge, `useResize`).
    await drag(splitter, [{ x: 800, y: 10 }, { x: 740, y: 10 }, { x: 680, y: 10 }], {}, run);
    expect(onChange).toHaveBeenLastCalledWith(640);

    fireEvent.doubleClick(splitter);
    expect(onReset).toHaveBeenCalledTimes(2);
  });
});
