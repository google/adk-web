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

// A view's Edit dialog: the onboarding's pick-and-order rows (a grip and a check
// at each row's end) over the view's sections, through `PickOrderDialog`. Checked is shown, the list is the order; Save
// writes the view's layout (`viewLayoutStore`), Reset to default brings back the spec. The same dialog on default,
// custom and pinned views; it opens in place. Builder's own Agents keeps its check and has no grip (it stands on the
// band's ground in the one stack), and the other rows pass it.
// A section the person added shows Delete on its row: Save deletes it, Cancel keeps it.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import {
  BUILTIN_VIEWS,
  clearViewLayout,
  addViewSection,
  getViewById,
  getViewHidden,
  getViewOrder,
  getViewSections,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  saveCustomView,
  setViewHidden,
  setViewHiddenAll,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import {
  ACC_KM_DIALOG_RESET,
  ACC_VIEW_RENAME_FIELD,
  BUTTON_CANCEL,
  BUTTON_SAVE,
  accSectionDeleteLabel,
  accSectionDeletedToast,
  accViewSectionsTitle,
} from '../../../copy.ts';
import { ViewSectionsDialog } from '../ViewSectionsDialog.tsx';
import { ViewCanvas } from '../ViewCanvas.tsx';
import { sectionLabel } from '../sectionRegistry.tsx';

vi.setConfig({ testTimeout: 20_000 });

const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;
const MANAGER_IDS = ['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance'];

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

/** The dialog as a tab's menu opens it: in place, over whatever the page shows (here, the view itself when asked). */
const Host: React.FC<{ view: ViewSpec; canvas?: boolean }> = ({ view, canvas }) => {
  const [open, setOpen] = useState(true);
  const [seq, setSeq] = useState(0);
  return (
    <>
      {canvas && <ViewCanvas view={view} />}
      <button
        type="button"
        data-testid="reopen"
        onClick={() => {
          setSeq((n) => n + 1);
          setOpen(true);
        }}
      />
      {open && <ViewSectionsDialog key={seq} view={view} open onClose={() => setOpen(false)} />}
      <Where />
    </>
  );
};

const draw = (view: ViewSpec, opts: { canvas?: boolean } = {}) => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[view.id === 'agents' ? '/' : `/?view=${view.id}`]}>
          <Host view={view} canvas={opts.canvas} />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const dialogId = (view: ViewSpec) => `acc-view-${view.id}-sections`;
/** The rows in the list's order, `*` after a checked one. */
const rows = (view: ViewSpec) =>
  [...document.querySelectorAll(`#${dialogId(view)} [data-pick-option]`)].map(
    (li) => `${li.getAttribute('data-pick-option')}${(li.querySelector('input') as HTMLInputElement).checked ? '*' : ''}`,
  );
const check = (view: ViewSpec, key: string) =>
  fireEvent.click(document.querySelector(`#${dialogId(view)} [data-pick-option="${key}"] input`)!);
const save = () => fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
const stackOrder = () =>
  [...document.querySelectorAll('[data-home-group-stack] > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'));

beforeEach(() => {
  clearAgentsListCache();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
});

afterEach(() => {
  cleanup();
  toast.dismiss();
  for (const id of ['agents', 'fleet', 'ops', 'ext-demo']) clearViewLayout(id);
  resetCustomViews();
  window.localStorage.clear();
});

describe('ViewSectionsDialog', () => {
  it('lists All agents’ sections (Agents) with a check at each row’s end', () => {
    const agents = builtin('agents');
    draw(agents);
    const dialog = screen.getByRole('dialog', { name: accViewSectionsTitle('All agents') });
    expect(rows(agents)).toEqual(['agents*']);
    const labels = [...dialog.querySelectorAll('[data-pick-option]')].map((li) => li.textContent ?? '');
    agents.sections.forEach((s, i) => expect(labels[i]).toContain(sectionLabel('agents', s)));
    for (const s of agents.sections) {
      const row = dialog.querySelector(`[data-pick-option="${s.id}"]`)!;
      const grip = document.getElementById(`${dialogId(agents)}-move-${s.id}`);
      const box = row.querySelector('input[type="checkbox"]')!;
      expect(box, s.id).toBeTruthy();
      expect(row.contains(grip), s.id).toBe(true);
      expect(row.querySelector('[data-pick-locked]'), s.id).toBeNull();
      // The onboarding row: the grip, then the check, at the row's end.
      expect(grip!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING, s.id).toBeTruthy();
    }
    // A default view's own sections keep only their check: no Delete on any row.
    expect(dialog.querySelector('[data-pick-remove]')).toBeNull();
    // In place: the address never changes.
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('shows Delete on a section the person added: Save deletes it with the toast’s Undo, Cancel keeps it', () => {
    const agents = builtin('agents');
    addViewSection('agents', { id: 'cost', type: 'cost' });
    draw(agents);
    const dialog = screen.getByRole('dialog', { name: accViewSectionsTitle('All agents') });
    // The page's order: an added section stands at the page's end, under Agents.
    expect(rows(agents)).toEqual(['agents*', 'cost*']);
    // Only the added row has it, named by the section.
    expect([...dialog.querySelectorAll('[data-pick-remove]')].map((el) => el.getAttribute('data-pick-remove'))).toEqual(['cost']);
    // One glyph and one name for Delete, as on the section's header ("Delete Cost & usage", the inline delete's idle
    // trash, `InlineDeleteGlyph`), and one press here: Save is the confirm.
    const del = screen.getByRole('button', { name: accSectionDeleteLabel('Cost & usage') });
    expect(del.querySelector('svg[data-inline-delete-glyph]')).not.toBeNull();
    expect(del.textContent).not.toContain('delete');
    expect(del.textContent).not.toContain('close_small');
    fireEvent.click(del);
    expect(rows(agents)).toEqual(['agents*']);
    // Cancel drops the delete.
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents', 'cost']);
    // Save commits it: the section leaves the added store.
    fireEvent.click(screen.getByTestId('reopen'));
    fireEvent.click(screen.getByRole('button', { name: accSectionDeleteLabel('Cost & usage') }));
    save();
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents']);
    expect(window.localStorage.getItem('acc.views.added.v1')).toBeNull();
    // Through the one delete (`deleteSectionsWithUndo`): one toast, and its Undo puts the section back in its place.
    const shown = toast.current();
    expect(shown?.message).toBe(accSectionDeletedToast('Cost & usage'));
    act(() => toast.act(shown!.key));
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents', 'cost']);
  });

  it('after the toast’s Undo, focus goes to the restored section’s title, as after a header’s Undo (fix lane P8)', async () => {
    const agents = builtin('agents');
    addViewSection('agents', { id: 'cost', type: 'cost' });
    draw(agents, { canvas: true });
    await waitFor(() => expect(document.getElementById('acc-home-group-cost-title')).toBeTruthy(), { timeout: 15_000 });
    // The dialog's row, not the section header's own Delete (the same name in both places).
    const dialog = screen.getByRole('dialog', { name: accViewSectionsTitle('All agents') });
    fireEvent.click(within(dialog).getByRole('button', { name: accSectionDeleteLabel('Cost & usage') }));
    save();
    await waitFor(() => expect(document.getElementById('acc-home-group-cost-title')).toBeNull());
    act(() => toast.act(toast.current()!.key));
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-title'), { timeout: 5_000 });
  });

  it('a deleted section the view hid comes back hidden on Undo (code review L5)', () => {
    const agents = builtin('agents');
    addViewSection('agents', { id: 'cost', type: 'cost' });
    setViewHidden('agents', 'cost', true);
    draw(agents);
    fireEvent.click(screen.getByRole('button', { name: accSectionDeleteLabel('Cost & usage') }));
    save();
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents']);
    act(() => toast.act(toast.current()!.key));
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents', 'cost']);
    expect(getViewHidden('agents').has('cost')).toBe(true);
  });

  it('shows Delete on every section of a custom view, and Save takes it out of the view’s own spec', () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-agents', type: 'agents_table' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    draw(ops);
    const dialog = screen.getByRole('dialog', { name: 'Ops' });
    expect([...dialog.querySelectorAll('[data-pick-remove]')].map((el) => el.getAttribute('data-pick-remove'))).toEqual(['sec-agents', 'sec-cost']);
    fireEvent.click(document.querySelector('[data-pick-remove="sec-cost"]')!);
    // Only one section remains in the draft: omit Delete on it so the view keeps at least one section.
    expect(dialog.querySelector('[data-pick-remove]')).toBeNull();
    save();
    expect(getViewById('ops')?.sections.map((s) => s.id)).toEqual(['sec-agents']);
    // Reopening a 1-section custom view also omits Delete on its only row.
    fireEvent.click(screen.getByTestId('reopen'));
    expect(screen.getByRole('dialog', { name: 'Ops' }).querySelector('[data-pick-remove]')).toBeNull();
  });

  it('hides an unchecked section on Save, and Reset to default brings it back', () => {
    const agents = builtin('agents');
    addViewSection('agents', { id: 'cost', type: 'cost' });
    draw(agents);
    check(agents, 'cost');
    expect(rows(agents)).toEqual(['agents*', 'cost']);
    save();
    expect([...getViewHidden('agents')]).toEqual(['cost']);
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.agents.hidden') ?? '[]')).toEqual(['cost']);
    // Reopen: the draft starts from what the view shows now.
    fireEvent.click(screen.getByTestId('reopen'));
    expect(rows(agents)).toEqual(['agents*', 'cost']);
    fireEvent.click(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET }));
    expect(rows(agents)).toEqual(['agents*', 'cost*']);
    save();
    expect([...getViewHidden('agents')]).toEqual([]);
    expect(window.localStorage.getItem('acc.views.layout.agents.hidden')).toBeNull();
    expect(window.localStorage.getItem('acc.views.layout.agents.order')).toBeNull();
  });

  it('removes a hidden section from the view’s stack (the tick rail’s source), and Reset puts it back', async () => {
    const agents = builtin('agents');
    addViewSection('agents', { id: 'cost', type: 'cost' });
    draw(agents, { canvas: true });
    await waitFor(() => expect(stackOrder()).toContain('cost'), { timeout: 15_000 });
    check(agents, 'cost');
    save();
    await waitFor(() => expect(stackOrder()).not.toContain('cost'));
    expect(stackOrder()).toEqual(['agents']);
    expect(document.querySelector('[data-acc-wave-ground]')).toBeNull();
    fireEvent.click(screen.getByTestId('reopen'));
    fireEvent.click(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET }));
    save();
    await waitFor(() => expect(stackOrder()).toContain('cost'));
  });

  it('reorders Fleet overview by keys (Governance first) into Fleet overview’s stored order, which a reload reads back', () => {
    const fleet = builtin('fleet');
    draw(fleet);
    expect(rows(fleet)).toEqual(MANAGER_IDS.map((id) => `${id}*`));
    fireEvent.keyDown(document.getElementById(`${dialogId(fleet)}-move-governance`)!, { key: 'Home' });
    expect(rows(fleet)[0]).toBe('governance*');
    save();
    const stored = JSON.parse(window.localStorage.getItem('acc.views.layout.fleet.order') ?? '[]');
    expect(stored[0]).toBe('governance');
    // A reload: the stores start again from storage.
    resetViewLayoutStoresForTests();
    expect(getViewOrder('fleet', MANAGER_IDS)).toEqual(['governance', 'kpis', 'fleet', 'inventory', 'cost', 'issues']);
  });

  it('serves a custom view and a pinned view the same way, each with its own sections and layout', () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-agents', type: 'agents_table' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    setViewHiddenAll('ops', ['sec-cost']);
    draw(ops);
    expect(screen.getByRole('dialog', { name: 'Ops' })).toBeTruthy();
    expect(rows(ops)).toEqual(['sec-agents*', 'sec-cost']);
    cleanup();
    const pinned: ViewSpec = {
      id: 'ext-demo',
      name: 'Demo extension',
      description: '',
      category: 'extension',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'ext-demo-module', type: 'extension_module', extensionId: 'demo', title: 'Demo extension' }],
    } as ViewSpec;
    draw(pinned);
    expect(screen.getByRole('dialog', { name: accViewSectionsTitle('Demo extension') })).toBeTruthy();
    expect(rows(pinned)).toEqual(['ext-demo-module*']);
  });

  it('shows inline view name editing for custom views without altering default views', () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-agents', type: 'agents_table' }],
    });
    draw(ops);
    const titleInput = screen.getByLabelText(ACC_VIEW_RENAME_FIELD) as HTMLInputElement;
    expect(titleInput.value).toBe('Ops');
    const saveBtn = screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Whitespace-only trimmed name keeps Save disabled.
    fireEvent.change(titleInput, { target: { value: '   ' } });
    expect(saveBtn.disabled).toBe(true);

    // Valid name change enables Save; Cancel discards without mutating the view.
    fireEvent.change(titleInput, { target: { value: 'Ops renamed' } });
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(getViewById('ops')?.name).toBe('Ops');

    // Reopen, edit name, and Save commits the new custom view name.
    fireEvent.click(screen.getByTestId('reopen'));
    fireEvent.change(screen.getByLabelText(ACC_VIEW_RENAME_FIELD), { target: { value: 'Ops renamed' } });
    save();
    expect(getViewById('ops')?.name).toBe('Ops renamed');

    // Default views (e.g. All agents) do not show an editable view title input.
    cleanup();
    draw(builtin('agents'));
    expect(screen.getByRole('dialog', { name: accViewSectionsTitle('All agents') })).toBeTruthy();
    expect(screen.queryByLabelText(ACC_VIEW_RENAME_FIELD)).toBeNull();
  });
});
