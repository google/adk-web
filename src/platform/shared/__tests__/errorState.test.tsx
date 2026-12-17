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

// Guards error states: a page, tab or section that failed shows the empty-state lockup (the `unreachable` scene, one
// title, the message as the one muted line, one centred Refresh) on no card of its own; a failed part beside content that
// still shows stays one compact inline card.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ErrorState } from '../ErrorState.tsx';
import { ACC_ERROR_TITLE, ADK_PAGE_RETRY } from '../../../copy.ts';

const MESSAGE = 'useManagerHomeData must be used inside ManagerHomeProvider';
const NOTE = 'Trying again in a minute.';
const CARD_FILL = ACC_CARD_SURFACE.split(' ')[0];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lockupOf = () => screen.getByRole('alert').querySelector<HTMLElement>('[data-acc-empty]')!;

describe('ErrorState', () => {
  it('page scope: the lockup with the unreachable scene, the title, the message, then one centred tonal Refresh', () => {
    const onRetry = vi.fn();
    render(<ErrorState id="err" message={MESSAGE} onRetry={onRetry} nested />);
    const alert = screen.getByRole('alert');
    expect(alert.id).toBe('err');
    const lockup = lockupOf();
    expect(lockup.getAttribute('data-acc-empty')).toBe('page');
    const [scene, title, body, actions] = [...lockup.children] as HTMLElement[];
    expect(scene.getAttribute('data-acc-scene')).toBe('unreachable');
    expect([scene.getAttribute('width'), scene.getAttribute('height')]).toEqual(['200', '160']);
    expect(title.textContent).toBe(ACC_ERROR_TITLE);
    expect(title.className).toMatch(/\bheadline-small\b/);
    expect(body.textContent).toBe(MESSAGE);
    expect(body.className).toMatch(/text-ui-on-surface-variant/);

    // One action, centred under the line: the tonal Refresh, never a glyph or a button at the line's end.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    const refresh = screen.getByRole('button', { name: ADK_PAGE_RETRY });
    expect(refresh.textContent).toBe('Refresh');
    expect(refresh.id).toBe('err-retry');
    expect(refresh.parentElement).toBe(actions);
    expect(actions.className).toMatch(/\bjustify-center\b/);
    expect(refresh.className).toMatch(/!bg-ui-on-surface-low/);
    expect(alert.querySelector('.text-ui-error')).toBeNull();

    // No card of its own.
    expect(alert.closest(`.${CARD_FILL}`)).toBeNull();
    expect(lockup.className).not.toMatch(/\b(bg-|ring-|border|rounded-|shadow)/);

    fireEvent.click(refresh);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('section scope: the 120 by 96 scene with the section type', () => {
    render(<ErrorState id="err" message={MESSAGE} onRetry={() => {}} scope="section" nested />);
    const lockup = lockupOf();
    expect(lockup.getAttribute('data-acc-empty')).toBe('section');
    const [scene, title, body] = [...lockup.children] as HTMLElement[];
    expect([scene.getAttribute('width'), scene.getAttribute('height')]).toEqual(['120', '96']);
    expect(title.className).toMatch(/\bbody-medium-emphasized\b/);
    expect(body.className).toMatch(/\bbody-small\b/);
  });

  it('inline scope: one compact card with the error glyph, the message and Refresh at the end, no scene', () => {
    render(<ErrorState id="err" message={MESSAGE} onRetry={() => {}} scope="inline" nested />);
    const alert = screen.getByRole('alert');
    expect(alert.id).toBe('err');
    expect(alert.className).toContain(CARD_FILL);
    expect(alert.querySelector('[data-acc-empty], svg[data-acc-scene]')).toBeNull();
    expect(alert.querySelector('.text-ui-error')).not.toBeNull();
    expect(alert.textContent).toContain(MESSAGE);
    expect(alert.textContent).not.toContain(ACC_ERROR_TITLE);
    expect(screen.getByRole('button', { name: ADK_PAGE_RETRY }).id).toBe('err-retry');
  });

  it('waits out a spent quota: Refresh is off and the line carries the note, then the read runs once by itself', () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();
    render(<ErrorState id="err" message={MESSAGE} onRetry={onRetry} retryAfterMs={60_000} retryNote={NOTE} nested />);
    const refresh = () => screen.getByRole('button', { name: ADK_PAGE_RETRY }) as HTMLButtonElement;
    expect(refresh().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain(`${MESSAGE} ${NOTE}`);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(refresh().disabled).toBe(false);
  });
});
