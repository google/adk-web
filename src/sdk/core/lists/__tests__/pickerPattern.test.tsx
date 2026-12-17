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

// The lists demo's wheel picker against the APG listbox rule set (it once failed listbox/arrow-keys).
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ListsDemo } from '../../../gallery/demos/listbox.demo.tsx';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';

const run = (step: () => Promise<void>) => act(step);
const part = (name: string) => document.querySelector(`[data-sdk-part="${name}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the wheel picker demo is a listbox by the APG rules', () => {
  it('passes every listbox rule: focus stays on the wheel, aria-activedescendant names the value, arrows, Home, End and typeahead move it', async () => {
    render(<ListsDemo />);
    const report = await checkPattern(part('lists-demo-picker'), 'listbox', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.find((r) => r.id === 'listbox/arrow-keys')?.status).toBe('pass');
    expect(report.results.find((r) => r.id === 'listbox/focus-model')?.message).toContain('activedescendant');
  }, 10_000);
});
