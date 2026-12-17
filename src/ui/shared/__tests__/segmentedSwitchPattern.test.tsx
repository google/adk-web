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

// The segmented switch on the ACC UI SDK's roving focus (lane P07): `checkPattern('radio-group')` passes on the real
// switch, labeled and icon-only, and the keys walk from the focused option (not the checked one), wrap, swap Left and
// Right in right-to-left text, and stay inside a disabled switch.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { SegmentedSwitch, type SegmentedOption } from '../SegmentedSwitch.tsx';
import { checkPattern } from '../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../sdk/testing/engine.ts';
import { press } from '../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { group: 'Dataset view', cases: 'Cases', runs: 'Runs', rubric: 'Rubric' };
type View = 'cases' | 'runs' | 'rubric';
const OPTIONS: readonly SegmentedOption<View>[] = [
  { id: 'cases', label: T.cases, icon: 'list', count: 34 },
  { id: 'runs', label: T.runs, icon: 'play_arrow', count: 2 },
  { id: 'rubric', label: T.rubric, icon: 'rule' },
];

const Harness: React.FC<{ iconOnly?: boolean; disabled?: boolean; start?: View; onChange?: (v: View) => void }> = ({ iconOnly, disabled, start = 'cases', onChange }) => {
  const [v, setV] = useState<View>(start);
  return (
    <ThemeProvider>
      <SegmentedSwitch
        id="view"
        label={T.group}
        options={OPTIONS}
        value={v}
        onChange={(next) => {
          onChange?.(next);
          setV(next);
        }}
        iconOnly={iconOnly}
        disabled={disabled}
      />
    </ThemeProvider>
  );
};

const radios = () => screen.getAllByRole('radio');
const checked = () => radios().findIndex((r) => r.getAttribute('aria-checked') === 'true');
const focused = () => radios().indexOf(document.activeElement as HTMLElement);

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('dir');
});

describe('SegmentedSwitch passes checkPattern("radio-group")', () => {
  for (const iconOnly of [false, true]) {
    it(`passes every rule of the WAI-ARIA radio group pattern (${iconOnly ? 'icon-only' : 'labeled'})`, async () => {
      // StrictMode, as the dev server runs: refs attach, detach and attach again.
      render(
        <React.StrictMode>
          <Harness iconOnly={iconOnly} />
        </React.StrictMode>,
      );
      const group = screen.getByRole('radiogroup', { name: T.group });
      const report = await checkPattern(group, 'radio-group', { run });
      expect(report.failures, formatReport(report)).toEqual([]);
      const statuses = Object.fromEntries(report.results.map((r) => [r.id, r.status]));
      for (const id of ['present', 'items', 'stop-on-checked', 'name', 'one-tab-stop', 'arrow-keys', 'wraps', 'inline-arrows', 'arrows-check', 'space-checks']) {
        expect(statuses[`radio-group/${id}`], id).toBe('pass');
      }
    });
  }
});

describe('keys walk from the focused option', () => {
  it('moves from the focused option even when another one is checked (the conformance wrap case)', async () => {
    render(<Harness />);
    expect(checked()).toBe(0);
    // Focus the last option by script, as a pointer or an assistive technology may: the checked one stays the first.
    act(() => radios()[2].focus());
    await press(document, 'ArrowRight', run);
    expect(focused()).toBe(0);
    expect(checked()).toBe(0);
    await press(document, 'ArrowLeft', run);
    expect(focused()).toBe(2);
    expect(checked()).toBe(2);
  });

  it('takes Up and Down, Home and End; one Tab stop follows the checked option', async () => {
    render(<Harness />);
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    act(() => radios()[0].focus());
    await press(document, 'ArrowDown', run);
    expect([focused(), checked()]).toEqual([1, 1]);
    await press(document, 'End', run);
    expect([focused(), checked()]).toEqual([2, 2]);
    await press(document, 'ArrowUp', run);
    expect([focused(), checked()]).toEqual([1, 1]);
    await press(document, 'Home', run);
    expect([focused(), checked()]).toEqual([0, 0]);
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('swaps Left and Right in right-to-left text', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    render(<Harness />);
    act(() => radios()[0].focus());
    await press(document, 'ArrowLeft', run);
    expect([focused(), checked()]).toEqual([1, 1]);
    await press(document, 'ArrowRight', run);
    expect([focused(), checked()]).toEqual([0, 0]);
  });

  it('calls onChange once per real change: an arrow onto the checked option reports nothing', async () => {
    const changes: View[] = [];
    render(<Harness onChange={(v) => changes.push(v)} />);
    act(() => radios()[2].focus());
    await press(document, 'ArrowRight', run);
    expect(changes).toEqual([]);
    await press(document, 'ArrowRight', run);
    expect(changes).toEqual(['runs']);
  });

  it('a disabled switch is natively disabled, and its keys change nothing', async () => {
    const changes: View[] = [];
    render(<Harness disabled onChange={(v) => changes.push(v)} />);
    for (const r of radios()) expect(r).toBeDisabled();
    // A browser never focuses a disabled button; jsdom does, so the keys are driven anyway.
    act(() => radios()[0].focus());
    for (const key of ['ArrowRight', 'ArrowDown', 'End', 'Home']) await press(document, key, run);
    expect(checked()).toBe(0);
    expect(changes).toEqual([]);
  });

  it('marks the group and its options as built on the SDK', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup')).toHaveAttribute('data-sdk-part', 'segmented-switch');
    for (const r of radios()) expect(r).toHaveAttribute('data-sdk-part', 'segmented-switch-option');
  });
});
