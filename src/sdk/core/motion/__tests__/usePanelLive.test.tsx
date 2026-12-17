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

// usePanel against two defect classes found elsewhere in the SDK. (1) "A hook reads its options at
// mount only": render, render again with one option changed, act. (2) "A ref forwarder
// calls the ref with null instead of running its cleanup": the panel must stay bound once.
import React, { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { usePanel, type UsePanelOptions } from '../../../react/usePanel.ts';
import { press } from '../../../testing/input.ts';

const NAMES = { trigger: 'Details', inside: 'Inside' } as const;
const motion = { reducedMotion: () => false };
const still = { reducedMotion: () => true };
const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** Clones its child with a ref that forwards the element and drops the returned cleanup, as a legacy forwarder does. */
const Forwarder: React.FC<{ children: React.ReactElement<{ ref?: React.Ref<HTMLElement> }> }> = ({ children }) => {
  const childRef = (children.props as { ref?: React.Ref<HTMLElement> }).ref;
  const forward = React.useCallback(
    (el: HTMLElement | null) => {
      if (typeof childRef === 'function') childRef(el);
    },
    [childRef],
  );
  return React.cloneElement(children, { ref: forward });
};

const Panel: React.FC<UsePanelOptions & { forward?: boolean; userRef?: React.Ref<HTMLElement> }> = ({ forward, userRef, ...options }) => {
  const panel = usePanel({ feedback: motion, ...options });
  const body = (
    <div data-testid="panel" {...panel.panelProps(userRef ? { ref: userRef } : undefined)}>
      <a href="#x">{NAMES.inside}</a>
    </div>
  );
  return (
    <div>
      <button type="button" {...panel.triggerProps()}>
        {NAMES.trigger}
      </button>
      {forward ? <Forwarder>{body}</Forwarder> : body}
    </div>
  );
};

const trigger = () => screen.getByRole('button', { name: NAMES.trigger });
const panel = () => screen.getByTestId('panel');
const click = () => act(async () => trigger().click());

describe('usePanel reads its options when it uses them (wave 3)', () => {
  it('findable: turned on while closed, the panel becomes hidden until found; turned off, plainly hidden', async () => {
    const view = render(<Panel />);
    expect(panel().getAttribute('hidden')).toBe('');
    view.rerender(<Panel findable />);
    expect(panel().getAttribute('hidden')).toBe('until-found');
    view.rerender(<Panel findable={false} />);
    expect(panel().getAttribute('hidden')).toBe('');
  });

  it('exit: turned off after mount, the next close hides at once', async () => {
    const view = render(<Panel defaultOpen />);
    view.rerender(<Panel defaultOpen exit={false} />);
    await click();
    expect(panel().getAttribute('data-state')).toBe('closed');
    expect(panel().hasAttribute('hidden')).toBe(true);
  });

  it('onOpenChange, onSettled and disabled: the newest ones answer', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const settled = vi.fn();
    const view = render(<Panel onOpenChange={first} feedback={still} />);
    view.rerender(<Panel onOpenChange={second} onSettled={settled} feedback={still} />);
    await click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith(true);
    view.rerender(<Panel onOpenChange={second} disabled feedback={still} />);
    await click();
    expect(second).toHaveBeenCalledTimes(1);
    expect(trigger().getAttribute('aria-disabled')).toBe('true');
  });

  it('region: turned on after mount, the panel is a region named by its trigger', () => {
    const view = render(<Panel defaultOpen />);
    view.rerender(<Panel defaultOpen region />);
    expect(screen.getByRole('region', { name: NAMES.trigger })).toBe(panel());
  });
});

describe('usePanel behind a ref forwarder (wave 3, the P07 class)', () => {
  it('stays bound once under StrictMode: one settle per toggle', async () => {
    const settled = vi.fn();
    render(
      <StrictMode>
        <Panel forward onSettled={settled} feedback={still} />
      </StrictMode>,
    );
    await click();
    expect(settled).toHaveBeenCalledTimes(1);
    await click();
    expect(settled).toHaveBeenCalledTimes(2);
  });

  it('a user ref given after mount receives the panel; the old one is let go', () => {
    const a: { current: HTMLElement | null } = { current: null };
    const b: { current: HTMLElement | null } = { current: null };
    const view = render(<Panel userRef={a} />);
    expect(a.current).toBe(panel());
    view.rerender(<Panel userRef={b} />);
    expect(b.current).toBe(panel());
    expect(a.current).toBe(null);
  });

  it('keyboard: Enter on the trigger toggles once under StrictMode', async () => {
    const onOpenChange = vi.fn();
    render(
      <StrictMode>
        <Panel forward onOpenChange={onOpenChange} feedback={still} />
      </StrictMode>,
    );
    await act(async () => trigger().focus());
    await press(document, 'Enter', run);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });
});
