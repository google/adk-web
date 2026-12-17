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

// UiStateProvider's nav auto-collapse: the rail collapses when the viewport is narrower than the collapse breakpoint
// and comes back when it is wide again. A route may move the breakpoint (`setNavCollapseBreakpoint`): the rail is
// checked against the new one at once, and setting the breakpoint it already has checks nothing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { mockViewport, restoreViewport } from '../../ui/shared/testing/viewport.ts';
import {
  NAV_COLLAPSE_BREAKPOINT_PX,
  NAV_EXPANDED_STORAGE_KEY,
  NAV_EXPAND_HYSTERESIS_PX,
  UiStateProvider,
  useUiState,
} from '../UiStateContext.tsx';

const ROOMIER_BREAKPOINT_PX = 1221;

/** The provider's value, read through a hook under it: `ui()` is always the latest. */
const mount = () => {
  const { result } = renderHook(() => useUiState(), { wrapper: UiStateProvider });
  return () => result.current;
};

// Between the two breakpoints (and above NAV_COLLAPSE_BREAKPOINT_PX + NAV_EXPAND_HYSTERESIS_PX = 1128):
// wide for the default one, narrow for the roomier one.
const WIDTH = 1140;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  restoreViewport();
  window.localStorage.clear();
});

describe('UiStateProvider nav auto-collapse', () => {
  it('collapses below the breakpoint and restores above it', () => {
    const viewport = mockViewport(WIDTH);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(true);
    act(() => viewport.resize(NAV_COLLAPSE_BREAKPOINT_PX - 100));
    expect(ui().isNavExpanded).toBe(false);
    act(() => viewport.resize(WIDTH));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('checks the rail against a new breakpoint at once', () => {
    mockViewport(WIDTH);
    const ui = mount();
    expect(WIDTH).toBeLessThan(ROOMIER_BREAKPOINT_PX);
    act(() => ui().setNavCollapseBreakpoint(ROOMIER_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(false);
    act(() => ui().setNavCollapseBreakpoint(NAV_COLLAPSE_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('listens at the new breakpoint from then on', () => {
    const viewport = mockViewport(ROOMIER_BREAKPOINT_PX + 100);
    const ui = mount();
    act(() => ui().setNavCollapseBreakpoint(ROOMIER_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(true);
    act(() => viewport.resize(WIDTH));
    expect(ui().isNavExpanded).toBe(false);
    act(() => viewport.resize(ROOMIER_BREAKPOINT_PX + 100));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('leaves a rail the person reopened alone when the same breakpoint is set again', () => {
    mockViewport(WIDTH);
    const ui = mount();
    act(() => ui().setNavCollapseBreakpoint(ROOMIER_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(false);
    act(() => ui().setIsNavExpanded(true, { persist: false }));
    act(() => ui().setNavCollapseBreakpoint(ROOMIER_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('mounts iPad landscape (1024px) auto-collapsed without overwriting storage and auto-expands past hysteresis', () => {
    const viewport = mockViewport(1024);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(false);
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBeNull();
    act(() => viewport.resize(NAV_COLLAPSE_BREAKPOINT_PX + NAV_EXPAND_HYSTERESIS_PX));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('holds collapsed across the hysteresis deadband until >= breakpoint + 48px', () => {
    const viewport = mockViewport(1280);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(true);
    act(() => viewport.resize(1024));
    expect(ui().isNavExpanded).toBe(false);
    act(() => viewport.resize(1100));
    expect(ui().isNavExpanded).toBe(false);
    act(() => viewport.resize(NAV_COLLAPSE_BREAKPOINT_PX + NAV_EXPAND_HYSTERESIS_PX));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('never overrides an explicit manual collapse after narrowing and widening', () => {
    const viewport = mockViewport(1440);
    const ui = mount();
    act(() => ui().setIsNavExpanded(false));
    expect(ui().isNavExpanded).toBe(false);
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('false');
    act(() => viewport.resize(900));
    expect(ui().isNavExpanded).toBe(false);
    act(() => viewport.resize(1440));
    expect(ui().isNavExpanded).toBe(false);
  });

  it('honors manual expand at 1024px and re-engages auto-collapse after widening and shrinking back', () => {
    const viewport = mockViewport(1024);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(false);
    act(() => {
      ui().clearAutoCollapseRestore();
      ui().setIsNavExpanded(true);
    });
    expect(ui().isNavExpanded).toBe(true);
    act(() => viewport.resize(1440));
    expect(ui().isNavExpanded).toBe(true);
    act(() => viewport.resize(1024));
    expect(ui().isNavExpanded).toBe(false);
  });

  it('collapses when raising breakpoint at 1120px and restores immediately when lowering back to 1080px', () => {
    mockViewport(1120);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(true);
    act(() => ui().setNavCollapseBreakpoint(1150));
    expect(ui().isNavExpanded).toBe(false);
    act(() => ui().setNavCollapseBreakpoint(NAV_COLLAPSE_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(true);
  });

  it('honors an explicit manual expand while narrow even when a route changes the collapse breakpoint', () => {
    mockViewport(1024);
    const ui = mount();
    expect(ui().isNavExpanded).toBe(false);
    act(() => {
      ui().clearAutoCollapseRestore();
      ui().setIsNavExpanded(true);
    });
    expect(ui().isNavExpanded).toBe(true);
    act(() => ui().setNavCollapseBreakpoint(1136));
    expect(ui().isNavExpanded).toBe(true);
    act(() => ui().setNavCollapseBreakpoint(NAV_COLLAPSE_BREAKPOINT_PX));
    expect(ui().isNavExpanded).toBe(true);
  });
});
