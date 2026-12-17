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

// The toast store's countdown and hosts, on fake timers: one toast at a time, the time left kept across a pause (the
// old eval snackbar restarted a fresh 5s on every blur), each pause reason clearing on its own, and the first mounted
// host drawing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToaster, TOAST_DURATION_MS } from '../toastStore.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const clock = () => ({ now: () => Date.now() });

describe('createToaster', () => {
  it('closes after 5s by default and tells why', () => {
    const toaster = createToaster(clock());
    const onClose = vi.fn();
    toaster.show('Saved', { onClose });
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(toaster.current()?.message).toBe('Saved');
    vi.advanceTimersByTime(1);
    expect(toaster.current()).toBeNull();
    expect(onClose).toHaveBeenCalledWith('timeout');
  });

  it('keeps the time left across a pause instead of starting over', () => {
    const toaster = createToaster(clock());
    toaster.show('Saved', { duration: 1000 });
    vi.advanceTimersByTime(700);
    toaster.pause('pointer');
    vi.advanceTimersByTime(5000);
    expect(toaster.current()).not.toBeNull();
    toaster.resume('pointer');
    vi.advanceTimersByTime(299);
    expect(toaster.current()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(toaster.current()).toBeNull();
  });

  it('waits until every pause reason has cleared', () => {
    const toaster = createToaster(clock());
    toaster.show('Saved', { duration: 100 });
    toaster.pause('pointer');
    toaster.pause('focus');
    toaster.resume('focus');
    vi.advanceTimersByTime(500);
    expect(toaster.current()).not.toBeNull();
    expect(toaster.paused()).toBe(true);
    toaster.resume('pointer');
    vi.advanceTimersByTime(100);
    expect(toaster.current()).toBeNull();
  });

  it('replaces the toast with a fresh countdown, and keeps an Infinity toast until dismissed', () => {
    const toaster = createToaster(clock());
    const first = toaster.show('A', { duration: 100 });
    vi.advanceTimersByTime(90);
    const second = toaster.show('B', { duration: 100 });
    expect(second).not.toBe(first);
    vi.advanceTimersByTime(90);
    expect(toaster.current()?.message).toBe('B');
    expect(toaster.dismiss(first)).toBe(false);
    toaster.show('C', { duration: Infinity });
    vi.advanceTimersByTime(60_000);
    expect(toaster.current()?.message).toBe('C');
    expect(toaster.dismiss()).toBe(true);
  });

  it('runs the action once and closes; an action that shows a new toast keeps it', () => {
    const toaster = createToaster(clock());
    const onClick = vi.fn();
    const key = toaster.show('Removed', { action: { label: 'Undo', onClick } });
    toaster.act(key);
    toaster.act(key);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(toaster.current()).toBeNull();
    const chained = toaster.show('Removed', { action: { label: 'Undo', onClick: () => void toaster.show('Restored') } });
    toaster.act(chained);
    expect(toaster.current()?.message).toBe('Restored');
  });

  it('lets the first mounted host draw, and the next one take over', () => {
    const toaster = createToaster(clock());
    const a = toaster.nextHostId();
    const b = toaster.nextHostId();
    toaster.claim(a);
    toaster.claim(b);
    expect(toaster.host()).toBe(a);
    toaster.release(a);
    expect(toaster.host()).toBe(b);
    toaster.release(b);
    expect(toaster.host()).toBeNull();
  });
});
