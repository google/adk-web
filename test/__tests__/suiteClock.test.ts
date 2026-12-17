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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MS_PER_DAY, SUITE_EPOCH_MS } from '../suiteClock.ts';

function expectedEpochMs(): number {
  const shiftDays = Number(process.env.ACC_TEST_CLOCK_SHIFT_DAYS ?? 0);
  return SUITE_EPOCH_MS + shiftDays * MS_PER_DAY;
}

describe('suite clock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('pins Date to SUITE_EPOCH_MS (+ shift) and advances in real time', async () => {
    const expected = expectedEpochMs();
    const start = Date.now();
    expect(start).toBeGreaterThanOrEqual(expected);
    expect(start).toBeLessThan(expected + 120_000);
    expect(new Date()).toBeInstanceOf(Date);
    expect(typeof Date()).toBe('string');

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(Date.now()).toBeGreaterThan(start);
  });

  it('preserves standard Date parsing, UTC, and parameterized construction', () => {
    const iso = '2026-11-22T12:00:00.000Z';
    expect(Date.UTC(2026, 10, 22, 12, 0, 0)).toBe(SUITE_EPOCH_MS);
    expect(Date.parse(iso)).toBe(SUITE_EPOCH_MS);
    expect(new Date(iso).toISOString()).toBe(iso);
    expect(new Date(0).getTime()).toBe(0);
  });

  it('supports vi.spyOn(Date, "now") and restores suite clock after vi.useRealTimers()', () => {
    const expected = expectedEpochMs();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(1_234_567);
    expect(Date.now()).toBe(1_234_567);
    spy.mockRestore();
    expect(Date.now()).toBeGreaterThanOrEqual(expected);
    expect(Date.now()).toBeLessThan(expected + 120_000);

    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2030, 0, 1));
    expect(new Date().getUTCFullYear()).toBe(2030);

    vi.useRealTimers();
    expect(Symbol.for('acc.suiteClockInstalled') in globalThis.Date).toBe(true);
    expect(Date.now()).toBeGreaterThanOrEqual(expected);
    expect(Date.now()).toBeLessThan(expected + 120_000);
  });
});
