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

// An option of the dialog field (`FormSelectField`) may be disabled with a reason, with the same names and meaning as
// the select's option (`SelectOption`): it shows, the arrows step over it, a press on it picks nothing, and the reason
// describes it. Options without the two behave as before.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { FormSelectField, type FieldOption } from '../fields.tsx';
import { pointer, press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { env: 'Environment' };
const OPTIONS: FieldOption[] = [
  { value: 'dev', label: 'Development' },
  { value: 'stage', label: 'Staging', disabled: true, reason: 'Staging has no deploy target' },
  { value: 'prod', label: 'Production' },
];

const Field: React.FC<{ onChange: (v: string) => void }> = ({ onChange }) => {
  const [value, setValue] = useState<string | null>('dev');
  return (
    <FormSelectField
      id="env"
      label={T.env}
      value={value}
      options={OPTIONS}
      onChange={(v) => {
        onChange(v);
        setValue(v);
      }}
    />
  );
};

describe('FormSelectField disabled options', () => {
  it('shows a disabled option with its reason as the description, and steps over it with the arrows', async () => {
    const spy = vi.fn();
    render(<Field onChange={spy} />);
    const trigger = document.getElementById('env')!;
    await act(async () => trigger.focus());
    await key('ArrowDown');
    const staging = screen.getByRole('option', { name: /Staging/ });
    expect(staging).toHaveAttribute('aria-disabled', 'true');
    expect(document.getElementById(staging.getAttribute('aria-describedby')!)?.textContent).toBe('Staging has no deploy target');
    await key('ArrowDown');
    expect(document.getElementById(trigger.getAttribute('aria-activedescendant')!)?.textContent).toContain('Production');
    await key('Enter');
    expect(spy).toHaveBeenCalledWith('prod');
  });

  it('a press on a disabled option picks nothing and leaves the list open', async () => {
    const spy = vi.fn();
    render(<Field onChange={spy} />);
    await pointer(document.getElementById('env')!, {}, run);
    await pointer(screen.getByRole('option', { name: /Staging/ }), {}, run);
    expect(spy).not.toHaveBeenCalled();
    expect(document.getElementById('env')).toHaveAttribute('aria-expanded', 'true');
  });

  it('an option with no reason or disabled flag is enabled and has no description', async () => {
    render(<Field onChange={() => {}} />);
    await pointer(document.getElementById('env')!, {}, run);
    const dev = screen.getByRole('option', { name: /Development/ });
    expect(dev).not.toHaveAttribute('aria-disabled', 'true');
    expect(dev).not.toHaveAttribute('aria-describedby');
  });
});
