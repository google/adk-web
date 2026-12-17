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

/**
 * The select's popup, drawn with the kit menu's pieces: the floating surface (`MenuSurface`, its motion, 8px padding,
 * the medium corner token, the float glow), `MenuItem` rows, the 20px `check` on the current value (an inert checkbox in a
 * multiple select), group labels, dividers, the kit search field. It renders what `useSelect`
 * (`src/sdk/react/useSelect.ts`) decides and owns no behavior. It lives in the kit, so the kit's own
 * value pickers (`SettingsSelectField`, `MultiSelectField`, the `TextField` with options) and the `Select` pattern
 * (`src/sdk/patterns/select/`) draw one popup. See `src/sdk/docs/patterns-select.md`.
 */
import React, { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { MenuDivider } from './MenuDivider.tsx';
import { MenuItem } from './MenuItem.tsx';
import { MenuSearchEmpty, MenuSearchField } from './MenuSearchField.tsx';
import { MENU_FLOAT_BASE, MENU_FLOAT_INSET, MENU_ROWS, MenuSurface, useMenuMotion } from './menuMotion.tsx';
import { Checkbox } from '../switches-controls/Checkbox.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { useScrollAffordance } from '../../hooks/useScrollAffordance.ts';
import type { SelectController, SelectOption } from '../../sdk/react/useSelect.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * The kit menu's surface (`Menu.tsx`, floating variant), built from the kit's own float classes
 * (`MENU_FLOAT_BASE`, `MENU_FLOAT_INSET`) so the two cannot drift; `selectKitParity.test.tsx` checks the rendered result.
 */
export const SELECT_SURFACE = `${MENU_FLOAT_BASE} ${MENU_FLOAT_INSET} min-w-[112px] transition-none duration-0`;
/** The kit menu's row box (`MENU_ROWS`, the `Menu.tsx` items container). */
export const SELECT_LIST = MENU_ROWS;
/** The menu layer's stacking order (`Menu.tsx`), over the dialog layer. */
export const SELECT_LAYER = 40000;

const ORIGIN: Record<string, string> = {
  'top-left': 'origin-top-left',
  'top-right': 'origin-top-right',
  'top-center': 'origin-top',
  'bottom-left': 'origin-bottom-left',
  'bottom-right': 'origin-bottom-right',
  'bottom-center': 'origin-bottom',
};

/** A popup at least 240px wide, for two-line rows (the mode switch). */
export const SELECT_WIDE = 'min-w-[240px]';

/** The check on the current value: the kit menu's 20px `check` in ink. */
const CheckMark: React.FC = () => (
  <Icon className="text-[20px] text-ui-on-surface" data-sdk-part="select-check" aria-hidden>
    check
  </Icon>
);

/** The kit menu's drawn box for a multiple pick: inert, since the option carries the state. */
const CheckBox: React.FC<{ checked: boolean }> = ({ checked }) => (
  <div className="flex items-center justify-center pointer-events-none" inert aria-hidden data-sdk-part="select-check">
    <Checkbox checked={checked} onChange={() => {}} className="!w-auto !h-auto" />
  </div>
);

/** A run of options under a group label, named for assistive technology (the settings field's group look). */
const Group: React.FC<{ id: string; label: string; children: ReactNode }> = ({ id, label, children }) => (
  <div role="group" aria-labelledby={id} className="flex flex-col" data-sdk-part="select-group">
    <div id={id} className="px-2 pb-1 pt-2 body-small text-ui-on-surface-variant">
      {label}
    </div>
    {children}
  </div>
);

function runsOf<T extends string>(options: readonly SelectOption<T>[]) {
  const runs: { group?: string; options: SelectOption<T>[] }[] = [];
  for (const option of options) {
    const last = runs[runs.length - 1];
    if (last && last.group === option.group && !option.divider) last.options.push(option);
    else runs.push({ group: option.group, options: [option] });
  }
  return runs;
}

export interface SelectPopupProps<T extends string = string> {
  /** What `useSelect` returned. */
  select: SelectController<T>;
  /** The trigger's id: names the listbox when no `labelledBy` is given. */
  id: string;
  label: string;
  options: readonly SelectOption<T>[];
  multiple?: boolean;
  search?: { query: string; onQueryChange: (query: string) => void; matched?: boolean };
  searchPlaceholder?: string;
  labelledBy?: string;
  hideSelectedBackground?: boolean;
  supportingMaxLines?: number;
  width?: 'auto' | 'wide';
}

/** The popup of a select: portaled to the page body, present while open and through its exit. */
export function SelectPopup<T extends string = string>(props: SelectPopupProps<T>) {
  const { select, label, labelledBy, hideSelectedBackground = false, supportingMaxLines, width = 'auto', searchPlaceholder, search } = props;
  const multiple = !!props.multiple;
  const motion = useMenuMotion();
  const { setScrollNode, maskStyle } = useScrollAffordance({ enabled: !!search, deps: [select.open, search?.query, props.options] });
  const { setScroller } = select;
  // Stable, so the listbox binds its row box once per mount.
  const listRef = useCallback(
    (el: HTMLElement | null) => {
      setScroller(el);
      setScrollNode(el);
    },
    [setScroller, setScrollNode],
  );

  // The kit search field keeps its own input: find it, name the highlighted row on it, and let it take focus.
  const [searchBox, setSearchBox] = useState<HTMLDivElement | null>(null);
  const { setSearchInput, highlighted, lb } = select;
  useLayoutEffect(() => {
    const input = searchBox?.querySelector('input') ?? null;
    setSearchInput(input);
    if (!input) return;
    const active = highlighted !== null && lb.listbox.shows(highlighted) ? lb.listbox.optionId(highlighted) : null;
    if (active) input.setAttribute('aria-activedescendant', active);
    else input.removeAttribute('aria-activedescendant');
  });

  const shownKeys = search && !search.matched ? new Set(select.lb.entries.map((entry) => entry.key)) : null;
  const visible = shownKeys ? props.options.filter((option) => shownKeys.has(option.value)) : props.options;

  const row = (option: SelectOption<T>) => {
    const isSelected = select.values.includes(option.value);
    const lit = select.highlightShown && select.highlighted === option.value && !option.disabled;
    const whyId = option.disabled && option.reason ? `${select.lb.listbox.optionId(option.value)}-why` : undefined;
    const optionProps = select.lb.optionProps(
      option.value,
      { label: option.label, disabled: option.disabled, keywords: option.keywords },
      {
        'data-sdk-part': 'select-option',
        tabIndex: -1,
        'aria-describedby': whyId,
        // Focus stays on the trigger (or the search field) when a row is pressed.
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
        className: cn(lit && '!bg-ui-state-hover', option.disabled && option.reason && 'pointer-events-none'),
        ...option.rowAttrs,
      },
    );
    const item = (
      <MenuItem
        key={option.value}
        {...(optionProps as Record<string, never>)}
        headline={option.label}
        supportingText={option.supporting}
        supportingTextMaxLines={supportingMaxLines}
        leadingSymbol={option.leading ? undefined : option.icon}
        leadingContent={option.leading}
        selected={isSelected}
        hideSelectedBackground={hideSelectedBackground}
        disabled={option.disabled}
        trailingContent={multiple ? <CheckBox checked={isSelected} /> : isSelected ? <CheckMark /> : undefined}
      />
    );
    if (!whyId) return item;
    return (
      <React.Fragment key={option.value}>
        <Tooltip content={option.reason} placement="top" align="start">
          <div data-sdk-part="select-reason">{item}</div>
        </Tooltip>
        <span id={whyId} className="sr-only">
          {option.reason}
        </span>
      </React.Fragment>
    );
  };

  const rows = runsOf(visible).map((run, index) => {
    const first = run.options[0];
    const divider = first?.divider && index > 0 ? <MenuDivider key={`divider-${first.value}`} role="none" aria-hidden /> : null;
    const body = run.group ? (
      <Group key={`group-${first?.value}`} id={`${props.id}-group-${index}`} label={run.group}>
        {run.options.map(row)}
      </Group>
    ) : (
      run.options.map(row)
    );
    return (
      <React.Fragment key={`run-${first?.value ?? index}`}>
        {divider}
        {body}
      </React.Fragment>
    );
  });

  const originKey = `${select.side === 'top' ? 'bottom' : 'top'}-${select.align}`;
  const { open, presence, surfaceRef, onSearchKeyDown, listId } = select;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence onExitComplete={() => presence.done()}>
      {open && (
        <MenuSurface
          key="select"
          {...motion}
          ref={surfaceRef as React.Ref<HTMLDivElement>}
          data-sdk-pattern="select"
          data-sdk-variant="popup"
          data-sdk-part="select-popup"
          className={cn(SELECT_SURFACE, width === 'wide' && SELECT_WIDE, ORIGIN[originKey])}
          style={{ zIndex: SELECT_LAYER, backgroundColor: 'var(--sys-color-surface-bright)' }}
        >
          {search && (
            <div ref={setSearchBox} onKeyDown={onSearchKeyDown}>
              <MenuSearchField query={search.query} onQueryChange={search.onQueryChange} placeholder={searchPlaceholder ?? label} controls={listId} />
            </div>
          )}
          <div
            {...lb.listProps({
              ref: listRef,
              'aria-labelledby': labelledBy ?? props.id,
              'data-sdk-part': 'select-list',
              className: cn(SELECT_LIST, search && 'scroll-thin'),
              style: search ? maskStyle : undefined,
            })}
          >
            {visible.length ? rows : null}
          </div>
          {/* "No results" is a status, not an option: it stands after the listbox, as the kit menu's does. */}
          {!visible.length && <MenuSearchEmpty />}
        </MenuSurface>
      )}
    </AnimatePresence>,
    document.body,
  );
}
