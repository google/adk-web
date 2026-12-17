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

// The hover-card pattern (dom project): the hovercard rule set and the treatment contract pass on the pattern and its
// gallery demo, the anatomy holds, a pointer can travel into the card, one hover surface shows on the page (a kit
// tooltip and the card take each other down), keyboard focus opens it and Tab enters it, and a third action is left out.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHoverForTests } from '../../../core/popups/hover.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { hover, leave, press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { demo, HoverCardPatternDemo } from '../../../gallery/demos/hoverCardPattern.demo.tsx';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Tooltip } from '../../../../ui/tooltip/Tooltip.tsx';
import { resetTooltipsForTests } from '../../../../ui/tooltip/tooltipWarmth.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { HoverCard } from '../HoverCard.tsx';
import { hoverCardTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const card = () => document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]');

beforeEach(() => {
  resetHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const Owner: React.FC<{ actions?: number }> = ({ actions = 1 }) => (
  <HoverCard
    title={T.owner}
    meta={T.ownerTeam}
    actions={Array.from({ length: actions }, (_, i) => ({ label: `Action ${i + 1}`, onPress: () => undefined }))}
    trigger={(props) => (
      <button type="button" {...props} data-test="trigger">
        {T.owner}
      </button>
    )}
  >
    {T.ownerBody}
  </HoverCard>
);
const trigger = () => document.querySelector<HTMLElement>('[data-test="trigger"]')!;

/** A card of facts with no action, over another hover target (a Monitoring summary tile's card over its trend). */
const Facts: React.FC = () => (
  <HoverCard
    title={T.owner}
    subtitle={T.ownerTeam}
    bullets={[T.ownerBody]}
    interactive={false}
    trigger={(props) => (
      <button type="button" {...props} data-test="trigger">
        {T.owner}
      </button>
    )}
  />
);

describe('the hover-card pattern', () => {
  it('a card of facts with interactive={false} takes no pointer, holds no control, and meets its contract (lane D5)', async () => {
    render(<Facts />);
    await hover(trigger(), {}, run);
    const root = card()!;
    expect(root.classList.contains('pointer-events-none')).toBe(true);
    expect(checkTreatment(root, hoverCardTreatment).failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
  });

  it('a card with actions keeps the pointer whatever interactive says', async () => {
    render(
      <HoverCard
        title={T.owner}
        interactive={false}
        actions={[{ label: 'Action 1', onPress: () => undefined }]}
        trigger={(props) => (
          <button type="button" {...props} data-test="trigger">
            {T.owner}
          </button>
        )}
      />,
    );
    await hover(trigger(), {}, run);
    expect(card()!.classList.contains('pointer-events-none')).toBe(false);
  });

  it('a pointer that opened the card and leaves never moves focus to the trigger (no focus ring after a hover)', async () => {
    render(<Facts />);
    expect(document.activeElement).toBe(document.body);
    await hover(trigger(), {}, run);
    vi.useFakeTimers();
    fireEvent.pointerLeave(trigger(), { pointerType: 'mouse', clientX: 900, clientY: 900 });
    act(() => vi.advanceTimersByTime(1200));
    expect(card()).toBeNull();
    expect(document.activeElement, 'focus stays where it was').toBe(document.body);
  });

  it('passes checkPattern("hovercard") on its gallery demo', async () => {
    render(<HoverCardPatternDemo />);
    const report = await checkPattern(document.querySelector('[data-demo="owner-maria"]') as HTMLElement, 'hovercard', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.length).toBeGreaterThanOrEqual(10);
  });

  it('meets its treatment contract and the kit anatomy when open', async () => {
    render(<Owner />);
    await hover(trigger(), {}, run);
    const root = card();
    expect(root).not.toBeNull();
    const report = checkTreatment(root!, hoverCardTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expectHoverAnatomy(root!);
  });

  it('is reachable by assistive technology: a named dialog the trigger points at and is described by', async () => {
    render(<Owner />);
    await hover(trigger(), {}, run);
    const root = card()!;
    expect(root.getAttribute('aria-hidden')).toBeNull();
    expect(root.getAttribute('role')).toBe('dialog');
    expect(document.getElementById(root.getAttribute('aria-labelledby')!)?.textContent).toContain(T.owner);
    expect(trigger().getAttribute('aria-details')).toBe(root.id);
    const described = trigger().getAttribute('aria-describedby')!;
    expect(document.getElementById(described)?.textContent).toBe(T.ownerBody);
  });

  it('opens at once, stays while the pointer is on it, and leaves 100ms after the pointer left', async () => {
    render(<Owner />);
    await hover(trigger(), {}, run);
    expect(card()?.getAttribute('data-state')).toBe('open');
    // Straight onto the card: its arrival keeps it, however long the pointer rests there.
    await leave(trigger(), { relatedTarget: card()! } as never, run);
    await hover(card()!, {}, run);
    vi.useFakeTimers();
    act(() => vi.advanceTimersByTime(1000));
    expect(card()?.getAttribute('data-state')).toBe('open');
    fireEvent.pointerLeave(card()!, { pointerType: 'mouse', clientX: 900, clientY: 900 });
    act(() => vi.advanceTimersByTime(90));
    expect(card()?.getAttribute('data-state')).toBe('open');
    act(() => vi.advanceTimersByTime(20));
    expect(card()?.getAttribute('data-state') ?? 'closed').not.toBe('open');
  });

  it('keyboard focus opens it, Tab enters its actions, Escape closes it with focus on the trigger', async () => {
    render(<Owner />);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(trigger());
    expect(card()).not.toBeNull();
    await press(document, 'Tab', run);
    expect(card()!.contains(document.activeElement)).toBe(true);
    await press(document, 'Escape', run);
    expect(document.activeElement).toBe(trigger());
    expect(card()?.getAttribute('data-state') ?? 'closed').not.toBe('open');
  });

  it('shares the page’s one hover slot with the kit tooltip: each takes the other down', async () => {
    render(
      <ThemeProvider>
        <Owner />
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );
    const pin = document.querySelector<HTMLElement>('[data-test="pin"]')!;
    await hover(trigger(), {}, run);
    expect(card()?.getAttribute('data-state')).toBe('open');
    await hover(pin, {}, run);
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    expect(card()?.getAttribute('data-state') ?? 'closed').not.toBe('open');
    await leave(pin, { at: { x: 900, y: 900 } }, run);
    await hover(trigger(), {}, run);
    expect(card()?.getAttribute('data-state')).toBe('open');
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('holds at most two actions, the first the primary', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<Owner actions={3} />);
    await hover(trigger(), {}, run);
    const actions = [...card()!.querySelectorAll('[data-hover-action]')];
    expect(actions).toHaveLength(2);
    expect(actions[0].hasAttribute('data-hover-primary')).toBe(true);
    expect(actions[1].hasAttribute('data-hover-primary')).toBe(false);
    warn.mockRestore();
  });

  it('registers a pattern demo in the gallery', () => {
    expect(demo.kind).toBe('pattern');
    expect(demo.family).toBe('hover-card');
  });
});
