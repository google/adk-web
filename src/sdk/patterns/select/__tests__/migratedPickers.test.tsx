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

// The value pickers on the select owner: the header pill (`PillSelect`, which the environment, dataset,
// headline and version pickers use), the time range (`RangeMenu`) and the run picker (`RunPicker`) pass
// `checkPattern('select')`, keep focus on the trigger after Escape and after a pick, and still carry the census
// `select.*` semantics the conformance run reads (combobox trigger, listbox popup, option rows, one selected).
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { PillSelect } from '../../../../platform/shared/PillSelect.tsx';
import { RangeMenu } from '../../../../platform/shared/RangeMenu.tsx';
import { RunPicker } from '../../../../platform/shared/RunPicker.tsx';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { pointer, press } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { selectPopupTreatment, selectTriggerTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { env: 'Environment', prod: 'Production', staging: 'Staging', dev: 'Development', run: 'Run', a: 'first prompt', b: 'second prompt' };

const Pill: React.FC<{ onChange: (v: string) => void; compact?: boolean }> = ({ onChange, compact }) => {
  const [value, setValue] = useState('prod');
  return (
    <PillSelect
      id="env"
      label={T.env}
      compact={compact}
      value={value}
      onChange={(v) => {
        onChange(v);
        setValue(v);
      }}
      options={[
        { value: 'prod', label: T.prod, supporting: 'Cloud Run', icon: 'cloud' },
        { value: 'staging', label: T.staging },
        { value: 'dev', label: T.dev },
      ]}
    />
  );
};

const Range: React.FC<{ onChange: (v: string) => void }> = ({ onChange }) => {
  const [value, setValue] = useState<'1d' | '7d' | '30d'>('7d');
  return (
    <RangeMenu
      id="range"
      value={value}
      onChange={(v) => {
        onChange(v);
        setValue(v);
      }}
      options={[
        { value: '1d', label: 'Last day' },
        { value: '7d', label: 'Last week' },
        { value: '30d', label: 'Last month' },
      ]}
    />
  );
};

const Runs: React.FC<{ onPick: (i: number) => void }> = ({ onPick }) => {
  const [active, setActive] = useState(0);
  return (
    <RunPicker
      runs={[{ id: 'r1', durationMs: 1200 }, { id: 'r2' }]}
      prompts={[T.a, T.b]}
      activeIndex={active}
      onPick={(i) => {
        onPick(i);
        setActive(i);
      }}
    />
  );
};

const CASES: { name: string; id: string; ui: (spy: (v: unknown) => void) => React.ReactElement; nameStart: string }[] = [
  { name: 'PillSelect', id: 'env', ui: (spy) => <Pill onChange={spy} />, nameStart: 'Environment: Production' },
  { name: 'PillSelect compact (the header pickers)', id: 'env', ui: (spy) => <Pill onChange={spy} compact />, nameStart: 'Environment: Production' },
  { name: 'RangeMenu', id: 'range', ui: (spy) => <Range onChange={spy} />, nameStart: 'Time range: Last week' },
  { name: 'RunPicker', id: 'adk-trace-run', ui: (spy) => <Runs onPick={spy} />, nameStart: 'Run 1' },
];

describe.each(CASES)('$name on the select owner', ({ id, ui, nameStart }) => {
  const trigger = () => document.getElementById(id) as HTMLButtonElement;

  it('is a combobox that pops a listbox, keeps its name, and passes checkPattern("select")', async () => {
    render(ui(() => {}));
    expect(trigger()).toHaveAttribute('role', 'combobox');
    expect(trigger()).toHaveAttribute('aria-haspopup', 'listbox');
    expect(trigger().getAttribute('aria-label')).toMatch(new RegExp(`^${nameStart}`));
    expect(checkTreatment(trigger(), selectTriggerTreatment).passed).toBe(true);
    const report = await checkPattern(trigger(), 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('Escape closes and focus stays on the trigger; a keyboard pick closes and focus stays too', async () => {
    const spy = vi.fn();
    render(ui(spy));
    await act(async () => trigger().focus());
    await key('ArrowDown');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(trigger());
    await key('Escape');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
    expect(spy).not.toHaveBeenCalled();
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
  });

  it('a pointer pick closes, focus stays on the trigger, and the popup meets the kit menu treatment', async () => {
    const spy = vi.fn();
    render(ui(spy));
    await pointer(trigger(), {}, run);
    const report = checkTreatment(document.body, selectPopupTreatment);
    expect(report.failures.map((f) => f.message)).toEqual([]);
    const options = screen.getAllByRole('option');
    expect(options.filter((o) => o.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    await pointer(options.find((o) => o.getAttribute('aria-selected') !== 'true')!, {}, run);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
  });
});
