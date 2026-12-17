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

// checkPattern("listbox") and checkPattern("combobox") on the lists demo and on hand-rolled fixtures.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ListsDemo } from '../../gallery/demos/listbox.demo.tsx';
import { useListbox, type ListboxValue } from '../../react/useListbox.ts';
import { useStickToBottom } from '../../react/useStickToBottom.ts';
import { useVirtualizer } from '../../react/useVirtualizer.ts';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';

const run = (step: () => Promise<void>) => act(step);
const part = (name: string) => document.querySelector(`[data-sdk-part="${name}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('checkPattern("listbox")', () => {
  it('lists the listbox and combobox patterns', () => {
    expect(supportedPatterns()).toEqual(expect.arrayContaining(['listbox', 'combobox']));
  });

  it('passes every rule on the roving multi-select listbox built with useListbox', async () => {
    render(<ListsDemo />);
    const report = await checkPattern(part('lists-demo-listbox'), 'listbox', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((r) => r.id)).toEqual([
      'listbox/present',
      'listbox/name',
      'listbox/options',
      'listbox/multiselectable',
      'listbox/references',
      'listbox/focus-model',
      'listbox/one-tab-stop',
      'listbox/arrow-keys',
      'listbox/home-end',
      'listbox/typeahead',
      'listbox/space-selects',
      'listbox/disabled-options',
      'listbox/focus-kept',
    ]);
    expect(report.results.every((r) => r.status === 'pass')).toBe(true);
    expect(report.results.find((r) => r.id === 'listbox/focus-model')?.message).toBe('focus model: roving tabindex');
  }, 10_000);

  it('passes on the virtual list, whose keys reach unrendered rows through roving order + reveal', async () => {
    render(<ListsDemo />);
    const report = await checkPattern(part('lists-demo-virtual'), 'listbox', { run, skip: ['listbox/typeahead'] });
    expect(report.failures, formatReport(report)).toEqual([]);
  }, 10_000);

  it('names the rules a hand-rolled listbox breaks', async () => {
    document.body.innerHTML = `
      <div role="listbox" aria-activedescendant="gone">
        <div role="option" tabindex="0">One</div>
        <div role="option" tabindex="0" aria-selected="true">Two</div>
        <div role="option" aria-selected="true">Three</div>
        <button>Stray</button>
      </div>`;
    const report = await checkPattern(document.body, 'listbox');
    expect(report.failures.map((r) => r.id)).toEqual(
      expect.arrayContaining(['listbox/name', 'listbox/options', 'listbox/multiselectable', 'listbox/references', 'listbox/focus-model']),
    );
  });
});

describe('checkPattern("combobox")', () => {
  it('passes every rule on the searchable multi-select: DOM focus stays in the field (aria-activedescendant)', async () => {
    render(<ListsDemo />);
    const root = part('lists-demo-combobox');
    const report = await checkPattern(root, 'combobox', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((r) => r.id)).toEqual([
      'combobox/present',
      'combobox/name',
      'combobox/expanded-attr',
      'combobox/tab-stop',
      'combobox/opens',
      'combobox/popup',
      'combobox/references',
      'combobox/focus-stays',
      'combobox/active-option',
      'combobox/arrow-keys',
      'combobox/escape-closes',
      'combobox/focus-kept',
    ]);
    expect(report.results.every((r) => r.status === 'pass')).toBe(true);
  });

  it('checks the open popup as a listbox owned by the combobox: no Tab stop there, keys left to the combobox', async () => {
    render(<ListsDemo />);
    const input = document.getElementById('sdk-lists-combobox') as HTMLInputElement;
    await act(async () => input.focus());
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    const report = await checkPattern(part('lists-demo-combobox'), 'listbox', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.find((r) => r.id === 'listbox/arrow-keys')?.status).toBe('skip');
    expect(report.results.find((r) => r.id === 'listbox/focus-model')?.message).toBe('focus model: aria-activedescendant');
  });

  it('fails focus-stays on a select whose arrows move DOM focus into the options (the UI SDK Select failure)', async () => {
    document.body.innerHTML = `
      <button id="box" role="combobox" aria-label="Plan" aria-expanded="false" aria-controls="pop">Pro</button>
      <div role="listbox" id="pop" aria-label="Plans" hidden>
        <div role="option" id="o1" tabindex="-1" aria-selected="false">Free</div>
        <div role="option" id="o2" tabindex="-1" aria-selected="true">Pro</div>
      </div>`;
    const box = document.getElementById('box') as HTMLElement;
    const pop = document.getElementById('pop') as HTMLElement;
    const options = [...pop.querySelectorAll<HTMLElement>('[role="option"]')];
    const close = () => {
      pop.hidden = true;
      box.setAttribute('aria-expanded', 'false');
      box.focus();
    };
    box.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        pop.hidden = false;
        box.setAttribute('aria-expanded', 'true');
        options[0]?.focus();
      }
    });
    pop.addEventListener('keydown', (event) => {
      const at = options.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'ArrowDown') options[Math.min(at + 1, options.length - 1)]?.focus();
      if (event.key === 'ArrowUp') options[Math.max(at - 1, 0)]?.focus();
      if (event.key === 'Escape') close();
    });
    const report = await checkPattern(document.body, 'combobox');
    const failure = report.failures.find((r) => r.id === 'combobox/focus-stays');
    expect(failure?.message).toMatch(/moved DOM focus/);
    expect(report.results.find((r) => r.id === 'combobox/active-option')?.status).toBe('skip');
  });

  it('names the wiring a hand-rolled combobox misses', async () => {
    document.body.innerHTML = '<input role="combobox" />';
    const report = await checkPattern(document.body, 'combobox');
    expect(report.failures.map((r) => r.id)).toEqual(expect.arrayContaining(['combobox/name', 'combobox/expanded-attr']));
  });
});

const KEYS = ['a', 'b', 'c'];

const Controlled: React.FC<{ onValueChange: (value: ListboxValue) => void; accept: boolean }> = ({ onValueChange, accept }) => {
  const [value, setValue] = useState<ListboxValue>('a');
  const lb = useListbox({
    value,
    onValueChange: (next) => {
      onValueChange(next);
      if (accept) setValue(next);
    },
  });
  return (
    <div {...lb.listProps({ 'aria-label': 'Letters' })}>
      {KEYS.map((key) => (
        <div key={key} {...lb.optionProps(key)}>
          {key}
        </div>
      ))}
    </div>
  );
};

const Uncontrolled: React.FC = () => {
  const lb = useListbox({ defaultValue: 'b' });
  return (
    <div {...lb.listProps({ 'aria-label': 'Letters' })}>
      {KEYS.map((key) => (
        <div key={key} {...lb.optionProps(key)}>
          {key}
        </div>
      ))}
    </div>
  );
};

describe('list hooks', () => {
  it('useListbox reports a controlled value and shows only what the app passes back', async () => {
    const onValueChange = vi.fn();
    const { rerender } = render(<Controlled onValueChange={onValueChange} accept={false} />);
    fireEvent.click(screen.getByText('c'));
    expect(onValueChange).toHaveBeenCalledWith('c');
    expect(screen.getByText('c').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('a').getAttribute('aria-selected')).toBe('true');
    rerender(<Controlled onValueChange={onValueChange} accept />);
    fireEvent.click(screen.getByText('c'));
    expect(screen.getByText('c').getAttribute('aria-selected')).toBe('true');
  });

  it('useListbox keeps an uncontrolled value from defaultValue and gives its Tab stop to the selected option', async () => {
    render(<Uncontrolled />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('b').getAttribute('tabindex')).toBe('0');
    fireEvent.click(screen.getByText('c'));
    expect(screen.getByText('c').getAttribute('aria-selected')).toBe('true');
  });

  it('useVirtualizer renders a window of rows and grows with count; useStickToBottom follows a new turn', async () => {
    const Rows: React.FC<{ count: number }> = ({ count }) => {
      const { items, scroller, spacerStyle } = useVirtualizer({ count, estimate: () => 20, initialViewport: 100, overscan: 1 });
      return (
        <div ref={scroller}>
          <div style={spacerStyle} data-testid="spacer">
            {items.map((item) => (
              <span key={item.key}>{item.index}</span>
            ))}
          </div>
        </div>
      );
    };
    const { rerender } = render(<Rows count={3} />);
    expect(screen.getByTestId('spacer').style.height).toBe('60px');
    rerender(<Rows count={50} />);
    expect(screen.getByTestId('spacer').style.height).toBe('1000px');

    const Log: React.FC<{ turn: number }> = ({ turn }) => {
      const { scroller, following, release, jumpLabel } = useStickToBottom({ turn });
      return (
        <div ref={scroller} aria-label={jumpLabel}>
          <button type="button" onClick={release}>
            {String(following)}
          </button>
        </div>
      );
    };
    const log = render(<Log turn={1} />);
    expect(screen.getByLabelText('Jump to latest').textContent).toBe('true');
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').textContent).toBe('false');
    // A new user turn follows again.
    log.rerender(<Log turn={2} />);
    expect(screen.getByRole('button').textContent).toBe('true');
  });
});
