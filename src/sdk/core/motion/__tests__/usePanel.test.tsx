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

// usePanel (react/usePanel.ts, lane B08): a disclosure panel in React, uncontrolled and controlled, with its exit,
// find in page, disabled triggers, focus return, region wiring, StrictMode and cleanup.
import React, { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ChangeDetails } from '../../kernel/change.ts';
import { usePanel, type PanelReason, type UsePanelOptions } from '../../../react/usePanel.ts';
import { SDK_DEMO_ACCORDION_SINGLE as OBEY, SDK_DEMO_DISCLOSURE_SECRET as INSIDE } from '../../../../copy/sdkMotion.ts';

const motion = { reducedMotion: () => false };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const Panel: React.FC<UsePanelOptions & { label?: string }> = ({ label = 'Details', ...options }) => {
  const panel = usePanel({ feedback: motion, ...options });
  return (
    <div>
      <button type="button" {...panel.triggerProps()}>
        {label}
      </button>
      <div data-testid="panel" {...panel.panelProps()}>
        <a href="#inside">{INSIDE}</a>
      </div>
      <output data-testid="phase">{panel.phase}</output>
    </div>
  );
};

const frames = (count = 3) => act(async () => vi.advanceTimersByTimeAsync(16 * count));

describe('usePanel', () => {
  it('uncontrolled: the trigger toggles aria-expanded; closing keeps the panel shown as closing until its exit ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    render(<Panel />);
    const trigger = screen.getByRole('button', { name: 'Details' });
    const panel = screen.getByTestId('panel');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.hasAttribute('hidden')).toBe(true);
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hasAttribute('hidden')).toBe(false);
    expect(panel.getAttribute('data-state')).toBe('open');
    await frames();
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('phase').textContent).toBe('closing');
    expect(panel.hasAttribute('hidden')).toBe(false);
    expect(panel.hasAttribute('inert')).toBe(true);
    await frames();
    expect(screen.getByTestId('phase').textContent).toBe('closed');
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('controlled: reports the request with its reason and shows only what the owner passes back', () => {
    const heard: [boolean, PanelReason][] = [];
    const Owner: React.FC = () => {
      const [open, setOpen] = useState(false);
      const [obey, setObey] = useState(false);
      return (
        <>
          <Panel
            open={open}
            onOpenChange={(next, details: ChangeDetails<PanelReason>) => {
              heard.push([next, details.reason]);
              if (obey) setOpen(next);
            }}
          />
          <button type="button" onClick={() => setObey(true)}>
            {OBEY}
          </button>
        </>
      );
    };
    render(<Owner />);
    const trigger = screen.getByRole('button', { name: 'Details' });
    fireEvent.click(trigger);
    expect(heard).toEqual([[true, 'trigger-press']]);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: OBEY }));
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('panel').hasAttribute('hidden')).toBe(false);
  });

  it('a canceled uncontrolled request changes nothing; a disabled trigger never asks', () => {
    render(<Panel onOpenChange={(_open, details) => details.cancel()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('button', { name: 'Details' }).getAttribute('aria-expanded')).toBe('false');
    cleanup();
    const onOpenChange = vi.fn();
    render(<Panel disabled onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole('button', { name: 'Details' });
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(trigger);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('closing with focus inside returns focus to the trigger', () => {
    render(<Panel defaultOpen />);
    const trigger = screen.getByRole('button', { name: 'Details' });
    screen.getByRole('link', { name: INSIDE }).focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it('findable: a closed panel is hidden until found, and a find match opens it with the find-in-page reason', () => {
    const onOpenChange = vi.fn();
    render(<Panel findable onOpenChange={onOpenChange} />);
    const panel = screen.getByTestId('panel');
    expect(panel.getAttribute('hidden')).toBe('until-found');
    act(() => {
      panel.dispatchEvent(new Event('beforematch'));
    });
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(true);
    expect(onOpenChange.mock.calls[0]?.[1].reason).toBe('find-in-page');
    expect(panel.hasAttribute('hidden')).toBe(false);
    expect(panel.hasAttribute('data-starting-style')).toBe(false);
  });

  it('region: the panel is a region labelled by its trigger', () => {
    render(<Panel region defaultOpen id="sec" />);
    const panel = screen.getByRole('region', { name: 'Details' });
    expect(panel.id).toBe('sec-panel');
    expect(panel.getAttribute('aria-labelledby')).toBe('sec-trigger');
  });

  it('reduced motion closes at once, with no closing phase', () => {
    render(<Panel defaultOpen feedback={{ reducedMotion: () => true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByTestId('phase').textContent).toBe('closed');
    expect(screen.getByTestId('panel').hasAttribute('hidden')).toBe(true);
  });

  it('reads reduced motion live: a setting changed after mount applies to the next toggle', () => {
    let reduced = false;
    const feedback = { reducedMotion: () => reduced };
    render(<Panel feedback={feedback} />);
    reduced = true;
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByTestId('panel').hasAttribute('data-starting-style')).toBe(false);
  });

  it('survives StrictMode and leaves no timer or frame after unmount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    const { unmount } = render(
      <StrictMode>
        <Panel />
      </StrictMode>,
    );
    const trigger = screen.getByRole('button', { name: 'Details' });
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(trigger);
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
