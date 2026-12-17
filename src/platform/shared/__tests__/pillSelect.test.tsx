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

// Closing a PillSelect with Escape leaves focus on its pill. PillSelect is a select
// (`sdk/patterns/select`): focus stays on the pill while the popup is open, and `aria-activedescendant` names
// the highlighted option, so Escape and a pick find focus where it was.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import { render } from '@testing-library/react';
import { PillSelect } from '../PillSelect.tsx';
import { press, settle } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const DEPLOYMENT = 'Deployment';
const Host: React.FC = () => {
  const [value, setValue] = useState<'prod' | 'staging'>('prod');
  return (
    <PillSelect
      id="env"
      label={DEPLOYMENT}
      value={value}
      onChange={setValue}
      options={[
        { value: 'prod', label: 'Production' },
        { value: 'staging', label: 'Staging' },
      ]}
    />
  );
};

describe('PillSelect focus return (dl3-09)', () => {
  it('Enter opens on the selected option; Escape closes and focus is back on the pill', async () => {
    render(<Host />);
    const pill = document.getElementById('env')!;
    await act(async () => pill.focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(document.activeElement).toBe(pill);
    expect(pill.getAttribute('aria-activedescendant')).toBe('env-option-prod');
    await press(document, 'Escape', run);
    await settle(run);
    expect(document.activeElement).toBe(pill);
  });

  it('a keyboard pick closes the menu and returns focus to the pill', async () => {
    render(<Host />);
    const pill = document.getElementById('env')!;
    await act(async () => pill.focus());
    await press(document, 'Enter', run);
    await settle(run);
    await press(document, 'ArrowDown', run);
    await press(document, 'Enter', run);
    await settle(run);
    expect(document.activeElement).toBe(pill);
    expect(pill.textContent).toContain('Staging');
  });

  it('supports nullable value with placeholder, displayLabel override, and grouped options', async () => {
    const labelText = 'Break down by';
    const placeholderText = 'Pick breakdown';
    const GroupedHost: React.FC = () => {
      const [val, setVal] = useState<'model' | 'agent' | null>(null);
      return (
        <PillSelect
          id="grp"
          label={labelText}
          value={val}
          placeholder={placeholderText}
          displayLabel={val ? `by ${val}` : undefined}
          onChange={setVal}
          options={[
            { value: 'model', label: 'Model', group: 'Dimensions' },
            { value: 'agent', label: 'Agent', group: 'Dimensions' },
          ]}
        />
      );
    };
    render(<GroupedHost />);
    const pill = document.getElementById('grp')!;
    expect(pill.textContent).toContain('Pick breakdown');
    await act(async () => pill.focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(document.body.textContent).toContain('Dimensions');
    await press(document, 'Enter', run);
    await settle(run);
    expect(pill.textContent).toContain('by model');
  });
});
