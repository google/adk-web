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

// The add slot at the end of every view: the slot is a combobox field after the stack; a press, typing or an arrow opens the inline list
// (one flat list of the non-global blocks plus Custom section, no section headers or dividers, omitting Key metrics,
// Needs attention, and Custom section from YAML; an option on the page marked "Added"); no option is lit and
// nothing shows under the slot when the list opens; a lit option previews under the slot, solid, with
// dashed card edges and "Preview" at its title line's end, with no container; Enter or a press
// adds it last, in place on every view, with focus on its title and a toast whose Undo takes it out;
// a copy of a section the view shows takes the first free numbered name; Escape closes, then clears.
// The page side of deleting too: every section header has Delete, with its toast, its focus and its last-section rule.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import {
  BUILTIN_VIEWS,
  SECTION_BLOCKS,
  addViewSection,
  clearViewLayout,
  freeViewSectionTitle,
  getViewById,
  getViewSections,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  saveCustomView,
  setViewHidden,
  setViewOrder,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { pointer, press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/inputSource.ts';
import {
  ACC_ADD_SECTION_ADDED,
  ACC_ADD_SECTION_CUSTOM_OPTION,
  ACC_ADD_SECTION_LABEL,
  ACC_ADD_SECTION_LIST_LABEL,
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CARD_MODAL_ADD_SUBMIT,
  ACC_GHOST_CARD_SUBTITLE,
  ACC_GHOST_CARD_TITLE,
  ACC_CM_MEASURE_TOKENS,
  ACC_HOME_ATTENTION_TITLE,
  ACC_INLINE_ADD_DISCARD,
  ACC_INLINE_ADD_TRIGGER,
  ACC_KM_TITLE,
  ACC_PICK_AGENTS,
  ACC_SECTION_NAME_FIELD,
  ACC_VIEW_BUILTIN_BUILDER_NAME,
  ACC_VIEW_BUILTIN_MANAGER_NAME,
  ACC_VIEW_SECTION_COST,
  ACC_VIEW_SECTION_GOVERNANCE,
  accAddSectionNoMatch,
  accAddSectionOptionAdded,
  accEditBoardCards,
  accSectionDeleteLabel,
  accSectionAddedToast,
  accSectionDeletedToast,
} from '../../../copy.ts';
import { ADD_SLOT_PAGE, ADD_SLOT_PAGE_WIDTH, ADD_SLOT_PREVIEW_WORD, PREVIEW_EDGES } from '../../../ui/shared/addSlot.ts';
import { ViewCanvas } from '../ViewCanvas.tsx';
import { addSectionSlotId, revealTarget } from '../AddSectionSlot.tsx';
import { sectionLabel } from '../sectionRegistry.tsx';

vi.setConfig({ testTimeout: 30_000 });

const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderCanvas = (view: ViewSpec) => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/']}>
          <ViewCanvas view={view} />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const stackOrder = () =>
  [...document.querySelectorAll('[data-home-group-stack] > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'));
/**
 * The stack's order without Builder's own Agents: the sections these tests add and move. Agents is a section of Builder's
 * one stack, where it stays pinned in one sense only (no grip).
 */
const ownOrder = () => stackOrder().filter((id) => id !== 'agents');
/** Every section of the page in document order (the stack's and any outside it), previews aside. */
const pageSections = () =>
  [...document.querySelectorAll('section[data-home-group]')].filter((el) => !el.closest('[data-view-section-preview]')).map((el) => el.getAttribute('data-home-group'));
const slotOf = (viewId: string) => document.getElementById(`acc-view-${viewId}-add-section`);
const inputOf = (viewId: string) => document.getElementById(`acc-view-${viewId}-add-section-input`) as HTMLInputElement;
const list = () => screen.queryByRole('listbox', { name: ACC_ADD_SECTION_LIST_LABEL });
/** The slot's host: the slot, then the preview under it (no container), then the spacer. */
const hostOf = (viewId: string) => slotOf(viewId)!.closest<HTMLElement>('[data-add-section-host]')!;
const preview = (viewId: string) => hostOf(viewId).querySelector('[data-add-section-preview]');
const previewKey = (viewId: string) => preview(viewId)?.getAttribute('data-add-section-preview') ?? null;
const optionValues = () => [...document.querySelectorAll('[data-add-section-option]')].map((el) => el.getAttribute('data-add-section-option'));
const lit = () => document.querySelector('[data-add-section-option][data-highlighted]')?.getAttribute('data-add-section-option') ?? null;
/** The page's control: the owner's page class at the page's width (320px, centred in the column, its ink centred). */
const PAGE_SLOT = `${ADD_SLOT_PAGE} ${ADD_SLOT_PAGE_WIDTH}`;
const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

/**
 * A section's Delete, confirmed: the header's trash arms the inline delete confirmation, and its
 * Confirm deletes. A press on the trash alone deletes nothing.
 */
const confirmDelete = async (trigger: Element) => {
  fireEvent.click(trigger);
  const root = trigger.closest('[data-inline-delete]');
  if (!root) return;
  const confirm = await waitFor(() => {
    const el = root.querySelector('[data-inline-delete-confirm]');
    expect(el).toBeTruthy();
    return el!;
  });
  fireEvent.click(confirm);
};

/** The staged section preview mounted inline above the add slot before inline confirmation. */
const stagedSection = () => document.querySelector<HTMLElement>('[data-staged-section]');

/**
 * Confirms the staged section through its two-state `InlineConfirmAddButton`: a first press arms it (drawer opens),
 * and the Confirm disc commits the section to the view.
 */
const confirmStaged = async () => {
  const trigger = await waitFor(
    () => {
      const el = document.querySelector<HTMLButtonElement>('[data-staged-section] [data-inline-add-trigger]');
      expect(el).toBeTruthy();
      return el!;
    },
    { timeout: 15_000 },
  );
  fireEvent.click(trigger);
  const accept = await waitFor(() => {
    const el = document.querySelector<HTMLButtonElement>('[data-staged-section] [data-inline-add-accept]');
    expect(el).toBeTruthy();
    return el!;
  });
  fireEvent.click(accept);
};

/** Waits for the view's slot, then opens its list with a press on the slot (its glyph side, not the field). */
const openList = async (viewId: string) => {
  await waitFor(() => expect(slotOf(viewId)).toBeTruthy(), { timeout: 15_000 });
  fireEvent.mouseDown(slotOf(viewId)!);
  return waitFor(() => {
    const el = list();
    expect(el).toBeTruthy();
    return el!;
  });
};

beforeEach(() => {
  resetInputTracking();
  clearAgentsListCache();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
  toast.dismiss();
});

afterEach(() => {
  cleanup();
  toast.dismiss();
  for (const id of ['agents', 'fleet', 'ops']) clearViewLayout(id);
  resetCustomViews();
  window.localStorage.clear();
});

describe('the add slot', () => {
  it('ends the view with one add control: a combobox field, no heading, no tick, nothing at its end, after All agents’ Agents', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toContain('agents'), { timeout: 15_000 });
    const slot = await waitFor(() => {
      const el = slotOf('agents');
      expect(el).toBeTruthy();
      return el!;
    });
    // The owner's classes at the page's width, never restyled here: no dashes, no edge.
    expect(slot.className).toBe(PAGE_SLOT);
    expect(slot.className).not.toMatch(/dashed|\bborder\b/);
    const input = inputOf('agents');
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.placeholder).toBe(ACC_ADD_SECTION_LABEL);
    expect(input.getAttribute('aria-label')).toBe(ACC_ADD_SECTION_LABEL);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    // No heading, no button at its end, no grip, chevron or Edit.
    expect(slot.querySelector('h2, h3, button')).toBeNull();
    expect(screen.queryByRole('heading', { name: ACC_ADD_SECTION_LABEL })).toBeNull();
    // After the stack, never one of its sections: the rail reads `[data-home-group-stack] > section[data-home-group]`.
    expect(slot.closest('[data-home-group-stack]')).toBeNull();
    expect(slot.closest('section[data-home-group]')).toBeNull();
    const stack = document.querySelector('[data-home-group-stack]')!;
    expect(stack.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // In Builder it ends the page under the Agents section: no section follows it.
    await waitFor(() => expect(document.getElementById('acc-home-group-agents')).toBeTruthy());
    const agents = document.getElementById('acc-home-group-agents')!;
    expect(agents.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const after = [...document.querySelectorAll('section[data-home-group]')].filter((el) => slot.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after).toEqual([]);
  });

  it('ends a custom view too, and Manager', async () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-issues', type: 'issues' }],
    });
    renderCanvas(ops);
    await waitFor(() => expect(slotOf('ops')).toBeTruthy(), { timeout: 15_000 });
    cleanup();
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(slotOf('fleet')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelectorAll('[data-view-add-section]')).toHaveLength(1);
  });

  it('opens on a press, on typing and on an arrow key, never on focus alone; nothing is lit until hover, an arrow or typing', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(slotOf('agents')).toBeTruthy(), { timeout: 15_000 });
    const input = inputOf('agents');
    act(() => input.focus());
    fireEvent.focus(input);
    expect(list()).toBeNull();
    // A press opens it with no option lit and nothing under the control.
    fireEvent.mouseDown(slotOf('agents')!);
    await waitFor(() => expect(list()).toBeTruthy());
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(lit()).toBeNull();
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
    expect(preview('agents')).toBeNull();
    // Open, the control is the same 48px control (it never becomes a frame); an invisible spacer under it holds the room
    // the page needs to scroll; it goes on close.
    expect(slotOf('agents')!.className).toBe(PAGE_SLOT);
    expect(slotOf('agents')!.querySelector('[data-add-section-preview], [data-add-section-spacer]')).toBeNull();
    expect(hostOf('agents').lastElementChild?.hasAttribute('data-add-section-spacer')).toBe(true);
    // ArrowDown lights the first option, and its preview shows.
    key(input, 'ArrowDown');
    await waitFor(() => expect(lit()).toBe('agents_table'));
    expect(input.getAttribute('aria-activedescendant')).toBe(document.querySelector('[data-add-section-option="agents_table"]')!.id);
    await waitFor(() => expect(previewKey('agents')).toBe('agents_table'));
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    expect(slotOf('agents')!.className).toBe(PAGE_SLOT);
    expect(document.querySelector('[data-add-section-spacer]')).toBeNull();
    // ArrowDown on the closed field opens it on the first option; a reopening starts with nothing lit.
    key(input, 'ArrowDown');
    await waitFor(() => expect(list()).toBeTruthy());
    await waitFor(() => expect(lit()).toBe('agents_table'));
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    fireEvent.mouseDown(slotOf('agents')!);
    await waitFor(() => expect(list()).toBeTruthy());
    expect(lit()).toBeNull();
    expect(preview('agents')).toBeNull();
    // ArrowUp lights the last option.
    key(input, 'ArrowUp');
    await waitFor(() => expect(lit()).toBe('custom'));
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    // ArrowUp on the closed field opens it on the last option.
    key(input, 'ArrowUp');
    await waitFor(() => expect(list()).toBeTruthy());
    await waitFor(() => expect(lit()).toBe('custom'));
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    // Typing lights the first match, so Enter adds it.
    fireEvent.change(input, { target: { value: 'gov' } });
    await waitFor(() => expect(list()).toBeTruthy());
    expect(optionValues()).toEqual(['governance']);
    expect(lit()).toBe('governance');
    // A field typed back to empty lights none.
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(lit()).toBeNull());
  });

  it('Enter with no lit option adds nothing; the list stays open', async () => {
    renderCanvas(builtin('fleet'));
    await openList('fleet');
    const input = inputOf('fleet');
    expect(lit()).toBeNull();
    key(input, 'Enter');
    await new Promise((r) => setTimeout(r, 300));
    expect(list()).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({});
    expect(toast.current()).toBeNull();
  });

  it('lists building blocks and Custom section in one flat list with no sectioning, including Key metrics and omitting Needs attention and Custom section from YAML', async () => {
    // Authoritative catalog includes Key metrics and omits sidelined Needs attention.
    expect(SECTION_BLOCKS.map((b) => b.type)).toEqual(['agents_table', 'key_metrics', 'fleet_map', 'inventory', 'cost', 'issues', 'governance']);
    renderCanvas(builtin('agents'));
    const el = await openList('agents');
    // No section headers, no groups, no dividers inside the context menu.
    expect(within(el).queryAllByRole('group')).toEqual([]);
    expect(el.querySelectorAll('[role="separator"], [role="none"]')).toHaveLength(0);
    expect(el.textContent).not.toContain(ACC_VIEW_BUILTIN_BUILDER_NAME);
    expect(el.textContent).not.toContain(ACC_VIEW_BUILTIN_MANAGER_NAME);
    // Key metrics is available; sidelined Needs attention and Custom section from YAML are excluded.
    expect(optionValues()).toEqual(['agents_table', 'key_metrics', 'fleet_map', 'inventory', 'cost', 'issues', 'governance', 'custom']);
    expect(within(el).getByRole('option', { name: new RegExp(ACC_KM_TITLE, 'i') })).toBeTruthy();
    expect(within(el).queryByRole('option', { name: new RegExp(ACC_HOME_ATTENTION_TITLE, 'i') })).toBeNull();
    expect(within(el).queryByRole('option', { name: /yaml/i })).toBeNull();
    // All agents shows its own Agents section, so that option's name carries "added".
    expect(within(el).getByRole('option', { name: accAddSectionOptionAdded(ACC_PICK_AGENTS) })).toBeTruthy();
    expect(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST })).toBeTruthy();
    expect(optionValues().at(-1)).toBe('custom');
    expect(screen.getByRole('option', { name: ACC_ADD_SECTION_CUSTOM_OPTION })).toBeTruthy();
    // No extension: a pinned extension is a tab of its own.
    expect(optionValues().some((v) => v?.startsWith('ext:'))).toBe(false);
    const input = inputOf('agents');
    // Case aside filtering by option name; sidelined Needs attention and YAML match nothing.
    fireEvent.change(input, { target: { value: 'FLEET' } });
    expect(optionValues()).toEqual(['fleet_map']);
    expect(lit()).toBe('fleet_map');
    fireEvent.change(input, { target: { value: 'key' } });
    expect(optionValues()).toEqual(['key_metrics']);
    fireEvent.change(input, { target: { value: 'attention' } });
    expect(optionValues()).toEqual([]);
    fireEvent.change(input, { target: { value: 'yaml' } });
    expect(optionValues()).toEqual([]);
    // No match: one muted line that names the query, beside the listbox (which holds options only), and no preview, no "Preview" word.
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(optionValues()).toEqual([]);
    const empty = document.getElementById('acc-view-agents-add-section-empty')!;
    expect(empty.textContent).toBe(accAddSectionNoMatch('zzz'));
    expect(empty.closest('[role="listbox"]')).toBeNull();
    expect(preview('agents')).toBeNull();
    expect(hostOf('agents').textContent).not.toContain(ACC_ADD_SECTION_PREVIEW_LABEL);
    // A match brings the preview back.
    fireEvent.change(input, { target: { value: 'cost' } });
    await waitFor(() => expect(previewKey('agents')).toBe('cost'));
    await waitFor(() => expect(preview('agents')!.textContent).toContain(ACC_ADD_SECTION_PREVIEW_LABEL));
    expect(slotOf('agents')!.textContent).not.toContain(ACC_ADD_SECTION_PREVIEW_LABEL);
  });

  it('previews the lit option under the slot, follows the arrows and the pointer, and keeps it when the pointer leaves', async () => {
    renderCanvas(builtin('agents'));
    const el = await openList('agents');
    const input = inputOf('agents');
    expect(preview('agents')).toBeNull();
    key(input, 'ArrowDown');
    await waitFor(() => expect(previewKey('agents')).toBe('agents_table'));
    key(input, 'ArrowDown');
    await waitFor(() => expect(previewKey('agents')).toBe('key_metrics'));
    const governance = within(el).getByRole('option', { name: ACC_VIEW_SECTION_GOVERNANCE });
    fireEvent.pointerMove(governance);
    await waitFor(() => expect(previewKey('agents')).toBe('governance'));
    await waitFor(() => expect(within(preview('agents') as HTMLElement).getAllByRole('heading', { name: ACC_VIEW_SECTION_GOVERNANCE }).length).toBeGreaterThan(0));
    fireEvent.pointerLeave(el);
    fireEvent.mouseLeave(el);
    expect(previewKey('agents')).toBe('governance');
    // The preview is inert, adds no section to the stack, and takes no focus.
    expect(preview('agents')!.querySelector('[inert]')).toBeTruthy();
    // The Custom section option previews inline with two empty ghost card slots.
    fireEvent.pointerMove(within(el).getByRole('option', { name: ACC_ADD_SECTION_CUSTOM_OPTION }));
    await waitFor(() => expect(previewKey('agents')).toBe('custom'));
    await waitFor(() => expect(preview('agents')!.textContent).toContain(ACC_GHOST_CARD_TITLE));
    expect(preview('agents')!.querySelectorAll('[data-section-ghost-card]').length).toBe(2);
    expect(document.activeElement).toBe(input);
  });

  it('draws the preview solid with no container: dashed card edges and "Preview" at its title line’s end (round 4, words 3 and 4)', async () => {
    renderCanvas(builtin('agents'));
    const el = await openList('agents');
    fireEvent.pointerMove(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST }));
    await waitFor(() => expect(previewKey('agents')).toBe('cost'));
    const shown = await waitFor(() => {
      const section = preview('agents')!.querySelector<HTMLElement>('[data-add-section-preview-layer="incoming"] section[data-sdk-pattern="section-header"]');
      expect(section).toBeTruthy();
      return section!;
    });
    // The control is the same in every state; the preview is its sibling, never inside it.
    expect(slotOf('agents')!.className).toBe(PAGE_SLOT);
    expect(slotOf('agents')!.contains(shown)).toBe(false);
    // No outline, dashes, fill, corner or shadow around the preview: on its host, its layers and the inert picture. The
    // picture carries the owner's mark of what is not added yet, which dashes its cards (CSS).
    const picture = preview('agents')!.querySelector<HTMLElement>('[data-add-section-preview-layer="incoming"] [data-view-section-preview]')!;
    expect(picture.className.split(/\s+/)).toContain(PREVIEW_EDGES);
    expect(picture.hasAttribute('data-preview-solid')).toBe(false);
    const around = [preview('agents')!, ...preview('agents')!.querySelectorAll('[data-add-section-preview-layer], [data-view-section-preview]')];
    for (const node of around) expect(node.className, 'no container around a preview').not.toMatch(/\b(border|outline|bg-|shadow|rounded)/);
    // Solid: no opacity anywhere on the section (word 3: "I don't like the opacity treatment").
    for (const node of [shown, ...shown.querySelectorAll('*')]) expect(node.getAttribute('class') ?? '').not.toMatch(/(^|\s)!?opacity-60\b/);
    expect(shown.hasAttribute('data-sdk-ghost')).toBe(false);
    // "Preview" beside the title on the left, Body S muted, one line.
    const title = within(shown).getByRole('heading', { name: ACC_VIEW_SECTION_COST });
    const mark = shown.querySelector('[data-sdk-part="section-header-mark"]')!;
    expect(mark.textContent).toBe(ACC_ADD_SECTION_PREVIEW_LABEL);
    expect(mark.parentElement).toBe(title.parentElement);
    expect(mark.parentElement!.getAttribute('data-sdk-part')).toBe('section-header-lead');
    expect(mark.parentElement!.lastElementChild).toBe(mark);
    for (const t of ADD_SLOT_PREVIEW_WORD.split(/\s+/)) expect(mark.className.split(/\s+/)).toContain(t);
  });

  it('ends an option whose section type the view shows with "Added"; the mark follows an add, its Undo and a hidden section', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    const el = await openList('agents');
    const added = () => [...document.querySelectorAll('[data-add-section-option][data-add-section-added]')].map((o) => o.getAttribute('data-add-section-option'));
    // All agents starts with Agents alone (Key metrics lives in Fleet overview; Needs attention is sidelined).
    await waitFor(() => expect(added()).toEqual(['agents_table']));
    const cost = within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST });
    expect(cost.textContent).not.toContain(ACC_ADD_SECTION_ADDED);
    // An option can be chosen: Cost stages inline, and inline confirmation adds it so the list marks it "Added".
    fireEvent.click(cost);
    await waitFor(() => expect(stagedSection()).toBeTruthy());
    expect(stackOrder()).toEqual(['agents']);
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toEqual(['agents', 'cost']), { timeout: 15_000 });
    await openList('agents');
    await waitFor(() => expect(added()).toEqual(['agents_table', 'cost']));
    expect(screen.getByRole('option', { name: accAddSectionOptionAdded(ACC_VIEW_SECTION_COST) })).toBeTruthy();
    key(inputOf('agents'), 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    // Undo takes the section out: the mark goes.
    act(() => toast.act(toast.current()!.key));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']));
    await openList('agents');
    await waitFor(() => expect(added()).not.toContain('cost'));
    // A hidden section does not count.
    act(() => {
      addViewSection('agents', { id: 'cost', type: 'cost' });
      setViewHidden('agents', 'cost', true);
    });
    await waitFor(() => expect(added()).toEqual(['agents_table']));
  });

  it('keeps Needs attention out of the list while exposing Key metrics as an addable section', async () => {
    const quiet = saveCustomView({
      id: 'quiet',
      name: 'Quiet',
      description: '',
      category: 'custom',
      scope: { agents: ['no-such-agent'], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-issues', type: 'issues' },
      ],
    });
    renderCanvas(quiet);
    await waitFor(() => expect(stackOrder()).toContain('sec-issues'), { timeout: 15_000 });
    await openList('quiet');
    expect(document.querySelector('[data-add-section-option="needs_attention"]')).toBeNull();
    expect(document.querySelector('[data-add-section-option="key_metrics"]')).toBeTruthy();
    expect(document.querySelector('[data-add-section-option="issues"]')!.hasAttribute('data-add-section-added')).toBe(true);
  });

  it('keeps at most two previews mounted while the pointer runs down the list, each under ids of its own option', async () => {
    renderCanvas(builtin('agents'));
    const el = await openList('agents');
    let most = 0;
    for (const option of within(el).getAllByRole('option')) {
      fireEvent.pointerMove(option);
      most = Math.max(most, hostOf('agents').querySelectorAll('[data-add-section-preview-layer]').length);
      const ids = [...hostOf('agents').querySelectorAll('[id]')].map((e) => e.id);
      expect(ids.filter((id, i) => ids.indexOf(id) !== i), 'no id twice in the preview').toEqual([]);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(2);
    await waitFor(() => expect(hostOf('agents').querySelectorAll('[data-add-section-preview-layer]')).toHaveLength(1));
    fireEvent.pointerMove(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST }));
    await waitFor(() => expect(document.getElementById('acc-view-agents-add-section-preview-cost')).toBeTruthy());
  });

  it('puts the slot where the whole list fits above it, keeps 280px under its row, and never above 45% (revealTarget)', () => {
    // 1440x900 (scroller 847) and 1512x982 (scroller 929): the 488px list fits, 8px from the top and the slot.
    expect(revealTarget(847, 488)).toBe(504);
    expect(revealTarget(929, 488)).toBe(504);
    // 390x844 (scroller 791): 280px under the 48px row wins, and the list scrolls inside.
    expect(revealTarget(791, 488)).toBe(791 - 48 - 280);
    // A short list never puts the slot above 45% of the scroller.
    expect(revealTarget(900, 100)).toBe(405);
  });

  it('previews Agents under ids of its own, never duplicating the live Agents section ids', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    await openList('agents');
    key(inputOf('agents'), 'ArrowDown');
    await waitFor(() => expect(previewKey('agents')).toBe('agents_table'));
    await waitFor(() => expect(preview('agents')!.querySelector('[data-view-section-preview]')).toBeTruthy(), { timeout: 15_000 });
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('Enter stages the lit section with Ghost Card and inline confirmation; Confirm adds it last, stored; focus lands on its title; Undo takes it out', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    await openList('agents');
    const input = inputOf('agents');
    fireEvent.change(input, { target: { value: 'cost' } });
    expect(lit()).toBe('cost');
    key(input, 'Enter');
    // Staged inline with Ghost Card, inline name field (no edit glyph), "Preview" next to the name, no YAML button, and two-state inline confirm (nothing added yet).
    const staged = await waitFor(() => {
      const el = stagedSection();
      expect(el).toBeTruthy();
      return el!;
    });
    expect(list()).toBeNull();
    expect(inputOf('agents').value).toBe('');
    expect(staged.className.split(/\s+/)).toContain(PREVIEW_EDGES);
    const stagedLead = staged.querySelector('[data-sdk-part="section-header-lead"]')!;
    const stagedMark = staged.querySelector('[data-preview-word]')!;
    expect(stagedMark.textContent).toBe(ACC_ADD_SECTION_PREVIEW_LABEL);
    expect(stagedMark.parentElement).toBe(stagedLead);
    expect(staged.querySelector('[data-sdk-part="section-header-actions"] [data-preview-word]')).toBeNull();
    expect(staged.querySelector('[data-section-ghost-card]')).toBeTruthy();
    expect(within(staged).getByRole('textbox', { name: ACC_SECTION_NAME_FIELD })).toBeTruthy();
    expect(staged.querySelector('[data-section-name-glyph]')).toBeNull();
    expect(staged.querySelector('[id$="-staged-yaml"]')).toBeNull();
    expect(staged.querySelector('[id$="-staged-discard"]')).toBeTruthy();
    expect(stackOrder()).toEqual(['agents']);
    expect(toast.current()).toBeNull();

    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toEqual(['agents', 'cost']), { timeout: 15_000 });
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({ agents: [{ id: 'cost', type: 'cost' }] });
    // A section like the others: it folds, it moves, it has Delete.
    const added = document.getElementById('acc-home-group-cost')!;
    expect(added.querySelector('[data-home-group-toggle]')).toBeTruthy();
    expect(added.querySelector('[data-home-group-grip]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-title'));
    // No preview or staged section stays behind once the section stands.
    expect(preview('agents')).toBeNull();
    expect(stagedSection()).toBeNull();
    const shown = toast.current();
    expect(shown?.message).toBe(accSectionAddedToast(ACC_VIEW_SECTION_COST));
    act(() => toast.act(shown!.key));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']));
    expect(window.localStorage.getItem('acc.views.added.v1')).toBeNull();
  });

  it('in place, confirming the staged section turns it solid first (dashes to solid, "Preview" out), then the section is added and takes its place', async () => {
    const fakeAnimation = () =>
      ({ finished: Promise.resolve(), cancel: () => undefined, finish: () => undefined, playState: 'finished' }) as unknown as Animation;
    Object.defineProperty(Element.prototype, 'animate', { value: vi.fn(fakeAnimation), configurable: true, writable: true });
    try {
      renderCanvas(builtin('fleet'));
      await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
      await openList('fleet');
      const input = inputOf('fleet');
      fireEvent.change(input, { target: { value: 'cost' } });
      await waitFor(() => expect(previewKey('fleet')).toBe('cost'));
      const picture = () => preview('fleet')?.querySelector<HTMLElement>('[data-view-section-preview]') ?? null;
      await waitFor(() => expect(picture()?.querySelector('[data-preview-word]')).toBeTruthy());
      // Manager shows a Cost & usage already: the preview shows the copy's numbered name.
      expect(picture()!.querySelector('h2')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 2`);
      key(input, 'Enter');
      await waitFor(() => expect(list()).toBeNull());
      const staged = await waitFor(() => {
        const el = stagedSection();
        expect(el).toBeTruthy();
        return el!;
      });
      expect((within(staged).getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement).value).toBe(`${ACC_VIEW_SECTION_COST} 2`);
      expect(stackOrder()).not.toContain('cost-2');
      expect(toast.current()).toBeNull();

      // Confirm turns the staged section solid first; nothing is added until the word's fade ends.
      await confirmStaged();
      await waitFor(() => expect(stagedSection()?.hasAttribute('data-preview-solid')).toBe(true));
      expect(stackOrder()).not.toContain('cost-2');
      expect(toast.current()).toBeNull();

      fireEvent.transitionEnd(stagedSection()!.querySelector('[data-preview-word]')!, { propertyName: 'opacity' });
      await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
      await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-2-title'));
      await waitFor(() => expect(stagedSection()).toBeNull());
      // The title the staged section showed is the section's: nothing changes at the hand-over, and the toast says it.
      expect(document.getElementById('acc-home-group-cost-2-title')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 2`);
      expect(toast.current()?.message).toBe(accSectionAddedToast(`${ACC_VIEW_SECTION_COST} 2`));
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it('backing out of inline confirm keeps the staged section open, and Discard removes it without adding', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
    await openList('fleet');
    fireEvent.change(inputOf('fleet'), { target: { value: 'cost' } });
    key(inputOf('fleet'), 'Enter');
    const staged = await waitFor(() => {
      const el = stagedSection();
      expect(el).toBeTruthy();
      return el!;
    });
    // Arm the two-state confirmation, then click Back out: section stays staged, nothing committed.
    const trigger = staged.querySelector<HTMLButtonElement>('[data-inline-add-trigger]')!;
    fireEvent.click(trigger);
    const backOut = await waitFor(() => {
      const el = staged.querySelector<HTMLButtonElement>('[data-inline-add-back-out]');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(backOut);
    expect(stagedSection()).toBeTruthy();
    expect(stackOrder()).not.toContain('cost-2');
    expect(toast.current()).toBeNull();
    // Discard removes the staged section cleanly with nothing stored.
    fireEvent.click(staged.querySelector<HTMLButtonElement>('[id$="-staged-discard"]')!);
    await waitFor(() => expect(stagedSection()).toBeNull());
    expect(stackOrder()).not.toContain('cost-2');
    expect(window.localStorage.getItem('acc.views.added.v1')).toBeNull();
  });

  it('shows "Confirm adding section" and "Discard" hover tooltips on the staged section actions', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
    await openList('fleet');
    fireEvent.change(inputOf('fleet'), { target: { value: 'cost' } });
    key(inputOf('fleet'), 'Enter');
    const staged = await waitFor(() => {
      const el = stagedSection();
      expect(el).toBeTruthy();
      return el!;
    });

    const confirmBtn = staged.querySelector<HTMLButtonElement>('[data-inline-add-trigger]')!;
    const discardBtn = staged.querySelector<HTMLButtonElement>('[id$="-staged-discard"]')!;
    expect(confirmBtn.getAttribute('title')).toBeNull();
    expect(discardBtn.getAttribute('title')).toBeNull();

    fireEvent.mouseEnter(confirmBtn);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(ACC_INLINE_ADD_TRIGGER));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Confirm adding section');
    fireEvent.mouseLeave(confirmBtn);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')).toBeNull());

    fireEvent.mouseEnter(discardBtn);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(ACC_INLINE_ADD_DISCARD));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Discard');
    fireEvent.mouseLeave(discardBtn);
  });

  it('inline rename on a staged section works without an edit icon or YAML button and carries over 1:1 on confirmation', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
    await openList('fleet');
    fireEvent.change(inputOf('fleet'), { target: { value: 'cost' } });
    key(inputOf('fleet'), 'Enter');
    const staged = await waitFor(() => {
      const el = stagedSection();
      expect(el).toBeTruthy();
      return el!;
    });
    expect(staged.querySelector('[id$="-staged-yaml"]')).toBeNull();
    expect(staged.querySelector('[data-section-name-glyph]')).toBeNull();
    const nameInput = within(staged).getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;
    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, { target: { value: 'Regional spend' } });
    fireEvent.keyDown(nameInput, { key: 'Enter' });

    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    expect(document.getElementById('acc-home-group-cost-2-title')?.textContent).toBe('Regional spend');
    expect(toast.current()?.message).toBe(accSectionAddedToast('Regional spend'));
  });

  it('filters out legacy needs_attention sections persisted in custom view specs', async () => {
    window.localStorage.setItem(
      'acc.views.v1',
      JSON.stringify([
        {
          id: 'quiet',
          name: 'Quiet',
          description: '',
          category: 'custom',
          scope: { agents: [], env: 'all', range: '7d' },
          sections: [
            { id: 'sec-issues', type: 'issues' },
            { id: 'sec-attention', type: 'needs_attention' },
          ],
        },
      ]),
    );
    resetCustomViews();
    const quiet = saveCustomView({
      id: 'quiet-check',
      name: 'Quiet Check',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-issues', type: 'issues' }],
    });
    expect(getViewSections(quiet.id).map((s) => s.id)).toEqual(['sec-issues']);
  });

  // An add still waiting for its solid hand-over when the control unmounts (a tab change) adds
  // and announces from the unmount, but records no landing: the next visit shows no old preview, no hidden control, and
  // no moved section.
  it('an add flushed by the unmount records no landing that replays on the next visit', async () => {
    const fakeAnimation = () =>
      ({ finished: Promise.resolve(), cancel: () => undefined, finish: () => undefined, playState: 'finished' }) as unknown as Animation;
    Object.defineProperty(Element.prototype, 'animate', { value: vi.fn(fakeAnimation), configurable: true, writable: true });
    try {
      const first = renderCanvas(builtin('fleet'));
      await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
      await openList('fleet');
      const input = inputOf('fleet');
      fireEvent.change(input, { target: { value: 'cost' } });
      await waitFor(() => expect(previewKey('fleet')).toBe('cost'));
      key(input, 'Enter');
      await waitFor(() => expect(stagedSection()).toBeTruthy());
      await confirmStaged();
      await waitFor(() => expect(stagedSection()?.hasAttribute('data-preview-solid')).toBe(true));
      expect(stackOrder()).not.toContain('cost-2');
      // The person changes tabs inside the hand-over: the add runs from the unmount.
      first.unmount();
      expect(getViewSections('fleet').map((s) => s.id)).toContain('cost-2');
      // Watch every frame of the next visit: a replayed landing draws the old preview, or a hidden control, for a moment.
      const seen = { preview: false, hidden: false };
      const watch = new MutationObserver(() => {
        if (document.querySelector('[data-add-section-preview]')) seen.preview = true;
        if (slotOf('fleet')?.style.opacity === '0') seen.hidden = true;
      });
      watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-add-section-preview'] });
      renderCanvas(builtin('fleet'));
      await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
      await waitFor(() => expect(slotOf('fleet')).toBeTruthy());
      expect(preview('fleet')).toBeNull();
      expect(slotOf('fleet')!.style.opacity).toBe('');
      await new Promise((r) => setTimeout(r, 100));
      expect(document.getElementById('acc-home-group-cost-2')!.style.transform).toBe('');
      expect(slotOf('fleet')!.closest('[data-add-section-host]')!.getAttribute('style') ?? '').not.toMatch(/translate/);
      watch.disconnect();
      expect(seen).toEqual({ preview: false, hidden: false });
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it('on All agents adds in place after the Agents section: the page’s last section, the slot under it; Undo never focuses the slot', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    await openList('agents');
    const input = inputOf('agents');
    fireEvent.change(input, { target: { value: 'cost' } });
    key(input, 'Enter');
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toEqual(['agents', 'cost']), { timeout: 15_000 });
    expect(pageSections()).toEqual(['agents', 'cost']);
    const added = document.getElementById('acc-home-group-cost')!;
    expect(added.compareDocumentPosition(slotOf('agents')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(preview('agents')).toBeNull());
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-title'));
    const shown = toast.current();
    act(() => toast.act(shown!.key));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']));
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-agents-title'));
    expect(document.activeElement?.id).not.toBe(`${addSectionSlotId('agents')}-input`);
  });

  it('a press stages and inline confirm adds too; adding a second copy of an existing section stores the first free numbered name', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toContain('agents'), { timeout: 15_000 });
    const el = await openList('agents');
    fireEvent.click(within(el).getByRole('option', { name: accAddSectionOptionAdded(ACC_PICK_AGENTS) }));
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toContain('agents-2'), { timeout: 15_000 });
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({
      agents: [{ id: 'agents-2', type: 'agents_table', title: `${ACC_PICK_AGENTS} 2` }],
    });
  });

  it('appends after the person reordered the view: last, not after its spec neighbour', async () => {
    addViewSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    addViewSection('agents', { id: 'issues', type: 'issues' });
    setViewOrder('agents', ['issues', 'kpis', 'agents'], ['agents', 'kpis', 'issues']);
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(ownOrder()).toEqual(['issues', 'kpis']), { timeout: 15_000 });
    const el = await openList('agents');
    fireEvent.click(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST }));
    await confirmStaged();
    await waitFor(() => expect(ownOrder()).toEqual(['issues', 'kpis', 'cost']), { timeout: 15_000 });
    // Builder's own Agents stays, and the added section is the page's last.
    expect(document.getElementById('acc-home-group-agents')).toBeTruthy();
    expect(pageSections().at(-1)).toBe('cost');
  });

  it('adds to a custom view’s own spec', async () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-issues', type: 'issues' }],
    });
    renderCanvas(ops);
    const el = await openList('ops');
    fireEvent.click(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST }));
    await confirmStaged();
    await waitFor(() => expect(getViewById('ops')?.sections.map((s) => s.id)).toEqual(['sec-issues', 'cost']));
    expect(window.localStorage.getItem('acc.views.added.v1')).toBeNull();
  });

  it('Escape closes the list and the preview, a second Escape clears the text; a press outside closes too', async () => {
    renderCanvas(builtin('agents'));
    await openList('agents');
    const input = inputOf('agents');
    fireEvent.change(input, { target: { value: 'fleet' } });
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    expect(preview('agents')).toBeNull();
    expect(input.value).toBe('fleet');
    key(input, 'Escape');
    expect(input.value).toBe('');
    await openList('agents');
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(list()).toBeNull());
    // Nothing was added.
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents']);
  });

  // At 390px, a list that scrolls was a tab stop, and Tab from it left focus on the page's body with
  // the list still open. The list is never a tab stop, and Tab from the field closes it, wherever focus goes next.
  it('Tab from the field closes the list, and the list is never a tab stop', async () => {
    renderCanvas(builtin('agents'));
    const el = await openList('agents');
    expect(el.getAttribute('tabindex')).toBe('-1');
    for (const option of el.querySelectorAll('[role="option"]')) expect(option.getAttribute('tabindex')).toBe('-1');
    key(inputOf('agents'), 'Tab');
    await waitFor(() => expect(list()).toBeNull());
    expect(preview('agents')).toBeNull();
    expect(getViewSections('agents').map((s) => s.id)).toEqual(['agents']);
  });

  it('Custom section stages inline with Ghost Card, CardConfigModal, YAML, and inline confirmation; adds to view and edits inline', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder().length).toBeGreaterThan(0), { timeout: 15_000 });
    const before = stackOrder();
    const el = await openList('agents');
    fireEvent.click(within(el).getByRole('option', { name: ACC_ADD_SECTION_CUSTOM_OPTION }));

    const staged = await waitFor(() => {
      const node = stagedSection();
      expect(node).toBeTruthy();
      return node!;
    });
    expect(list()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/');
    expect(staged.getAttribute('data-staged-section-type')).toBe('board');
    expect(staged.textContent).toContain(ACC_GHOST_CARD_TITLE);
    expect(staged.textContent).toContain(ACC_GHOST_CARD_SUBTITLE);
    expect(staged.querySelectorAll('[data-section-ghost-card]').length).toBe(2);
    expect(staged.textContent).toContain(ACC_ADD_SECTION_PREVIEW_LABEL);

    // Rename the custom section right in the staged header.
    const nameInput = within(staged).getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Ops health' } });

    // Add a card to the staged section via its tail Ghost Card -> CardConfigModal.
    const ghost = staged.querySelector<HTMLButtonElement>('[data-section-ghost-card]')!;
    expect(ghost).toBeTruthy();
    fireEvent.click(ghost);
    const modal = await screen.findByRole('dialog');
    const runStep = (step: () => Promise<void>) => act(step);
    const pickSelect = async (suffix: 'measure' | 'breakdown', name: RegExp) => {
      const trigger = modal.querySelector<HTMLElement>(`[id$="-${suffix}"]`)!;
      await act(async () => trigger.focus());
      await press(document, 'ArrowDown', runStep);
      await pointer(screen.getByRole('option', { name }), {}, runStep);
    };
    await pickSelect('measure', /^Tokens$/);
    await pickSelect('breakdown', /^Model$/);
    fireEvent.click(within(modal).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));
    await waitFor(() => expect(stagedSection()?.textContent).toContain(`${ACC_CM_MEASURE_TOKENS} by model`));

    // Confirm inline: section lands at the bottom of the view with toast + persisted sources & cards.
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toEqual([...before, 'custom-section']), { timeout: 15_000 });
    expect(toast.current()?.message).toBe(accSectionAddedToast('Ops health'));
    const addedSpec = getViewSections('agents').find((s) => s.id === 'custom-section');
    expect(addedSpec?.type).toBe('board');
    if (addedSpec?.type === 'board') {
      expect(addedSpec.reported).toBe(true);
      expect(addedSpec.title).toBe('Ops health');
      expect(addedSpec.cards.some((c) => c.title === `${ACC_CM_MEASURE_TOKENS} by model`)).toBe(true);
    }

    // Re-entering Edit on the added custom section edits inline with no modal.
    const editBtn = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>(`#acc-home-group-custom-section button[aria-label="${accEditBoardCards('Ops health')}"]`);
      expect(btn).toBeTruthy();
      return btn!;
    });
    fireEvent.click(editBtn);
    const editName = await waitFor(() => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(editName, { target: { value: 'Signals & cost' } });
    fireEvent.click(document.getElementById('custom-section-save')!);
    await waitFor(() => expect(document.getElementById('acc-home-group-custom-section-title')?.textContent).toBe('Signals & cost'));
  });
});

describe('Enter chooses only from the open list (code review H1)', () => {
  const added = () => JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}') as Record<string, unknown[]>;

  it('Escape, then Enter on the closed field, opens the list and adds nothing', async () => {
    renderCanvas(builtin('fleet'));
    await openList('fleet');
    const input = inputOf('fleet');
    fireEvent.change(input, { target: { value: 'cost' } });
    key(input, 'Escape');
    await waitFor(() => expect(list()).toBeNull());
    // The highlight went with the list: nothing is chosen on the closed field.
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
    key(input, 'Enter');
    await waitFor(() => expect(list()).toBeTruthy());
    expect(added()).toEqual({});
    expect(toast.current()).toBeNull();
  });

  it('after an add, Enter on the cleared field adds nothing', async () => {
    renderCanvas(builtin('fleet'));
    await openList('fleet');
    const input = inputOf('fleet');
    fireEvent.change(input, { target: { value: 'cost' } });
    key(input, 'Enter');
    await confirmStaged();
    await waitFor(() => expect(added().fleet).toHaveLength(1), { timeout: 15_000 });
    await waitFor(() => expect(list()).toBeNull());
    act(() => inputOf('fleet').focus());
    key(inputOf('fleet'), 'Enter');
    await waitFor(() => expect(list()).toBeTruthy());
    expect(added().fleet).toHaveLength(1);
  });

  it('pointer delete resets focus instead of focusing the add slot; focusing the slot and pressing Enter opens the list without adding', async () => {
    addViewSection('fleet', { id: 'cost-2', type: 'cost' });
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    await confirmDelete(document.querySelector('#acc-home-group-cost-2 [data-home-group-delete]')!);
    await waitFor(() => expect(stackOrder()).not.toContain('cost-2'));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement?.id).not.toBe('acc-view-fleet-add-section-input');
    act(() => inputOf('fleet').focus());
    key(inputOf('fleet'), 'Enter');
    await waitFor(() => expect(list()).toBeTruthy());
    expect(getViewSections('fleet').map((s) => s.id)).not.toContain('cost-2');
    expect(added()).toEqual({});
  });
});

describe('Delete on a section header (item 9)', () => {
  it('deletes an added section with one toast; Undo puts it back; pointer delete resets focus instead of focusing the add slot', async () => {
    addViewSection('fleet', { id: 'cost-2', type: 'cost' });
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    // In the run: after the section's own actions, before Move.
    const end = document.querySelector('#acc-home-group-cost [data-home-group-end]')!;
    const del = end.querySelector<HTMLButtonElement>('[data-home-group-delete]')!;
    expect(del.getAttribute('aria-label')).toBe(accSectionDeleteLabel(ACC_VIEW_SECTION_COST));
    expect(del.compareDocumentPosition(end.querySelector('[data-home-group-grip]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A spec section is hidden, and pointer delete resets focus to document.body.
    await confirmDelete(del);
    await waitFor(() => expect(stackOrder()).not.toContain('cost'));
    expect(toast.current()?.message).toBe(accSectionDeletedToast(ACC_VIEW_SECTION_COST));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
    act(() => toast.act(toast.current()!.key));
    await waitFor(() => expect(stackOrder()).toContain('cost'));
    // The last section: pointer delete resets focus to document.body (never the add slot). An added section leaves the store.
    await confirmDelete(document.querySelector('#acc-home-group-cost-2 [data-home-group-delete]')!);
    await waitFor(() => expect(stackOrder()).not.toContain('cost-2'));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement?.id).not.toBe('acc-view-fleet-add-section-input');
    expect(getViewSections('fleet').map((s) => s.id)).not.toContain('cost-2');
  });

  it('omits Delete on a view’s only shown section, and shows Delete on Agents once another section is present', async () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-issues', type: 'issues' }],
    });
    renderCanvas(ops);
    await waitFor(() => expect(document.querySelector('#acc-home-group-sec-issues [data-home-group-end]')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelector('#acc-home-group-sec-issues [data-home-group-delete]')).toBeNull();
    cleanup();

    // All agents with only Agents shown: cannot be deleted, so no Delete button.
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(document.querySelector('#acc-home-group-agents [data-home-group-end]')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelector('#acc-home-group-agents [data-home-group-delete]')).toBeNull();
    cleanup();

    // Adding a second section makes both sections deletable; deleting the added section hides Agents' Delete again.
    addViewSection('agents', { id: 'cost', type: 'cost' });
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(document.querySelector('#acc-home-group-agents [data-home-group-delete]')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelector('#acc-home-group-cost [data-home-group-delete]')).toBeTruthy();
    await confirmDelete(document.querySelector('#acc-home-group-cost [data-home-group-delete]')!);
    await waitFor(() => expect(document.querySelector('#acc-home-group-cost')).toBeNull());
    await waitFor(() => expect(document.querySelector('#acc-home-group-agents [data-home-group-delete]')).toBeNull());
  });
});

// A section the view already shows can still be added, and then renamed.
describe('a copy gets the first free numbered name', () => {
  const nameOf = (viewId: string) => (section: Parameters<typeof sectionLabel>[1]) => sectionLabel(viewId, section);

  it('gives the plain name while it is free, else "<name> 2", "<name> 3", compared without case, hidden sections included', () => {
    // Manager shows Cost & usage; Fleet requests is no section of it.
    expect(freeViewSectionTitle('fleet', ACC_VIEW_SECTION_COST, nameOf('fleet'))).toBe(`${ACC_VIEW_SECTION_COST} 2`);
    expect(freeViewSectionTitle('fleet', 'Fleet requests', nameOf('fleet'))).toBe('Fleet requests');
    expect(freeViewSectionTitle('fleet', ACC_VIEW_SECTION_COST.toUpperCase(), nameOf('fleet'))).toBe(`${ACC_VIEW_SECTION_COST.toUpperCase()} 2`);
    addViewSection('fleet', { id: 'cost-2', type: 'cost', title: `${ACC_VIEW_SECTION_COST} 2` });
    expect(freeViewSectionTitle('fleet', ACC_VIEW_SECTION_COST, nameOf('fleet'))).toBe(`${ACC_VIEW_SECTION_COST} 3`);
    // A hidden section still holds its name.
    setViewHidden('fleet', 'cost', true);
    setViewHidden('fleet', 'cost-2', true);
    expect(freeViewSectionTitle('fleet', ACC_VIEW_SECTION_COST, nameOf('fleet'))).toBe(`${ACC_VIEW_SECTION_COST} 3`);
    // A custom view's own titles count too, and a numbered name a person typed is skipped.
    saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-issues', type: 'issues', title: 'Spend' },
        { id: 'sec-cost', type: 'cost', title: 'spend 2' },
      ],
    });
    expect(freeViewSectionTitle('ops', 'Spend', nameOf('ops'))).toBe('Spend 3');
  });

  it('previews, titles, stores and announces the numbered name; the option keeps the plain name and "Added"; a third copy is 3', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
    const el = await openList('fleet');
    const option = within(el).getByRole('option', { name: accAddSectionOptionAdded(ACC_VIEW_SECTION_COST) });
    expect(option.textContent).toContain(ACC_VIEW_SECTION_COST);
    expect(option.textContent).not.toContain(`${ACC_VIEW_SECTION_COST} 2`);
    expect(option.textContent).toContain(ACC_ADD_SECTION_ADDED);
    fireEvent.pointerMove(option);
    await waitFor(() => expect(preview('fleet')?.querySelector('h2')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 2`));
    fireEvent.click(option);
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    expect(document.getElementById('acc-home-group-cost-2-title')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 2`);
    expect(toast.current()?.message).toBe(accSectionAddedToast(`${ACC_VIEW_SECTION_COST} 2`));
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({
      fleet: [{ id: 'cost-2', type: 'cost', title: `${ACC_VIEW_SECTION_COST} 2` }],
    });
    // The next copy takes the next free number, in the preview and on the page.
    await waitFor(() => expect(preview('fleet')).toBeNull());
    const again = await openList('fleet');
    fireEvent.pointerMove(within(again).getByRole('option', { name: accAddSectionOptionAdded(ACC_VIEW_SECTION_COST) }));
    await waitFor(() => expect(preview('fleet')?.querySelector('h2')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 3`));
    fireEvent.click(within(again).getByRole('option', { name: accAddSectionOptionAdded(ACC_VIEW_SECTION_COST) }));
    await confirmStaged();
    await waitFor(() => expect(stackOrder()).toContain('cost-3'), { timeout: 15_000 });
    expect(document.getElementById('acc-home-group-cost-3-title')?.textContent).toBe(`${ACC_VIEW_SECTION_COST} 3`);
  });

  it('adds a section whose name is free under its plain name, with no stored title', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('governance'), { timeout: 15_000 });
    const el = await openList('fleet');
    fireEvent.click(within(el).getByRole('option', { name: ACC_PICK_AGENTS }));
    await confirmStaged();
    await waitFor(() => expect(getViewSections('fleet').some((s) => s.type === 'agents_table')).toBe(true), { timeout: 15_000 });
    const stored = getViewSections('fleet').find((s) => s.type === 'agents_table')!;
    expect('title' in stored ? stored.title : undefined).toBeUndefined();
    expect(toast.current()?.message).toBe(accSectionAddedToast(ACC_PICK_AGENTS));
  });

  it('opens the dropdown downward with preview padding when the slot sits near the scroller top with room below', async () => {
    const emptyOps = saveCustomView({
      id: 'empty-ops',
      name: 'Empty ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [],
    });
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/?view=empty-ops']}>
            <div data-acc-zoom-scroller="" data-testid="zoom-scroller">
              <ViewCanvas view={emptyOps} />
            </div>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const scroller = screen.getByTestId('zoom-scroller') as HTMLElement;
    Object.defineProperty(scroller, 'clientHeight', { value: 900, configurable: true });
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 900,
      left: 0,
      right: 1200,
      width: 1200,
      height: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await waitFor(() => expect(slotOf('empty-ops')).toBeTruthy(), { timeout: 15_000 });
    const slotEl = slotOf('empty-ops')!;
    vi.spyOn(slotEl, 'getBoundingClientRect').mockReturnValue({
      top: 80,
      bottom: 128,
      left: 100,
      right: 420,
      width: 320,
      height: 48,
      x: 100,
      y: 80,
      toJSON: () => ({}),
    });

    const el = await openList('empty-ops');
    const panel = document.getElementById('acc-view-empty-ops-add-section-panel')!;
    const rect = {
      top: 136,
      bottom: 436,
      left: 100,
      right: 420,
      width: 320,
      height: 300,
      x: 100,
      y: 136,
      toJSON: () => ({}),
    };
    vi.spyOn(panel.parentElement!, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(rect);

    expect(panel.getAttribute('data-add-section-side')).toBe('bottom');
    // Trigger resize/scroll re-measure so panel height is captured into preview padding, then highlight an option.
    fireEvent(window, new Event('resize'));
    fireEvent.pointerMove(within(el).getByRole('option', { name: ACC_VIEW_SECTION_COST }));
    await waitFor(() => expect(previewKey('empty-ops')).toBe('cost'));
    await waitFor(() => {
      const paddingTop = Number.parseInt((preview('empty-ops') as HTMLElement).style.paddingTop || '0', 10);
      expect(paddingTop).toBeGreaterThan(0);
    });
  });
});
