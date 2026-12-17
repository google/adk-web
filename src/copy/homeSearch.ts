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

// The Home agent search: the hero field and the compact field
// in the top bar share these words. The field's placeholder, name and result groups live in `home.ts`.

/** Empty query, first group: the last 5 agent/view picks and agent-matching typed searches. */
export const ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES = 'Recent searches';
/** Empty query, second group: pinned and recent agents. */
export const ACC_HOME_SEARCH_GROUP_SUGGESTIONS = 'Suggestions';
/**
 * The shortcut drawn as ghost text at the field's end while it is empty and unfocused: the one place it is named, so the field has no tooltip.
 */
export const accHomeSearchShortcutHint = (apple: boolean): string => (apple ? '⌘K' : 'Ctrl K');
/** A query with no agent, view or page: one muted line that names the query (C1). */
export const accHomeSearchNoMatch = (query: string): string => `No agents or pages match “${query}”`;
