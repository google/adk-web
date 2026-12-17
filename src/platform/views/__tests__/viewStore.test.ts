// @vitest-environment jsdom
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW_SCOPE,
  deleteCustomView,
  duplicateView,
  getAllViews,
  resetCustomViews,
  saveCustomView,
} from '../index.ts';

beforeEach(() => {
  window.localStorage?.clear();
  resetCustomViews();
});

afterEach(() => {
  resetCustomViews();
  window.localStorage?.clear();
});

describe('viewStore', () => {
  it('ships all 5 built-in views and never deletes built-ins', () => {
    const ids = getAllViews().map((v) => v.id);
    expect(ids).toEqual(['fleet', 'agents', 'evaluations', 'cost-cache', 'errors']);
    deleteCustomView('cost-cache');
    expect(getAllViews().map((v) => v.id)).toContain('cost-cache');
  });

  it('duplicates a built-in analytical view into an editable custom copy with unique slug', () => {
    const copy1 = duplicateView('errors');
    const copy2 = duplicateView('errors');
    expect(copy1.builtin).toBe(false);
    expect(copy1.category).toBe('custom');
    expect(copy1.id).toBe('errors-copy');
    expect(copy2.id).toBe('errors-copy-2');
    expect(copy1.sections).not.toBe(copy2.sections);
  });

  it('deletes a custom view', () => {
    const custom = saveCustomView({
      id: '',
      name: 'Ops Cost Check',
      description: 'Cost slice',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [{ id: 's1', type: 'cost' }],
    });
    expect(getAllViews().some((v) => v.id === custom.id)).toBe(true);
    deleteCustomView(custom.id);
    expect(getAllViews().some((v) => v.id === custom.id)).toBe(false);
  });

  it('preserves valid custom view icons and strips unknown ones', () => {
    const valid = saveCustomView({
      id: '',
      name: 'Spend Watch',
      description: 'Spend view',
      icon: 'paid',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [],
    });
    expect(valid.icon).toBe('paid');
    expect(duplicateView(valid.id, 'Spend Watch 2').icon).toBe('paid');

    const invalid = saveCustomView({
      id: '',
      name: 'Fallback Watch',
      description: '',
      icon: 'space_dashboard_2',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [],
    });
    expect(invalid.icon).toBeUndefined();
  });
});
