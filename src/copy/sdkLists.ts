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

// Copy lane of the SDK lists family (`src/sdk/core/lists/`): announcement defaults and gallery demo strings.
// Imported directly, never through the `src/copy.ts` barrel.

/** What `createListbox` reads out after the query changes. */
export const SDK_LISTBOX_MESSAGES = {
  results: ({ count }: { count: number }) => (count === 1 ? '1 result' : `${count} results`),
  noResults: () => 'No results',
};

/** What `createStickToBottom` reads out and labels. */
export const SDK_STICK_TO_BOTTOM_MESSAGES = {
  newBelow: () => 'New messages below',
  jumpToLatest: () => 'Jump to latest',
};

// Gallery demo strings.
export const SDK_DEMO_LISTS_TITLE = 'Lists: listbox, combobox, virtual rows, follow the end, wheel, edit in place';
export const SDK_DEMO_LISTBOX_LABEL = 'Runtimes';
export const SDK_DEMO_LISTBOX_ITEMS = {
  agentEngine: 'Agent Engine',
  cloudRun: 'Cloud Run',
  gke: 'GKE',
  local: 'Local',
  vertex: 'Vertex AI',
  workflows: 'Workflows',
} as const;
export const sdkDemoSelected = (labels: string) => (labels ? `Selected: ${labels}` : 'Nothing selected');

export const SDK_DEMO_COMBOBOX_LABEL = 'Find an agent';
export const SDK_DEMO_COMBOBOX_PLACEHOLDER = 'Type to filter';
export const SDK_DEMO_COMBOBOX_LIST = 'Agents';
export const SDK_DEMO_COMBOBOX_GROUPS = { live: 'Live', drafts: 'Drafts' } as const;
export const SDK_DEMO_COMBOBOX_ITEMS = {
  billing: { label: 'Billing agent', keywords: ['invoices'] },
  catalog: { label: 'Catalog agent', keywords: ['products'] },
  checkout: { label: 'Checkout agent', keywords: ['cart'] },
  refunds: { label: 'Refunds agent', keywords: ['returns'] },
  resume: { label: 'Résumé screener', keywords: ['hiring'] },
  support: { label: 'Support agent', keywords: ['tickets'] },
} as const;
export const SDK_DEMO_COMBOBOX_EMPTY = 'No agents match';

export const SDK_DEMO_VIRTUAL_LABEL = 'Trace spans';
export const sdkDemoVirtualRow = (index: number) => `Span ${index + 1}`;
export const sdkDemoVirtualCount = (count: number) => `${count.toLocaleString('en-US')} rows`;
export const SDK_DEMO_VIRTUAL_MILLION = 'One million rows';

export const SDK_DEMO_STREAM_LABEL = 'Agent reply';
export const SDK_DEMO_STREAM_START = 'Stream';
export const SDK_DEMO_STREAM_STOP = 'Stop';
export const SDK_DEMO_STREAM_TEXT =
  'The checkout agent read the order, found the refund policy and drafted a reply. It checked the payment, the ' +
  'shipping status and the customer history, then asked the billing agent to confirm the amount before it sent ' +
  'the answer. Each step shows here as it arrives, and the view follows the end until you scroll up.';

export const SDK_DEMO_PICKER_LABEL = 'Retry delay';
export const sdkDemoPickerOption = (seconds: number) => `${seconds} s`;
export const sdkDemoPickerValue = (label: string) => `Picked: ${label}`;

export const SDK_DEMO_EDIT_LABEL = 'Agent name';
export const SDK_DEMO_EDIT_INITIAL = 'Checkout agent';
export const SDK_DEMO_EDIT_HINT = 'Enter or F2 renames, a letter starts over, Escape puts it back';
