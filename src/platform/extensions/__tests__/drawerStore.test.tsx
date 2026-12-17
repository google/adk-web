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

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { LUM_SHEET_DEFAULT_WIDTH } from '../../../ui/overlays/Sheet.tsx';
import {
  EXTENSIONS_DRAWER_DEFAULT_WIDTH,
  EXTENSIONS_DRAWER_MAX_WIDTH,
  EXTENSIONS_DRAWER_MIN_WIDTH,
  useExtensionsDrawerWidth,
} from '../drawerStore.ts';

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setViewportWidth(1024);
});

describe('Extensions drawer width (`useExtensionsDrawerWidth`)', () => {
  it('defaults to the UI kit Sheet 384px width and stays resizable up to 960px (D-139)', () => {
    window.localStorage.clear();
    setViewportWidth(1440);
    expect(EXTENSIONS_DRAWER_MIN_WIDTH).toBe(LUM_SHEET_DEFAULT_WIDTH);
    expect(EXTENSIONS_DRAWER_DEFAULT_WIDTH).toBe(LUM_SHEET_DEFAULT_WIDTH);
    expect(EXTENSIONS_DRAWER_MAX_WIDTH).toBe(960);

    const { result } = renderHook(() => useExtensionsDrawerWidth());
    expect(result.current.width).toBe(384);
    expect(result.current.defaultWidth).toBe(384);
    expect(result.current.min).toBe(384);
    expect(result.current.max).toBe(960);
    // Mounting with no stored width must not write the default into localStorage.
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBeNull();

    // Dragging defers persistence until drag ends, then saves the resized width.
    act(() => {
      result.current.onDragChange(true);
      result.current.onChange(640);
    });
    expect(result.current.width).toBe(640);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBeNull();

    act(() => result.current.onDragChange(false));
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBe('640');

    act(() => result.current.onReset());
    expect(result.current.width).toBe(384);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBe('384');
  });

  it('migrates legacy auto-written 520px storage to 384px while preserving other custom widths', () => {
    setViewportWidth(1440);
    window.localStorage.setItem('acc.extensions.drawerWidth', '520');
    const legacy = renderHook(() => useExtensionsDrawerWidth());
    expect(legacy.result.current.width).toBe(384);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBe('520');
    legacy.unmount();

    window.localStorage.setItem('acc.extensions.drawerWidth', '640');
    const custom = renderHook(() => useExtensionsDrawerWidth());
    expect(custom.result.current.width).toBe(640);
    custom.unmount();
  });

  it('caps resized width on narrower viewports while defaulting to 384px', () => {
    window.localStorage.clear();
    setViewportWidth(800);

    const { result } = renderHook(() => useExtensionsDrawerWidth());
    expect(result.current.width).toBe(384);
    expect(result.current.max).toBe(704);

    act(() => result.current.onChange(900));
    expect(result.current.width).toBe(704);
  });
});
