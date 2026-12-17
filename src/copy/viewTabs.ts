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

// The Home view tabs: the strip under the hero search, each tab's overflow menu
// and its Edit dialog.

/** The tab strip's accessible name. */
export const ACC_VIEW_TABS_LABEL = 'Views';
/** The + after the last tab: it opens Create custom view. */
export const ACC_VIEW_TAB_NEW = 'New view';
/** A tab's overflow button, named after its tab. */
export const accViewTabMore = (name: string) => `More for ${name}`;
/** The overflow menu's first item, on every tab. */
export const ACC_VIEW_TAB_EDIT = 'Edit';
/** The Edit dialog: its title names the view. */
export const accViewSectionsTitle = (name: string) => `Edit ${name}`;
export const ACC_VIEW_SECTIONS_LEAD = 'Pick the sections this view shows, and their order.';
export const ACC_VIEW_SECTIONS_LIST = 'Sections';
export const ACC_VIEW_SECTIONS_MIN = 'Keep at least one section.';

// A custom tab's menu, after Edit (Duplicate and Delete; rename lives inline in Edit).
export const ACC_VIEW_TAB_DUPLICATE = 'Duplicate';
export const ACC_VIEW_TAB_DELETE = 'Delete';
/** A pinned extension's tab, after Edit: takes the pin off, and the tab leaves the strip. */
export const ACC_VIEW_TAB_UNPIN = 'Unpin';
/** The toast after Duplicate: the copy opens as its own tab. */
export const accViewTabDuplicated = (name: string) => `Created ${name}`;
/** Rename: the name field and the view's icon picker in a 420px dialog (`RenameViewDialog`). */
export const ACC_VIEW_RENAME_TITLE = 'Rename view';
export const ACC_VIEW_RENAME_FIELD = 'View name';
/** Delete: the destructive question. */
export const ACC_VIEW_DELETE_TITLE = 'Delete view?';
export const accViewDeleteBody = (name: string) => `${name} and its layout leave Home. This can't be undone.`;

// A view's environment, in every tab's overflow menu after Edit.
/** The menu row; its current pick sits muted at its end. */
export const ACC_VIEW_TAB_ENV = 'Environment';
/** The row's readout and the submenu's first choice while the view shows every environment. */
export const ACC_VIEW_TAB_ENV_ALL_VALUE = 'All';
export const ACC_VIEW_TAB_ENV_ALL = 'All environments';
