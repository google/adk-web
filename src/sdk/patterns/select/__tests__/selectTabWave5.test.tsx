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

// XJ-06 (review wave4-xfamily): Tab and Shift+Tab on an open select never change the value unless the person moved the
// active option there with the keys; Tab then picks it (lead default lq-59). Enter picks the active option, or the first
// match of the search, a server-matched one too. Tab from a search field at a modal's edge stays inside the modal.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Select, type SelectOption } from '../Select.tsx';
import { SettingsSelectField } from '../../../../ui/shared/SettingsFields.tsx';
import { FormSelectField } from '../../../../platform/shared/fields.tsx';
import { Dialog } from '../../../../ui/overlays/Dialog.tsx';
import { pointer, press } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { tabbables } from '../../../core/kernel/dom.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { field: 'Connector', pick: 'Select connector', find: 'Find', title: 'Settings', first: 'First field', range: 'Time range' };
const OPTIONS = [
  { value: 'bq', label: 'BigQuery' },
  { value: 'gcs', label: 'Cloud Storage' },
  { value: 'sql', label: 'Cloud SQL' },
];

const Field: React.FC<{ onChange: (v: string) => void; initial?: string | null }> = ({ onChange, initial = null }) => {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <button type="button">{T.first}</button>
      <SettingsSelectField
        row={{
          id: 'conn',
          label: T.field,
          value,
          placeholder: T.pick,
          options: OPTIONS,
          onChange: (v) => {
            onChange(v);
            setValue(v);
          },
        }}
      />
      <button type="button">{T.find}</button>
    </>
  );
};

const trigger = () => document.getElementById('conn')!;

describe('XJ-06 (a, b): Tab and Shift+Tab pick only an option the person moved to', () => {
  it.each(['Tab', 'Shift+Tab'])('a pointer open on an empty field, then %s, picks nothing', async (combo) => {
    const spy = vi.fn();
    render(<Field onChange={spy} />);
    await pointer(trigger(), {}, run);
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    await key(combo);
    expect(spy).not.toHaveBeenCalled();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('a keyboard open on an empty field, then Tab, picks nothing', async () => {
    const spy = vi.fn();
    render(<Field onChange={spy} />);
    await act(async () => trigger().focus());
    await key('ArrowDown');
    await key('Tab');
    expect(spy).not.toHaveBeenCalled();
  });

  it('Shift+Tab after the arrows moved picks nothing', async () => {
    const spy = vi.fn();
    render(<Field onChange={spy} initial="bq" />);
    await act(async () => trigger().focus());
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Shift+Tab');
    expect(spy).not.toHaveBeenCalled();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('Tab after the arrows moved picks the active option and moves on (lq-59)', async () => {
    const spy = vi.fn();
    render(<Field onChange={spy} initial="bq" />);
    await act(async () => trigger().focus());
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Tab');
    expect(spy).toHaveBeenCalledWith('gcs');
    expect(document.activeElement?.textContent).toBe(T.find);
  });
});

/** A searchable select whose server matched the options: the parent filters them. */
const ServerMatched: React.FC<{ onChange: (v: string) => void }> = ({ onChange }) => {
  const [value, setValue] = useState('bq');
  const [query, setQuery] = useState('');
  const shown: SelectOption[] = OPTIONS.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));
  return (
    <Select
      id="conn"
      label={T.field}
      value={value}
      options={shown}
      search={{ query, onQueryChange: setQuery, matched: true }}
      searchPlaceholder={T.find}
      onValueChange={(v) => {
        onChange(v);
        setValue(v);
      }}
      renderTrigger={(t) => <button {...t.props()}>{t.valueText}</button>}
    />
  );
};

const typeInto = (input: HTMLInputElement, text: string) =>
  act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('XJ-06 (c): Enter picks the first match of a server-matched search', () => {
  it('words typed, no arrows, Enter: the first shown option is picked', async () => {
    const spy = vi.fn();
    render(<ServerMatched onChange={spy} />);
    await act(async () => trigger().focus());
    await key('Enter');
    const input = screen.getByPlaceholderText(T.find) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    await typeInto(input, 'sql');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Cloud SQL']);
    await key('Enter');
    expect(spy).toHaveBeenCalledWith('sql');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });
});

const InDialog: React.FC<{ pickerFirst: boolean }> = ({ pickerFirst }) => {
  const [value, setValue] = useState<string | null>('bq');
  const [query, setQuery] = useState('');
  const other = <button type="button">{T.first}</button>;
  return (
    <Dialog open onClose={() => {}} title={T.title}>
      {!pickerFirst && other}
      <FormSelectField id="conn" label={T.field} value={value} options={OPTIONS} onChange={setValue} search={{ placeholder: T.find, query, onQueryChange: setQuery }} />
      {pickerFirst && other}
    </Dialog>
  );
};

describe('XJ-06 (d): Tab from a search field at a modal edge stays inside the modal', () => {
  it.each([
    { combo: 'Tab', pickerFirst: false },
    { combo: 'Shift+Tab', pickerFirst: true },
  ])('$combo from the open searchable picker at the edge closes it and wraps to the other end of the dialog', async ({ combo, pickerFirst }) => {
    render(<InDialog pickerFirst={pickerFirst} />);
    const dialog = screen.getByRole('dialog');
    const stops = tabbables(dialog);
    // The picker sits at the edge Tab (Shift+Tab) leaves by; the trap wraps to the other end.
    expect(stops.at(pickerFirst ? 0 : -1)).toBe(trigger());
    await act(async () => trigger().focus());
    await key('Enter');
    expect(document.activeElement).toBe(screen.getByPlaceholderText(T.find));
    await key(combo);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement, `focus is on ${document.activeElement?.outerHTML.slice(0, 80)}`).toBe(stops.at(pickerFirst ? -1 : 0));
  });
});
