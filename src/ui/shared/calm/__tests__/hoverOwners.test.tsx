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

// The hover owners: the fleet tables' provider on the kit owner (frame, timing and
// type), hover cards that assistive technology reaches, the page's one hover slot shared by kit cards, kit tooltips
// and SDK cards, a tooltip trigger that tears its bindings down (review XG-05), and the review XG-09 cases on the kit
// Tooltip and a real hover card.
import React, { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { isFocusFromKeyboard } from '../../../../sdk/core/kernel/inputSource.ts';
import { hoverCardPreset } from '../../../../sdk/core/popups/presets.ts';
import { usePopup } from '../../../../sdk/react/usePopup.ts';
import { hover, leave, press } from '../../../../sdk/testing/input.ts';
import { HoverCard as PatternHoverCard } from '../../../../sdk/patterns/hover-card/HoverCard.tsx';
import { FleetHoverProvider, Hoverable, MetricCard } from '../../../../features/fleet/tables/FleetHoverCard.tsx';
import { LiveInCell } from '../../../../features/fleet/tables/LiveInCell.tsx';
import type { AgentGroup } from '../../../../platform/fleet/allAgentsModel.ts';
import { Tooltip } from '../../../tooltip/Tooltip.tsx';
import { resetTooltipsForTests } from '../../../tooltip/tooltipWarmth.ts';
import { ACC_HOVER_CARD, HoverCard, useHoverCard } from '../hoverCard.tsx';
import { resetAccHoverForTests } from '../hover.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { expectHoverAnatomy } from './hoverAnatomy.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const fleetCard = () => document.querySelector<HTMLElement>('[data-fleet-hovercard]');
const tip = () => document.querySelector<HTMLElement>('[role="tooltip"]');

beforeEach(() => {
  resetAccHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const Metric: React.FC = () => (
  <ThemeProvider>
    <FleetHoverProvider>
      <Hoverable hoverKey="spend-a" card={() => <MetricCard metric="cost" title={T.spend} facts={[T.model]} />}>
        <span data-test="spend">$3.38</span>
      </Hoverable>
    </FleetHoverProvider>
  </ThemeProvider>
);
const spend = () => document.querySelector<HTMLElement>('[data-fleet-hover="spend-a"]')!;

describe('the fleet tables’ hover provider on the kit owner', () => {
  it('dl3-03: waits the 100ms grace, then fades 100ms, on the owner’s timing', async () => {
    render(<Metric />);
    await hover(spend(), {}, run);
    expect(fleetCard()).not.toBeNull();
    vi.useFakeTimers();
    try {
      fireEvent.pointerLeave(spend(), { pointerType: 'mouse', clientX: 900, clientY: 900 });
      act(() => vi.advanceTimersByTime(90));
      expect(fleetCard(), 'still there inside the grace').not.toBeNull();
      expect(fleetCard()!.style.opacity, 'not fading inside the grace').toBe('');
      act(() => vi.advanceTimersByTime(60));
      // 150ms: the grace is over and the fade runs.
      expect(fleetCard()?.style.opacity ?? '0').toBe('0');
      act(() => vi.advanceTimersByTime(150));
      expect(fleetCard(), 'gone once the fade ends').toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dl3-02: frames every card once, in the hover card frame, the revision card included', async () => {
    const group = {
      agent: 'alpha',
      rows: [{ agent: 'alpha', target: 'agent_engine', where: 'acme / us-central1', state: 'serving', env: 'prod', ref: 'abcdef1', you_can: [], stage: 'Prod' }],
    } as unknown as AgentGroup;
    render(
      <ThemeProvider>
        <FleetHoverProvider>
          <LiveInCell group={group} />
        </FleetHoverProvider>
      </ThemeProvider>,
    );
    const cell = document.querySelector<HTMLElement>('[data-live-in]')!;
    if (cell.getAttribute('data-live-in') === 'none') return;
    await hover(cell, {}, run);
    const frame = fleetCard()!.firstElementChild as HTMLElement;
    expect(frame.className.split(/\s+/)).toEqual(expect.arrayContaining(ACC_HOVER_CARD.split(/\s+/)));
    expect(frame.querySelector('[data-hovercard="revision"]')).not.toBeNull();
    // One frame: no card inside draws a second.
    expect(frame.querySelectorAll('.rounded-medium.p-4')).toHaveLength(0);
  });

  it('dl3-06: the metric card’s facts are Body S text with no type of their own, and it repeats no figure', async () => {
    render(<Metric />);
    await hover(spend(), {}, run);
    // [hover card body] The cell under the pointer shows the figure; the card states its facts.
    expect(fleetCard()!.querySelector('[data-hovercard-value]')).toBeNull();
    const fact = fleetCard()!.querySelector<HTMLElement>('[data-hover-line]')!;
    expect(fact.textContent).toBe(T.model);
    expect(fact.className).not.toMatch(/font-\[|text-\[/);
    expectHoverAnatomy(fleetCard()!.firstElementChild as HTMLElement);
  });

  it('a metric cell is a Tab stop; keyboard focus opens its card, which describes it and is never aria-hidden', async () => {
    isFocusFromKeyboard(); // the input tracker listens from its first use, as it does once any SDK popup has loaded
    render(<Metric />);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(spend());
    const card = fleetCard()!;
    expect(card).not.toBeNull();
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(spend().getAttribute('aria-describedby')?.split(' ')).toContain(card.id);
    expect(card.className).not.toMatch(/pointer-events-none/);
    await press(document, 'Escape', run);
    expect(fleetCard()).toBeNull();
    expect(document.activeElement, 'Escape leaves focus where it was').toBe(spend());
    expect(spend().getAttribute('aria-describedby')).toBeNull();
  });
});

const KitCard: React.FC = () => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const card = useHoverCard();
  return (
    <>
      <button type="button" ref={setAnchor} data-test="kit" onPointerEnter={(e) => card.enter(e.currentTarget)} onPointerLeave={card.leave}>
        {T.owner}
      </button>
      {card.open && anchor && (
        <HoverCard title={T.owner} anchor={anchor} marker="data-kit-card" onPointerEnter={card.hold} onPointerLeave={card.leave}>
          <Tooltip content={T.chat}>
            <button type="button" data-test="inner">
              {T.chat}
            </button>
          </Tooltip>
        </HoverCard>
      )}
    </>
  );
};
const kitCard = () => document.querySelector('[data-kit-card]');

describe('the page’s one hover slot', () => {
  it('a kit hover card and a kit tooltip take each other down; a tip inside the card leaves it in place', async () => {
    render(
      <ThemeProvider>
        <KitCard />
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );
    const kit = document.querySelector<HTMLElement>('[data-test="kit"]')!;
    const pin = document.querySelector<HTMLElement>('[data-test="pin"]')!;
    await hover(kit, {}, run);
    expect(kitCard()).not.toBeNull();
    // A tip inside the card is the card's own.
    await hover(document.querySelector<HTMLElement>('[data-test="inner"]')!, {}, run);
    expect(tip()?.textContent).toBe(T.chat);
    expect(kitCard()).not.toBeNull();
    await leave(document.querySelector<HTMLElement>('[data-test="inner"]')!, { at: { x: 900, y: 900 } }, run);
    // A tip elsewhere takes the card down at once.
    await hover(pin, {}, run);
    expect(tip()?.textContent).toBe(T.pin);
    expect(kitCard() === null || kitCard()!.hasAttribute('data-acc-hover-gone'), 'the card is gone at once').toBe(true);
    await leave(pin, { at: { x: 900, y: 900 } }, run);
    // The card opening takes an open tip down.
    await hover(pin, {}, run);
    expect(tip()).not.toBeNull();
    await hover(kit, {}, run);
    expect(tip()).toBeNull();
    expect(kitCard()).not.toBeNull();
  });
});

describe('review XG-05: a tooltip trigger tears its bindings down', () => {
  it('binds once per element through the kit Tooltip, rebinds on a swap and unbinds on unmount (StrictMode)', () => {
    const adds = new Map<EventTarget, number>();
    const add = HTMLElement.prototype.addEventListener;
    const remove = HTMLElement.prototype.removeEventListener;
    const spyAdd = vi.spyOn(HTMLElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLElement, type, fn, opts) {
      if (type === 'pointerenter' && this.dataset.test?.startsWith('trigger')) adds.set(this, (adds.get(this) ?? 0) + 1);
      return add.call(this, type, fn as EventListener, opts);
    });
    const spyRemove = vi.spyOn(HTMLElement.prototype, 'removeEventListener').mockImplementation(function (this: HTMLElement, type, fn, opts) {
      if (type === 'pointerenter' && this.dataset.test?.startsWith('trigger')) adds.set(this, (adds.get(this) ?? 0) - 1);
      return remove.call(this, type, fn as EventListener, opts);
    });
    const Trigger: React.FC<{ which: string }> = ({ which }) => {
      const card = usePopup(hoverCardPreset);
      return (
        <Tooltip content={T.pin}>
          <button key={which} type="button" {...card.props('trigger')} data-test={`trigger-${which}`}>
            {T.pin}
          </button>
        </Tooltip>
      );
    };
    const tree = (which: string) => (
      <StrictMode>
        <ThemeProvider>
          <Trigger which={which} />
        </ThemeProvider>
      </StrictMode>
    );
    try {
      const view = render(tree('a'));
      const live = () => [...adds.entries()].filter(([el]) => (el as HTMLElement).isConnected).map(([, n]) => n);
      expect(live(), 'one binding on the mounted trigger').toEqual([1]);
      view.rerender(tree('b'));
      expect(live(), 'the new element bound once').toEqual([1]);
      expect([...adds.values()].reduce((a, b) => a + b, 0), 'the old element unbound').toBe(1);
      view.unmount();
      expect([...adds.values()].reduce((a, b) => a + b, 0), 'nothing bound after unmount').toBe(0);
    } finally {
      spyAdd.mockRestore();
      spyRemove.mockRestore();
    }
  });
});

describe('review XG-09 after the move', () => {
  it('the kit Tooltip leaves in the same event the pointer leaves, from any edge, and never sticks', async () => {
    render(
      <ThemeProvider>
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );
    const pin = document.querySelector<HTMLElement>('[data-test="pin"]')!;
    for (const at of [
      { x: 0, y: -0.5 },
      { x: -0.5, y: 0 },
      { x: 0, y: 30 },
    ]) {
      await hover(pin, {}, run);
      expect(tip()).not.toBeNull();
      await leave(pin, { at }, run);
      expect(tip(), `gone after a leave at ${JSON.stringify(at)}`).toBeNull();
    }
  });

  it('a hovered hover card stays when a button inside it disables itself and drops focus', async () => {
    const Card: React.FC = () => {
      const [busy, setBusy] = useState(false);
      return (
        <PatternHoverCard
          title={T.deploy}
          actions={[{ label: T.retry, onPress: () => setBusy(true), disabled: busy, keepOpen: true }]}
          trigger={(props) => (
            <button type="button" {...props} data-test="t">
              {T.deploy}
            </button>
          )}
        >
          {T.failed}
        </PatternHoverCard>
      );
    };
    render(<Card />);
    const trigger = document.querySelector<HTMLElement>('[data-test="t"]')!;
    await hover(trigger, {}, run);
    const card = document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]')!;
    await leave(trigger, { relatedTarget: card } as never, run);
    await hover(card, {}, run);
    const retry = card.querySelector<HTMLButtonElement>('[data-hover-action]')!;
    act(() => retry.focus());
    fireEvent.click(retry);
    // The browser drops focus from a button that turned disabled: a focusout with no next target.
    act(() => {
      retry.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      retry.blur();
    });
    await wait(200);
    expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.getAttribute('data-state')).toBe('open');
  });
});
