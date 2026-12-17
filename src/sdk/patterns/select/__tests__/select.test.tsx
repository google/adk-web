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

// The select pattern: a select-only combobox on `useListbox` and the SDK layer stack. Roles, the keys of the
// APG select-only example, focus kept on the trigger (after Escape and after a pick), disabled options skipped, a
// multiple select, a form value, a label from outside, and both treatment contracts.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Select, type SelectOption } from '../Select.tsx';
import { selectPopupTreatment, selectTriggerTreatment } from '../treatment.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { formatReport } from '../../../testing/engine.ts';
import { pointer, press } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

// Test fixtures, not product copy.
const RANGES: SelectOption[] = [
  { value: '1h', label: 'Last hour' },
  { value: '1d', label: 'Last day' },
  { value: '7d', label: 'Last week' },
  { value: 'x', label: 'Expired', disabled: true },
  { value: '30d', label: 'Last month' },
];
const T = { range: 'Time range', regions: 'Regions', field: 'Repository' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const Pill: React.FC<{ onChange?: (value: string) => void; initial?: string; name?: string; labelledBy?: string }> = ({ onChange, initial = '7d', name, labelledBy }) => {
  const [value, setValue] = useState(initial);
  return (
    <>
      {labelledBy && <span id={labelledBy}>{T.range}</span>}
      <Select
        id="range"
        label={T.range}
        value={value}
        options={RANGES}
        name={name}
        labelledBy={labelledBy}
        onValueChange={(next) => {
          onChange?.(next);
          setValue(next);
        }}
        renderTrigger={(trigger) => (
          <button {...trigger.props(labelledBy ? { 'aria-labelledby': `${labelledBy} range-value` } : {})}>
            <span id="range-value">{trigger.valueText}</span>
          </button>
        )}
      />
      <button type="button">after</button>
    </>
  );
};

const trigger = () => document.getElementById('range') as HTMLButtonElement;
const listbox = () => document.getElementById(trigger().getAttribute('aria-controls') ?? '');
const active = () => document.getElementById(trigger().getAttribute('aria-activedescendant') ?? '');
const focusTrigger = () => act(() => trigger().focus());

describe('select: semantics', () => {
  it('the trigger is a combobox that pops a listbox, named label: value, closed', () => {
    render(<Pill />);
    const el = trigger();
    expect(el.tagName).toBe('BUTTON');
    expect(el).toHaveAttribute('role', 'combobox');
    expect(el).toHaveAttribute('aria-haspopup', 'listbox');
    expect(el).toHaveAttribute('aria-expanded', 'false');
    expect(el).not.toHaveAttribute('aria-controls');
    expect(el).toHaveAttribute('aria-label', 'Time range: Last week');
    expect(el).toHaveAttribute('data-sdk-pattern', 'select');
  });

  it('passes checkPattern("select") and checkPattern("combobox")', async () => {
    render(<Pill />);
    const report = await checkPattern(trigger(), 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(12);
    const combo = await checkPattern(document.body, 'combobox', { run });
    expect(combo.passed, formatReport(combo)).toBe(true);
  });

  it('opened, the listbox and its options pass checkPattern("listbox")', async () => {
    render(<Pill />);
    await focusTrigger();
    await key('ArrowDown');
    const report = await checkPattern(listbox()!, 'listbox', { run, skip: ['listbox/space-selects'] });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('meets both treatment contracts (class and attribute facts in jsdom)', async () => {
    render(<Pill />);
    expect(checkTreatment(trigger(), selectTriggerTreatment).passed).toBe(true);
    await focusTrigger();
    await key('ArrowDown');
    const report = checkTreatment(document.body, selectPopupTreatment);
    expect(report.failures, JSON.stringify(report.failures.map((f) => f.message))).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThan(8);
  });
});

describe('select: keys (APG select-only combobox)', () => {
  it('ArrowDown opens on the selected option; focus stays on the trigger while the arrows move', async () => {
    render(<Pill />);
    await focusTrigger();
    await key('ArrowDown');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(active()?.textContent).toContain('Last week');
    await key('ArrowDown');
    expect(document.activeElement).toBe(trigger());
    // The disabled option is skipped.
    expect(active()?.textContent).toContain('Last month');
    await key('ArrowUp');
    expect(active()?.textContent).toContain('Last week');
  });

  it('Home and End go to the first and last enabled option; typing jumps', async () => {
    render(<Pill />);
    await focusTrigger();
    await key('End');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(active()?.textContent).toContain('Last month');
    await key('Home');
    expect(active()?.textContent).toContain('Last hour');
  });

  it('typing on the closed trigger opens on the matching option', async () => {
    render(<Pill initial="1h" />);
    await focusTrigger();
    await key('l');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(active()?.textContent).toContain('Last day');
  });

  it('Enter commits, closes, and focus stays on the trigger', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await focusTrigger();
    await key('Enter');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    await key('ArrowUp');
    await key('Enter');
    expect(onChange).toHaveBeenCalledWith('1d');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
    expect(trigger()).toHaveAttribute('aria-label', 'Time range: Last day');
  });

  it('after a keyboard pick, the next press on the trigger opens it (no click stays swallowed)', async () => {
    render(<Pill />);
    await focusTrigger();
    await key('Enter');
    await key('ArrowDown');
    await key('Enter');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => trigger().click());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  it('Space commits and closes too, and no click reopens it', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await focusTrigger();
    await key(' ');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    await key('ArrowDown');
    await key(' ');
    expect(onChange).toHaveBeenCalledWith('30d');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape closes without a pick and focus stays on the trigger', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await focusTrigger();
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Escape');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
    expect(trigger()).not.toHaveAttribute('aria-activedescendant');
  });

  it('Tab commits the highlighted option, closes, and moves on', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await focusTrigger();
    await key('ArrowDown');
    await key('ArrowUp');
    await key('Tab');
    expect(onChange).toHaveBeenCalledWith('1d');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement?.textContent).toBe('after');
  });
});

describe('select: pointer', () => {
  it('a press opens; a press on an option picks it, closes, and focus stays on the trigger', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await pointer(trigger(), {}, run);
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(trigger());
    await pointer(screen.getByRole('option', { name: 'Last hour' }), {}, run);
    expect(onChange).toHaveBeenCalledWith('1h');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
  });

  it('a press on a disabled option picks nothing', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await pointer(trigger(), {}, run);
    await pointer(screen.getByRole('option', { name: 'Expired' }), {}, run);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a press outside closes without a pick', async () => {
    const onChange = vi.fn();
    render(<Pill onChange={onChange} />);
    await pointer(trigger(), {}, run);
    await pointer(screen.getByText('after'), {}, run);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('select: labels, forms, several values', () => {
  it('takes its name from a form label (aria-labelledby), and the listbox is named by the label', async () => {
    render(<Pill labelledBy="range-label" />);
    const el = trigger();
    expect(el).toHaveAttribute('aria-labelledby', 'range-label range-value');
    expect(el).not.toHaveAttribute('aria-label');
    const report = await checkPattern(el, 'select', { run });
    expect(report.passed, formatReport(report)).toBe(true);
    await focusTrigger();
    await key('ArrowDown');
    expect(listbox()).toHaveAttribute('aria-labelledby', 'range-label');
    await key('Escape');
    expect(document.activeElement).toBe(el);
  });

  it('puts its value in a hidden form input', async () => {
    const { container } = render(
      <form>
        <Pill name="range" />
      </form>,
    );
    const form = container.querySelector('form')!;
    expect(new FormData(form).get('range')).toBe('7d');
    await focusTrigger();
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter');
    expect(new FormData(form).get('range')).toBe('30d');
  });

  it('a multiple select toggles with Space and Enter, stays open, and closes on Escape', async () => {
    const Multi: React.FC = () => {
      const [value, setValue] = useState<readonly string[]>(['us']);
      return (
        <Select
          id="regions"
          label={T.regions}
          multiple
          value={value}
          name="regions"
          options={[
            { value: 'us', label: 'United States' },
            { value: 'eu', label: 'Europe' },
            { value: 'ap', label: 'Asia Pacific' },
          ]}
          onValueChange={setValue}
          renderTrigger={(t) => <button {...t.props()}>{t.valueText}</button>}
        />
      );
    };
    render(<Multi />);
    const el = document.getElementById('regions')!;
    await act(() => el.focus());
    await key('ArrowDown');
    const list = document.getElementById(el.getAttribute('aria-controls')!)!;
    expect(list).toHaveAttribute('aria-multiselectable', 'true');
    await key('ArrowDown');
    await key(' ');
    expect(el).toHaveAttribute('aria-expanded', 'true');
    await key('ArrowDown');
    await key('Enter');
    expect(el).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option').filter((o) => o.getAttribute('aria-selected') === 'true')).toHaveLength(3);
    expect(el).toHaveAttribute('aria-label', 'Regions: 3 selected');
    await key('Escape');
    expect(el).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(el);
    expect(document.querySelectorAll('input[name="regions"]')).toHaveLength(3);
  });

  it('with a search field: focus moves into it, words filter the options, Enter picks, focus returns to the trigger', async () => {
    const onChange = vi.fn();
    const Searchable: React.FC = () => {
      const [value, setValue] = useState('1h');
      const [query, setQuery] = useState('');
      return (
        <Select
          id="range"
          label={T.range}
          value={value}
          options={RANGES}
          search={{ query, onQueryChange: setQuery }}
          searchPlaceholder={T.field}
          onValueChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          renderTrigger={(trigger) => <button {...trigger.props()}>{trigger.valueText}</button>}
        />
      );
    };
    render(<Searchable />);
    await focusTrigger();
    await key('Enter');
    const input = screen.getByRole('combobox', { name: T.field }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input).toHaveAttribute('aria-controls', listbox()?.id);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'month');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Last month']);
    await key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('range-option-30d');
    await key('Enter');
    expect(onChange).toHaveBeenCalledWith('30d');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger());
  });
});
