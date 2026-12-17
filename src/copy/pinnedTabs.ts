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

// Pinned extension tabs: a pinned extension is its own Home tab,
// named with the extension's name, beside Builder, Manager and custom views. The pin control on the drawer's card and
// the extension's page, and the toast a pin raises. Re-exported from src/copy.ts: import it from there.

/** The pin's accessible name, by state: what a press does to the extension's tab. */
export const accExtPinTabLabel = (name: string) => `Pin ${name} as a tab`;
export const accExtUnpinTabLabel = (name: string) => `Unpin the ${name} tab`;
/** The pin's tooltip, by state (the action only; the card or page already names the extension). No limit, so it never refuses. */
export const ACC_EXT_PIN_TAB_TIP = 'Pin as a tab';
export const ACC_EXT_UNPIN_TAB_TIP = 'Unpin tab';

/** A pin's toast: the tab it made, and the way to it. An unpin raises none: the pin and the tab strip show it. */
export const accExtPinnedTabToast = (name: string) => `Pinned ${name} as a tab`;
export const ACC_EXT_PINNED_TAB_OPEN = 'Open tab';
/** A pinned tab's pending state, while the extension list says whether the pin still exists (screen reader only). */
export const ACC_EXT_PINNED_TAB_LOADING = 'Loading the pinned tab';
