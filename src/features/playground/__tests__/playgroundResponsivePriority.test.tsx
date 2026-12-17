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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { NAV_COLLAPSE_BREAKPOINT_PX, UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { mockViewport, restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { PlaygroundView, playgroundNavCollapseBreakpoint } from '../PlaygroundView.tsx';

const renderView = (entry = '/agents/support_agent/playground') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ThemeProvider>
        <UiStateProvider>
          <PlatformQueryProvider queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <PlaygroundView />
          </PlatformQueryProvider>
        </UiStateProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

const panelSlot = () => document.querySelector<HTMLElement>('[data-acc-settings-panel-slot]');
const panelScrim = () => document.querySelector<HTMLElement>('[data-acc-settings-panel-scrim]');
const headerToggle = () => document.getElementById('adk-playground-header-panel');

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  restoreViewport();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('playgroundNavCollapseBreakpoint', () => {
  it('prioritizes Chat > Right Panel/Canvas > Left NavRail across default, narrow, and wide rail widths', () => {
    expect(NAV_COLLAPSE_BREAKPOINT_PX).toBe(1080);

    // Session panel open (340px + 12px float + 24px air = 376px reserve, + 520px chat comfort):
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 240, panelOpen: true, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1136);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 128, panelOpen: true, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1080);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 360, panelOpen: true, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1256);

    // Canvas open (860px comfortable workspace beside rail):
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 240, panelOpen: true, canvasOpen: true, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1100);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 128, panelOpen: true, canvasOpen: true, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1080);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 360, panelOpen: true, canvasOpen: true, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1220);

    // Right side closed:
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 240, panelOpen: false, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1080);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 128, panelOpen: false, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1080);
    expect(
      playgroundNavCollapseBreakpoint({ navWidth: 360, panelOpen: false, canvasOpen: false, panelWidth: 340, panelFloat: 12 }),
    ).toBe(1080);
  });
});

describe('Playground responsive priority and sheet behavior', () => {
  it('auto-folds the Session panel at 640x900 (rootWidth 588px), opens as a scrimmed sheet on toggle, and closes on scrim click', async () => {
    mockViewport(640);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(588);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 588,
      height: 900,
      top: 0,
      left: 0,
      right: 588,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    renderView();

    // Priority 1 auto-fold: Session panel folds automatically so chat/composer remain unobstructed.
    await waitFor(() => expect(headerToggle()).not.toBeNull());
    await waitFor(() => expect(panelSlot()).toBeNull());

    // Clicking the header toggle opens the Session panel as an overlay sheet with backdrop scrim.
    fireEvent.click(headerToggle()!);
    await waitFor(() => expect(panelSlot()).not.toBeNull());
    expect(panelSlot()).toHaveAttribute('data-acc-settings-panel-overlay', '');
    expect(panelSlot()!.className).toContain('z-30');
    expect(panelScrim()).not.toBeNull();

    // Clicking the scrim dismisses the overlay sheet cleanly.
    fireEvent.click(panelScrim()!);
    await waitFor(() => expect(panelSlot()).toBeNull());
  });

  it('restores an auto-folded Session panel side-by-side when widening back to >= 800px (rootWidth 748px)', async () => {
    const observers: { target: Element; cb: ResizeObserverCallback }[] = [];
    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        observers.push({ target, cb: this.cb });
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    let currentRootWidth = 588;
    mockViewport(640);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => currentRootWidth);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      width: currentRootWidth,
      height: 900,
      top: 0,
      left: 0,
      right: currentRootWidth,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }));

    renderView();

    await waitFor(() => expect(headerToggle()).not.toBeNull());
    await waitFor(() => expect(panelSlot()).toBeNull());

    // Widen to 800px (collapsed rail leaves 748px workspace, >= 740px 360px-floor threshold): panel auto-restores side-by-side.
    currentRootWidth = 748;
    mockViewport(800);
    await act(async () => {
      for (const { target, cb } of observers) {
        cb([{ target, contentRect: { width: 748, height: 900 } as DOMRectReadOnly } as ResizeObserverEntry], {} as ResizeObserver);
      }
    });

    await waitFor(() => expect(panelSlot()).not.toBeNull());
    expect(panelSlot()).not.toHaveAttribute('data-acc-settings-panel-overlay');
    expect(panelScrim()).toBeNull();
  });

  it('does not apply negative -16px marginRight to PlaygroundHeader when canvasSheet is true', async () => {
    mockViewport(768);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 716,
      height: 800,
      top: 0,
      left: 0,
      right: 716,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    renderView('/agents/support_agent/playground?tab=trace');
    const canvas = await waitFor(() => document.getElementById('adk-canvas')!);
    expect(canvas.closest('[data-adk-canvas-sheet]')).not.toBeNull();

    const headerEl = document.getElementById('adk-playground-header') ?? document.querySelector('header');
    expect(headerEl).not.toBeNull();
    const headerMotionWrapper = headerEl!.parentElement!;
    expect(headerMotionWrapper.style.marginRight).not.toBe('-16px');
    expect(['', '0px']).toContain(headerMotionWrapper.style.marginRight);
  });
});
