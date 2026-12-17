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

// `useViews` hands its host one list that stays the same while no view changed: a section added to a default view is
// stored beside its spec, so the Home tabs' host (`UnifiedHome`) does not render the page again for it. A change of a view (a custom view saved, one of its sections added) is a new list.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { BUILTIN_VIEWS, addViewSection, getViewSections, resetCustomViews, saveCustomView, useViews } from '../index.ts';

beforeEach(() => {
  window.localStorage.clear();
  resetCustomViews();
});
afterEach(() => {
  resetCustomViews();
  window.localStorage.clear();
});

const cost = () => BUILTIN_VIEWS.find((v) => v.id === 'fleet')!.sections.find((s) => s.type === 'cost')!;

describe('useViews', () => {
  it('keeps one list when a default view gains a section, and its renders stop there', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useViews();
    });
    const before = result.current;
    const rendersBefore = renders;
    act(() => {
      addViewSection('agents', cost());
    });
    expect(getViewSections('agents').map((s) => s.type)).toContain('cost');
    expect(result.current).toBe(before);
    expect(renders).toBe(rendersBefore);
  });

  it('gives a new list when a view itself changes (a custom view saved, then a section added to it)', () => {
    const { result } = renderHook(() => useViews());
    const before = result.current;
    let id = '';
    act(() => {
      id = saveCustomView({ id: '', name: 'Ops', description: '', category: 'custom', scope: BUILTIN_VIEWS[0].scope, sections: [] }).id;
    });
    const saved = result.current;
    expect(saved).not.toBe(before);
    expect(saved.some((v) => v.id === id)).toBe(true);
    act(() => {
      addViewSection(id, cost());
    });
    expect(result.current).not.toBe(saved);
  });
});
