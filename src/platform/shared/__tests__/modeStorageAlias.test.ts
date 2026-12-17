// @vitest-environment jsdom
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

const KEY = 'acc.mode';

afterEach(() => {
  window.localStorage.removeItem(KEY);
  vi.resetModules();
});

describe('legacy stored admin preference alias (#1995)', () => {
  it('reads stored acc.mode="admin" as Manager on boot and writes "manager"', async () => {
    window.localStorage.setItem(KEY, 'admin');
    vi.resetModules();
    const mode = await import('../mode.ts');

    expect(mode.getAccMode()).toBe('manager');
    expect(mode.getAccModeSnapshot().storedMode).toBe('manager');
    expect(mode.getCapabilities().canWrite).toBe(true);

    mode.setAccMode('manager');
    expect(window.localStorage.getItem(KEY)).toBe('manager');
    mode.resetAccModeForTests();
  }, 20_000);
});
