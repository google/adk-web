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

// useSkim (dom project): a plot driven by the SDK input helpers, the pointer on a bucket, the keys, keyboard focus on
// the latest bucket, and the plot leaving. The readout follows the active bucket.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hover, leave, press } from '../../testing/input.ts';
import { useSkim, type UseSkimOptions } from '../useSkim.ts';

const run = (step: () => Promise<void>) => act(step);
const LABEL = `plot`;
const TIMES = ['9:00', '9:15', '9:30', '9:45', '10:00'];

const Plot: React.FC<Partial<UseSkimOptions>> = (options) => {
  const skim = useSkim({ count: TIMES.length, ...options });
  return (
    <div>
      <span data-testid="readout">{skim.active === null ? 'rest' : TIMES[skim.active]}</span>
      <div role="img" aria-label={LABEL} tabIndex={0} data-testid="plot" onKeyDown={skim.onKeyDown} onFocus={skim.onFocus} onBlur={skim.onBlur} onMouseLeave={skim.leave}>
        {TIMES.map((t, i) => (
          <span key={t} data-testid={`bucket-${i}`} onMouseEnter={(e) => skim.point(i, e)} />
        ))}
      </div>
      <button type="button">after</button>
    </div>
  );
};

const readout = () => document.querySelector('[data-testid="readout"]')!.textContent;
const byTest = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
/** jsdom has no `:focus-visible`; the browser's answer for a keyboard focus. */
const focusVisible = (on: boolean) => {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? on : matches.call(this, selector);
  });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useSkim', () => {
  it('puts the skim on the bucket under the pointer and clears it when the pointer leaves', async () => {
    render(<Plot />);
    await hover(byTest('bucket-2'), {}, run);
    expect(readout()).toBe('9:30');
    await hover(byTest('bucket-3'), {}, run);
    expect(readout()).toBe('9:45');
    await leave(byTest('plot'), {}, run);
    expect(readout()).toBe('rest');
  });

  it('starts on the latest bucket on keyboard focus, steps with the arrows, jumps with Home and End, clears with Escape', async () => {
    focusVisible(true);
    render(<Plot />);
    await act(async () => byTest('plot').focus());
    expect(readout()).toBe('10:00');
    await press(document, 'ArrowLeft', run);
    await press(document, 'ArrowLeft', run);
    expect(readout()).toBe('9:30');
    await press(document, 'Home', run);
    expect(readout()).toBe('9:00');
    await press(document, 'ArrowLeft', run);
    expect(readout()).toBe('9:00');
    await press(document, 'End', run);
    expect(readout()).toBe('10:00');
    await press(document, 'Escape', run);
    expect(readout()).toBe('rest');
    await press(document, 'ArrowRight', run);
    expect(readout()).toBe('10:00');
    await press(document, 'Tab', run);
    expect(readout()).toBe('rest');
  });

  it('starts nothing on a pointer focus, and nothing on keyboard focus with focusStart none', async () => {
    focusVisible(false);
    render(<Plot />);
    await act(async () => byTest('plot').focus());
    expect(readout()).toBe('rest');
    cleanup();
    vi.restoreAllMocks();
    focusVisible(true);
    render(<Plot focusStart="none" orientation="both" />);
    await act(async () => byTest('plot').focus());
    expect(readout()).toBe('rest');
    await press(document, 'ArrowDown', run);
    expect(readout()).toBe('10:00');
    await press(document, 'ArrowDown', run);
    expect(readout()).toBe('9:45');
    await press(document, 'ArrowUp', run);
    expect(readout()).toBe('10:00');
  });

  it('tells the host each change, for a readout in its own slot', async () => {
    const onActiveChange = vi.fn();
    render(<Plot onActiveChange={onActiveChange} />);
    await hover(byTest('bucket-1'), {}, run);
    await hover(byTest('bucket-1'), {}, run);
    await leave(byTest('plot'), {}, run);
    expect(onActiveChange.mock.calls.map(([index, details]) => [index, details.reason])).toEqual([
      [1, 'pointer'],
      [null, 'leave'],
    ]);
  });

  it('does nothing while disabled', async () => {
    focusVisible(true);
    render(<Plot disabled />);
    await act(async () => byTest('plot').focus());
    await press(document, 'End', run);
    await hover(byTest('bucket-2'), {}, run);
    expect(readout()).toBe('rest');
  });
});
