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

import { describe, expect, it } from 'vitest';
import type { ExtensionBindingsDoc } from '../../../hub/index.ts';
import { extensionColumnsOf } from '../extensionColumns.ts';

const doc = (over: Partial<ExtensionBindingsDoc>): ExtensionBindingsDoc => ({
  schema: 'extension-bindings/v1',
  extension: 'agent-channels',
  applies_to: 'binds',
  bindings: [{ agent: 'support', summary: 'Gateway', items: [{ id: 'slack', label: 'Slack', icon: 'symbol:forum' }] }],
  notes: [],
  ...over,
});

describe('extensionColumnsOf ([extension bound agents])', () => {
  it('gives a column to an extension that names one and binds an agent', () => {
    const [column] = extensionColumnsOf([doc({ column: { title: 'Channels' } })]);
    expect(column.title).toBe('Channels');
    expect(column.cells.get('support')?.items).toEqual([{ id: 'slack', label: 'Slack', icon: 'symbol:forum' }]);
  });

  it('gives none without a title, without a binding, or before the read is back', () => {
    expect(extensionColumnsOf([doc({}), doc({ column: { title: 'Channels' }, bindings: [] }), undefined])).toEqual([]);
  });
});
