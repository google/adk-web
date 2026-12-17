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

// The full Playground on narrow windows: a phone opens on the conversation with the settings panel closed, and
// the header's panel toggle opens it over the conversation. Below 1024px a canvas with no room beside the conversation
// opens over it as a sheet; from 1024px up it stays beside it, as before.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { mockViewport, restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { PlaygroundView } from '../PlaygroundView.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const renderView = (entry = '/agents/support_agent/playground') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <PlaygroundView />
        </PlatformQueryProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

const panel = () => document.querySelector('[data-acc-settings-panel-slot]');

/** The Playground's workspace `width` px wide (jsdom lays nothing out). */
const workspaceWidth = (width: number) =>
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width, height: 800, top: 0, left: 0, right: width, bottom: 800, x: 0, y: 0, toJSON: () => ({}) });

beforeEach(() => {
  window.localStorage.clear();
  testHubClient = undefined;
});

afterEach(() => {
  cleanup();
  restoreViewport();
  vi.restoreAllMocks();
  testHubClient = undefined;
});

describe('full Playground on narrow windows', () => {
  it('opens with the settings panel closed on a phone; the header toggle opens it', async () => {
    mockViewport(390);
    renderView();
    const toggle = await waitFor(() => document.getElementById('adk-playground-header-panel')!);
    expect(panel()).toBeNull();
    fireEvent.click(toggle);
    await waitFor(() => expect(panel()).not.toBeNull());
  });

  it('opens with the settings panel at tablet width', async () => {
    mockViewport(768);
    renderView();
    await waitFor(() => expect(panel()).not.toBeNull());
    expect(document.getElementById('adk-playground-header-panel')).toBeNull();
  });

  // Both windows leave a 716px workspace (768 beside the 52px rail, 1024 beside the 308px expanded nav): too
  // narrow for the conversation and the canvas side by side (N5: the column needs its side air on top of 360px).
  it.each([
    [768, true],
    [1024, true],
  ])('at %dpx with a 716px workspace the canvas opens as a sheet: %s', async (width, asSheet) => {
    mockViewport(width);
    workspaceWidth(716);
    renderView('/agents/support_agent/playground?tab=trace');
    const canvas = await waitFor(() => document.getElementById('adk-canvas')!);
    expect(canvas.closest('[data-adk-canvas-sheet]') !== null).toBe(asSheet);
  });

  // At 960px with the 240px left nav, the 720px host cannot hold both a 320px Session panel and a 360px
  // conversation column (720 - 24 left - 356 reserve = 340 < 360). Auto-hide to the Show panel toggle; reopening
  // opens as an accessible modal sheet with 0px reservation, traps focus, and returns focus to Show panel on Escape.
  it('at 960px with a 720px workspace auto-hides the Session panel and reopens it as a modal scrim sheet', async () => {
    mockViewport(960);
    workspaceWidth(720);
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(720);
    try {
      const { container } = renderView();
      await waitFor(() => expect(document.getElementById('adk-playground-header-panel')).toBeTruthy());
      const toggle = document.getElementById('adk-playground-header-panel')!;
      expect(panel()).toBeNull();
      const root = container.firstElementChild as HTMLElement;
      expect(root.style.getPropertyValue('--adk-reserve')).toBe('0px');

      toggle.focus();
      fireEvent.click(toggle);
      await waitFor(() => expect(panel()).not.toBeNull());
      const dialog = panel()!;
      expect(dialog).toHaveAttribute('role', 'dialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog).toHaveAttribute('data-acc-settings-panel-overlay');
      expect(document.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
      expect(root.style.getPropertyValue('--adk-reserve')).toBe('0px');
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(document.getElementById('adk-playground-header-panel')).toBeTruthy());
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById('adk-playground-header-panel')));
    } finally {
      clientWidthSpy.mockRestore();
    }
  });

  // panelToggle.open reflects whether a right surface (panel or canvas) is actually shown, and closing
  // Canvas while narrow never resurrects the closed Canvas when the workspace widens.
  it('at 960px hides Show panel while a ?tab=trace canvas sheet is open, and closing Canvas never resurrects it on widen', async () => {
    mockViewport(960);
    let currentWidth = 720;
    const observers: Array<() => void> = [];
    const origRO = globalThis.ResizeObserver;
    class FakeRO {
      private cb: () => void;
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([{ contentRect: { width: currentWidth } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {
        observers.push(this.cb);
      }
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeRO as unknown as typeof ResizeObserver;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ width: currentWidth, height: 800, top: 0, left: 0, right: currentWidth, bottom: 800, x: 0, y: 0, toJSON: () => ({}) }));
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => currentWidth);
    try {
      renderView('/agents/support_agent/playground?tab=trace');
      await waitFor(() => expect(document.getElementById('adk-canvas')).toBeTruthy());
      expect(document.getElementById('adk-playground-header-panel')).toBeNull();

      // Close Canvas via its ✕ button while narrow: Canvas closes, Session panel stays auto-hidden.
      fireEvent.click(document.getElementById('adk-canvas-close')!);
      await waitFor(() => expect(document.getElementById('adk-canvas')).toBeNull());
      expect(document.getElementById('adk-playground-header-panel')).toBeTruthy();
      expect(panel()).toBeNull();

      // Widen to 1200px: the Session panel restores, and the closed Canvas stays closed.
      currentWidth = 1200;
      act(() => {
        for (const cb of observers) cb();
      });
      await waitFor(() => expect(panel()).not.toBeNull());
      expect(document.getElementById('adk-canvas')).toBeNull();
    } finally {
      globalThis.ResizeObserver = origRO;
      rectSpy.mockRestore();
      clientWidthSpy.mockRestore();
    }
  });
});
