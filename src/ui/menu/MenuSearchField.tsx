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

import React from 'react';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { isSubmitKey } from '../../sdk/core/text/enterKey.ts';
import { ACC_SEARCH_EMPTY_DESC, ACC_SEARCH_EMPTY_TITLE, ARIA_CLEAR_QUERY } from '../../copy.ts';

/**
 * The UI kit menu's search field, in the search lightbox's treatment (`AccSearchOverlay`): a bare input on the menu's surface, with no fill, border or search glyph, its
 * text on the rows' text edge (the menu's 8px padding plus the input's 8px, where a row's label or leading glyph starts),
 * the placeholder in on-surface-variant. One type step above the rows, as the lightbox's Body L field sits over its
 * Body M rows: Body M over the menu's Body S rows, in a 36px row, a menu row's height. Clear (✕) shows only with words,
 * the action icon button's 36px and muted 20px glyph, its glyph on the rows' trailing check column; no tooltip, as an
 * icon inside a field. `type="text"` stays: the menu finds the field by it for its
 * auto-focus and its arrow keys (`Menu.tsx`).
 */
interface MenuSearchFieldProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** Enter that the menu's own keys left alone (no row to pick). */
  onSearch?: () => void;
  placeholder: string;
  /**
   * The id of the element that holds the rows. The field is then a combobox that controls them, so the
   * `aria-activedescendant` the menu writes on it names a row it owns (review XF-03).
   */
  controls?: string;
}

export const MenuSearchField: React.FC<MenuSearchFieldProps> = ({ query, onQueryChange, onSearch, placeholder, controls }) => {
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div data-menu-search="" className="flex h-9 shrink-0 items-center">
      <input
        ref={inputRef}
        type="text"
        role={controls ? 'combobox' : undefined}
        aria-controls={controls}
        aria-expanded={controls ? true : undefined}
        aria-autocomplete={controls ? 'list' : undefined}
        value={query}
        aria-label={placeholder}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (isSubmitKey(e)) onSearch?.();
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-2 body-medium text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant"
      />
      {query && (
        // Icon-only, so it names itself in the kit tooltip.
        <Tooltip content={ARIA_CLEAR_QUERY}>
          <IconButton
            type="button"
            variant="on-surface"
            size="ui-small"
            tabIndex={-1}
            aria-label={ARIA_CLEAR_QUERY}
            className="shrink-0 text-ui-on-surface-variant"
            onClick={() => {
              onQueryChange('');
              inputRef.current?.focus();
            }}
          >
            <Icon size={20}>close</Icon>
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
};

/**
 * What the menu shows when the words keep no row: the lightbox's empty state, "No results" in Body M ink over one Body M
 * muted line, on the rows' text edge (`AccSearchOverlay`'s `role="status"` block).
 */
export const MenuSearchEmpty: React.FC = () => (
  <div role="status" data-menu-search-empty="" className="px-2 py-2">
    <p className="body-medium text-ui-on-surface">{ACC_SEARCH_EMPTY_TITLE}</p>
    <p className="body-medium text-ui-on-surface-variant">{ACC_SEARCH_EMPTY_DESC}</p>
  </div>
);
