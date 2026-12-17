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

import React, { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Tooltip } from '../Tooltip.tsx';
import { resetHoverQuietForTests } from '../hoverQuiet.ts';
import { coolTooltip } from '../tooltipWarmth.ts';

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

const ROW_LABEL = 'Row';
const DISABLED_LABEL = 'Disabled item';
const ANCHORED_LABEL = 'Anchored';
const TARGET_LABEL = 'Target';
const OBJ_LABEL = 'Obj';
const CB_LABEL = 'Cb';

describe('Tooltip followCursor, keyboard focus, scroll away, and ref merge', () => {
  beforeEach(() => {
    resetHoverQuietForTests();
    coolTooltip();
    Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('positions followCursor align="start" with start edge on pointer and flips near right edge', () => {
    render(
      <ThemeProvider>
        <Tooltip content="Unavailable reason" followCursor align="start">
          <button type="button">{ROW_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: ROW_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 120, 30);
      return rect(20, 200, 180, 36);
    });

    fireEvent.mouseEnter(btn, { clientX: 150, clientY: 220 });
    const tip = screen.getByRole('tooltip');
    expect(tip.style.left).toBe('150px');
    expect(tip.style.top).toBe('178px');

    fireEvent.mouseMove(btn, { clientX: 720, clientY: 220 });
    expect(tip.style.left).toBe('600px');
    expect(tip.style.top).toBe('178px');
  });

  it('drops stale cursorPos on keyboard focus (:focus-visible) even through a wrapper div', () => {
    const origMatches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      if (selector === ':focus-visible') return this.tagName === 'BUTTON';
      return origMatches.call(this, selector);
    });

    render(
      <ThemeProvider>
        <Tooltip content="Disabled hint" placement="top" align="start" followCursor>
          <div className="w-full">
            <button type="button">{DISABLED_LABEL}</button>
          </div>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: DISABLED_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 140, 28);
      return rect(40, 300, 200, 40);
    });

    fireEvent.mouseEnter(btn.parentElement!, { clientX: 500, clientY: 320 });
    expect(screen.getByRole('tooltip').style.left).toBe('500px');

    fireEvent.mouseLeave(btn.parentElement!);
    fireEvent.focus(btn);
    const tip = screen.getByRole('tooltip');
    expect(tip.style.left).toBe('40px');
    expect(tip.style.top).toBe('266px');
  });

  it('closes uncontrolled and controlled tooltips immediately on outside scroll', () => {
    const onOpenChange = vi.fn();
    const ControlledHost: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <ThemeProvider>
          <Tooltip content="Controlled tip" open={open} onOpenChange={(next) => { onOpenChange(next); setOpen(next); }}>
            <button type="button">{ANCHORED_LABEL}</button>
          </Tooltip>
        </ThemeProvider>
      );
    };

    render(<ControlledHost />);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Controlled tip');

    fireEvent.scroll(window);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('dismisses uncontrolled tooltip on scroll away and opens next hover only after pointer moves', () => {
    render(
      <ThemeProvider>
        <Tooltip content="Uncontrolled tip">
          <button type="button">{TARGET_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: TARGET_LABEL });
    fireEvent.mouseEnter(btn);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Uncontrolled tip');

    fireEvent.scroll(window);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Pointer enter during scroll quiet window waits for a real pointermove over the trigger before opening.
    fireEvent.mouseEnter(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => {
      btn.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 25, clientY: 25 }));
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Uncontrolled tip');
  });

  it('preserves child object and callback refs alongside tooltip anchor ref', () => {
    let observedObj: HTMLElement | null = null;
    const cbRef = vi.fn();

    const ObjHarness: React.FC = () => {
      const ref = useRef<HTMLButtonElement>(null);
      return (
        <ThemeProvider>
          <Tooltip content="Object ref tip">
            <button
              type="button"
              ref={ref}
              onClick={() => {
                observedObj = ref.current;
              }}
            >
              {OBJ_LABEL}
            </button>
          </Tooltip>
          <Tooltip content="Callback ref tip">
            <button type="button" ref={cbRef}>
              {CB_LABEL}
            </button>
          </Tooltip>
        </ThemeProvider>
      );
    };

    render(<ObjHarness />);
    const objBtn = screen.getByRole('button', { name: OBJ_LABEL });
    fireEvent.click(objBtn);
    expect(observedObj).toBe(objBtn);

    const cbBtn = screen.getByRole('button', { name: CB_LABEL });
    expect(cbRef).toHaveBeenCalledWith(cbBtn);
  });
});
