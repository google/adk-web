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

// The kit value pickers on the select owner: the settings field
// (`SettingsSelectField`), the form field (`FormSelectField`, which draws the settings field), the multi-pick field
// (`MultiSelectField`) and the text field with options (`TextField` with `MenuItem` children). Each one is a combobox
// that pops a listbox, passes `checkPattern('select')`, never renders `role="menu"`, keeps focus on its trigger after
// Escape and after a pick, and its popup meets the kit menu treatment. A picker that goes back to the kit `Menu` fails
// here: this file is the guard for "one owner for every value picker".
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { SettingsSelectField, type SettingOption } from '../../../../ui/shared/SettingsFields.tsx';
import { MultiSelectField, type MultiOption } from '../../../../ui/shared/MultiSelectField.tsx';
import { TextField } from '../../../../ui/text-fields/TextField.tsx';
import { MenuItem } from '../../../../ui/menu/MenuItem.tsx';
import { FormSelectField } from '../../../../platform/shared/fields.tsx';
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
const T = {
  model: 'Model',
  region: 'Region',
  agents: 'Agents',
  all: 'All agents',
  pick: 'Pick agents',
  find: 'Find a region',
  busy: 'Already bound',
};

const MODELS: SettingOption[] = [
  { value: 'flash', label: 'Flash', icon: 'bolt', description: 'Fast' },
  { value: 'pro', label: 'Pro', description: 'Careful' },
  { value: 'ultra', label: 'Ultra' },
];

const REGIONS: SettingOption[] = [
  { value: 'us-east1', label: 'Virginia', group: 'Americas' },
  { value: 'us-west1', label: 'Oregon', group: 'Americas' },
  { value: 'europe-west1', label: 'Belgium', group: 'Europe' },
];

const Settings: React.FC<{ onChange: (v: string) => void; options?: SettingOption[] }> = ({ onChange, options = MODELS }) => {
  const [value, setValue] = useState<string | null>(options[0].value);
  return (
    <SettingsSelectField
      row={{
        id: 'model',
        label: T.model,
        value,
        options,
        onChange: (v) => {
          onChange(v);
          setValue(v);
        },
      }}
    />
  );
};

const Form: React.FC<{ onChange: (v: string) => void; search?: boolean }> = ({ onChange, search }) => {
  const [value, setValue] = useState<string | null>('us-east1');
  const [query, setQuery] = useState('');
  return (
    <FormSelectField
      id="region"
      label={T.region}
      value={value}
      options={REGIONS}
      error=""
      search={search ? { placeholder: T.find, query, onQueryChange: setQuery } : undefined}
      onChange={(v) => {
        onChange(v);
        setValue(v);
      }}
    />
  );
};

const Multi: React.FC<{ onOption: (v: string, on: boolean) => void; onAll?: (on: boolean) => void }> = ({ onOption, onAll }) => {
  const [picked, setPicked] = useState<string[]>(['triage']);
  const [all, setAll] = useState(false);
  const options: MultiOption[] = [
    { value: 'triage', label: 'triage', selected: picked.includes('triage') },
    { value: 'incident_responder', label: 'incident_responder', selected: picked.includes('incident_responder') },
    { value: 'billing', label: 'billing', selected: picked.includes('billing') },
    { value: 'locked', label: 'locked', selected: false, unavailable: T.busy },
  ];
  return (
    <MultiSelectField
      id="agents"
      label={T.agents}
      value={picked.length ? picked.join(', ') : null}
      placeholder={T.pick}
      all={{
        label: T.all,
        selected: all,
        onChange: (on) => {
          onAll?.(on);
          setAll(on);
        },
      }}
      options={options}
      onOptionChange={(v, on) => {
        onOption(v, on);
        setPicked((was) => (on ? [...was, v] : was.filter((x) => x !== v)));
      }}
    />
  );
};

const Text: React.FC<{ onPick: (v: string) => void }> = ({ onPick }) => {
  const [value, setValue] = useState('Flash');
  const pick = (v: string) => () => {
    onPick(v);
    setValue(v);
  };
  return (
    <TextField label={T.model} value={value} id="model-text">
      <MenuItem headline="Flash" selected={value === 'Flash'} onClick={pick('Flash')} />
      <MenuItem headline="Pro" selected={value === 'Pro'} onClick={pick('Pro')} />
      <MenuItem headline="Ultra" selected={value === 'Ultra'} onClick={pick('Ultra')} />
    </TextField>
  );
};

const comboboxOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[aria-haspopup]')!;

const SINGLE: { name: string; ui: (spy: (v: unknown) => void) => React.ReactElement }[] = [
  { name: 'SettingsSelectField', ui: (spy) => <Settings onChange={spy} /> },
  { name: 'FormSelectField', ui: (spy) => <Form onChange={spy} /> },
  { name: 'TextField with options', ui: (spy) => <Text onPick={spy} /> },
];

describe.each(SINGLE)('$name on the select owner', ({ ui }) => {
  it('is a combobox that pops a listbox and passes checkPattern("select")', async () => {
    const { container } = render(ui(() => {}));
    const trigger = comboboxOf(container);
    expect(trigger).toHaveAttribute('role', 'combobox');
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
    expect(trigger).toHaveAttribute('data-sdk-pattern', 'select');
    expect(checkTreatment(trigger, selectTriggerTreatment).passed).toBe(true);
    const report = await checkPattern(trigger, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('Escape closes with focus on the trigger; a keyboard pick commits, closes and keeps focus; no role="menu"', async () => {
    const spy = vi.fn();
    const { container } = render(ui(spy));
    const trigger = comboboxOf(container);
    await act(async () => trigger.focus());
    await key('ArrowDown');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await key('Escape');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
    expect(spy).not.toHaveBeenCalled();
    await key('Enter');
    await key('ArrowDown');
    await key('Enter');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('a pointer pick closes and keeps focus; the popup meets the kit menu treatment with one selected option', async () => {
    const spy = vi.fn();
    const { container } = render(ui(spy));
    const trigger = comboboxOf(container);
    await pointer(trigger, {}, run);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const report = checkTreatment(document.body, selectPopupTreatment);
    expect(report.failures.map((f) => f.message)).toEqual([]);
    const options = screen.getAllByRole('option');
    expect(options.filter((o) => o.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    await pointer(options.find((o) => o.getAttribute('aria-selected') !== 'true')!, {}, run);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });
});

describe('SettingsSelectField details kept from the kit menu', () => {
  it('names the combobox by its visible label and value, checks the current value, and draws group labels as groups', async () => {
    render(<Form onChange={() => {}} />);
    const trigger = document.getElementById('region')!;
    expect(trigger.getAttribute('aria-labelledby')).toBe('region-label region-value');
    await pointer(trigger, {}, run);
    const groups = screen.getAllByRole('group');
    expect(groups.map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Americas', 'Europe']);
    const selected = screen.getByRole('option', { selected: true });
    expect(selected.textContent).toContain('Virginia');
    expect(selected.querySelector('[data-sdk-part="select-check"]')?.textContent).toBe('check');
    // The popup takes the field's width, as the kit menu's `matchAnchorWidth` did.
    expect(document.querySelector('[data-sdk-part="select-popup"]')).not.toBeNull();
  });

  it('a field with a search box: focus moves into the box, words filter, Enter picks, focus comes back, the query clears', async () => {
    const spy = vi.fn();
    render(<Form onChange={spy} search />);
    const trigger = document.getElementById('region')!;
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
    await act(async () => trigger.focus());
    await key('Enter');
    const input = screen.getByRole('combobox', { name: T.find }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'belg');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Belgium']);
    await key('ArrowDown');
    await key('Enter');
    expect(spy).toHaveBeenCalledWith('europe-west1');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
    await key('Enter');
    expect((screen.getByRole('combobox', { name: T.find }) as HTMLInputElement).value).toBe('');
  });
});

describe('MultiSelectField on the select owner', () => {
  it('is a combobox that pops a multiselectable listbox and passes checkPattern("select")', async () => {
    render(<Multi onOption={() => {}} />);
    const trigger = document.getElementById('agents')!;
    expect(trigger).toHaveAttribute('role', 'combobox');
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
    expect(checkTreatment(trigger, selectTriggerTreatment).passed).toBe(true);
    const report = await checkPattern(trigger, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('Space and a press toggle one option and keep the popup open; the all row reports its own change', async () => {
    const onOption = vi.fn();
    const onAll = vi.fn();
    render(<Multi onOption={onOption} onAll={onAll} />);
    const trigger = document.getElementById('agents')!;
    await act(async () => trigger.focus());
    await key('ArrowDown');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-multiselectable', 'true');
    // Opens on the first picked option (triage); ArrowDown moves to incident_responder.
    await key('ArrowDown');
    await key(' ');
    expect(onOption).toHaveBeenLastCalledWith('incident_responder', true);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await pointer(screen.getByRole('option', { name: 'triage' }), {}, run);
    expect(onOption).toHaveBeenLastCalledWith('triage', false);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await pointer(screen.getByRole('option', { name: T.all }), {}, run);
    expect(onAll).toHaveBeenCalledWith(true);
    expect(onOption).toHaveBeenCalledTimes(2);
    await key('Escape');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('an option the pick cannot take stays, disabled, after the others, described by its reason', async () => {
    render(<Multi onOption={() => {}} />);
    await pointer(document.getElementById('agents')!, {}, run);
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.getAttribute('data-acc-option'))).toEqual(['all', 'triage', 'incident_responder', 'billing', 'locked']);
    expect(options[0].id).toBe('agents-option-all');
    const locked = options[4];
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    expect(document.getElementById(locked.getAttribute('aria-describedby')!)?.textContent).toBe(T.busy);
    expect(locked).toHaveAttribute('data-acc-option', 'locked');
  });
});
