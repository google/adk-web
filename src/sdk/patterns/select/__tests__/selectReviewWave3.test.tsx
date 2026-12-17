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

// The select and the searchable kit menu, one test per
// case:
// - In a searchable select, the search field owns letters, Space, Home and End; the list owns the arrows, Enter
//   and Escape. Enter with words typed and no highlight picks the first match, as the kit menu's search did.
// - A closed select opens on a letter only when an option starts with it, and then the key is handled; a
//   `ref` passed to `trigger.props` reaches the caller and the select both; a searchable kit menu picks nothing on Tab
//   or Shift+Tab unless a row is highlighted.
// - A key the select handled reaches React handlers above the trigger as handled.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Select, type SelectOption } from '../Select.tsx';
import { Menu } from '../../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../../ui/menu/MenuItem.tsx';
import { press } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { range: 'Time range', filter: 'Filter', menu: 'Actions' };
const RANGES: SelectOption[] = [
  { value: '1h', label: 'Last hour' },
  { value: '30d', label: 'Last month' },
  { value: 'all', label: 'All time' },
];

/** A keydown the test sends to one element, as the browser does: returns whether a handler prevented it. */
async function keydown(el: Element, init: KeyboardEventInit): Promise<boolean> {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  await act(async () => {
    el.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

const Searchable: React.FC<{ onChange?: (v: string) => void }> = ({ onChange }) => {
  const [value, setValue] = useState('1h');
  const [query, setQuery] = useState('');
  return (
    <Select
      id="range"
      label={T.range}
      value={value}
      options={RANGES}
      search={{ query, onQueryChange: setQuery }}
      searchPlaceholder={T.filter}
      onValueChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      renderTrigger={(trigger) => <button {...trigger.props()}>{trigger.valueText}</button>}
    />
  );
};

const typeInto = (input: HTMLInputElement, text: string) =>
  act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('XH-02: the search field of a select owns the text keys', () => {
  it('letters, Space, Home and End go to the field; the popup stays open and nothing is picked', async () => {
    const onChange = vi.fn();
    render(<Searchable onChange={onChange} />);
    await act(async () => document.getElementById('range')!.focus());
    await key('Enter');
    const input = screen.getByPlaceholderText(T.filter) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(await keydown(input, { key: 'l' })).toBe(false);
    expect(await keydown(input, { key: 'a' })).toBe(false);
    expect(await keydown(input, { key: ' ' })).toBe(false);
    expect(await keydown(input, { key: 'Home' })).toBe(false);
    expect(await keydown(input, { key: 'End' })).toBe(false);
    expect(document.getElementById('range')).toHaveAttribute('aria-expanded', 'true');
    expect(onChange).not.toHaveBeenCalled();
    // The list still owns the arrows.
    expect(await keydown(input, { key: 'ArrowDown' })).toBe(true);
  });

  it('Enter with words typed and no highlight picks the first match', async () => {
    const onChange = vi.fn();
    render(<Searchable onChange={onChange} />);
    await act(async () => document.getElementById('range')!.focus());
    await key('Enter');
    const input = screen.getByPlaceholderText(T.filter) as HTMLInputElement;
    await typeInto(input, 'mon');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Last month']);
    await key('Enter');
    expect(onChange).toHaveBeenCalledWith('30d');
    expect(document.getElementById('range')).toHaveAttribute('aria-expanded', 'false');
  });
});

const Plain: React.FC<{ triggerRef?: React.Ref<HTMLButtonElement>; onParentKey?: (e: React.KeyboardEvent) => void }> = ({ triggerRef, onParentKey }) => {
  const [value, setValue] = useState('1h');
  return (
    <div onKeyDown={onParentKey}>
      <Select
        id="range"
        label={T.range}
        value={value}
        options={RANGES}
        onValueChange={setValue}
        renderTrigger={(trigger) => <button {...trigger.props(triggerRef ? { ref: triggerRef } : {})}>{trigger.valueText}</button>}
      />
    </div>
  );
};

describe('XH-12: a closed select, the trigger ref, and Tab in a searchable menu', () => {
  it('a letter no option starts with leaves the select closed and the key free for the page', async () => {
    render(<Plain />);
    const trigger = document.getElementById('range')!;
    await act(async () => trigger.focus());
    expect(await keydown(trigger, { key: 'j' })).toBe(false);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('a letter an option starts with opens the select on that option and is handled', async () => {
    render(<Plain />);
    const trigger = document.getElementById('range')!;
    await act(async () => trigger.focus());
    expect(await keydown(trigger, { key: 'a' })).toBe(true);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('range-option-all');
  });

  it('a ref passed to trigger.props reaches the caller, and the select still knows its trigger', async () => {
    let seen: HTMLElement | null = null;
    const WithRef: React.FC = () => {
      const [value, setValue] = useState('1h');
      const [query, setQuery] = useState('');
      return (
        <Select
          id="range"
          label={T.range}
          value={value}
          options={RANGES}
          search={{ query, onQueryChange: setQuery }}
          searchPlaceholder={T.filter}
          onValueChange={setValue}
          renderTrigger={(trigger) => <button {...trigger.props({ ref: (el: HTMLElement | null) => (seen = el) })}>{trigger.valueText}</button>}
        />
      );
    };
    render(<WithRef />);
    const trigger = document.getElementById('range')!;
    expect(seen).toBe(trigger);
    await act(async () => trigger.focus());
    await key('Enter');
    expect(document.activeElement).toBe(screen.getByPlaceholderText(T.filter));
    // The select hands focus back from its search field to the trigger it holds; with no trigger, focus drops to the page.
    await key('Escape');
    expect(document.activeElement).toBe(trigger);
  });

  it('Tab or Shift+Tab from a searchable menu field with words typed and no highlight picks nothing', async () => {
    const onDelete = vi.fn();
    const SearchMenu: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
      const [open, setOpen] = useState(false);
      const [query, setQuery] = useState('');
      return (
        <>
          <button ref={setAnchor} type="button" onClick={() => setOpen(true)}>
            {T.menu}
          </button>
          <Menu anchorEl={anchor} open={open} onClose={() => setOpen(false)} searchable searchQuery={query} onSearchQueryChange={setQuery} searchPlaceholder={T.filter}>
            <MenuItem headline="Delete" onClick={onDelete} />
            <MenuItem headline="Duplicate" onClick={() => {}} />
          </Menu>
        </>
      );
    };
    // The kit menu finds its rows by their drawn box (`getMenuItems`), which jsdom does not lay out: give rows a box.
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 36, width: 200, height: 36, toJSON: () => ({}) } as DOMRect);
    // Control: Enter with the same words picks the first match, so the Tab cases below test a real path.
    {
      const view = render(<SearchMenu />);
      await act(async () => screen.getByRole('button', { name: T.menu }).click());
      const input = screen.getByPlaceholderText(T.filter) as HTMLInputElement;
      await act(async () => input.focus());
      await typeInto(input, 'del');
      await keydown(input, { key: 'Enter' });
      expect(onDelete).toHaveBeenCalledTimes(1);
      onDelete.mockClear();
      view.unmount();
      document.body.innerHTML = '';
    }
    for (const shift of [false, true]) {
      const view = render(<SearchMenu />);
      await act(async () => screen.getByRole('button', { name: T.menu }).click());
      const input = screen.getByPlaceholderText(T.filter) as HTMLInputElement;
      await act(async () => input.focus());
      await typeInto(input, 'del');
      await keydown(input, { key: 'Tab', shiftKey: shift });
      expect(onDelete, shift ? 'Shift+Tab' : 'Tab').not.toHaveBeenCalled();
      view.unmount();
      document.body.innerHTML = '';
    }
    box.mockRestore();
  });
});

describe('XF-10 rest: a key the select handled reaches React handlers above it as handled', () => {
  it('ArrowDown in the open select is default-prevented on the synthetic event a parent sees', async () => {
    const seen: boolean[] = [];
    render(<Plain onParentKey={(e) => seen.push(e.isDefaultPrevented())} />);
    const trigger = document.getElementById('range')!;
    await act(async () => trigger.focus());
    await key('ArrowDown');
    await key('ArrowDown');
    expect(seen).toEqual([true, true]);
  });
});
