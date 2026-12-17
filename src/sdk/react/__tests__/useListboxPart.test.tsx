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

// `useListbox().listProps` marks its root
// `data-sdk-part="listbox"`, so a pressed option resolves to the listbox and the history names the listbox, not the
// option. A caller's own part name still wins. The test marked "failed before" failed before the fix.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createHistory, describeEntry, type History } from '../../core/history/history.ts';
import { resetInputTracking } from '../../core/kernel/inputSource.ts';
import { pointer, type StepRunner } from '../../testing/input.ts';
import { useListbox } from '../useListbox.ts';

const run: StepRunner = async (step) => {
  await act(step);
};
const histories: History[] = [];
afterEach(() => {
  while (histories.length) histories.pop()?.destroy();
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixture text, not product copy.
const ENV = 'Environment';
const NAMES: Record<string, string> = { a: 'Alpha', b: 'Beta' };

function List({ part }: { part?: string }) {
  const lb = useListbox({ defaultValue: 'a' });
  return (
    <div {...lb.listProps({ 'aria-label': ENV, ...(part ? { 'data-sdk-part': part } : {}) })}>
      {Object.keys(NAMES).map((key) => (
        <div key={key} {...lb.optionProps(key)}>
          {NAMES[key]}
        </div>
      ))}
    </div>
  );
}

describe('XJ-12: useListbox marks its root as the listbox part', () => {
  it('the history names the listbox when an option is pressed (failed before: "Beta")', async () => {
    const history = createHistory({ coalesce: false, announce: false });
    histories.push(history);
    const { getByRole } = render(<List />);
    await pointer(getByRole('option', { name: 'Beta' }), {}, run);
    const entry = history.entries().at(-1);
    expect(entry?.label).toBe(ENV);
    expect(entry?.valueText).toBe('Beta');
    expect(describeEntry(entry!)).toContain(ENV);
    expect(getByRole('listbox').getAttribute('data-sdk-part')).toBe('listbox');
  });

  it("a caller's own part name wins over the default (guard)", () => {
    const { getByRole } = render(<List part="select-list" />);
    expect(getByRole('listbox').getAttribute('data-sdk-part')).toBe('select-list');
  });
});
