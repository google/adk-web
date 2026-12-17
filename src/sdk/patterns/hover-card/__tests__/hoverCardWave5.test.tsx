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

// The hover-card pattern:
// - A pointer that reaches the card while it fades keeps it, as the kit `HoverFloat` does
//   (`ui/shared/calm/__tests__/hoverWave4.test.tsx`). Hover is a state, the fade included.
// - The trigger's own props: a trigger that spreads props of its own after the card's (a plain
//   `{...props} onFocus={…}`, or `{...merge(…)} {...rest}`) keeps the card's ref and handlers, whatever the order, and
//   the SDK warns in development, naming `merge`.
import React, { useRef } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHoverForTests } from '../../../core/popups/hover.ts';
import { setSdkStrict } from '../../../core/kernel/dev.ts';
import { hover, press } from '../../../testing/input.ts';
import { resetTooltipsForTests } from '../../../../ui/tooltip/tooltipWarmth.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { HoverCard } from '../HoverCard.tsx';

const run = (step: () => Promise<void>) => act(step);
const card = () => document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]');
const trigger = () => document.querySelector<HTMLElement>('[data-test="trigger"]')!;

beforeEach(() => {
  resetHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const Owner: React.FC = () => (
  <HoverCard
    title={T.owner}
    meta={T.ownerTeam}
    actions={[{ label: T.chat, onPress: () => undefined }]}
    trigger={(props) => (
      <button type="button" {...props} data-test="trigger">
        {T.owner}
      </button>
    )}
  >
    {T.ownerBody}
  </HoverCard>
);

/** Hovers the trigger, then leaves far away and lets the 100ms grace run out: the card fades. */
async function fading() {
  render(<Owner />);
  await hover(trigger(), {}, run);
  expect(card()?.getAttribute('data-state')).toBe('open');
  vi.useFakeTimers();
  fireEvent.pointerLeave(trigger(), { pointerType: 'mouse', clientX: 900, clientY: 900 });
  act(() => vi.advanceTimersByTime(110));
}

describe('V4F-03: hover is a state, the fade included (SDK hover card)', () => {
  it('a fading card still takes the pointer: not inert, not pointer-events none', async () => {
    await fading();
    const el = card();
    expect(el, 'the card is still on the page while it fades').not.toBeNull();
    expect(el!.getAttribute('data-state')).toBe('closing');
    expect(el!.getAttribute('data-exit'), 'the pointer left: a fade').toBe('fade');
    expect(el!.hasAttribute('inert'), 'a fading card still takes the pointer (inert lets it fall through)').toBe(false);
    expect(el!.style.pointerEvents).not.toBe('none');
  });

  it('a pointer that reaches the card while it fades brings it back whole, and leaving again fades it', async () => {
    await fading();
    fireEvent.pointerEnter(card()!, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(400));
    expect(card(), 'the card stays while the pointer is on it').not.toBeNull();
    expect(card()!.getAttribute('data-state'), 'open again').toBe('open');
    expect(card()!.hasAttribute('inert')).toBe(false);
    expect(card()!.getAttribute('aria-hidden')).toBeNull();
    expect(trigger().getAttribute('aria-details'), 'the trigger points at it again').toBe(card()!.id);
    // Leaving again starts the grace and the fade over.
    fireEvent.pointerLeave(card()!, { pointerType: 'mouse', clientX: 900, clientY: 900 });
    act(() => vi.advanceTimersByTime(110));
    expect(card()?.getAttribute('data-state')).toBe('closing');
    act(() => vi.advanceTimersByTime(1200));
    expect(card(), 'gone once the fade ends').toBeNull();
  });
});

describe('a trigger with props of its own keeps the card’s handlers, whatever the spread order', () => {
  type Own = Record<string, unknown>;
  /** A trigger component of a consumer: it takes its own props and spreads them where it likes. */
  const Name = (props: Own) => (
    <button type="button" data-test="trigger" {...props}>
      {T.owner}
    </button>
  );
  const mount = (make: (props: Own, merge: (user: Own) => Own) => React.ReactElement) =>
    render(
      <>
        <button type="button">{T.pin}</button>
        <HoverCard
          title={T.owner}
          actions={[{ label: T.chat, onPress: () => undefined }]}
          trigger={(props, merge) => make(props, merge as (user: Own) => Own)}
        >
          {T.ownerBody}
        </HoverCard>
      </>,
    );
  const warn = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('a plain spread with a handler of its own after it: keyboard focus still opens the card, and both handlers run', async () => {
    const spy = warn();
    const onFocus = vi.fn();
    mount((props) => <Name {...props} onFocus={onFocus} />);
    await press(document, 'Tab', run);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(trigger());
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(card(), 'the card’s focus handler still opens it').not.toBeNull();
    expect(spy.mock.calls.flat().join(' '), 'a development warning names merge').toMatch(/merge\(/);
  });

  it('merge first, then the consumer’s rest props (`{...merge(own)} {...rest}`): the card still opens and Tab goes in', async () => {
    warn();
    const onKeyDown = vi.fn();
    const onFocus = vi.fn();
    mount((_props, merge) => <Name {...merge({ 'aria-describedby': 'hint' })} {...{ onFocus, onKeyDown }} />);
    await press(document, 'Tab', run);
    await press(document, 'Tab', run);
    expect(card()).not.toBeNull();
    expect(onFocus).toHaveBeenCalledTimes(1);
    // Tab from the trigger goes into the card (the card’s keydown), and the consumer’s keydown ran once.
    const before = document.activeElement;
    await press(document, 'Tab', run);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(before).toBe(trigger());
    expect(card()!.contains(document.activeElement), 'Tab from the trigger lands in the card').toBe(true);
  });

  it('a ref of its own spread last still binds the card: a resting pointer opens it, and the consumer’s ref is set', async () => {
    warn();
    let seen: HTMLElement | null = null;
    const Own: React.FC = () => {
      const ref = useRef<HTMLButtonElement | null>(null);
      return (
        <HoverCard
          title={T.owner}
          trigger={(props) => (
            <button
              type="button"
              data-test="trigger"
              {...props}
              ref={(el) => {
                ref.current = el;
                seen = el;
              }}
            >
              {T.owner}
            </button>
          )}
        >
          {T.ownerBody}
        </HoverCard>
      );
    };
    render(<Own />);
    expect(seen).toBe(trigger());
    await hover(trigger(), {}, run);
    expect(card(), 'the card’s ref still binds its pointer listeners').not.toBeNull();
  });

  it('merge used as documented (`{...props} {...merge(own)}` or merge alone): no warning, and each handler runs once', async () => {
    const spy = warn();
    setSdkStrict(true);
    try {
      const onFocus = vi.fn();
      mount((props, merge) => <Name {...props} {...merge({ onFocus })} />);
      await press(document, 'Tab', run);
      await press(document, 'Tab', run);
      expect(card()).not.toBeNull();
      expect(onFocus).toHaveBeenCalledTimes(1);
      cleanup();
      const onFocus2 = vi.fn();
      mount((_props, merge) => <Name {...merge({ onFocus: onFocus2 })} />);
      await press(document, 'Tab', run);
      await press(document, 'Tab', run);
      expect(card()).not.toBeNull();
      expect(onFocus2).toHaveBeenCalledTimes(1);
    } finally {
      setSdkStrict(false);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('the card’s plain props spread after merge (`{...merge(own)} {...props}`) give the consumer’s handler back, once', async () => {
    const spy = warn();
    const onFocus = vi.fn();
    mount((props, merge) => <Name {...merge({ onFocus })} {...props} />);
    await press(document, 'Tab', run);
    await press(document, 'Tab', run);
    expect(card()).not.toBeNull();
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls.flat().join(' ')).toMatch(/merge\(/);
  });
});

describe('XJ-01 (review wave4-xfamily): an id of the consumer’s through merge', () => {
  const loops = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const looped = (spy: ReturnType<typeof loops>) => /Maximum update depth/.test(spy.mock.calls.flat().join(' '));
  type Make = (props: Record<string, unknown>, merge: (user: Record<string, unknown>) => Record<string, unknown>) => React.ReactElement;
  const Card: React.FC<{ make: Make }> = ({ make }) => (
    <HoverCard title={T.owner} trigger={(props, merge) => make(props, merge as (user: Record<string, unknown>) => Record<string, unknown>)}>
      {T.ownerBody}
    </HoverCard>
  );
  const button = (props: Record<string, unknown>) => (
    <button type="button" data-test="trigger" {...props}>
      {T.owner}
    </button>
  );
  async function opens() {
    await hover(trigger(), {}, run);
    expect(card()).not.toBeNull();
    expect(trigger().getAttribute('aria-details')).toBe(card()!.id);
  }

  it('merge({ id }) alone: renders and settles, the trigger keeps the id, the card opens on a rest', async () => {
    const spy = loops();
    render(<Card make={(_p, merge) => button(merge({ id: 'owner-trigger' }))} />);
    await act(async () => undefined);
    expect(looped(spy)).toBe(false);
    expect(trigger().id).toBe('owner-trigger');
    await opens();
  });

  it('merge({ id, ref, onFocus }): no loop, the ref is set, keyboard focus opens the card and runs onFocus', async () => {
    const spy = loops();
    const onFocus = vi.fn();
    let seen: HTMLElement | null = null;
    render(
      <>
        <button type="button">{T.pin}</button>
        <Card make={(_p, merge) => button(merge({ id: 'owner-trigger', ref: (el: HTMLElement | null) => void (seen = el), onFocus }))} />
      </>,
    );
    await act(async () => undefined);
    expect(looped(spy)).toBe(false);
    expect(seen).toBe(trigger());
    await press(document, 'Tab', run);
    await press(document, 'Tab', run);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(card()).not.toBeNull();
    expect(trigger().id).toBe('owner-trigger');
  });

  it('`{...props} {...merge({ id })}` (the plain props read first): no loop', async () => {
    const spy = loops();
    render(<Card make={(props, merge) => button({ ...props, ...merge({ id: 'owner-trigger' }) })} />);
    await act(async () => undefined);
    expect(looped(spy)).toBe(false);
    expect(trigger().id).toBe('owner-trigger');
    await opens();
  });

  it('a re-render with a changed id settles on the new id', async () => {
    const spy = loops();
    const { rerender } = render(<Card make={(_p, merge) => button(merge({ id: 'first-id' }))} />);
    await act(async () => undefined);
    rerender(<Card make={(_p, merge) => button(merge({ id: 'second-id' }))} />);
    await act(async () => undefined);
    expect(looped(spy)).toBe(false);
    expect(trigger().id).toBe('second-id');
    await opens();
  });

  it('no merge at all: the generated id, and the card opens', async () => {
    const spy = loops();
    render(<Card make={(props) => button(props)} />);
    await act(async () => undefined);
    expect(looped(spy)).toBe(false);
    expect(trigger().id).not.toBe('');
    await opens();
  });
});
