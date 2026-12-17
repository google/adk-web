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

// Deleting a view's section, at the store boundary (`deleteViewSection`) and through the
// hooks a section's controls use (`useSectionDelete`, `useViewSectionDelete`): an added section is removed and its undo
// puts it back in its place, a default view's own section is hidden, a custom view's spec loses the section, the
// view's only shown section stays, and outside a view canvas there is no delete.
import { act, renderHook } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACC_VIEW_SECTION_UNDO, accSectionDeletedToast } from '../../../copy.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { SectionScopeProvider, type SectionScope } from '../sectionScope.ts';
import {
  SECTION_DELETE_TOAST_ID,
  SectionDeleteProvider,
  resetFocusAfterRemoval,
  useSectionDelete,
  useViewSectionDelete,
  type SectionDeleteValue,
} from '../sectionDelete.tsx';
import {
  getViewFolded,
  getViewHidden,
  getViewOrder,
  resetViewLayoutStoresForTests,
  setViewFolded,
  setViewHidden,
  setViewOrder,
} from '../viewLayoutStore.ts';
import { DEFAULT_VIEW_SCOPE } from '../builtinViews.ts';
import {
  addViewSection,
  canDeleteViewSection,
  deleteViewSection,
  forgetDeletedViewSection,
  getViewSections,
  resetCustomViews,
  saveCustomView,
  sweepOrphanedSectionState,
} from '../viewStore.ts';

const ids = (viewId: string) => getViewSections(viewId).map((s) => s.id);
const shownOf = (viewId: string) => {
  const hidden = getViewHidden(viewId);
  return getViewOrder(viewId, ids(viewId)).filter((id) => !hidden.has(id));
};

beforeEach(() => {
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
  resetCustomViews();
  toast.dismiss();
});

afterEach(() => {
  toast.dismiss();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
});

describe('deleteViewSection', () => {
  it('removes a section added to Builder, and its undo puts it back at the same index and place', () => {
    const first = addViewSection('agents', { id: 'cost', type: 'cost' });
    const second = addViewSection('agents', { id: 'issues', type: 'issues' });
    // The person moved the first added section to the top: the undo must restore that place too.
    setViewOrder('agents', [first.id, 'agents', second.id], ids('agents'));
    const orderBefore = getViewOrder('agents', ids('agents'));
    expect(ids('agents')).toEqual(['agents', 'cost', 'issues']);

    const undo = deleteViewSection('agents', first.id);
    expect(undo).toBeTypeOf('function');
    expect(ids('agents')).toEqual(['agents', 'issues']);
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}').agents.map((s: { id: string }) => s.id)).toEqual([
      'issues',
    ]);

    undo!();
    expect(ids('agents')).toEqual(['agents', 'cost', 'issues']);
    expect(getViewOrder('agents', ids('agents'))).toEqual(orderBefore);
    // A second undo does nothing.
    undo!();
    expect(ids('agents')).toEqual(['agents', 'cost', 'issues']);
  });

  it("hides Manager's own Cost & usage (its spec is code), and its undo shows it", () => {
    const undo = deleteViewSection('fleet', 'cost');
    expect(ids('fleet')).toEqual(['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance']);
    expect(getViewHidden('fleet').has('cost')).toBe(true);
    expect(shownOf('fleet')).toEqual(['kpis', 'fleet', 'inventory', 'issues', 'governance']);
    // Already hidden: nothing to delete.
    expect(deleteViewSection('fleet', 'cost')).toBeNull();
    undo!();
    expect(getViewHidden('fleet').has('cost')).toBe(false);
    expect(shownOf('fleet')).toEqual(['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance']);
  });

  it("removes a custom view's section from its spec, and its undo restores it at its index", () => {
    const view = saveCustomView({
      id: '',
      name: 'Ops check',
      description: '',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 's1', type: 'cost' },
        { id: 's2', type: 'issues' },
        { id: 's3', type: 'governance' },
      ],
    });
    const undo = deleteViewSection(view.id, 's2');
    expect(ids(view.id)).toEqual(['s1', 's3']);
    const stored = JSON.parse(window.localStorage.getItem('acc.views.v1') ?? '[]');
    expect(stored[0].sections.map((s: { id: string }) => s.id)).toEqual(['s1', 's3']);
    expect(getViewHidden(view.id).size).toBe(0);
    undo!();
    expect(ids(view.id)).toEqual(['s1', 's2', 's3']);
  });

  it('removes a section added to a pinned tab (a derived spec passed as base), and hides one of its base', () => {
    const base = [{ id: 'ext', type: 'extension_module', extensionId: 'demo' }] as const;
    const added = addViewSection('ext-demo', { id: 'cost', type: 'cost' }, base);
    expect(deleteViewSection('ext-demo', added.id, base)).toBeTypeOf('function');
    expect(getViewSections('ext-demo', base).map((s) => s.id)).toEqual(['ext']);
    expect(deleteViewSection('ext-demo', 'ext', base)).toBeTypeOf('function');
    expect(getViewHidden('ext-demo').has('ext')).toBe(true);
  });

  it('returns null and changes nothing when the id names no section', () => {
    const before = window.localStorage.length;
    expect(deleteViewSection('agents', 'nope')).toBeNull();
    expect(window.localStorage.length).toBe(before);
    expect(shownOf('agents')).toEqual(['agents']);
  });

  it("keeps the section's own stores until its undo can no longer run, then forgets them", () => {
    const added = addViewSection('agents', { id: 'cost', type: 'cost' });
    const key = `acc.managerHome.g2--agents--${added.id}`;
    window.localStorage.setItem(key, '["x"]');
    deleteViewSection('agents', added.id);
    expect(window.localStorage.getItem(key)).toBe('["x"]');
    forgetDeletedViewSection('agents', added.id);
    expect(window.localStorage.getItem(key)).toBeNull();
  });
});

describe('canDeleteViewSection', () => {
  it('keeps the only shown section of a view', () => {
    expect(canDeleteViewSection(['kpis'], 'kpis')).toBe(false);
    expect(canDeleteViewSection(['kpis', 'agents'], 'kpis')).toBe(true);
    expect(canDeleteViewSection(['kpis', 'agents'], 'attention')).toBe(false);
  });
});

describe('useSectionDelete', () => {
  const scope = (sectionId: string, viewId = 'agents'): SectionScope => ({ viewId, sectionId, own: true });

  function withCanvas(value: SectionDeleteValue, sectionId: string, viewId = 'agents') {
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <SectionDeleteProvider value={value}>
        <SectionScopeProvider value={scope(sectionId, viewId)}>{children}</SectionScopeProvider>
      </SectionDeleteProvider>
    );
    return Wrapper;
  }

  it('returns null with no provider, even inside a section', () => {
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <SectionScopeProvider value={scope('kpis')}>{children}</SectionScopeProvider>
    );
    expect(renderHook(() => useSectionDelete(), { wrapper: Wrapper }).result.current).toBeNull();
    expect(renderHook(() => useSectionDelete()).result.current).toBeNull();
  });

  it('deletes with one toast whose Undo puts the section back, and tells the canvas the neighboring sections', () => {
    const deleted: Array<[string, string | null, string | null]> = [];
    const restored: string[] = [];
    const canvas = renderHook(() =>
      useViewSectionDelete('fleet', undefined, shownOf('fleet'), {
        onDeleted: (id, next, prev) => deleted.push([id, next, prev]),
        onRestored: (id) => restored.push(id),
      }),
    );
    const { result } = renderHook(() => useSectionDelete(), { wrapper: withCanvas(canvas.result.current, 'cost', 'fleet') });
    expect(result.current?.disabled).toBe(false);

    act(() => result.current!.run('Cost & usage'));
    expect(getViewHidden('fleet').has('cost')).toBe(true);
    expect(deleted).toEqual([['cost', 'issues', 'inventory']]);
    const shown = toast.current();
    expect(shown?.message).toBe(accSectionDeletedToast('Cost & usage'));
    expect(shown?.id).toBe(SECTION_DELETE_TOAST_ID);
    expect(shown?.action?.label).toBe(ACC_VIEW_SECTION_UNDO);

    act(() => toast.act(shown!.key));
    expect(getViewHidden('fleet').has('cost')).toBe(false);
    expect(restored).toEqual(['cost']);

    // Deleting the last section reports nextId = null and prevId = the section before it.
    act(() => {
      canvas.result.current.deleteSection('governance', 'Governance');
    });
    expect(deleted.at(-1)).toEqual(['governance', null, 'issues']);
  });

  it("is disabled for the view's only shown section, and run then changes nothing", () => {
    expect(shownOf('agents')).toEqual(['agents']);
    toast.dismiss();
    const canvas = renderHook(() => useViewSectionDelete('agents', undefined, shownOf('agents')));
    const { result } = renderHook(() => useSectionDelete(), { wrapper: withCanvas(canvas.result.current, 'agents') });
    expect(result.current?.disabled).toBe(true);
    act(() => result.current!.run('Agents'));
    expect(shownOf('agents')).toEqual(['agents']);
    expect(toast.current()).toBeNull();
  });

  it('returns null for a section the canvas does not show (a preview) or of another view', () => {
    const canvas = renderHook(() => useViewSectionDelete('agents', undefined, shownOf('agents')));
    expect(renderHook(() => useSectionDelete(), { wrapper: withCanvas(canvas.result.current, 'preview-kpis') }).result.current).toBeNull();
    const other = ({ children }: { children: React.ReactNode }) => (
      <SectionDeleteProvider value={canvas.result.current}>
        <SectionScopeProvider value={scope('kpis', 'fleet')}>{children}</SectionScopeProvider>
      </SectionDeleteProvider>
    );
    expect(renderHook(() => useSectionDelete(), { wrapper: other }).result.current).toBeNull();
  });

  it('forgets an added section for good when its toast leaves without Undo', () => {
    const added = addViewSection('agents', { id: 'cost', type: 'cost' });
    const key = `acc.managerHome.g2--agents--${added.id}`;
    window.localStorage.setItem(key, '["x"]');
    const canvas = renderHook(() => useViewSectionDelete('agents', undefined, shownOf('agents')));
    act(() => {
      canvas.result.current.deleteSection(added.id, 'Cost & usage');
    });
    expect(ids('agents')).not.toContain(added.id);
    expect(window.localStorage.getItem(key)).toBe('["x"]');
    act(() => {
      toast.dismiss(undefined, 'timeout');
    });
    expect(window.localStorage.getItem(key)).toBeNull();
  });
});

// Code review M1: a deleted section whose undo can still run keeps its id taken, and what a deleted section left behind
// never reaches a later section of the same id, even after a reload while its toast showed.
describe('a deleted section’s id and stores', () => {
  const KEY = (section: string) => `acc.managerHome.cost.picks--agents--${section}`;

  it('a section added while a delete can still be undone takes a new id and none of the deleted one’s stores; Undo is exact', () => {
    addViewSection('agents', { id: 'cost', type: 'cost' });
    window.localStorage.setItem(KEY('cost'), '["spend"]');
    setViewFolded('agents', 'cost', true);
    const undo = deleteViewSection('agents', 'cost')!;
    const again = addViewSection('agents', { id: 'cost', type: 'cost' });
    expect(again.id).toBe('cost-2');
    expect(getViewFolded('agents').has('cost-2')).toBe(false);
    expect(window.localStorage.getItem(KEY('cost-2'))).toBeNull();
    // The undo puts the first one back in its place (before the new one), with its own stores.
    undo();
    expect(ids('agents')).toEqual(['agents', 'cost', 'cost-2']);
    expect(window.localStorage.getItem(KEY('cost'))).toBe('["spend"]');
    expect(getViewFolded('agents').has('cost')).toBe(true);
  });

  it('once the undo can no longer run, the id is free again and the new section starts clean', () => {
    addViewSection('agents', { id: 'cost', type: 'cost' });
    window.localStorage.setItem(KEY('cost'), '["spend"]');
    setViewFolded('agents', 'cost', true);
    expect(deleteViewSection('agents', 'cost')).toBeTypeOf('function');
    forgetDeletedViewSection('agents', 'cost');
    expect(addViewSection('agents', { id: 'cost', type: 'cost' }).id).toBe('cost');
    expect(window.localStorage.getItem(KEY('cost'))).toBeNull();
    expect(getViewFolded('agents').has('cost')).toBe(false);
  });

  it('the sweep at load forgets what a deleted section left (a reload while its toast showed); a hidden section keeps its stores', () => {
    // Builder: the leftovers of an added Cost & usage deleted before a reload (its toast never closed).
    window.localStorage.setItem(KEY('cost'), '["spend"]');
    setViewFolded('agents', 'cost', true);
    setViewHidden('agents', 'cost', true);
    // A custom view's section, hidden: still the view's, so its stores stay.
    saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 'sec-issues', type: 'issues' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    window.localStorage.setItem('acc.managerHome.cost.picks--ops--sec-cost', '["spend"]');
    setViewHidden('ops', 'sec-cost', true);
    // Builder's own hidden section stays hidden.
    setViewHidden('agents', 'agents', true);
    sweepOrphanedSectionState();
    expect(window.localStorage.getItem(KEY('cost'))).toBeNull();
    expect(getViewFolded('agents').has('cost')).toBe(false);
    expect(getViewHidden('agents').has('cost')).toBe(false);
    expect(getViewHidden('agents').has('agents')).toBe(true);
    expect(window.localStorage.getItem('acc.managerHome.cost.picks--ops--sec-cost')).toBe('["spend"]');
    expect(getViewHidden('ops').has('sec-cost')).toBe(true);
  });
});

describe('resetFocusAfterRemoval', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('blurs fallback focus placed by a closing dialog or toast so focus resets to document.body', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const confirm = document.createElement('button');
    dialog.appendChild(confirm);
    const addInput = document.createElement('input');
    document.body.append(dialog, addInput);

    confirm.focus();
    resetFocusAfterRemoval();
    // Simulate a closing dialog's focusReturn placing focus onto the add input.
    dialog.remove();
    addInput.focus();
    expect(document.activeElement).toBe(addInput);

    await new Promise((r) => setTimeout(r, 10));
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when the person intentionally moves it elsewhere', async () => {
    const delBtn = document.createElement('button');
    const search = document.createElement('input');
    document.body.append(delBtn, search);

    delBtn.focus();
    resetFocusAfterRemoval();
    search.focus();

    await new Promise((r) => setTimeout(r, 10));
    expect(document.activeElement).toBe(search);
  });
});
