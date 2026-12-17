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

// The workbench: the inspector opens on a selection and closes with ✕.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Workbench } from '../Workbench.tsx';
import { ACC_WORKBENCH_CLOSE } from '../../../../copy.ts';

afterEach(cleanup);

// Test-only words, held in constants so the copy lint reads them as data.
const DETAILS = 'details of a';
const DETAILS_B = 'details of b';
const INSPECT = 'inspect';
const INSPECT_B = 'inspect b';
const TITLE = 'Span: lookup';
const TITLE_B = 'Span: retry';

const Harness: React.FC = () => {
  const [inspecting, setInspecting] = useState(false);
  return (
    <ThemeProvider>
      <Workbench
        inspector={inspecting ? { id: 'wb-inspector', title: TITLE, body: <p>{DETAILS}</p> } : null}
        onCloseInspector={() => setInspecting(false)}
        storageKey="test.workbenchWidth"
      >
        <button type="button" id="wb-open" onClick={() => setInspecting(true)}>
          {INSPECT}
        </button>
      </Workbench>
    </ThemeProvider>
  );
};

describe('AccWorkbench', () => {
  it('opens the inspector on a selection and closes it with ✕', async () => {
    render(<Harness />);
    expect(document.getElementById('wb-inspector')).toBeNull();
    fireEvent.click(document.getElementById('wb-open')!);
    const panel = await waitFor(() => {
      const el = document.getElementById('wb-inspector');
      if (!el) throw new Error('waiting for the inspector');
      return el;
    });
    expect(panel.textContent).toContain(DETAILS);
    fireEvent.click(screen.getByRole('button', { name: ACC_WORKBENCH_CLOSE }));
    await waitFor(() => expect(document.getElementById('wb-inspector')).toBeNull());
  });

  it('hides without losing selection when host narrows while open, restores on widen, and opens as a real modal when opened while narrow (#2101)', async () => {
    const observers = new Set<() => void>();
    let hostWidth = 860;
    const origRO = globalThis.ResizeObserver;
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

    globalThis.ResizeObserver = class {
      private cb: () => void;
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver);
      }
      observe() {
        observers.add(this.cb);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.cb);
      }
    };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return hostWidth;
      },
    });

    const resizeTo = (width: number) => {
      hostWidth = width;
      act(() => {
        for (const cb of observers) cb();
      });
    };

    const onClose = vi.fn();
    const NarrowHarness: React.FC = () => {
      const [selection, setSelection] = useState<'a' | 'b' | null>(null);
      return (
        <ThemeProvider>
          <Workbench
            inspector={
              selection === 'a'
                ? { id: 'wb-inspector', title: TITLE, viewKey: 'a', body: <p>{DETAILS}</p> }
                : selection === 'b'
                  ? { id: 'wb-inspector', title: TITLE_B, viewKey: 'b', body: <p>{DETAILS_B}</p> }
                  : null
            }
            onCloseInspector={() => {
              onClose();
              setSelection(null);
            }}
            storageKey="test.workbenchNarrow2101"
          >
            <div data-testid="wb-content">
              <button type="button" id="wb-open-a" onClick={() => setSelection('a')}>
                {INSPECT}
              </button>
              <button type="button" id="wb-open-b" onClick={() => setSelection('b')}>
                {INSPECT_B}
              </button>
            </div>
          </Workbench>
        </ThemeProvider>
      );
    };

    try {
      const { container } = render(<NarrowHarness />);

      // 1. Open at 860px (1100px viewport - 240px nav): renders inline side-by-side, non-modal.
      fireEvent.click(document.getElementById('wb-open-a')!);
      expect(document.getElementById('wb-inspector')).not.toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByTestId('wb-content').closest('[inert]')).toBeNull();

      // 2. Narrow host to 620px (e.g. dragging nav to 480px at 1100px): auto-hides, no fake modal, selection kept.
      resizeTo(620);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(container.querySelector('[data-acc-settings-panel-scrim]')).toBeNull();
      expect(screen.getByTestId('wb-content').closest('[inert]')).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      await waitFor(() => expect(container.querySelector('[data-acc-settings-panel-slot]')).toBeNull());

      // 3. Widen back to 860px: inspector restores side-by-side with the preserved selection.
      resizeTo(860);
      expect(document.getElementById('wb-inspector')).not.toBeNull();
      expect(document.getElementById('wb-inspector')!.textContent).toContain(DETAILS);
      expect(screen.queryByRole('dialog')).toBeNull();

      // 4. Narrow again (auto-hides), then pick a new selection B while narrow: opens as a real modal sheet.
      resizeTo(620);
      await waitFor(() => expect(container.querySelector('[data-acc-settings-panel-slot]')).toBeNull());
      const openB = document.getElementById('wb-open-b')!;
      openB.focus();
      fireEvent.click(openB);

      const dialog = screen.getByRole('dialog', { name: TITLE_B });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(container.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
      expect(screen.getByTestId('wb-content').closest('[inert]')).not.toBeNull();
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

      // Escape closes the modal, clears inert, and calls onCloseInspector.
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('wb-content').closest('[inert]')).toBeNull();

      // 5. Opening from closed while narrow (e.g. 960px viewport -> 720px host): real modal with inert/focus/Escape.
      resizeTo(720);
      const openA = document.getElementById('wb-open-a')!;
      openA.focus();
      fireEvent.click(openA);
      const dialogA = screen.getByRole('dialog', { name: TITLE });
      expect(dialogA).toHaveAttribute('aria-modal', 'true');
      expect(screen.getByTestId('wb-content').closest('[inert]')).not.toBeNull();
      await waitFor(() => expect(dialogA.contains(document.activeElement)).toBe(true));
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(onClose).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.ResizeObserver = origRO;
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it('wide mount with initial selection auto-hides on narrow and reopens on selecting another item or re-clicking the same item (#2101)', async () => {
    const observers = new Set<() => void>();
    let hostWidth = 860;
    const origRO = globalThis.ResizeObserver;
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

    globalThis.ResizeObserver = class {
      private cb: () => void;
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver);
      }
      observe() {
        observers.add(this.cb);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.cb);
      }
    };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return hostWidth;
      },
    });

    const resizeTo = (width: number) => {
      hostWidth = width;
      act(() => {
        for (const cb of observers) cb();
      });
    };

    const InitialSelectionHarness: React.FC = () => {
      // Mounted wide with an initial selection already active.
      const [selection, setSelection] = useState<'a' | 'b' | null>('a');
      const [openTick, setOpenTick] = useState(0);
      const pick = (next: 'a' | 'b') => {
        setSelection(next);
        setOpenTick((n) => n + 1);
      };
      return (
        <ThemeProvider>
          <Workbench
            inspector={
              selection === 'a'
                ? { id: 'wb-inspector', title: TITLE, viewKey: 'a', body: <p>{DETAILS}</p> }
                : selection === 'b'
                  ? { id: 'wb-inspector', title: TITLE_B, viewKey: 'b', body: <p>{DETAILS_B}</p> }
                  : null
            }
            onCloseInspector={() => setSelection(null)}
            openSignal={openTick}
            storageKey="test.workbenchInitial2101"
          >
            <div data-testid="wb-content">
              <button type="button" id="wb-pick-a" onClick={() => pick('a')}>
                {INSPECT}
              </button>
              <button type="button" id="wb-pick-b" onClick={() => pick('b')}>
                {INSPECT_B}
              </button>
            </div>
          </Workbench>
        </ThemeProvider>
      );
    };

    try {
      const { container } = render(<InitialSelectionHarness />);
      expect(document.getElementById('wb-inspector')).not.toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();

      // Narrow to 620px: must auto-hide cleanly (never leave overlayOpen stuck true from wide mount).
      resizeTo(620);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(container.querySelector('[data-acc-settings-panel-scrim]')).toBeNull();
      await waitFor(() => expect(container.querySelector('[data-acc-settings-panel-slot]')).toBeNull());

      // Re-clicking the ALREADY-SELECTED item 'a' while narrow must reopen the modal sheet for 'a'.
      const pickA = document.getElementById('wb-pick-a')!;
      pickA.focus();
      fireEvent.click(pickA);
      const dialogA = screen.getByRole('dialog', { name: TITLE });
      expect(dialogA).toHaveAttribute('aria-modal', 'true');
      expect(screen.getByTestId('wb-content').closest('[inert]')).not.toBeNull();
      await waitFor(() => expect(dialogA.contains(document.activeElement)).toBe(true));

      // Widen back to 860px (returns inline), narrow again (auto-hides), then select another item 'b': opens modal for 'b'.
      resizeTo(860);
      expect(screen.queryByRole('dialog')).toBeNull();
      resizeTo(620);
      await waitFor(() => expect(container.querySelector('[data-acc-settings-panel-slot]')).toBeNull());

      const pickB = document.getElementById('wb-pick-b')!;
      pickB.focus();
      fireEvent.click(pickB);
      const dialogB = screen.getByRole('dialog', { name: TITLE_B });
      expect(dialogB).toHaveAttribute('aria-modal', 'true');
      expect(screen.getByTestId('wb-content').closest('[inert]')).not.toBeNull();
      await waitFor(() => expect(dialogB.contains(document.activeElement)).toBe(true));

      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByTestId('wb-content').closest('[inert]')).toBeNull();
    } finally {
      globalThis.ResizeObserver = origRO;
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });
});
