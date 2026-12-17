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

// The chart-card pattern (dom project): its treatment contract, the skim by pointer and by keys with the readout in the
// caption slot (the frame keeps its classes and children), the float readout, a plot with no data, and the gallery demo.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { checkTreatment } from '../../../testing/treatment.ts';
import { hover, leave, press } from '../../../testing/input.ts';
import { skimBucketAt } from '../../../core/focus/skim.ts';
import { useSkim } from '../../../react/useSkim.ts';
import { demo } from '../../../gallery/demos/chartCard.demo.tsx';
import { ChartCard, type ChartCardProps } from '../ChartCard.tsx';
import { chartCardTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const TIMES = ['9:00', '9:05', '9:10', '9:15'];
const TITLE = TIMES[0];
const REST = TIMES[1];

const Host: React.FC<Partial<ChartCardProps> & { onBrush?: () => void; withData?: boolean }> = ({ onBrush, withData = true, ...props }) => {
  const skim = useSkim({ count: TIMES.length });
  return (
    <ThemeProvider>
      <ChartCard
        id="c"
        title={TITLE}
        caption={REST}
        readout={skim.active === null ? null : TIMES[skim.active]}
        label={TITLE}
        skim={skim}
        focusable={withData}
        height={100}
        bucketAt={(offset) => skimBucketAt(offset, { start: 0, step: 100, count: TIMES.length })}
        onPointerMove={onBrush}
        {...props}
      >
        <canvas data-testid="marks" />
      </ChartCard>
    </ThemeProvider>
  );
};

const card = () => document.getElementById('c')!;
const caption = () => document.querySelector('[data-sdk-part="chart-card-caption"]')!;
const plot = () => document.querySelector('[data-sdk-part="chart-card-plot"]') as HTMLElement;
const focusVisible = () => {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? true : matches.call(this, selector);
  });
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('chart-card', () => {
  it('meets its treatment contract, labels the card by its title and the plot by its label', () => {
    const { container } = render(<Host />);
    const report = checkTreatment(container, chartCardTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(card().getAttribute('data-sdk-pattern')).toBe('chart-card');
    expect(card().getAttribute('aria-labelledby')).toBe('c-title');
    expect(plot().getAttribute('role')).toBe('img');
    expect(plot().tabIndex).toBe(0);
  });

  it('swaps the readout into the caption slot by pointer, and the frame keeps its classes and children', async () => {
    const onBrush = vi.fn();
    render(<Host onBrush={onBrush} />);
    const frame = { card: card().className, caption: caption().className, plot: plot().className, children: card().children.length };
    expect(caption().textContent).toBe(REST);
    expect(caption().getAttribute('aria-live')).toBe('off');
    await hover(plot(), { at: { x: 250, y: 50 } }, run);
    expect(caption().textContent).toBe(TIMES[2]);
    expect(caption().getAttribute('aria-live')).toBe('polite');
    expect(onBrush).toHaveBeenCalled();
    expect({ card: card().className, caption: caption().className, plot: plot().className, children: card().children.length }).toEqual(frame);
    await leave(plot(), {}, run);
    expect(caption().textContent).toBe(REST);
  });

  it('skims from the keyboard: focus on the latest bucket, arrows, Home, Escape, and blur clears', async () => {
    focusVisible();
    render(<Host />);
    await act(async () => plot().focus());
    expect(caption().textContent).toBe(TIMES[3]);
    await press(document, 'ArrowLeft', run);
    expect(caption().textContent).toBe(TIMES[2]);
    await press(document, 'Home', run);
    expect(caption().textContent).toBe(TIMES[0]);
    await press(document, 'Escape', run);
    expect(caption().textContent).toBe(REST);
    await press(document, 'End', run);
    expect(caption().textContent).toBe(TIMES[3]);
    await act(async () => plot().blur());
    expect(caption().textContent).toBe(REST);
  });

  it('opens a float on the mark when the readout floats, and keeps no caption slot without a caption', async () => {
    render(<Host caption={undefined} readoutPlace="float" floatAt={{ x: 150, y: 40 }} />);
    expect(caption()).toBeNull();
    await hover(plot(), { at: { x: 150, y: 40 } }, run);
    const anchor = document.querySelector('[data-sdk-part="chart-card-float"]') as HTMLElement;
    expect(anchor.style.left).toBe('150px');
    expect(anchor.className).toContain('pointer-events-none');
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(TIMES[1]);
  });

  it('takes no focus and no keys without data', () => {
    render(<Host withData={false} />);
    expect(plot().hasAttribute('tabindex')).toBe(false);
  });

  it('renders its gallery demo with both readout places', () => {
    render(
      <ThemeProvider>
        <demo.Component />
      </ThemeProvider>,
    );
    expect(document.querySelectorAll('[data-sdk-pattern="chart-card"]')).toHaveLength(2);
    expect(checkTreatment(document.body, chartCardTreatment).failures).toEqual([]);
  });
});

describe('a caption with a hover card (`captionHover`, `[provenance in hover]`, decision 5 (b))', () => {
  const FACT = TIMES[2];
  const trigger = () => document.querySelector<HTMLElement>('[data-sdk-part="chart-card-caption-trigger"]');
  const facts = () => document.querySelector<HTMLElement>('[data-test-caption-card]');

  it('draws the caption as a keyboard-reachable button in ink (no underline, no fill) and meets the contract', () => {
    render(<Host captionHover={{ title: TITLE, bullets: [FACT], marker: 'data-test-caption-card' }} />);
    expect(trigger()?.tagName).toBe('BUTTON');
    expect(trigger()?.textContent).toBe(REST);
    const report = checkTreatment(card(), chartCardTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
  });

  it('opens a card that takes no pointer, and the skim readout still takes the slot', async () => {
    render(<Host captionHover={{ title: TITLE, bullets: [FACT], marker: 'data-test-caption-card' }} />);
    await hover(trigger()!, {}, run);
    expect(facts()?.textContent).toContain(FACT);
    expect(facts()!.classList.contains('pointer-events-none')).toBe(true);
    await leave(trigger()!, {}, run);
    await hover(plot(), { at: { x: 250, y: 10 } }, run);
    expect(caption().textContent).toBe(TIMES[2]);
    expect(trigger()).toBeNull();
    await leave(plot(), {}, run);
    expect(trigger()?.textContent).toBe(REST);
  });

  it('a caption-trigger contract fails an underline or a fill', () => {
    render(<Host captionHover={{ title: TITLE, bullets: [FACT] }} />);
    trigger()!.classList.add('hover:underline', 'hover:bg-ui-state-hover');
    const report = checkTreatment(card(), chartCardTreatment);
    expect(report.failures.some((f) => f.id.includes('caption-trigger'))).toBe(true);
  });
});
