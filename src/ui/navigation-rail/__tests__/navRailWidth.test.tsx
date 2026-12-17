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

// Guards the rail's width (240 by default, remembered across sessions and across agents):
// 1. Default expanded width is 240px (min 240px, max 480px, collapsed 52px).
// 2. Stored under `acc.navRail.width` so stale 288px entries under `navRail.width` drop on load.
// 3. Pointer drag, keyboard splitter keys and double-click reset commit and persist the live width without stale-closure drift.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { NavRail } from '../NavRail.tsx';
import { NavRailResizeEdge } from '../NavRailResizeEdge.tsx';
import {
  getNavRailWidth,
  NAV_RAIL_COLLAPSED_WIDTH,
  NAV_RAIL_COLLAPSE_THRESHOLD,
  NAV_RAIL_DEFAULT_WIDTH,
  NAV_RAIL_MAX_WIDTH,
  NAV_RAIL_MIN_WIDTH,
  NAV_RAIL_WIDTH_STORAGE_KEY,
  resetNavRailWidth,
  setNavRailWidth,
  syncNavRailWidthFromStorage,
  useNavRailWidth,
} from '../navRailWidth.ts';

beforeEach(() => {
  window.localStorage.clear();
  resetNavRailWidth();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetNavRailWidth();
});

describe('navRailWidth (`[panel width 240]`)', () => {
  it('defaults to 240px expanded (min 128px) and 52px collapsed, ignoring stale pre-240 `navRail.width` entries', () => {
    expect(NAV_RAIL_DEFAULT_WIDTH).toBe(240);
    expect(NAV_RAIL_MIN_WIDTH).toBe(128);
    expect(NAV_RAIL_MAX_WIDTH).toBe(480);
    expect(NAV_RAIL_COLLAPSED_WIDTH).toBe(52);
    window.localStorage.setItem('navRail.width', '288');
    syncNavRailWidthFromStorage();
    expect(getNavRailWidth()).toBe(240);
  });

  it('commits a synchronous pointer drag to localStorage without stale-closure loss, and resets to 240px on double-click or Enter', () => {
    const { getByRole } = render(<NavRailResizeEdge />);
    const edge = getByRole('separator');
    expect(edge.getAttribute('aria-valuenow')).toBe('240');

    // Synchronous pointerDown → pointerMove → pointerUp in one tick: endDrag must persist 312, not the 240 closure.
    fireEvent.pointerDown(edge, { button: 0, clientX: 240, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 312, pointerId: 1 });
    fireEvent.pointerUp(edge, { clientX: 312, pointerId: 1 });
    expect(getNavRailWidth()).toBe(312);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('312');
    expect(edge.getAttribute('aria-valuenow')).toBe('312');

    // Keyboard step, End, Home, Enter reset.
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(getNavRailWidth()).toBe(328);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('328');

    fireEvent.keyDown(edge, { key: 'End' });
    expect(getNavRailWidth()).toBe(480);
    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(getNavRailWidth()).toBe(240);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('240');

    // Drag wider again, then double-click resets to 240.
    act(() => {
      fireEvent.keyDown(edge, { key: 'End' });
    });
    expect(getNavRailWidth()).toBe(480);
    fireEvent.doubleClick(edge);
    expect(getNavRailWidth()).toBe(240);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('240');
  });
});

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const ResizableRailHost: React.FC<{ initialExpanded?: boolean }> = ({ initialExpanded = true }) => {
  const [expanded, setExpanded] = useState(initialExpanded);
  return (
    <div data-testid="host" data-expanded={String(expanded)}>
      <NavRail
        isExpanded={expanded}
        resizable
        showHeader={false}
        headerTitle={null}
        onToggleExpand={() => setExpanded((prev) => !prev)}
        onExpandedChange={setExpanded}
      >
        <div data-testid="body" />
      </NavRail>
    </div>
  );
};

describe('NavRail drag-to-collapse and drag-to-expand', () => {
  it('allows narrow resizing down to 128px, follows pointer below 128 with live preview, snaps back to 128 above threshold, and collapses to 52 past threshold while keeping the last expanded width', async () => {
    expect(NAV_RAIL_COLLAPSE_THRESHOLD).toBe(90);
    setNavRailWidth(320);
    const { getByRole, getByTestId, container } = render(<ResizableRailHost />);
    const nav = container.querySelector('nav')!;
    const edge = getByRole('separator');
    expect(nav.style.width).toBe('320px');
    expect(nav.className).toContain('motion-reduce:transition-none');
    expect(edge.getAttribute('aria-valuemin')).toBe('52');
    expect(edge.getAttribute('aria-valuemax')).toBe('480');
    expect(edge.getAttribute('aria-valuenow')).toBe('320');

    // Drag narrow to 144px (>= 128 min): persists narrow expanded width.
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 320, pointerId: 10 });
      fireEvent.pointerMove(window, { clientX: 144, pointerId: 10 });
      await nextFrame();
      fireEvent.pointerUp(window, { clientX: 144, pointerId: 10 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('144px');
    expect(getNavRailWidth()).toBe(144);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('144');

    // Drag below min (128) but above threshold (90): live preview tracks pointer (110px), still expanded.
    act(() => setNavRailWidth(320));
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 320, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 110, pointerId: 1 });
      await nextFrame();
    });
    expect(nav.style.width).toBe('110px');
    expect(container.querySelector('[data-nav-rail-footer-slot]')?.getAttribute('data-nav-rail-footer-slot')).toBe('expanded');
    expect(nav.className).toContain('transition-[background-color]');
    // Release above threshold snaps back to 128 without collapsing.
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 110, pointerId: 1 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('128px');
    expect(getNavRailWidth()).toBe(128);

    // Widen back to 320, then drag past threshold (<= 90): live preview switches to collapsed 52px.
    act(() => setNavRailWidth(320));
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 320, pointerId: 2 });
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 2 });
      await nextFrame();
    });
    expect(nav.style.width).toBe('52px');
    expect(container.querySelector('[data-nav-rail-footer-slot]')?.getAttribute('data-nav-rail-footer-slot')).toBe('collapsed');
    // Release past threshold collapses to 52px and preserves 320px as the last expanded width.
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 80, pointerId: 2 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    expect(nav.style.width).toBe('52px');
    expect(getNavRailWidth()).toBe(320);
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('320');
    // Collapsed rail keeps its resize edge mounted.
    expect(getByRole('separator').getAttribute('aria-valuenow')).toBe('52');
  });

  it('cancels drag-to-collapse when dragged back above threshold or on Escape', async () => {
    setNavRailWidth(320);
    const { getByRole, getByTestId, container } = render(<ResizableRailHost />);
    const nav = container.querySelector('nav')!;
    const edge = getByRole('separator');

    // Drag past threshold (<= 90) then back above threshold (110) before release: stays expanded at min (128).
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 320, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 1 });
      await nextFrame();
    });
    expect(nav.style.width).toBe('52px');
    await act(async () => {
      fireEvent.pointerMove(window, { clientX: 110, pointerId: 1 });
      await nextFrame();
    });
    expect(nav.style.width).toBe('110px');
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 110, pointerId: 1 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('128px');

    // Drag past threshold then press Escape: restores 320px and stays expanded.
    act(() => setNavRailWidth(320));
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 320, pointerId: 2 });
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 2 });
      await nextFrame();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      fireEvent.pointerUp(window, { clientX: 80, pointerId: 2 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('320px');
    expect(getNavRailWidth()).toBe(320);
  });

  it('drags a collapsed rail outward past the threshold to expand back to the last expanded width (or pointer width >= 128)', async () => {
    setNavRailWidth(320);
    const { getByRole, getByTestId, container } = render(<ResizableRailHost initialExpanded={false} />);
    const nav = container.querySelector('nav')!;
    const edge = getByRole('separator');
    expect(nav.style.width).toBe('52px');
    expect(edge.getAttribute('aria-valuenow')).toBe('52');

    // A plain click on the separator does not trigger the collapsed nav click-to-expand.
    fireEvent.click(edge);
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');

    // Drag outward short of threshold (52 -> 80): stays collapsed.
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 52, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 1 });
      await nextFrame();
      fireEvent.pointerUp(window, { clientX: 80, pointerId: 1 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    expect(nav.style.width).toBe('52px');

    // Drag outward past threshold into the snap zone (52 -> 110): live preview shows expanded 110px,
    // releasing restores the last expanded width (320px).
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 52, pointerId: 2 });
      fireEvent.pointerMove(window, { clientX: 110, pointerId: 2 });
      await nextFrame();
    });
    expect(nav.style.width).toBe('110px');
    expect(container.querySelector('[data-nav-rail-footer-slot]')?.getAttribute('data-nav-rail-footer-slot')).toBe('expanded');
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 110, pointerId: 2 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('320px');
    expect(getNavRailWidth()).toBe(320);

    // Collapse again, drag outward to 360 then press Escape: stays collapsed and keeps 320px.
    fireEvent.keyDown(edge, { key: 'Home' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 52, pointerId: 3 });
      fireEvent.pointerMove(window, { clientX: 360, pointerId: 3 });
      await nextFrame();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      fireEvent.pointerUp(window, { clientX: 360, pointerId: 3 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    expect(nav.style.width).toBe('52px');
    expect(getNavRailWidth()).toBe(320);

    // Drag outward past 128 to 360 and release: expands directly to 360px.
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 52, pointerId: 4 });
      fireEvent.pointerMove(window, { clientX: 360, pointerId: 4 });
      await nextFrame();
      fireEvent.pointerUp(window, { clientX: 360, pointerId: 4 });
    });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(nav.style.width).toBe('360px');
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('360');
  });

  it('supports keyboard collapse and expand on the splitter while keeping Enter resetting to 240 and preserving focus', () => {
    setNavRailWidth(144);
    const { getByRole, getByTestId } = render(<ResizableRailHost />);
    const edge = getByRole('separator');
    edge.focus();

    // ArrowLeft steps 144 -> 128, then another ArrowLeft at 128 collapses to 52 while keeping focus.
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('128');

    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    expect(edge.getAttribute('aria-valuenow')).toBe('52');
    expect(document.activeElement).toBe(edge);

    // ArrowRight from collapsed expands back to 128.
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('128');
    expect(document.activeElement).toBe(edge);

    // End -> 480, Home -> collapses to 52 (keeping 480 as last expanded width), ArrowRight -> restores 480.
    fireEvent.keyDown(edge, { key: 'End' });
    expect(edge.getAttribute('aria-valuenow')).toBe('480');
    fireEvent.keyDown(edge, { key: 'Home' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    expect(edge.getAttribute('aria-valuenow')).toBe('52');
    expect(getNavRailWidth()).toBe(480);

    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('480');

    // Enter resets to 240 and never collapses.
    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('240');
    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('240');

    // From collapsed, End expands to 480, Enter expands to 240, double-click expands to 240.
    fireEvent.keyDown(edge, { key: 'Home' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('false');
    fireEvent.keyDown(edge, { key: 'End' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('480');

    fireEvent.keyDown(edge, { key: 'Home' });
    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('240');

    fireEvent.keyDown(edge, { key: 'Home' });
    fireEvent.doubleClick(edge);
    expect(getByTestId('host').getAttribute('data-expanded')).toBe('true');
    expect(edge.getAttribute('aria-valuenow')).toBe('240');
  });

  it('clears dragging and preview state if NavRailResizeEdge unmounts mid-drag', async () => {
    const StateObserver: React.FC = () => {
      const s = useNavRailWidth();
      return (
        <output
          data-testid="rail-state"
          data-dragging={String(s.dragging)}
          data-preview-width={String(s.previewWidth)}
          data-preview-collapsed={String(s.previewCollapsed)}
        />
      );
    };
    const Host: React.FC<{ mounted: boolean }> = ({ mounted }) => (
      <>
        <StateObserver />
        {mounted && <NavRailResizeEdge isExpanded onExpandedChange={() => {}} />}
      </>
    );

    const { getByRole, getByTestId, rerender } = render(<Host mounted />);
    const edge = getByRole('separator');
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 240, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 70, pointerId: 1 });
      await nextFrame();
    });
    expect(getByTestId('rail-state').getAttribute('data-dragging')).toBe('true');
    expect(getByTestId('rail-state').getAttribute('data-preview-collapsed')).toBe('true');

    // Unmount mid-drag without pointerUp: shared store must reset dragging and preview.
    rerender(<Host mounted={false} />);
    expect(getByTestId('rail-state').getAttribute('data-dragging')).toBe('false');
    expect(getByTestId('rail-state').getAttribute('data-preview-width')).toBe('null');
    expect(getByTestId('rail-state').getAttribute('data-preview-collapsed')).toBe('null');
  });

  it('syncs showHeader and fab to visualExpanded during live drag preview', async () => {
    const FabProbe: React.FC<{ expanded?: boolean }> = ({ expanded }) => (
      <div data-testid="fab-probe" data-expanded={String(expanded)} />
    );
    const { getByRole, getByTestId } = render(
      <NavRail
        isExpanded
        resizable
        showHeader
        headerTitle={<span data-testid="header-title" />}
        fab={<FabProbe />}
        onToggleExpand={() => {}}
        onExpandedChange={() => {}}
      >
        <div data-testid="body" />
      </NavRail>,
    );
    const edge = getByRole('separator');
    expect(getByTestId('fab-probe').getAttribute('data-expanded')).toBe('true');
    expect(getByTestId('header-title').parentElement?.getAttribute('aria-hidden')).toBe('false');

    // Drag past collapse threshold (<= 90): header and fab must reflect collapsed live preview.
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 240, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 70, pointerId: 1 });
      await nextFrame();
    });
    expect(getByTestId('fab-probe').getAttribute('data-expanded')).toBe('false');
    expect(getByTestId('header-title').parentElement?.getAttribute('aria-hidden')).toBe('true');

    // Escape restores expanded state.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      fireEvent.pointerUp(window, { clientX: 70, pointerId: 1 });
    });
    expect(getByTestId('fab-probe').getAttribute('data-expanded')).toBe('true');
    expect(getByTestId('header-title').parentElement?.getAttribute('aria-hidden')).toBe('false');
  });
});
