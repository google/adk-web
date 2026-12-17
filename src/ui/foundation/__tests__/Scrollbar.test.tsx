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

// Set React act environment flag
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { Scrollbar, type ScrollbarRef } from '../Scrollbar.tsx';
import { TOOLTIP_JUMP_TO_BOTTOM } from '../../../copy.ts';

// Mock ResizeObserver. We retain the callback in `_resizeCallback` for
// future tests that need to trigger size changes; it's prefixed with `_`
// so the unused-vars rule treats it as intentional.
let _resizeCallback: (entries: any[]) => void = () => {};

class MockResizeObserver {
  constructor(callback: (entries: any[]) => void) {
    _resizeCallback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.stubGlobal('ResizeObserver', MockResizeObserver);

describe('Scrollbar – Jump to Bottom', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  // ── Rendering gate ────────────────────────────────────────────────────

  it('should NOT render the jump-to-bottom button when showJumpToBottom is absent', () => {
    act(() => {
      root.render(
        <Scrollbar>
          {/* Test fixture text — not user-facing copy. */}
          {/* eslint-disable-next-line acc/no-inline-user-copy */}
          <div>short content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(`[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`);
    expect(btn).toBeNull();
  });

  it('should render the jump-to-bottom button (hidden) when showJumpToBottom is true', () => {
    act(() => {
      root.render(
        <Scrollbar showJumpToBottom>
          {/* Test fixture text — not user-facing copy. */}
          {/* eslint-disable-next-line acc/no-inline-user-copy */}
          <div>short content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(`[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`);
    // Button element is in the DOM (for CSS transition), but visually hidden
    // because content is not scrollable
    expect(btn).not.toBeNull();
  });

  // ── Visibility based on scroll position ───────────────────────────────

  it('should show the button with opacity 0 when content is at the bottom', () => {
    act(() => {
      root.render(
        <Scrollbar showJumpToBottom>
          <div>content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(
      `[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`,
    ) as HTMLElement;
    expect(btn).not.toBeNull();
    // When at bottom (default state), button should be invisible
    expect(btn.style.opacity).toBe('0');
    expect(btn.style.pointerEvents).toBe('none');
  });

  // ── Accessible labelling ──────────────────────────────────────────────

  it('should have the correct aria-label and no native title (uses kit Tooltip)', () => {
    act(() => {
      root.render(
        <Scrollbar showJumpToBottom>
          <div>content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(
      `[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`,
    ) as HTMLElement;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute('title')).toBeNull();
    expect(btn.getAttribute('aria-label')).toBe(TOOLTIP_JUMP_TO_BOTTOM);
    expect(btn.getAttribute('type')).toBe('button');
  });

  // ── Icon content ──────────────────────────────────────────────────────

  it('should render an arrow_downward icon', () => {
    act(() => {
      root.render(
        <Scrollbar showJumpToBottom>
          <div>content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(
      `[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`,
    ) as HTMLElement;
    // The Icon component renders a <span> with the material-symbols-rounded class
    // (plus the legacy material-symbols-rounded alias).
    const iconSpan = btn?.querySelector('[aria-hidden="true"]');
    expect(iconSpan).not.toBeNull();
    expect(iconSpan?.textContent?.trim()).toBe('arrow_downward');
  });

  // ── Does not render for horizontal orientation ────────────────────────

  it('should NOT render the button for horizontal orientation', () => {
    act(() => {
      root.render(
        <Scrollbar showJumpToBottom orientation="horizontal">
          <div>content</div>
        </Scrollbar>,
      );
    });

    const btn = container.querySelector(`[aria-label="${TOOLTIP_JUMP_TO_BOTTOM}"]`);
    expect(btn).toBeNull();
  });

  // ── scrollToBottom imperative handle ──────────────────────────────────

  it('should expose scrollToBottom on the imperative ref', () => {
    const ref = React.createRef<ScrollbarRef>();

    act(() => {
      root.render(
        <Scrollbar ref={ref} showJumpToBottom>
          <div>content</div>
        </Scrollbar>,
      );
    });

    expect(ref.current).not.toBeNull();
    expect(typeof ref.current!.scrollToBottom).toBe('function');
    // Should not throw
    expect(() => ref.current!.scrollToBottom()).not.toThrow();
  });
});
