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

// The page-header pickers (`PillSelect`, `RangeMenu`) take a disabled option with a
// reason, with the select's names and meaning (`SelectOption`): it type-checks (before the fix this file failed
// `tsc --noEmit` with TS2353 on `disabled`), it shows, the arrows step over it, and the reason describes it.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { PillSelect } from '../PillSelect.tsx';
import { RangeMenu, type RangeOption } from '../RangeMenu.tsx';
import { press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { env: 'Environment', all: 'All', sandbox: 'Sandbox', prod: 'Production', off: 'Sandbox is turned off', hour: 'Last hour', day: 'Last 24 hours', week: 'Last 7 days', old: 'Kept for 1 day' };

type Env = 'all' | 'sandbox' | 'prod';
const Pill: React.FC<{ onChange: (v: Env) => void }> = ({ onChange }) => {
  const [value, setValue] = useState<Env>('all');
  return (
    <PillSelect<Env>
      id="env"
      label={T.env}
      value={value}
      compact
      onChange={(v) => {
        onChange(v);
        setValue(v);
      }}
      options={[
        { value: 'all', label: T.all },
        { value: 'sandbox', label: T.sandbox, disabled: true, reason: T.off },
        { value: 'prod', label: T.prod },
      ]}
    />
  );
};

type Range = '1h' | '24h' | '7d';
const RANGES: readonly RangeOption<Range>[] = [
  { value: '1h', label: T.hour },
  { value: '24h', label: T.day, disabled: true, reason: T.old },
  { value: '7d', label: T.week },
];

/** Opens the picker by keyboard, then checks the disabled option and that the arrows step over it to the next one. */
async function stepsOver(triggerId: string, disabled: RegExp, reason: string, next: string) {
  const trigger = document.getElementById(triggerId)!;
  await act(async () => trigger.focus());
  await key('ArrowDown');
  const option = screen.getByRole('option', { name: disabled });
  expect(option).toHaveAttribute('aria-disabled', 'true');
  expect(document.getElementById(option.getAttribute('aria-describedby')!)?.textContent).toBe(reason);
  await key('ArrowDown');
  expect(document.getElementById(trigger.getAttribute('aria-activedescendant')!)?.textContent).toContain(next);
  await key('Enter');
}

describe('XK-03: header pickers pass disabled options with their reason', () => {
  it('PillSelect: a disabled option shows with its reason, and the arrows step over it', async () => {
    const spy = vi.fn();
    render(<Pill onChange={spy} />);
    await stepsOver('env', /Sandbox/, T.off, T.prod);
    expect(spy).toHaveBeenCalledWith('prod');
  });

  it('RangeMenu: a disabled range shows with its reason, and the arrows step over it', async () => {
    const spy = vi.fn();
    render(<RangeMenu<Range> id="range" value="1h" options={RANGES} onChange={spy} />);
    await stepsOver('range', /Last 24 hours/, T.old, T.week);
    expect(spy).toHaveBeenCalledWith('7d');
  });
});
