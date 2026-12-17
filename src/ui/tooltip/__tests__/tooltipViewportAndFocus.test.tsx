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
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { FleetHoverProvider, Hoverable, MetricCard } from '../../../features/fleet/tables/FleetHoverCard.tsx';
import { isFocusRestoring, resetInputTracking, withFocusRestore } from '../../../sdk/core/kernel/inputSource.ts';
import { createFocusReturn } from '../../../sdk/core/popups/focusReturn.ts';
import { hoverCardPreset } from '../../../sdk/core/popups/presets.ts';
import { usePopup } from '../../../sdk/react/usePopup.ts';
import { Tooltip } from '../Tooltip.tsx';
import { resetHoverQuietForTests } from '../hoverQuiet.ts';
import { resetTooltipsForTests } from '../tooltipWarmth.ts';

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

const BUTTON_LABEL = 'Action';

describe('Tooltip viewport clamping (8px VIEWPORT_MARGIN)', () => {
  beforeEach(() => {
    resetHoverQuietForTests();
    resetTooltipsForTests();
    Object.defineProperty(window, 'innerWidth', { value: 960, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 960, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 720, configurable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    resetTooltipsForTests();
  });

  it('clamps placement="right" within [8, vpWidth - width - 8] when neither side fits', () => {
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 320, configurable: true });

    render(
      <ThemeProvider>
        <Tooltip content="Close panel (Esc)" placement="right">
          <button type="button">{BUTTON_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: BUTTON_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 200, 29);
      return rect(150, 200, 36, 36);
    });

    fireEvent.mouseEnter(btn);
    const tip = screen.getByRole('tooltip');
    const left = parseFloat(tip.style.left);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 200).toBeLessThanOrEqual(320 - 8);
  });

  it('clamps placement="left" within [8, vpWidth - width - 8] after flipping to the right', () => {
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 320, configurable: true });

    render(
      <ThemeProvider>
        <Tooltip content="Back to steps (Esc)" placement="left">
          <button type="button">{BUTTON_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: BUTTON_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 200, 29);
      return rect(140, 200, 36, 36);
    });

    fireEvent.mouseEnter(btn);
    const tip = screen.getByRole('tooltip');
    const left = parseFloat(tip.style.left);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 200).toBeLessThanOrEqual(320 - 8);
  });

  it('clamps align="start" to the right viewport edge even when anchor extends near or past the edge', () => {
    render(
      <ThemeProvider>
        <Tooltip content="Close panel (Esc)" placement="bottom" align="start">
          <button type="button">{BUTTON_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: BUTTON_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 180, 29);
      // Anchor right edge sits 2px past the viewport margin (right=958 vs 960-8=952)
      return rect(922, 100, 36, 36);
    });

    fireEvent.mouseEnter(btn);
    const tip = screen.getByRole('tooltip');
    const left = parseFloat(tip.style.left);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 180).toBeLessThanOrEqual(960 - 8);
  });

  it('clamps top/bottom placements vertically within [8, vpHeight - height - 8] when flipping does not fit', () => {
    Object.defineProperty(window, 'innerHeight', { value: 120, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 120, configurable: true });

    render(
      <ThemeProvider>
        <Tooltip content="Long tooltip content" placement="bottom">
          <button type="button">{BUTTON_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: BUTTON_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 140, 80);
      return rect(400, 40, 36, 36);
    });

    fireEvent.mouseEnter(btn);
    const tip = screen.getByRole('tooltip');
    const top = parseFloat(tip.style.top);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + 80).toBeLessThanOrEqual(120 - 8);
  });

  it('respects documentElement.clientWidth when narrower than window.innerWidth (vertical scrollbar)', () => {
    Object.defineProperty(window, 'innerWidth', { value: 960, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 945, configurable: true });

    render(
      <ThemeProvider>
        <Tooltip content="Close panel (Esc)">
          <button type="button">{BUTTON_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: BUTTON_LABEL });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tooltip') return rect(0, 0, 131, 29);
      return rect(890, 453, 36, 36);
    });

    fireEvent.mouseEnter(btn);
    const tip = screen.getByRole('tooltip');
    const left = parseFloat(tip.style.left);
    expect(left + 131).toBeLessThanOrEqual(945 - 8);
  });
});

const ROW_LABEL = 'Step row';
const CLOSE_LABEL = 'Close panel (Esc)';
const OPENER_LABEL = 'Open menu';
const INSIDE_LABEL = 'Inside menu';
const HOVER_BODY = 'Hover card body';
const SPEND_TITLE = 'Spend';

describe('Tooltip programmatic focus restore vs keyboard focus', () => {
  beforeEach(() => {
    resetHoverQuietForTests();
    resetTooltipsForTests();
    resetInputTracking();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    resetTooltipsForTests();
    resetInputTracking();
  });

  it('does not open on bare programmatic focus without prior keyboard input', () => {
    render(
      <ThemeProvider>
        <Tooltip content={CLOSE_LABEL}>
          <button type="button">{CLOSE_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: CLOSE_LABEL });
    act(() => {
      btn.focus();
    });
    expect(document.activeElement).toBe(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('does not open when clicking another element programmatically focuses the tooltipped button', () => {
    render(
      <ThemeProvider>
        <button type="button">{ROW_LABEL}</button>
        <Tooltip content={CLOSE_LABEL}>
          <button type="button">{CLOSE_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const row = screen.getByRole('button', { name: ROW_LABEL });
    const closeBtn = screen.getByRole('button', { name: CLOSE_LABEL });

    fireEvent.pointerDown(row, { pointerType: 'mouse', button: 0, buttons: 1 });
    fireEvent.click(row);
    act(() => {
      closeBtn.focus();
    });
    expect(document.activeElement).toBe(closeBtn);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('does not open when createFocusReturn restores focus after Escape on keyboard', () => {
    render(
      <ThemeProvider>
        <Tooltip content={OPENER_LABEL}>
          <button type="button">{OPENER_LABEL}</button>
        </Tooltip>
        <div data-testid="layer">
          <button type="button">{INSIDE_LABEL}</button>
        </div>
      </ThemeProvider>,
    );

    const opener = screen.getByRole('button', { name: OPENER_LABEL });
    const inside = screen.getByRole('button', { name: INSIDE_LABEL });
    const layer = screen.getByTestId('layer');

    const focusReturn = createFocusReturn();
    focusReturn.capture(opener);
    act(() => {
      inside.focus();
    });

    // User presses Escape inside the layer, which restores focus to the opener.
    fireEvent.keyDown(inside, { key: 'Escape' });
    act(() => {
      focusReturn.restore({ within: layer });
    });
    expect(document.activeElement).toBe(opener);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('still opens immediately on keyboard focus (Tab) and closes on blur', () => {
    render(
      <ThemeProvider>
        <Tooltip content={CLOSE_LABEL}>
          <button type="button">{CLOSE_LABEL}</button>
        </Tooltip>
      </ThemeProvider>,
    );

    const closeBtn = screen.getByRole('button', { name: CLOSE_LABEL });
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => {
      closeBtn.focus();
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent(CLOSE_LABEL);

    act(() => {
      closeBtn.blur();
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('resets isFocusRestoring() to false when withFocusRestore callback throws', () => {
    expect(isFocusRestoring()).toBe(false);
    expect(() =>
      withFocusRestore(() => {
        expect(isFocusRestoring()).toBe(true);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(isFocusRestoring()).toBe(false);
  });

  it('suppresses SDK hover-card popup on programmatic focus restore (createPopup) while keeping Tab focus', () => {
    const HoverHost: React.FC = () => {
      const popup = usePopup(hoverCardPreset);
      return (
        <div>
          <button type="button" {...popup.props('trigger')}>
            {OPENER_LABEL}
          </button>
          {popup.open && <div role="tooltip" {...popup.props('content')}>{HOVER_BODY}</div>}
          <div data-testid="layer">
            <button type="button">{INSIDE_LABEL}</button>
          </div>
        </div>
      );
    };

    render(
      <ThemeProvider>
        <HoverHost />
      </ThemeProvider>,
    );

    const trigger = screen.getByRole('button', { name: OPENER_LABEL });
    const inside = screen.getByRole('button', { name: INSIDE_LABEL });
    const layer = screen.getByTestId('layer');

    const focusReturn = createFocusReturn();
    focusReturn.capture(trigger);
    act(() => {
      inside.focus();
    });
    fireEvent.keyDown(inside, { key: 'Escape' });
    act(() => {
      focusReturn.restore({ within: layer });
    });
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByText(HOVER_BODY)).toBeNull();

    // Genuine Tab focus still opens the hover card.
    act(() => {
      trigger.blur();
    });
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => {
      trigger.focus();
    });
    expect(screen.getByText(HOVER_BODY)).toBeTruthy();
  });

  it('suppresses FleetHoverCard Hoverable on programmatic focus restore while keeping Tab focus', () => {
    render(
      <ThemeProvider>
        <FleetHoverProvider>
          <Hoverable hoverKey="spend-a" card={() => <MetricCard metric="cost" title={SPEND_TITLE} facts={['Model: gemini']} />}>
            <span>$3.38</span>
          </Hoverable>
        </FleetHoverProvider>
        <div data-testid="layer">
          <button type="button">{INSIDE_LABEL}</button>
        </div>
      </ThemeProvider>,
    );

    const trigger = document.querySelector<HTMLElement>('[data-fleet-hover="spend-a"]')!;
    const inside = screen.getByRole('button', { name: INSIDE_LABEL });
    const layer = screen.getByTestId('layer');

    const focusReturn = createFocusReturn();
    focusReturn.capture(trigger);
    act(() => {
      inside.focus();
    });
    fireEvent.keyDown(inside, { key: 'Escape' });
    act(() => {
      focusReturn.restore({ within: layer });
    });
    expect(document.activeElement).toBe(trigger);
    expect(document.querySelector('[data-fleet-hovercard]')).toBeNull();

    // Genuine Tab focus still opens the fleet hover card.
    act(() => {
      trigger.blur();
    });
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => {
      trigger.focus();
    });
    expect(document.querySelector('[data-fleet-hovercard]')).not.toBeNull();
  });
});
