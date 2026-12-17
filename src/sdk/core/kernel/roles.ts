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

/** Roles whose element takes focus, so a part with one says how (`focus`). */
export const FOCUS_ROLES = [
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'tab',
  'radio',
  'treeitem',
  'gridcell',
  'button',
  'checkbox',
  'switch',
  'slider',
  'link',
  'textbox',
  'combobox',
  'spinbutton',
] as const;

/** Roles that activate, so a part with one says what a press does (`press`). */
export const PRESS_ROLES = [
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'tab',
  'radio',
  'treeitem',
  'button',
  'checkbox',
  'switch',
  'link',
] as const;

/** Roles whose pattern moves with keys, so a part with one lists the keys it handles (`keys`). */
export const KEYED_ROLES = [
  'menu',
  'menubar',
  'listbox',
  'tablist',
  'radiogroup',
  'toolbar',
  'tree',
  'grid',
  'slider',
  'spinbutton',
] as const;

/** Roles with no focus, press or key duty. */
export const STATIC_ROLES = [
  'alert',
  'alertdialog',
  'application',
  'columnheader',
  'dialog',
  'group',
  'heading',
  'img',
  'list',
  'listitem',
  'log',
  'meter',
  'navigation',
  'none',
  'presentation',
  'progressbar',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'separator',
  'status',
  'table',
  'tabpanel',
  'tooltip',
] as const;

export type FocusRole = (typeof FOCUS_ROLES)[number];
export type PressRole = (typeof PRESS_ROLES)[number];
export type KeyedRole = (typeof KEYED_ROLES)[number];
export type StaticRole = (typeof STATIC_ROLES)[number];
export type Role = FocusRole | PressRole | KeyedRole | StaticRole;

/**
 * How a part takes focus: `roving` (one tab stop moved by arrows), `tab-stop` (always in the Tab order),
 * `active-descendant` (focus stays on a container that points at it), `native` (a button, link or field).
 */
export type FocusMode = 'roving' | 'tab-stop' | 'active-descendant' | 'native';

/** Says why a duty a role carries belongs to another element, like `{ none: 'The trigger handles the keys.' }`. */
export type Unneeded = { none: string };

/** A key a part's `on.keydown` handles. `typeahead` stands for printable characters. */
export type HandledKey =
  | 'ArrowUp'
  | 'ArrowDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown'
  | 'Enter'
  | ' '
  | 'Escape'
  | 'Tab'
  | 'Delete'
  | 'Backspace'
  | 'typeahead';

const has = (list: readonly string[], role: string) => list.includes(role);
export const isFocusRole = (role: string): role is FocusRole => has(FOCUS_ROLES, role);
export const isPressRole = (role: string): role is PressRole => has(PRESS_ROLES, role);
export const isKeyedRole = (role: string): role is KeyedRole => has(KEYED_ROLES, role);
export const isUnneeded = (value: unknown): value is Unneeded =>
  typeof value === 'object' && value !== null && typeof (value as Unneeded).none === 'string';
