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

// The custom-module composer in a section's Edit dialog: the add control opens it in place; its
// describe line sits in the control's own row, then three picks, then the module's real card with its edge dashed (not added
// yet), its title edited on the card and "Preview" at the title line's end, all with no frame around them; a sentence fills
// the picks and a note says
// what it could not use; the menus offer only pairs the fleet reports and charts that fit; Add puts the module in the list
// checked and Save stores both; a module row removes.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeFleetHubClient, createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { PlatformQueryProvider, createTestQueryWrapper } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import {
  BUILTIN_VIEWS,
  CUSTOM_MODULE_MEASURES,
  CustomModuleProvider,
  customModulesStore,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  saveCustomView,
  type ViewCardSpec,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import { ViewCanvas } from '../ViewCanvas.tsx';
import { pointer, press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { KeyMetricsDialog, type KeyMetricsEntry } from '../../metrics/index.ts';
import { CustomModuleLeaf, customModuleLeafId } from '../CustomModuleLeaf.tsx';
import { ADD_SLOT_PREVIEW_WORD, PREVIEW_EDGES } from '../../../ui/shared/addSlot.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import {
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CARD_MODAL_ADD_SUBMIT,
  ACC_CM_BY_OVERALL,
  ACC_CM_KIND_BAR,
  ACC_CM_KIND_DONUT,
  ACC_CM_KIND_KPI,
  ACC_CM_KIND_LINE,
  ACC_CM_KIND_TABLE,
  ACC_CUSTOM_MODULE_ADD,
  ACC_CUSTOM_MODULE_ADD_ACTION,
  ACC_CUSTOM_MODULE_CLEAR,
  ACC_CUSTOM_MODULE_DESCRIBE,
  ACC_CUSTOM_MODULE_DESCRIBE_PLACEHOLDER,
  ACC_CUSTOM_MODULE_PICK,
  ACC_CUSTOM_MODULE_TITLE_FIELD,
  ACC_CM_NOTE_UNKNOWN,
  ACC_KM_DIALOG_RESET,
  ACC_VIEW_SOURCE_AGENTS_LABEL,
  accCardAddedToast,
  accCustomModuleNoteChart,
  accSectionDeleteLabel,
  accInlineDeleteConfirmLabel,
  accSectionDeletedToast,
  accCustomModuleRemove,
  BUTTON_CANCEL,
  BUTTON_SAVE,
} from '../../../copy.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy: a section of two cards.
const T = { section: 'Cost & usage', spend: 'Spend', mtd: 'Month to date' };
const CATALOG: KeyMetricsEntry[] = [
  { key: 'spend', status: { id: 'acc-g2-spend', title: T.spend, value: '$600' } },
  { key: 'spend-mtd', status: { id: 'acc-g2-spend-mtd', title: T.mtd, value: '$1,850' } },
];

let seq = 0;
let scope = '';

const Host: React.FC<{ inView?: boolean; onSave?: (keys: string[]) => void; onClose?: () => void; catalog?: KeyMetricsEntry[]; shown?: string[] }> = ({
  inView = true,
  onSave,
  onClose,
  catalog = CATALOG,
  shown = ['spend', 'spend-mtd'],
}) => {
  const [open, setOpen] = useState(true);
  const dialog = (
    <KeyMetricsDialog
      id="km"
      open={open}
      onClose={() => {
        onClose?.();
        setOpen(false);
      }}
      catalog={catalog}
      shown={shown}
      defaults={['spend', 'spend-mtd']}
      onSave={onSave ?? (() => {})}
      dialogTitle={T.section}
      customModuleScope={scope}
      customModuleDefault="spend"
    />
  );
  return inView ? <CustomModuleProvider value={{ Leaf: CustomModuleLeaf }}>{dialog}</CustomModuleProvider> : dialog;
};

const draw = (props: React.ComponentProps<typeof Host> = {}) => {
  const Wrapper = createTestQueryWrapper(createFakeHubClient());
  return render(
    <ThemeProvider>
      <Wrapper>
        <Host {...props} />
      </Wrapper>
    </ThemeProvider>,
  );
};

const leafId = () => customModuleLeafId(scope);
const field = (part: string) => document.getElementById(`${leafId()}-${part}`)!;
const add = () => fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION }));
const preview = () => document.querySelector<HTMLElement>('#km-composer [data-custom-module-preview]');
const titleField = () => field('title') as HTMLInputElement;
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
const openField = async (part: string) => {
  await act(async () => field(part).focus());
  await press(document, 'ArrowDown', run);
};
/** The open menu's option names. */
const optionsOf = async (part: string) => {
  await openField(part);
  const names = screen.getAllByRole('option').map((o) => o.textContent?.replace(/check$/, '').trim() ?? '');
  await press(document, 'Escape', run);
  return names;
};
const pick = async (part: string, name: RegExp) => {
  await openField(part);
  await pointer(screen.getByRole('option', { name }), {}, run);
};

beforeEach(() => {
  seq += 1;
  scope = `acc.test.section${seq}`;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
  customModulesStore(scope).set([]);
});

describe('Add custom module: the streamlined inline composer', () => {
  it('renders directly inline under the predefined rows at rest with no collapsed button step and no duplicate default preview', () => {
    draw();
    expect([...document.querySelectorAll('#km [data-pick-option]')].map((r) => r.getAttribute('data-pick-option'))).toEqual([
      'spend',
      'spend-mtd',
    ]);
    for (const name of [ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_CUSTOM_MODULE_ADD })).toBeNull();
    const frame = screen.getByRole('group', { name: ACC_CUSTOM_MODULE_ADD });
    expect(frame.querySelector('[data-pick-order-composer-row]')!.contains(field('describe'))).toBe(true);
    expect(field('describe').tagName).toBe('INPUT');
    expect(field('describe').getAttribute('placeholder')).toBe(ACC_CUSTOM_MODULE_DESCRIBE_PLACEHOLDER);
    expect(screen.getByRole('textbox', { name: ACC_CUSTOM_MODULE_DESCRIBE })).toBe(field('describe'));
    // Idle: quiet Pick metric trigger sits at the end of the row; no unsolicited duplicate preview card shows yet.
    expect(screen.getByRole('combobox', { name: ACC_CUSTOM_MODULE_PICK })).toBeTruthy();
    expect(preview()).toBeNull();
    expect(frame.querySelector('[data-custom-module-picks]')).toBeNull();
  });

  it('draws no inline composer outside Home/views (no host)', () => {
    draw({ inView: false });
    expect(screen.queryByRole('group', { name: ACC_CUSTOM_MODULE_ADD })).toBeNull();
    expect(screen.queryByRole('textbox', { name: ACC_CUSTOM_MODULE_DESCRIBE })).toBeNull();
  });

  it('expands compact inline pickers and the dashed WYSIWYG preview card when the user picks a metric, with no container frame', async () => {
    draw();
    await settle();
    await pick('pick', /^Spend$/);
    const frame = screen.getByRole('group', { name: ACC_CUSTOM_MODULE_ADD });
    // No container around the composer; only the preview card draws dashed edges (`PREVIEW_EDGES`).
    expect([...frame.querySelectorAll('*')].filter((e) => /dashed/.test(e.getAttribute('class') ?? ''))).toEqual([]);
    const card = preview()!;
    expect(card).toBeTruthy();
    expect(card.className.split(' ')).toContain(PREVIEW_EDGES);
    expect(frame.querySelectorAll(`.${PREVIEW_EDGES}`)).toHaveLength(1);
    expect(card.querySelector("[class~='ring-[color:var(--acc-card-edge)]']")).toBeTruthy();
    const picks = frame.querySelector<HTMLElement>('[data-custom-module-picks]')!;
    expect(picks.className.split(' ')).toContain('mt-2.5');
    expect(card.className.split(' ')).toContain('mt-2.5');
    for (const part of [picks, card]) expect(part.className).not.toMatch(/\b(?:ps|px|ms|mx)-\d|\bborder\b|\bbg-|\bopacity-/);
    // "Preview" sits at the card's title line end after the editable title box.
    const word = card.querySelector<HTMLElement>('[data-custom-module-preview-word]')!;
    expect(word.textContent).toBe(ACC_ADD_SECTION_PREVIEW_LABEL);
    expect(word.className.split(' ')).toEqual(expect.arrayContaining(['ms-auto', ...ADD_SLOT_PREVIEW_WORD.split(' ')]));
    expect(titleField().compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Title edited directly on the card using `INLINE_TITLE_FIELD_BOX` + quiet edit glyph; duplicates take a number.
    expect(within(frame).queryByText('Title')).toBeNull();
    expect(card.contains(titleField())).toBe(true);
    expect(titleField().getAttribute('aria-label')).toBe(ACC_CUSTOM_MODULE_TITLE_FIELD);
    expect(titleField().placeholder).toBe(`${T.spend} 2`);
    expect(titleField().closest('[data-custom-module-title-box]')!.textContent).toContain('edit');
    expect(field('measure').textContent).toContain(T.spend);
    expect(field('breakdown').textContent).toContain(ACC_CM_BY_OVERALL);
    expect(card.querySelector('[data-acc-status-frame]')).toBeTruthy();
    expect(card.textContent).not.toMatch(/\d/);
    expect(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION })).toBeTruthy();
    expect(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_CLEAR })).toBeTruthy();
    expect(screen.getByRole('button', { name: BUTTON_SAVE })).toBeTruthy();
  });

  it('fills the compact inline picks from "spend by model": Spend, by Model, Bar, and the card follows', () => {
    draw();
    fireEvent.change(field('describe'), { target: { value: 'spend by model' } });
    expect(field('measure').textContent).toContain(T.spend);
    expect(field('breakdown').textContent).toContain('by Model');
    expect(field('kind').textContent).toContain(ACC_CM_KIND_BAR);
    expect(titleField().placeholder).toBe('Spend by model');
    expect(preview()?.getAttribute('data-custom-module-preview')).toBe('bar_breakdown');
  });

  it('offers only the data points and breakdowns the fleet reports, and omits the Chart picker when only one chart fits', async () => {
    draw();
    await settle();
    const measures = await optionsOf('pick');
    expect(measures).toEqual(CUSTOM_MODULE_MEASURES.map((m) => m.label));
    for (const p of ['Tool calls', 'Failed requests', 'Cache hit rate', 'Eval pass rate', 'Eval coverage', 'Avg tool latency']) {
      expect(measures).not.toContain(p);
    }
    await pick('pick', /Error rate/);
    expect(await optionsOf('kind')).toEqual([ACC_CM_KIND_KPI, ACC_CM_KIND_LINE]);
    expect(await optionsOf('breakdown')).toEqual([ACC_CM_BY_OVERALL, 'Agent', 'Environment']);
    await pick('breakdown', /Agent/);
    const grouped = await optionsOf('kind');
    expect(grouped).toEqual([ACC_CM_KIND_BAR, ACC_CM_KIND_TABLE]);
    expect(grouped).not.toContain(ACC_CM_KIND_DONUT);
    await pick('kind', /Table/);
    expect(preview()?.getAttribute('data-custom-module-preview')).toBe('table');
    // Active agents (Overall) fits Figure only: the redundant 1-option Chart dropdown is omitted.
    await pick('measure', /Active agents/);
    expect(document.getElementById(`${leafId()}-kind`)).toBeNull();
    expect(preview()?.getAttribute('data-custom-module-preview')).toBe('kpi');
  }, 30_000);

  it('says under the describe line what it could not use, without inventing a preview card for unknown words', () => {
    draw();
    const note = () => document.getElementById(`${leafId()}-describe-note`);
    expect(note()).toBeNull();
    // Unrecognized words while idle show the quiet note alone, no bogus preview card.
    fireEvent.change(field('describe'), { target: { value: 'show me how happy my customers are' } });
    expect(note()?.textContent).toBe(ACC_CM_NOTE_UNKNOWN);
    expect(preview()).toBeNull();
    // Unfitting chart names the fallback and shows the fitting preview.
    fireEvent.change(field('describe'), { target: { value: 'error rate by agent as a donut chart' } });
    expect(field('kind').textContent).toContain(ACC_CM_KIND_BAR);
    expect(note()?.textContent).toBe(accCustomModuleNoteChart(ACC_CM_KIND_DONUT, 'Error rate by agent', ACC_CM_KIND_BAR));
    expect(field('describe').getAttribute('aria-describedby')).toContain(`${leafId()}-describe-note`);
    expect(note()!.closest('[aria-live="polite"]')).toBeTruthy();
    expect(note()!.className.split(' ')).toContain('pt-2');
    expect(note()!.className).not.toMatch(/\bps-/);
    fireEvent.change(field('describe'), { target: { value: 'spend by model' } });
    expect(note()).toBeNull();
  });

  it('adds the module to the list’s draft under the title typed on the card, resets inline bar to idle, and stores both on Save', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    draw({ onSave, onClose });
    fireEvent.click(document.getElementById('km-spend-mtd')!);
    fireEvent.change(field('describe'), { target: { value: 'spend by model' } });
    fireEvent.change(titleField(), { target: { value: 'Model spend' } });
    add();
    // Not stored, not closed: the inline bar stays mounted and resets to idle ready for another module.
    expect(onClose).not.toHaveBeenCalled();
    expect(document.getElementById('km-composer')).toBeTruthy();
    expect(preview()).toBeNull();
    expect((field('describe') as HTMLInputElement).value).toBe('');
    expect(customModulesStore(scope).get()).toEqual([]);
    const options = [...document.querySelectorAll<HTMLElement>('#km [data-pick-option]')];
    expect(options.map((o) => (o.querySelector('input') as HTMLInputElement).checked)).toEqual([true, false, true]);
    const moduleRow = options[2]!;
    expect(moduleRow.getAttribute('data-pick-option')).toMatch(/^custom\.cm-model-spend-/);
    expect(moduleRow.textContent).toContain('Model spend');
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    const stored = customModulesStore(scope).get();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ metric: 'spend', groupBy: 'model', kind: 'bar_breakdown', title: 'Model spend' });
    expect(JSON.parse(window.localStorage.getItem(`${scope}.custom`) ?? '[]')).toHaveLength(1);
    expect(onSave).toHaveBeenCalledWith(['spend', `custom.${stored[0]!.id}`]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('commits an active inline preview directly on Save in one click without clicking Add first', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    draw({ onSave, onClose });
    fireEvent.change(field('describe'), { target: { value: 'tokens by model' } });
    expect(preview()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    const stored = customModulesStore(scope).get();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ metric: 'tokens', groupBy: 'model', kind: 'bar_breakdown', title: 'Tokens by model' });
    expect(onSave).toHaveBeenCalledWith(['spend', 'spend-mtd', `custom.${stored[0]!.id}`]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('adds on Enter in the describe line or the title, never saving the dialog', () => {
    const onSave = vi.fn();
    draw({ onSave });
    fireEvent.change(field('describe'), { target: { value: 'tokens by model' } });
    fireEvent.keyDown(field('describe'), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
    expect(document.querySelectorAll('#km [data-pick-option^="custom."]')).toHaveLength(1);
    fireEvent.change(field('describe'), { target: { value: 'requests by agent' } });
    fireEvent.change(titleField(), { target: { value: 'Second' } });
    fireEvent.keyDown(titleField(), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('#km [data-pick-option^="custom."]')].map((r) => r.textContent)).toEqual([
      expect.stringContaining('Tokens by model'),
      expect.stringContaining('Second'),
    ]);
  });

  it('drops an added module on Cancel: nothing stored, nothing saved', () => {
    const onSave = vi.fn();
    draw({ onSave });
    fireEvent.change(field('describe'), { target: { value: 'tokens by model' } });
    add();
    fireEvent.click(document.getElementById('km-cancel')!);
    expect(customModulesStore(scope).get()).toEqual([]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('clears the active draft on Clear back to idle with nothing added', () => {
    draw();
    fireEvent.change(field('describe'), { target: { value: 'tokens by model' } });
    expect(preview()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_CLEAR }));
    expect(preview()).toBeNull();
    expect((field('describe') as HTMLInputElement).value).toBe('');
    expect(document.querySelectorAll('#km [data-pick-option^="custom."]')).toHaveLength(0);
    expect(screen.getByRole('combobox', { name: ACC_CUSTOM_MODULE_PICK })).toBeTruthy();
  });

  it('removes a stored module from its row on Save, keeps it on Cancel, and numbers a second module of one title (UI review 12)', () => {
    const stored: ViewCardSpec = { id: 'cm-spend-1', kind: 'kpi', metric: 'spend', width: 'third', title: 'Spend by model' };
    customModulesStore(scope).set([stored]);
    const catalog: KeyMetricsEntry[] = [...CATALOG, { key: 'custom.cm-spend-1', status: { id: 'custom-cm-spend-1', title: 'Spend by model', value: '$600' } }];
    const shown = ['spend', 'spend-mtd', 'custom.cm-spend-1'];
    const first = draw({ catalog, shown });
    expect([...document.querySelectorAll('#km [data-pick-remove]')].map((b) => b.getAttribute('data-pick-remove'))).toEqual(['custom.cm-spend-1']);
    fireEvent.change(field('describe'), { target: { value: 'spend by model' } });
    expect(titleField().placeholder).toBe('Spend by model 2');
    fireEvent.click(document.getElementById('km-cancel')!);
    first.unmount();
    const second = draw({ catalog, shown });
    fireEvent.click(screen.getByRole('button', { name: accCustomModuleRemove('Spend by model') }));
    expect(document.querySelector('#km [data-pick-option="custom.cm-spend-1"]')).toBeNull();
    fireEvent.click(document.getElementById('km-cancel')!);
    expect(customModulesStore(scope).get()).toEqual([stored]);
    second.unmount();
    const onSave = vi.fn();
    draw({ catalog, shown, onSave });
    fireEvent.click(screen.getByRole('button', { name: accCustomModuleRemove('Spend by model') }));
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(customModulesStore(scope).get()).toEqual([]);
    expect(onSave).toHaveBeenCalledWith(['spend', 'spend-mtd']);
  });
});

// Inline editing with tail Ghost Card, CardConfigModal, and icon-only Cancel/Save bar on every customizing section (no header + button, no YAML, no Reset to default).
describe('Add custom module on every customizing section of a view', () => {
  const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;
  const renderCanvas = (view: ViewSpec) => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/']}>
            <ViewCanvas view={view} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
  };
  const editHasInlineGhostAndModal = async (editId: string, groupId: string) => {
    const edit = await waitFor(
      () => {
        const el = document.getElementById(editId);
        expect(el, editId).toBeTruthy();
        return el!;
      },
      { timeout: 15_000 },
    );
    // No separate header `+` Add module button: adding cards lives inside the section's Editing state (tail Ghost Card).
    expect(document.getElementById(editId.replace(/-edit$/, '-add-module')), `${editId} no add-module`).toBeNull();
    fireEvent.click(edit);
    await waitFor(() => expect(document.getElementById(`${groupId}-save`)).toBeTruthy(), { timeout: 5_000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.getElementById(`${groupId}-cancel`)).toBeTruthy();
    expect(document.getElementById(`${groupId}-yaml`)).toBeNull();
    expect(document.getElementById(`${groupId}-reset`)).toBeNull();
    expect(document.getElementById(editId.replace(/-edit$/, '-ghost-card'))).toBeTruthy();
    fireEvent.click(document.getElementById(`${groupId}-save`)!);
    await waitFor(() => expect(document.getElementById(`${groupId}-save`)).toBeNull(), { timeout: 5_000 });
  };

  beforeEach(() => {
    clearAgentsListCache();
    resetAccModeForTests();
    resetCustomViews();
    resetViewLayoutStoresForTests();
  });
  afterEach(() => resetCustomViews());

  it('on Fleet overview: Inventory & quality, Cost & usage, Active issues and Governance', async () => {
    renderCanvas(builtin('fleet'));
    for (const [id, groupId] of [
      ['acc-manager-home-inventory', 'inventory'],
      ['acc-manager-home-cost', 'cost'],
      ['acc-manager-home-issues', 'issues'],
      ['acc-manager-home-governance', 'governance'],
    ] as const) {
      await editHasInlineGhostAndModal(`${id}-edit`, groupId);
    }
  }, 60_000);

  const pickModalSelect = async (id: string, name: RegExp) => {
    const trigger = document.getElementById(id)!;
    await act(async () => trigger.focus());
    await press(document, 'ArrowDown', run);
    await pointer(screen.getByRole('option', { name }), {}, run);
  };

  it('adds a card inside Cost & usage via Edit -> tail Ghost Card with Undo toast, and Cancel reverts edits', async () => {
    renderCanvas(builtin('fleet'));
    const editBtn = await waitFor(
      () => {
        const el = document.getElementById('acc-manager-home-cost-edit');
        expect(el).toBeTruthy();
        return el!;
      },
      { timeout: 15_000 },
    );
    expect(document.getElementById('acc-manager-home-cost-add-module')).toBeNull();
    fireEvent.click(editBtn);
    const ghost = await waitFor(() => {
      const el = document.getElementById('acc-manager-home-cost-ghost-card');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(ghost);
    const modal = await waitFor(() => {
      const el = document.getElementById('acc-manager-home-cost-card-modal');
      expect(el).toBeTruthy();
      return el!;
    });
    await pickModalSelect('acc-manager-home-cost-card-modal-measure', /^Tokens$/);
    await pickModalSelect('acc-manager-home-cost-card-modal-breakdown', /^Model$/);
    expect(modal.querySelector('[data-card-config-preview]')).toBeTruthy();
    fireEvent.click(within(modal).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));
    await waitFor(() => expect(document.querySelector('#acc-home-group-cost [id^="custom-cm-tokens-by-model-"]')).toBeTruthy());
    const shown = toast.current();
    expect(shown?.message).toBe(accCardAddedToast('Tokens by model'));
    act(() => toast.act(shown!.key));
    await waitFor(() => expect(document.querySelector('#acc-home-group-cost [id^="custom-cm-tokens-by-model-"]')).toBeNull());
    toast.dismiss();
    fireEvent.click(document.getElementById('cost-save')!);
  }, 60_000);

  it('deletes the section from its header inline delete button, and the toast’s Undo puts it back', async () => {
    renderCanvas(builtin('fleet'));
    const del = await waitFor(
      () => {
        const el = document.querySelector<HTMLButtonElement>('#acc-home-group-cost [data-home-group-delete]');
        expect(el).toBeTruthy();
        return el!;
      },
      { timeout: 15_000 },
    );
    expect(del.getAttribute('aria-label')).toBe(accSectionDeleteLabel('Cost & usage'));
    fireEvent.click(del);
    expect(document.getElementById('acc-manager-home-cost-edit')).toBeTruthy();
    const confirm = await waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>('#acc-home-group-cost [data-inline-delete-confirm]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(confirm.getAttribute('aria-label')).toBe(accInlineDeleteConfirmLabel('Cost & usage'));
    fireEvent.click(confirm);
    await waitFor(() => expect(document.getElementById('acc-manager-home-cost-edit')).toBeNull());
    const shown = toast.current();
    expect(shown?.message).toBe(accSectionDeletedToast('Cost & usage'));
    act(() => toast.act(shown!.key));
    await waitFor(() => expect(document.getElementById('acc-manager-home-cost-edit')).toBeTruthy(), { timeout: 15_000 });
    toast.dismiss();
  }, 60_000);

  it('on a view with Builder Key metrics added: Key metrics', async () => {
    const view = saveCustomView({
      id: 'kpis-watch',
      name: 'KPIs watch',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'kpis', type: 'key_metrics', flavor: 'builder' }],
    });
    renderCanvas(view);
    await editHasInlineGhostAndModal('acc-home-kpis--kpis-watch--kpis-edit', 'kpis');
  }, 30_000);

  it('on a custom view’s board: inline Edit exposes the tail Ghost Card, and a card joins the board via CardConfigModal', async () => {
    const view = saveCustomView({
      id: 'spend-watch',
      name: 'Spend watch',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        {
          id: 'board-spend',
          type: 'board',
          title: 'Spend board',
          cards: [
            { id: 'card-spend', kind: 'kpi', metric: 'spend', width: 'third' },
            { id: 'card-tokens', kind: 'kpi', metric: 'tokens', width: 'third' },
          ],
        },
      ],
    });
    renderCanvas(view);
    const edit = await waitFor(
      () => {
        const el = document.getElementById('spend-watch-board-spend-edit');
        expect(el).toBeTruthy();
        return el!;
      },
      { timeout: 15_000 },
    );
    fireEvent.click(edit);
    const ghost = await waitFor(() => {
      const el = document.getElementById('spend-watch-board-spend-add-card');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(ghost);
    const modal = await waitFor(() => {
      const el = document.getElementById('spend-watch-board-spend-card-modal');
      expect(el).toBeTruthy();
      return el!;
    });
    await pickModalSelect('spend-watch-board-spend-card-modal-measure', /^Tokens$/);
    await pickModalSelect('spend-watch-board-spend-card-modal-breakdown', /^Model$/);
    fireEvent.click(within(modal).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));
    await waitFor(() => expect(document.querySelector('[id^="spend-watch-cm-tokens-by-model-"]')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelector('[id^="spend-watch-cm-tokens-by-model-"]')?.textContent).toContain('Tokens by model');
    customModulesStore('acc.views.board.spend-watch.board-spend').set([]);
  }, 60_000);

  it('on a board in a narrowed view, CardConfigModal preview shows the figure the stored card shows (code review M3)', async () => {
    const board = 'acc.views.board.spend-narrow.board-spend';
    const view = saveCustomView({
      id: 'spend-narrow',
      name: 'Spend, production',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'production', range: '1d' },
      sections: [{ id: 'board-spend', type: 'board', title: 'Spend board', cards: [{ id: 'card-tokens', kind: 'kpi', metric: 'tokens', width: 'third' }] }],
    });
    renderCanvas(view);
    const edit = await waitFor(
      () => {
        const el = document.getElementById('spend-narrow-board-spend-edit');
        expect(el).toBeTruthy();
        return el!;
      },
      { timeout: 15_000 },
    );
    fireEvent.click(edit);
    const ghost = await waitFor(() => {
      const el = document.getElementById('spend-narrow-board-spend-add-card');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(ghost);
    const modal = await waitFor(() => {
      const el = document.getElementById('spend-narrow-board-spend-card-modal');
      expect(el).toBeTruthy();
      return el!;
    });
    const composerCard = () => modal.querySelector<HTMLElement>('[data-card-config-preview]');
    const figureOf = (el: Element | null | undefined) => el?.querySelector('[data-acc-status-value], [data-acc-status-frame]')?.textContent?.match(/\d[\d.,]*\s*[KMB]?/)?.[0]?.trim() ?? null;
    await pickModalSelect('spend-narrow-board-spend-card-modal-source', new RegExp(`^${ACC_VIEW_SOURCE_AGENTS_LABEL}$`));
    const previewed = await waitFor(
      () => {
        const figure = figureOf(composerCard());
        expect(figure).toBeTruthy();
        return figure!;
      },
      { timeout: 15_000 },
    );
    fireEvent.click(within(modal).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));
    const stored = await waitFor(
      () => {
        const card = document.querySelector('[id^="spend-narrow-cm-active-agents-"]');
        const figure = card?.textContent?.replace('Active agents', '').replace('drag_indicator', '').match(/\d[\d.,]*\s*[KMB]?/)?.[0]?.trim() ?? null;
        expect(figure).toBeTruthy();
        return figure!;
      },
      { timeout: 15_000 },
    );
    expect(stored).toBe(previewed);
    customModulesStore(board).set([]);
  }, 60_000);
});
