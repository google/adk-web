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

// The segmented switch on the canvas (the Fleet map's mode, on the section header's row): a radio group on the canvas tabs' track at the UI kit
// segmented button's 32px size, one tab stop, arrows and Home/End pick, the raised segment under the current option, and
// labels that change ink, never weight. The icon-only treatment: each segment its 16px glyph, named by its label, which shows in a
// plain tooltip on hover and on keyboard focus.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ACC_SEGMENT_GLYPH, SegmentedSwitch, type SegmentedOption } from '../SegmentedSwitch.tsx';

// Fixture labels: the switch takes its words from the host, so the test names its own.
const ACC_O28M_MODE = 'Group the map';
const ACC_O28M_BY_DEPLOYMENT = 'By deployment';
const ACC_O28M_BY_LIFECYCLE = 'By lifecycle';

type Mode = 'deployment' | 'lifecycle';
const FLEET_MAP_MODES: readonly SegmentedOption<Mode>[] = [
  { id: 'deployment', label: ACC_O28M_BY_DEPLOYMENT, icon: 'rocket_launch' },
  { id: 'lifecycle', label: ACC_O28M_BY_LIFECYCLE, icon: 'all_inclusive' },
];
const OPTIONS: readonly SegmentedOption<Mode>[] = [
  { id: 'deployment', label: ACC_O28M_BY_DEPLOYMENT },
  { id: 'lifecycle', label: ACC_O28M_BY_LIFECYCLE },
];

const Harness: React.FC = () => {
  const [v, setV] = useState<Mode>('deployment');
  return <SegmentedSwitch id="mode" label={ACC_O28M_MODE} options={OPTIONS} value={v} onChange={setV} />;
};

/** An icon-only switch, as the Fleet map draws it (the tooltip reads the theme). */
const IconHarness: React.FC = () => {
  const [v, setV] = useState<Mode>('lifecycle');
  return (
    <ThemeProvider>
      <SegmentedSwitch id="mode" label={ACC_O28M_MODE} options={FLEET_MAP_MODES} value={v} onChange={setV} iconOnly />
    </ThemeProvider>
  );
};

const classes = (el: Element) => el.className.split(/\s+/);

describe('AccSegmentedSwitch', () => {
  it('is a radio group on an on-surface-low track, 32px with 28px segments in Body S, the segment raised in both themes', () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: ACC_O28M_MODE });
    expect(classes(group)).toEqual(expect.arrayContaining(['bg-ui-on-surface-low', 'p-0.5', 'rounded-full']));
    const segment = group.querySelector('[data-acc-segment]')!;
    expect(classes(segment)).toEqual(expect.arrayContaining(['h-7', 'bg-ui-surface-bright', 'dark:bg-ui-on-surface-low']));
    const [a, b] = within(group).getAllByRole('radio');
    for (const r of [a, b]) {
      expect(classes(r)).toEqual(expect.arrayContaining(['h-7', 'px-3', 'body-small']));
      // A state changes ink, never weight.
      expect(r.className).not.toMatch(/font-(medium|semibold|bold)|emphasized/);
    }
    expect(a).toHaveAttribute('aria-checked', 'true');
    expect(classes(a)).toContain('text-ui-on-surface');
    expect(classes(b)).toEqual(expect.arrayContaining(['text-ui-on-surface-variant', 'hover:text-ui-on-surface']));
  });

  it('has one tab stop on the current option; a click, the arrows (wrapping), Home and End pick and move focus', () => {
    render(<Harness />);
    const [a, b] = screen.getAllByRole('radio');
    expect([a.tabIndex, b.tabIndex]).toEqual([0, -1]);
    fireEvent.click(b);
    expect(b).toHaveAttribute('aria-checked', 'true');
    expect([a.tabIndex, b.tabIndex]).toEqual([-1, 0]);
    fireEvent.keyDown(b, { key: 'ArrowRight' });
    expect(a).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: 'End' });
    expect(b).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(b);
    fireEvent.keyDown(b, { key: 'Home' });
    expect(a).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(a, { key: 'ArrowLeft' });
    expect(b).toHaveAttribute('aria-checked', 'true');
  });

  it('shows no tooltip on a labeled segment: its words already name it', () => {
    render(<Harness />);
    fireEvent.mouseEnter(screen.getAllByRole('radio')[1]);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('icon-only: each segment is its 16px glyph with 8px sides and no words, named by its label', () => {
    render(<IconHarness />);
    const group = screen.getByRole('radiogroup', { name: ACC_O28M_MODE });
    const [a, b] = within(group).getAllByRole('radio');
    expect(a).toHaveAccessibleName(ACC_O28M_BY_DEPLOYMENT);
    expect(b).toHaveAccessibleName(ACC_O28M_BY_LIFECYCLE);
    for (const [r, glyph] of [
      [a, 'rocket_launch'],
      [b, 'all_inclusive'],
    ] as const) {
      expect(classes(r)).toEqual(expect.arrayContaining(['h-7', 'px-2']));
      expect(classes(r)).not.toContain('body-small');
      const icon = r.querySelector<HTMLElement>('[aria-hidden="true"]')!;
      expect(icon.textContent).toBe(glyph);
      expect(icon.style.fontSize).toBe(`${ACC_SEGMENT_GLYPH}px`);
      // The glyph is the segment's whole content.
      expect(r.textContent).toBe(glyph);
    }
    expect(ACC_SEGMENT_GLYPH).toBe(16);
    // The same ink as the labeled switch: the current option full ink, the other muted and full ink on hover.
    expect(b).toHaveAttribute('aria-checked', 'true');
    expect(classes(b)).toContain('text-ui-on-surface');
    expect(classes(a)).toEqual(expect.arrayContaining(['text-ui-on-surface-variant', 'hover:text-ui-on-surface']));
    // The radios stay the track's children, where the raised segment finds the current one.
    expect([a.parentElement, b.parentElement]).toEqual([group, group]);
  });

  it('icon-only: a hover and a keyboard focus show the label in a plain tooltip; the arrows move it with the pick', () => {
    render(<IconHarness />);
    const [a, b] = screen.getAllByRole('radio');
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(a);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent(ACC_O28M_BY_DEPLOYMENT);
    // The UI kit plain tooltip: the inverse pill, which takes no pointer; the open tip describes its segment.
    expect(classes(tip)).toEqual(expect.arrayContaining(['bg-ui-tooltip-surface', 'pointer-events-none']));
    expect(a).toHaveAttribute('aria-describedby', tip.id);
    fireEvent.mouseLeave(a);
    // Tab lands on the current option: its tooltip names it, and the hovered one's goes at once.
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => b.focus());
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_O28M_BY_LIFECYCLE);
    // An arrow picks and focuses the other option, and the tooltip names the new pick.
    fireEvent.keyDown(b, { key: 'ArrowLeft' });
    expect(a).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(a);
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_O28M_BY_DEPLOYMENT);
  });
});

// On a touch screen below lg every segment is a 44px target, and the raised segment grows with it.
describe('AccSegmentedSwitch on a touch screen', () => {
  const stubPointer = (coarse: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: coarse && query === '(pointer: coarse) and (max-width: 1023px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('grows each segment and the raised segment to 44px, ends still round', () => {
    stubPointer(true);
    render(<Harness />);
    for (const radio of screen.getAllByRole('radio')) {
      expect(classes(radio)).toContain('h-11');
      expect(classes(radio)).not.toContain('h-7');
    }
    const segment = document.querySelector<HTMLElement>('#mode [data-acc-segment]')!;
    expect(classes(segment)).toContain('h-11');
    expect(segment.style.borderRadius).toBe('22px');
  });

  it('keeps 28px segments with a mouse', () => {
    stubPointer(false);
    render(<Harness />);
    for (const radio of screen.getAllByRole('radio')) expect(classes(radio)).toContain('h-7');
    const segment = document.querySelector<HTMLElement>('#mode [data-acc-segment]')!;
    expect(classes(segment)).toContain('h-7');
    expect(segment.style.borderRadius).toBe('14px');
  });
});
