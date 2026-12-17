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

import { vi } from 'vitest';

export const SUITE_EPOCH_MS = Date.UTC(2026, 10, 22, 12, 0, 0);
export const MS_PER_DAY = 86_400_000;

const SUITE_DATE_INSTALLED = Symbol.for('acc.suiteClockInstalled');

type InstalledDateConstructor = DateConstructor & {
  [SUITE_DATE_INSTALLED]?: true;
};

/**
 * Installs a suite-wide Date anchored at SUITE_EPOCH_MS (+ optional day shift)
 * while advancing with real elapsed time and leaving timers untouched.
 */
export function installSuiteClock(): void {
  const current = globalThis.Date as InstalledDateConstructor;
  if (current[SUITE_DATE_INSTALLED]) {
    return;
  }

  const rawShift = process.env.ACC_TEST_CLOCK_SHIFT_DAYS;
  const shiftDays = rawShift === undefined || rawShift === '' ? 0 : Number(rawShift);
  if (!Number.isFinite(shiftDays)) {
    throw new Error(`Invalid ACC_TEST_CLOCK_SHIFT_DAYS: ${rawShift}`);
  }

  const RealDate = current;
  const realNow = RealDate.now.bind(RealDate);
  const bootRealNow = realNow();
  const epochMs = SUITE_EPOCH_MS + shiftDays * MS_PER_DAY;
  const suiteNow = () => epochMs + (realNow() - bootRealNow);

  function SuiteDate(this: unknown, ...args: unknown[]): Date | string {
    if (!new.target) {
      return new RealDate(suiteNow()).toString();
    }
    return args.length === 0
      ? Reflect.construct(RealDate, [suiteNow()], new.target)
      : Reflect.construct(RealDate, args, new.target);
  }

  Object.setPrototypeOf(SuiteDate, RealDate);
  SuiteDate.prototype = RealDate.prototype;
  SuiteDate.now = () => suiteNow();
  SuiteDate.parse = RealDate.parse;
  SuiteDate.UTC = RealDate.UTC;
  (SuiteDate as unknown as InstalledDateConstructor)[SUITE_DATE_INSTALLED] = true;

  const suiteDate = SuiteDate as unknown as DateConstructor;
  globalThis.Date = suiteDate;

  // Vitest captures RealDate before setupFiles execute, so vi.useRealTimers()
  // would otherwise revert Date to the unshifted wall clock mid-run.
  const origUseRealTimers = vi.useRealTimers.bind(vi);
  vi.useRealTimers = (() => {
    const res = origUseRealTimers();
    globalThis.Date = suiteDate;
    return res;
  }) as typeof vi.useRealTimers;
}
