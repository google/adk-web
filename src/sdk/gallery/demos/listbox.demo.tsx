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

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  SDK_DEMO_COMBOBOX_EMPTY,
  SDK_DEMO_COMBOBOX_GROUPS,
  SDK_DEMO_COMBOBOX_ITEMS,
  SDK_DEMO_COMBOBOX_LABEL,
  SDK_DEMO_COMBOBOX_LIST,
  SDK_DEMO_COMBOBOX_PLACEHOLDER,
  SDK_DEMO_EDIT_HINT,
  SDK_DEMO_EDIT_INITIAL,
  SDK_DEMO_EDIT_LABEL,
  SDK_DEMO_LISTBOX_ITEMS,
  SDK_DEMO_LISTBOX_LABEL,
  SDK_DEMO_LISTS_TITLE,
  SDK_DEMO_PICKER_LABEL,
  SDK_DEMO_STREAM_LABEL,
  SDK_DEMO_STREAM_START,
  SDK_DEMO_STREAM_STOP,
  SDK_DEMO_STREAM_TEXT,
  SDK_DEMO_VIRTUAL_LABEL,
  SDK_DEMO_VIRTUAL_MILLION,
  sdkDemoPickerOption,
  sdkDemoPickerValue,
  sdkDemoSelected,
  sdkDemoVirtualCount,
  sdkDemoVirtualRow,
} from '../../../copy/sdkLists.ts';
import { createStore } from '../../core/kernel/store.ts';
import { ACC_RENAME, ACC_SEARCH_MENU, STICK_TO_BOTTOM_THREAD, STREAM_WORD_FADE, bindScrollPicker, createInlineEdit, streamSegments, type InlineEditing, type ListData } from '../../core/lists/index.ts';
import { useListbox } from '../../react/useListbox.ts';
import { useStickToBottom } from '../../react/useStickToBottom.ts';
import { useVirtualizer } from '../../react/useVirtualizer.ts';
import type { SdkDemo } from '../registry.ts';

const PANEL = 'flex flex-col gap-3';
const LIST =
  'flex w-64 flex-col gap-1 rounded-medium bg-ui-surface-bright p-1 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// Roving options show focus with the ring; a combobox's options (focus stays in the field) show the highlight as a fill.
const OPTION =
  'flex h-9 cursor-default items-center justify-between rounded-small px-3 text-start body-medium text-ui-on-surface outline-none transition-colors duration-150 hover:bg-ui-state-hover aria-selected:bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ui-on-surface aria-disabled:text-ui-on-surface-variant aria-disabled:hover:bg-transparent';
const ACTIVE_OPTION = `${OPTION} data-[highlighted]:bg-ui-state-hover aria-disabled:data-[highlighted]:bg-transparent`;
const FIELD =
  'h-9 w-64 rounded-small border border-ui-on-surface-low bg-ui-surface-bright px-3 body-medium text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const BUTTON =
  'inline-flex h-8 items-center self-start rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const NOTE = 'body-small text-ui-on-surface-variant';
const LABEL = 'body-small-emphasized text-ui-on-surface';

/** A multi-select listbox with roving focus: one Tab stop, Space toggles, Ctrl+A selects all, a disabled option. */
const ListboxDemo: React.FC = () => {
  const keys = Object.keys(SDK_DEMO_LISTBOX_ITEMS) as (keyof typeof SDK_DEMO_LISTBOX_ITEMS)[];
  const lb = useListbox({ multiple: true, defaultValue: ['cloudRun'] });
  const picked = (Array.isArray(lb.value) ? lb.value : []).map((k) => SDK_DEMO_LISTBOX_ITEMS[k as keyof typeof SDK_DEMO_LISTBOX_ITEMS]).join(', ');
  return (
    <div className={PANEL} data-sdk-part="lists-demo-listbox">
      <span id="sdk-lists-listbox-label" className={LABEL}>
        {SDK_DEMO_LISTBOX_LABEL}
      </span>
      <div {...lb.listProps({ 'aria-labelledby': 'sdk-lists-listbox-label' })} className={LIST}>
        {keys.map((key) => (
          <div key={key} {...lb.optionProps(key, { disabled: key === 'local' })} className={OPTION}>
            {SDK_DEMO_LISTBOX_ITEMS[key]}
          </div>
        ))}
      </div>
      <p className={NOTE}>{sdkDemoSelected(picked)}</p>
    </div>
  );
};

const COMBOBOX_DATA: ListData = [
  {
    type: 'group',
    id: 'live',
    label: SDK_DEMO_COMBOBOX_GROUPS.live,
    items: (['billing', 'catalog', 'checkout'] as const).map((value) => ({ value, ...SDK_DEMO_COMBOBOX_ITEMS[value] })),
  },
  {
    type: 'group',
    id: 'drafts',
    label: SDK_DEMO_COMBOBOX_GROUPS.drafts,
    items: (['refunds', 'resume', 'support'] as const).map((value) => ({ value, ...SDK_DEMO_COMBOBOX_ITEMS[value], disabled: value === 'refunds' })),
  },
];

/** ACC's searchable multi-select (MultiSelectField) rebuilt on the APG combobox: focus stays in the field. */
const ComboboxDemo: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const lb = useListbox({
    // ACC_SEARCH_MENU as hook values: focus stays in the field, wraps, Tab and ArrowRight choose, first match on Enter.
    focus: ACC_SEARCH_MENU.focus,
    chooseKeys: ACC_SEARCH_MENU.chooseKeys,
    chooseFirstMatch: ACC_SEARCH_MENU.chooseFirstMatch,
    loop: true,
    owner: 'input',
    items: COMBOBOX_DATA,
    query,
    multiple: true,
    defaultValue: [],
    onChoose: (key, event) => {
      if (event.type === 'keydown') lb.listbox.toggle(key, event);
    },
  });
  const picked = (Array.isArray(lb.value) ? lb.value : [])
    .map((k) => SDK_DEMO_COMBOBOX_ITEMS[k as keyof typeof SDK_DEMO_COMBOBOX_ITEMS]?.label)
    .filter(Boolean)
    .join(', ');
  return (
    <div className={`relative ${PANEL}`} data-sdk-part="lists-demo-combobox">
      <label htmlFor="sdk-lists-combobox" className={LABEL}>
        {SDK_DEMO_COMBOBOX_LABEL}
      </label>
      <input
        id="sdk-lists-combobox"
        className={FIELD}
        value={query}
        placeholder={SDK_DEMO_COMBOBOX_PLACEHOLDER}
        {...lb.inputProps(
          { expanded: open },
          {
            onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Escape' && open) {
                event.preventDefault();
                setOpen(false);
                lb.listbox.highlight(null);
              } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !open) {
                setOpen(true);
              }
            },
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              setQuery(event.target.value);
              setOpen(true);
            },
            onClick: () => setOpen(true),
            onBlur: () => setOpen(false),
          },
        )}
      />
      <div {...lb.listProps({ 'aria-label': SDK_DEMO_COMBOBOX_LIST })} hidden={!open} className={LIST}>
        {lb.visibleData.length === 0 ? (
          <p role="status" className={`px-3 py-2 ${NOTE}`}>
            {SDK_DEMO_COMBOBOX_EMPTY}
          </p>
        ) : null}
        {lb.visibleData.map((row) =>
          row.type === 'group' ? (
            <div key={row.id} role="group" aria-labelledby={`sdk-lists-group-${row.id}`} className="flex flex-col gap-1">
              <span id={`sdk-lists-group-${row.id}`} className={`px-3 pt-2 ${NOTE}`}>
                {row.label}
              </span>
              {row.entries.map((entry) => (
                <div key={entry.key} {...lb.optionProps(entry.key, { disabled: entry.disabled })} className={ACTIVE_OPTION}>
                  {entry.label}
                </div>
              ))}
            </div>
          ) : row.type === 'option' ? (
            <div key={row.key} {...lb.optionProps(row.key, { disabled: row.disabled })} className={ACTIVE_OPTION}>
              {row.label}
            </div>
          ) : null,
        )}
      </div>
      <p className={NOTE}>{sdkDemoSelected(picked ?? '')}</p>
    </div>
  );
};

const ROW_HEIGHT = 36;

/** 10,000 (or a million) rows; keys reach unrendered rows through createRovingFocus order + reveal. */
const VirtualDemo: React.FC<{ count: number }> = ({ count }) => {
  const items = useMemo<ListData>(() => Array.from({ length: count }, (_, i) => ({ value: `r${i}`, label: sdkDemoVirtualRow(i) })), [count]);
  // The focused row stays rendered wherever the scroller is (keepFocused), so focus never falls to the page.
  const { items: rows, scroller, measure, rowProps, itemStyle, spacerStyle, virtualizer } = useVirtualizer({ count, estimate: () => ROW_HEIGHT, overscan: 6, initialViewport: 240 });
  const lb = useListbox({ items, typeahead: false, loop: false, reveal: (key) => virtualizer.scrollToIndex(Number(key.slice(1))) });
  return (
    <div ref={scroller} className="h-[240px] w-64 overflow-auto rounded-medium bg-ui-surface-bright">
      <div {...lb.listProps({ 'aria-label': SDK_DEMO_VIRTUAL_LABEL })} style={spacerStyle} className="outline-none">
        {rows.map((item) => (
          // The measure ref goes through optionProps, which composes it with the listbox's own ref.
          <div key={item.key} {...rowProps(item.index)} {...lb.optionProps(`r${item.index}`, {}, { ref: measure(item.index), style: itemStyle(item) })} className={`${OPTION} tabular-nums`}>
            {sdkDemoVirtualRow(item.index)}
          </div>
        ))}
      </div>
    </div>
  );
};

const VirtualSection: React.FC = () => {
  const [million, setMillion] = useState(false);
  const count = million ? 1_000_000 : 10_000;
  return (
    <div className={PANEL} data-sdk-part="lists-demo-virtual">
      <div className="flex items-center gap-3">
        <span className={LABEL}>{SDK_DEMO_VIRTUAL_LABEL}</span>
        <span className={NOTE}>{sdkDemoVirtualCount(count)}</span>
      </div>
      <button type="button" className={BUTTON} aria-pressed={million} onClick={() => setMillion((on) => !on)}>
        {SDK_DEMO_VIRTUAL_MILLION}
      </button>
      <VirtualDemo key={count} count={count} />
    </div>
  );
};

/** A reply that streams word by word into a log that follows its end until the reader scrolls up (ACC's thread). */
const StreamDemo: React.FC = () => {
  const [cursor, setCursor] = useState(0);
  const [running, setRunning] = useState(false);
  const [rounds, setRounds] = useState(0);
  const text = `${SDK_DEMO_STREAM_TEXT} ${SDK_DEMO_STREAM_TEXT} ${SDK_DEMO_STREAM_TEXT}`;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setCursor((at) => {
        const next = text.indexOf(' ', at + 1);
        if (next === -1) {
          setRunning(false);
          setRounds((r) => r + 1);
          return text.length;
        }
        return next + 1;
      });
    }, 40);
    return () => clearInterval(timer);
  }, [running, text]);
  const { scroller, following, scrollToEnd, jumpLabel } = useStickToBottom({ ...STICK_TO_BOTTOM_THREAD, content: `${rounds}:${cursor}` });
  const paragraphs = Array.from({ length: rounds }, (_, i) => i);
  return (
    <div className={`relative ${PANEL}`} data-sdk-part="lists-demo-stream">
      <button
        type="button"
        className={BUTTON}
        onClick={() => {
          if (running) return setRunning(false);
          setCursor(0);
          setRunning(true);
        }}
      >
        {running ? SDK_DEMO_STREAM_STOP : SDK_DEMO_STREAM_START}
      </button>
      <div ref={scroller} tabIndex={0} className="h-[160px] w-full overflow-auto rounded-medium bg-ui-surface-bright px-4 py-3 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-on-surface">
        <div role="log" aria-label={SDK_DEMO_STREAM_LABEL} className="flex flex-col gap-3 body-medium text-ui-on-surface">
          {paragraphs.map((i) => (
            <p key={i}>{text}</p>
          ))}
          <p>
            {streamSegments(text, 0, cursor).map((segment) => (
              <span key={segment.key} className={STREAM_WORD_FADE.className}>
                {segment.text}
              </span>
            ))}
          </p>
        </div>
      </div>
      {!following ? (
        <button type="button" className={`${BUTTON} absolute bottom-3 start-[136px] bg-ui-surface-bright shadow-elevation-1`} onClick={scrollToEnd}>
          {jumpLabel}
        </button>
      ) : null}
    </div>
  );
};

const PICKER_VALUES = Array.from({ length: 30 }, (_, i) => i + 1);

/** A wheel: the option at the center is the value; drag, wheel, touch, keys and clicks all pick. */
const PickerDemo: React.FC = () => {
  const [value, setValue] = useState(5);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    return bindScrollPicker(list, { onSelect: (index) => setValue(PICKER_VALUES[index] ?? 1) });
  }, []);
  return (
    <div className={PANEL} data-sdk-part="lists-demo-picker">
      <span id="sdk-lists-picker-label" className={LABEL}>
        {SDK_DEMO_PICKER_LABEL}
      </span>
      {/* Focus stays on the wheel, which names its current option with aria-activedescendant (APG listbox). */}
      <div
        ref={listRef}
        role="listbox"
        tabIndex={0}
        aria-labelledby="sdk-lists-picker-label"
        aria-activedescendant={`sdk-lists-picker-${value}`}
        className="relative h-[120px] w-32 snap-y snap-mandatory overflow-y-auto rounded-medium bg-ui-surface-bright py-[42px] outline-none [scrollbar-width:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-on-surface"
      >
        {PICKER_VALUES.map((seconds) => (
          <div
            key={seconds}
            id={`sdk-lists-picker-${seconds}`}
            role="option"
            aria-selected={seconds === value}
            className="flex h-9 snap-center items-center justify-center body-medium text-ui-on-surface-variant tabular-nums aria-selected:text-ui-on-surface"
          >
            {sdkDemoPickerOption(seconds)}
          </div>
        ))}
      </div>
      <p className={NOTE}>{sdkDemoPickerValue(sdkDemoPickerOption(value))}</p>
    </div>
  );
};

type EditState = { editing: InlineEditing | null; name: string };

/** Rename in place: Enter or F2, a letter starts over, Escape puts it back, focus returns to the name. */
const InlineEditDemo: React.FC = () => {
  const [{ store, edit, bindField }] = useState(() => {
    const store = createStore<EditState>({ editing: null, name: SDK_DEMO_EDIT_INITIAL });
    const edit = createInlineEdit<EditState>(
      { store, onDestroy: () => {} },
      {
        ...ACC_RENAME,
        focusDelay: 0,
        // The name button re-renders as a new element after editing, so focus finds it by id.
        fallback: 'sdk-lists-edit-name',
        key: 'editing',
        value: () => store.get().name,
        commit: (_id, text) => {
          store.set({ name: text });
          return true;
        },
      },
    );
    // A stable callback ref, so the field binds once per edit (an inline arrow would re-bind on every render).
    const bindField = (el: HTMLInputElement | null) => (el ? edit.bindInput(el) : undefined);
    return { store, edit, bindField };
  });
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return (
    <div className={PANEL} data-sdk-part="lists-demo-inline-edit">
      <span className={LABEL}>{SDK_DEMO_EDIT_LABEL}</span>
      {state.editing ? (
        <input
          aria-label={SDK_DEMO_EDIT_LABEL}
          className={FIELD}
          defaultValue={state.editing.draft}
          ref={bindField}
          onInput={(event) => edit.input(event.nativeEvent)}
          onKeyDown={(event) => edit.inputKeydown(event.nativeEvent)}
          onBlur={(event) => edit.blur(event.nativeEvent)}
        />
      ) : (
        <button
          id="sdk-lists-edit-name"
          type="button"
          className={`${BUTTON} h-9 body-medium`}
          onKeyDown={(event) => edit.keydown(event.nativeEvent, 'name')}
          onDoubleClick={(event) => edit.dblclick(event.nativeEvent, 'name')}
        >
          {state.name}
        </button>
      )}
      <p className={NOTE}>{SDK_DEMO_EDIT_HINT}</p>
    </div>
  );
};

/** The lists family: listbox, combobox, virtual rows, follow the end, a wheel, edit in place. */
export const ListsDemo: React.FC = () => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-8 gap-y-10">
    <ListboxDemo />
    <ComboboxDemo />
    <VirtualSection />
    <StreamDemo />
    <PickerDemo />
    <InlineEditDemo />
  </div>
);

export const demo: SdkDemo = {
  id: 'lists',
  kind: 'behavior',
  family: 'lists',
  title: SDK_DEMO_LISTS_TITLE,
  helpers: ['createListbox', 'useListbox', 'createVirtualizer', 'useVirtualizer', 'createStickToBottom', 'useStickToBottom', 'bindScrollPicker', 'createInlineEdit'],
  Component: ListsDemo,
};
