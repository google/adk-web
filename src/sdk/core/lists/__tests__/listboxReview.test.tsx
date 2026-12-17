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

// Review findings on the listbox and the typeahead hand-over to the roving group,
// driven through the real hook with the testing kit's input helpers.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import { useListbox, type ListboxValue, type UseListboxOptions } from '../../../react/useListbox.ts';
import { hover, press } from '../../../testing/input.ts';
import { createListbox, scoreOption, type ListData } from '../listbox.ts';

const run = (step: () => Promise<void>) => act(step);
const option = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function Parts({ names, ...options }: { names: string[] } & UseListboxOptions) {
  const lb = useListbox(options);
  return (
    <div {...lb.listProps({ 'aria-label': 'Services' })}>
      {names.map((name) => (
        <div key={name} data-name={name} {...lb.optionProps(name, { label: name })}>
          {name}
        </div>
      ))}
    </div>
  );
}

function Data(props: UseListboxOptions & { label?: string }) {
  const lb = useListbox(props);
  return (
    <div {...lb.listProps({ 'aria-label': props.label ?? 'Items' })}>
      {lb.visibleData.map((row) =>
        row.type === 'option' ? (
          <div key={row.key} data-name={row.key} {...lb.optionProps(row.key)}>
            {row.label}
          </div>
        ) : null,
      )}
    </div>
  );
}

describe('review wave 1: roving listbox hover (M1)', () => {
  it('M1: hover leaves the tab stop and the highlight on the focused option, so the next key acts from it', async () => {
    const onHighlight = vi.fn();
    render(<Parts names={['a', 'b', 'c', 'd', 'e']} onHighlight={onHighlight} />);
    await act(async () => option('b').focus());
    await hover(option('d'), {}, run);
    expect(option('d').getAttribute('tabindex')).toBe('-1');
    expect(option('d').hasAttribute('data-highlighted')).toBe(false);
    expect(option('b').getAttribute('tabindex')).toBe('0');
    expect(onHighlight).not.toHaveBeenCalled();
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('c'));
    expect(option('c').hasAttribute('data-highlighted')).toBe(true);
  });
});

describe('review wave 1: useListbox reads its options when used (M3)', () => {
  it('M3: items that arrive after mount render and move by keys', async () => {
    function Async() {
      const [items, setItems] = useState<ListData | undefined>(undefined);
      return (
        <>
          <button data-name="load" onClick={() => setItems(['alpha', 'beta', 'gamma'])}>
            load
          </button>
          <Data items={items} />
        </>
      );
    }
    render(<Async />);
    expect(document.querySelectorAll('[role="option"]').length).toBe(0);
    await act(async () => option('load').click());
    expect(document.querySelectorAll('[role="option"]').length).toBe(3);
    await act(async () => option('alpha').focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('beta'));
  });

  it('M3: a selection that arrives after mount works, and new messages and chooseKeys apply', async () => {
    function Late() {
      const [value, setValue] = useState<ListboxValue | undefined>(undefined);
      const [selecting, setSelecting] = useState(false);
      return (
        <>
          <button data-name="on" onClick={() => setSelecting(true)}>
            on
          </button>
          <Data items={['alpha', 'beta']} {...(selecting ? { value: value ?? null, onValueChange: (next: ListboxValue) => setValue(next) } : {})} />
          <output data-name="value">{String(value)}</output>
        </>
      );
    }
    render(<Late />);
    await act(async () => option('alpha').focus());
    await press(document, ' ', run);
    expect(option('value').textContent).toBe('undefined');
    await act(async () => option('on').click());
    await act(async () => option('alpha').focus());
    await press(document, ' ', run);
    expect(option('value').textContent).toBe('alpha');
    expect(option('alpha').getAttribute('aria-selected')).toBe('true');
  });
});

describe('review wave 1: one folding rule for the SDK (M4)', () => {
  it.each([
    ['Łódź office', 'lodz'],
    ['Øresund', 'oresund'],
    ['Straße', 'strasse'],
    ['ＡＢＣ', 'abc'],
    ['Résumé screener', 'resume'],
  ])('M4: contains and startsWith find "%s" from "%s", as the text family does', (label, query) => {
    expect(scoreOption('contains', { value: label, label }, query)).toBe(1);
    expect(scoreOption('startsWith', { value: label, label }, query)).toBe(1);
  });

  it('M4: keywords fold the same way, and a query of spaces matches everything', () => {
    expect(scoreOption('contains', { value: 'x', label: 'Office', keywords: ['Łódź'] }, 'lodz')).toBe(1);
    expect(scoreOption('contains', { value: 'x', label: 'Office' }, '   ')).toBe(1);
    expect(scoreOption('contains', { value: 'x', label: 'Office' }, 'zzz')).toBe(0);
  });
});

describe('review wave 1: data options and attributes (m6, m7, m10)', () => {
  it('m6: a data-disabled option never takes the first tab stop through the hook', async () => {
    render(<Data items={[{ value: 'a', label: 'Alpha', disabled: true }, { value: 'b', label: 'Beta' }]} />);
    await act(async () => {});
    expect(option('a').getAttribute('tabindex')).toBe('-1');
    expect(option('b').getAttribute('tabindex')).toBe('0');
  });

  it('m7: listAttrs names the highlighted option before focus arrives (a pure function of state)', () => {
    document.body.innerHTML = '<div role="listbox" id="l"><div role="option" id="o">o</div></div>';
    const store = createStore<{ active: string | null }>({ active: null });
    const listbox = createListbox<{ active: string | null }>({ id: 'x', store, onDestroy: () => {} }, { key: 'active', focus: 'activedescendant', items: () => ['a', 'b'] });
    listbox.bindList(document.getElementById('l') as HTMLElement);
    listbox.highlight('b');
    expect(listbox.listAttrs(store.get())['aria-activedescendant']).toBe(listbox.optionId('b'));
  });

  it('m10: roving typeahead that lands on the last option calls onEnd, as the arrows do', async () => {
    const onEnd = vi.fn();
    render(<Data items={['alpha', 'beta', 'zulu']} onEnd={onEnd} />);
    await act(async () => option('alpha').focus());
    await press(document, 'z', run);
    expect(document.activeElement).toBe(option('zulu'));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('typeahead belongs to the roving group in roving mode', () => {
  it('reads the query from the group: Space continues it, then selects once it ends', async () => {
    {
      function Pick() {
        const [value, setValue] = useState<ListboxValue>(null);
        return (
          <>
            <Data items={['new york', 'new delhi', 'newark']} value={value} onValueChange={setValue} />
            <output data-name="value">{String(value)}</output>
          </>
        );
      }
      render(<Pick />);
      await act(async () => option('new york').focus());
      for (const ch of ['n', 'e', 'w', ' ', 'd']) await press(document, ch, run);
      expect(document.activeElement).toBe(option('new delhi'));
      expect(option('value').textContent).toBe('null');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 600)); // the 500ms query timeout
      });
      await press(document, ' ', run);
      expect(option('value').textContent).toBe('new delhi');
    }
  });
});
