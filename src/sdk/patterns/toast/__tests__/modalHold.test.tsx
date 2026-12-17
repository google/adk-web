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

// A modal that opens over a toast holds it (an add's toast stood over the footer of the Edit
// dialog the person opened next, so a press on Save hit the toast's Undo). The toast steps aside, out of reach, and its
// countdown waits while that modal is open; then it shows again for the time it had left. A toast shown while a modal
// is open stays live over it (the persistent layer).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ToastHost, TOAST_MODAL_HOLD } from '../Toast.tsx';
import { createToaster } from '../toastStore.ts';
import { createModal } from '../../../core/popups/modal.ts';
import { settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
  vi.useRealTimers();
});

// Test fixtures, not product copy.
const T = { added: 'Cost & usage 2 added', copied: 'Copied', undo: 'Undo', dialog: 'Edit Cost & usage 2' };
const toastEl = () => document.querySelector<HTMLElement>('[data-sdk-pattern="toast"]');

/** A modal dialog as the SDK holds one: focus trapped, the page inert. Returns its release. */
const openModal = () => {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', T.dialog);
  const field = document.createElement('input');
  el.appendChild(field);
  document.body.appendChild(el);
  let release: () => void = () => {};
  act(() => {
    release = createModal({ scrollLock: false }).hold(el);
  });
  return () =>
    act(() => {
      release();
      el.remove();
    });
};

describe('a modal that opens over a toast holds it', () => {
  it('steps the toast aside, out of reach, while the modal is open, and shows it again after', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.added, { action: { label: T.undo, onClick: () => {} } }));
    await settle(run);
    expect(toastEl()!.hasAttribute('data-sdk-held')).toBe(false);
    const close = openModal();
    const held = toastEl()!;
    expect(held.hasAttribute('data-sdk-held')).toBe(true);
    expect(held.hasAttribute('inert')).toBe(true);
    expect(held.getAttribute('aria-hidden')).toBe('true');
    expect(held.className).toMatch(/\bopacity-0\b/);
    expect(held.className).toMatch(/\bpointer-events-none\b/);
    // Still the toast on screen: its ids stay, so the caller's Undo is there again once the modal closes.
    expect(toaster.current()?.message).toBe(T.added);
    expect(toaster.paused()).toBe(true);
    close();
    await settle(run);
    const back = toastEl()!;
    expect(back.hasAttribute('data-sdk-held')).toBe(false);
    expect(back.hasAttribute('inert')).toBe(false);
    expect(back.className).toMatch(/\bopacity-100\b/);
    expect(toaster.paused()).toBe(false);
  });

  it('keeps the time the toast had left: the countdown waits while the modal is open', async () => {
    vi.useFakeTimers();
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.added, { duration: 5000 }));
    act(() => void vi.advanceTimersByTime(2000));
    const close = openModal();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(toaster.current()?.message).toBe(T.added);
    close();
    act(() => void vi.advanceTimersByTime(2900));
    expect(toaster.current()?.message).toBe(T.added);
    act(() => void vi.advanceTimersByTime(200));
    expect(toaster.current()).toBeNull();
  });

  it('leaves a toast shown while the modal is open live over it (the modal’s own act)', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    const close = openModal();
    act(() => void toaster.show(T.copied));
    await settle(run);
    const el = toastEl()!;
    expect(el.hasAttribute('data-sdk-held')).toBe(false);
    expect(el.hasAttribute('inert')).toBe(false);
    expect(toaster.paused()).toBe(false);
    close();
  });

  it('holds a toast under a modal again when a second modal opens over the first', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    const closeFirst = openModal();
    act(() => void toaster.show(T.copied));
    await settle(run);
    const closeSecond = openModal();
    expect(toastEl()!.hasAttribute('data-sdk-held')).toBe(true);
    closeSecond();
    await settle(run);
    expect(toastEl()!.hasAttribute('data-sdk-held')).toBe(false);
    expect(toaster.paused()).toBe(false);
    closeFirst();
    expect(TOAST_MODAL_HOLD).toBe('modal');
  });
});
