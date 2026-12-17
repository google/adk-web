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

// Copy for the SDK object card pattern's gallery demo (`sdk/patterns/object-card/`). Invented objects.

export const SDK_OBJECT_CARD_TITLE = 'Object card pattern';
export const SDK_OBJECT_CARD_HINT =
  'Rest on a title for what the object is, or on an item for its details and actions; press Enter on an item to move into its card. The cards join as one group.';
export const SDK_OBJECT_CARD_DEMO = [
  {
    id: 'trace',
    title: 'Trace store',
    kind: 'Reliability source',
    feeds: 'Feeds traces and token usage',
    status: { tone: 'positive', label: 'Ready' },
    cta: 'View setup',
    items: [
      { id: 'api', label: 'Trace API', done: true, state: 'Enabled', meta: 'Cloud API', line: 'Free to enable.', action: 'Open in console' },
      { id: 'role', label: 'Trace reader role', done: true, state: 'Granted', meta: 'IAM role', line: 'Granted to the hub account.', action: 'Copy command' },
    ],
  },
  {
    id: 'alerts',
    title: 'Alert feed',
    kind: 'Safety source',
    feeds: 'Feeds incident signals',
    status: { tone: 'warning', label: 'Needs setup' },
    cta: 'Set up',
    items: [
      { id: 'api', label: 'Alerts API', done: false, state: 'Missing', meta: 'Cloud API', line: 'Ask your project admin.', action: 'Copy command' },
    ],
  },
  {
    id: 'store',
    title: 'Signal store',
    kind: 'Storage',
    feeds: 'Keeps 30 days of signals',
    status: { tone: 'warning', label: 'Needs setup' },
    cta: 'Set up',
    items: [
      { id: 'db', label: 'Document database', done: false, state: 'Missing', meta: 'Cloud API', line: 'Create a database in the project.', action: 'Open in console' },
      { id: 'role', label: 'Database user role', done: true, state: 'Granted', meta: 'IAM role', line: 'Granted to the hub account.', action: 'Copy command' },
    ],
  },
] as const;
