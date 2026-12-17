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

// `checkPattern(trigger, 'select')` checks a select with a search
// field too. Its trigger is a button that pops a listbox, and the search field in the popup is the combobox: Enter
// opens and focus moves to the field; letters, Space, Home and End stay in the field; the arrows move the active
// option; Enter picks; Escape closes with focus on the trigger. The check passes on the three owners that take
// `search` and fails on a field that eats the text keys or a button popup with no search field.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { Select, type SelectOption } from '../Select.tsx';
import { SettingsSelectField } from '../../../../ui/shared/SettingsFields.tsx';
import { FormSelectField } from '../../../../platform/shared/fields.tsx';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport, type PatternReport } from '../../../testing/engine.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { range: 'Time range', filter: 'Filter', env: 'Environment' };
const RANGES: SelectOption[] = [
  { value: '1h', label: 'Last hour' },
  { value: 'day', label: 'Last day' },
  { value: 'week', label: 'Past week', disabled: true, reason: 'Kept for a day only' },
  { value: '30d', label: 'Last month' },
  { value: 'all', label: 'All time' },
];

const status = (report: PatternReport, id: string) => report.results.find((result) => result.id === `select/${id}`)?.status;

const SearchSelect: React.FC<{ eatLetters?: boolean }> = ({ eatLetters }) => {
  const [value, setValue] = useState('day');
  const [query, setQuery] = useState('');
  return (
    <div
      onKeyDownCapture={(event) => {
        if (eatLetters && event.target instanceof HTMLInputElement && event.key.length === 1) event.preventDefault();
      }}
    >
      <Select
        id="range"
        label={T.range}
        value={value}
        options={RANGES}
        search={{ query, onQueryChange: setQuery }}
        searchPlaceholder={T.filter}
        onValueChange={setValue}
        renderTrigger={(trigger) => <button {...trigger.props()}>{trigger.valueText}</button>}
      />
    </div>
  );
};

const SettingsSearch: React.FC = () => {
  const [value, setValue] = useState<string | null>('day');
  const [query, setQuery] = useState('');
  return (
    <SettingsSelectField
      row={{ id: 'range', label: T.range, value, options: RANGES.map((o) => ({ value: o.value, label: o.label })), onChange: setValue }}
      search={{ placeholder: T.filter, query, onQueryChange: setQuery }}
    />
  );
};

const FormSearch: React.FC = () => {
  const [value, setValue] = useState<string | null>('day');
  const [query, setQuery] = useState('');
  return (
    <FormSelectField
      id="env"
      label={T.env}
      value={value}
      options={RANGES.map((o) => ({ value: o.value, label: o.label, disabled: o.disabled, reason: o.reason }))}
      onChange={setValue}
      search={{ placeholder: T.filter, query, onQueryChange: setQuery }}
    />
  );
};

/** A button that pops a listbox and keeps focus, with no search field: neither a select-only combobox nor a search. */
const ButtonListbox: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? 'bare-list' : undefined} onClick={() => setOpen(!open)}>
        {T.range}
      </button>
      {open && (
        <div role="listbox" id="bare-list" aria-label={T.range}>
          <div role="option" id="bare-a" aria-selected="true">
            {RANGES[0].label}
          </div>
        </div>
      )}
    </>
  );
};

describe('V4F-02: checkPattern("select") checks a select with a search field', () => {
  it.each([
    { name: 'Select with search', ui: () => <SearchSelect /> },
    { name: 'SettingsSelectField with search', ui: () => <SettingsSearch /> },
    { name: 'FormSelectField with search', ui: () => <FormSearch /> },
  ])('$name passes, with the search rules run and the select-only ones left out', async ({ ui }) => {
    const { container } = render(ui());
    const trigger = container.querySelector<HTMLElement>('button[aria-haspopup="listbox"]')!;
    const report = await checkPattern(trigger, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
    for (const id of ['present', 'name', 'closed-state', 'tab-stop', 'opens', 'options', 'focus-stays', 'arrow-keys', 'text-keys', 'escape-closes', 'enter-commits']) {
      expect(status(report, id), id).toBe('pass');
    }
    expect(status(report, 'typeahead')).toBe('skip');
    expect(status(report, 'home-end')).toBe('skip');
    // The check leaves the select as it found it: closed, the first value back, focus on the trigger.
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger.textContent).toContain('Last day');
    expect(document.activeElement).toBe(trigger);
  });

  it('a container holding the searchable trigger is checked too', async () => {
    const { container } = render(<SearchSelect />);
    const report = await checkPattern(container, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
    expect(status(report, 'text-keys')).toBe('pass');
  });

  it('fails text-keys when the search field eats the letters', async () => {
    const { container } = render(<SearchSelect eatLetters />);
    const report = await checkPattern(container.querySelector('button')!, 'select', { run });
    expect(report.passed).toBe(false);
    expect(status(report, 'text-keys')).toBe('fail');
  });

  it('fails opens when a button pops a listbox with no search field and keeps focus', async () => {
    const { container } = render(<ButtonListbox />);
    const report = await checkPattern(container.querySelector('button')!, 'select', { run });
    expect(report.passed).toBe(false);
    expect(status(report, 'present')).toBe('pass');
    expect(status(report, 'opens')).toBe('fail');
  });

  it('a select-only combobox still runs home-end and typeahead and no text-keys', async () => {
    const Plain: React.FC = () => {
      const [value, setValue] = useState('day');
      return <Select id="plain" label={T.range} value={value} options={RANGES} onValueChange={setValue} renderTrigger={(t) => <button {...t.props()}>{t.valueText}</button>} />;
    };
    const { container } = render(<Plain />);
    const report = await checkPattern(container.querySelector('button')!, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
    expect(status(report, 'home-end')).toBe('pass');
    expect(status(report, 'typeahead')).toBe('pass');
    expect(status(report, 'text-keys')).toBe('skip');
  });
});
