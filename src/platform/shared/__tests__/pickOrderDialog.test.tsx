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

// The pick-and-order dialog: the draft opens in the surface's order,
// a check keeps its row's place, a move previews and Save keeps the list's order; Reset to default lays the default back.
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PickOrderDialog, SectionNameDialog, pickOrderOf, type PickOrderComposerProps, type SectionEdit } from '../PickOrderDialog.tsx';
import { ADD_SLOT } from '../../../ui/shared/addSlot.ts';
import { dialogFooterFaults, footerButtons } from '../../../ui/overlays/dialogFooter.ts';
import { FormDialog } from '../fields.tsx';
import {
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CUSTOM_MODULE_ADD,
  ACC_CUSTOM_MODULE_ADD_ACTION,
  ACC_CUSTOM_MODULE_CLEAR,
  BUTTON_CANCEL,
  accSectionDeleteLabel,
  accInlineDeleteConfirmLabel,
  ACC_INLINE_DELETE_CANCEL,
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_KM_DIALOG_RESET,
  ACC_SECTION_NAME_FIELD,
  BUTTON_SAVE,
} from '../../../copy.ts';

afterEach(cleanup);

const CATALOG = [
  { key: 'a', label: 'Alpha' },
  { key: 'b', label: 'Beta' },
  { key: 'c', label: 'Gamma' },
  { key: 'd', label: 'Delta' },
];

const draw = (shown: string[], extra: { onSave?: (k: string[]) => void; onPreview?: (k: string[]) => void } = {}) =>
  render(
    <ThemeProvider>
      <PickOrderDialog
        id="dlg"
        open
        onClose={() => {}}
        title={ACC_AGENTS_COLS_DIALOG_TITLE}
        lead={ACC_AGENTS_COLS_DIALOG_LEAD}
        listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
        minError={ACC_AGENTS_COLS_DIALOG_MIN}
        catalog={CATALOG}
        shown={shown}
        defaults={['a', 'b']}
        onSave={extra.onSave ?? (() => {})}
        onPreview={extra.onPreview}
      />
    </ThemeProvider>,
  );

const rows = () =>
  [...document.querySelectorAll('#dlg [data-pick-option]')].map(
    (li) => `${li.getAttribute('data-pick-option')}${(li.querySelector('input') as HTMLInputElement).checked ? '*' : ''}`,
  );
const key = (k: string, name: string) => fireEvent.keyDown(document.getElementById(`dlg-move-${k}`)!, { key: name });

describe('AdkPickOrderDialog', () => {
  it('lays the draft out as what shows, in its order, then the rest in the catalog order', () => {
    expect(pickOrderOf(['a', 'b', 'c', 'd'], ['c', 'a'])).toEqual(['c', 'a', 'b', 'd']);
    draw(['c', 'a']);
    expect(rows()).toEqual(['c*', 'a*', 'b', 'd']);
    expect(screen.getByRole('list', { name: ACC_AGENTS_COLS_DIALOG_LIST })).toBeTruthy();
  });

  it('previews every move and keeps the moved order on Save', () => {
    const onSave = vi.fn();
    const onPreview = vi.fn();
    draw(['c', 'a'], { onSave, onPreview });
    const save = screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    key('a', 'ArrowUp');
    expect(rows()).toEqual(['a*', 'c*', 'b', 'd']);
    expect(onPreview).toHaveBeenLastCalledWith(['a', 'c']);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(['a', 'c']);
  });

  it('checks a row where it stands: an unchecked row moved up joins the picks at its place', () => {
    const onSave = vi.fn();
    const onPreview = vi.fn();
    draw(['c', 'a'], { onSave, onPreview });
    key('d', 'Home');
    expect(rows()).toEqual(['d', 'c*', 'a*', 'b']);
    // The picks' order did not change, so the page did not either.
    expect(onPreview).not.toHaveBeenCalled();
    fireEvent.click(document.getElementById('dlg-d')!);
    expect(onPreview).toHaveBeenLastCalledWith(['d', 'c', 'a']);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['d', 'c', 'a']);
  });

  it('puts the default picks back in the default order on Reset to default', () => {
    const onSave = vi.fn();
    const onPreview = vi.fn();
    draw(['c', 'a'], { onSave, onPreview });
    key('d', 'Home');
    const reset = screen.getByRole('button', { name: ACC_KM_DIALOG_RESET });
    expect(reset.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(reset);
    expect(rows()).toEqual(['a*', 'b*', 'c', 'd']);
    expect(onPreview).toHaveBeenLastCalledWith(['a', 'b']);
    expect(reset.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['a', 'b']);
  });

  it('keeps a shown key the catalog lacks in its place through moves (skip, never drop)', () => {
    const onSave = vi.fn();
    draw(['x', 'a'], { onSave });
    expect(rows()).toEqual(['a*', 'b', 'c', 'd']);
    key('a', 'ArrowDown');
    fireEvent.click(document.getElementById('dlg-b')!);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['x', 'b', 'a']);
  });

  it('keeps Save enabled even when the host feeds onPreview back into shown', () => {
    const onSave = vi.fn();
    const LivePreviewHost: React.FC = () => {
      const [shown, setShown] = useState(['a', 'b']);
      return (
        <ThemeProvider>
          <PickOrderDialog
            id="dlg"
            open
            onClose={() => {}}
            title={ACC_AGENTS_COLS_DIALOG_TITLE}
            lead={ACC_AGENTS_COLS_DIALOG_LEAD}
            listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
            minError={ACC_AGENTS_COLS_DIALOG_MIN}
            catalog={CATALOG}
            shown={shown}
            defaults={['a', 'b']}
            onSave={onSave}
            onPreview={setShown}
          />
        </ThemeProvider>
      );
    };
    render(<LivePreviewHost />);
    const save = screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(document.getElementById('dlg-c')!);
    expect(save.disabled).toBe(false);
    fireEvent.click(document.getElementById('dlg-c')!);
    expect(save.disabled).toBe(true);
    fireEvent.click(document.getElementById('dlg-c')!);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(['a', 'b', 'c']);
  });
});

// The optional inline custom module composer,
// and the optional section it edits (its name as the title, its delete at the footer's start).
const FIELD = 'Describe it';

/** An inline composer test double whose commit makes the row `e` once text is typed, and clears back to idle. */
const Composer: React.FC<PickOrderComposerProps & { onCommit: () => void }> = ({
  row,
  registerSubmit,
  registerClear,
  onDraftChange,
  submit,
  onAdded,
  onCommit,
  addLabel,
}) => {
  const [text, setText] = useState('');
  const ready = text.trim().length > 0;
  useEffect(() => onDraftChange({ ready, dirty: ready }), [onDraftChange, ready]);
  useEffect(
    () =>
      registerSubmit(() => {
        if (!ready) return undefined;
        onCommit();
        setText('');
        onAdded('e');
        return 'e';
      }),
    [registerSubmit, ready, onAdded, onCommit],
  );
  useEffect(() => registerClear(() => setText('')), [registerClear]);
  return (
    <>
      {row(
        <input
          aria-label={FIELD}
          data-test-field=""
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
        />,
        ready ? (
          <button type="button" aria-label={ACC_CUSTOM_MODULE_CLEAR} onClick={() => setText('')}>
            close
          </button>
        ) : undefined,
      )}
      {ready && (
        <div data-test-composer="">
          <button type="button" onClick={submit}>
            {addLabel ?? ACC_CUSTOM_MODULE_ADD_ACTION}
          </button>
        </div>
      )}
    </>
  );
};

type ComposerExtra = {
  onClose?: () => void;
  onCommit?: () => void;
  onPreview?: (k: string[]) => void;
  onSave?: (k: string[]) => void;
  /** Keys whose rows carry Remove. */
  removable?: readonly string[];
  section?: SectionEdit;
};

/** A host as `KeyMetricsDialog` is one: it adds the composer's row to its catalog and drops a removed one, until Save. */
const ComposerHost: React.FC<ComposerExtra> = ({ onClose, onCommit, onPreview, onSave, removable = [], section }) => {
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const catalog = [...CATALOG, ...added.map((key) => ({ key, label: 'Epsilon' }))]
    .filter((c) => !removed.includes(c.key))
    .map((c) => (removable.includes(c.key) || added.includes(c.key) ? { ...c, removeLabel: `Remove ${c.label}` } : c));
  return (
    <PickOrderDialog
      id="dlg"
      open
      onClose={onClose ?? (() => {})}
      title={ACC_AGENTS_COLS_DIALOG_TITLE}
      lead={ACC_AGENTS_COLS_DIALOG_LEAD}
      listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
      minError={ACC_AGENTS_COLS_DIALOG_MIN}
      catalog={catalog}
      shown={['a', 'b']}
      defaults={['a', 'b']}
      onSave={onSave ?? (() => {})}
      onPreview={onPreview}
      onRemove={(k) => setRemoved((r) => [...r, k])}
      pending={added.length > 0 || removed.length > 0}
      section={section}
      addCustom={{
        label: ACC_CUSTOM_MODULE_ADD,
        renderComposer: (composer) => (
          <Composer
            {...composer}
            onCommit={() => {
              onCommit?.();
              setAdded((a) => [...a, 'e']);
            }}
          />
        ),
      }}
    />
  );
};

const drawWithComposer = (extra: ComposerExtra = {}) =>
  render(
    <ThemeProvider>
      <ComposerHost {...extra} />
    </ThemeProvider>,
  );

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
const composerInput = () => screen.getByRole('textbox', { name: FIELD }) as HTMLInputElement;
const typeDraft = (value = 'tokens') => fireEvent.change(composerInput(), { target: { value } });
const frame = () => document.getElementById('dlg-composer');

describe('AdkPickOrderDialog custom module section', () => {
  it('draws no inline composer unless a host passes addCustom', () => {
    draw(['a']);
    expect(document.querySelector('[data-pick-order-add-custom]')).toBeNull();
    expect(screen.queryByRole('group', { name: ACC_CUSTOM_MODULE_ADD })).toBeNull();
  });

  it('renders the inline composer directly under the list with no collapsed button step, frame, leaf page, or Discard button', () => {
    drawWithComposer();
    const dialog = screen.getByRole('dialog');
    const group = screen.getByRole('group', { name: ACC_CUSTOM_MODULE_ADD });
    expect(group.id).toBe('dlg-composer');
    expect(group.hasAttribute('data-pick-order-add-custom')).toBe(true);
    expect(group.hasAttribute('data-sdk-own-escape')).toBe(false);
    // No container: no edge, fill, corner or inset of its own; 16px under the list.
    expect(group.className).not.toMatch(/\bborder\b|\bborder-dashed\b|\bbg-|\brounded-|\bshadow|\bpx-|\bp-\d/);
    expect(group.className.split(' ')).toContain('mt-4');
    // The 48px tonal inline row is ready immediately with no collapsed button step before it.
    const row = group.querySelector<HTMLElement>('[data-pick-order-composer-row]')!;
    expect(row.className.split(' ')).toEqual(expect.arrayContaining(ADD_SLOT.split(' ')));
    expect(row.className).not.toMatch(/dashed|\bborder\b|max-w-80/);
    expect(row.textContent).toContain('add_2');
    expect(row.contains(composerInput())).toBe(true);
    expect(row.textContent).not.toContain(ACC_ADD_SECTION_PREVIEW_LABEL);
    // Placed after the list, outside the footer; no dashed edges in dialog chrome; no Back or Discard.
    const list = document.querySelector('#dlg [data-pick-order]')!;
    expect(list.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.closest('footer')).toBeNull();
    expect(screen.queryByRole('button', { name: ACC_CUSTOM_MODULE_ADD })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: BUTTON_CANCEL })).toHaveLength(1);
    expect(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET })).toBeTruthy();
    const dashed = [...dialog.querySelectorAll<HTMLElement>('*')].filter((e) => /dashed/.test(e.getAttribute('class') ?? ''));
    expect(dashed).toEqual([]);
  });

  it('runs the composer’s commit on Add: the new row joins last and checked, the inline bar resets, and Save commits both', async () => {
    const onCommit = vi.fn();
    const onClose = vi.fn();
    const onSave = vi.fn();
    drawWithComposer({ onCommit, onClose, onSave });
    fireEvent.click(document.getElementById('dlg-b')!);
    expect(rows()).toEqual(['a*', 'b', 'c', 'd']);
    typeDraft('tokens');
    fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(frame()).toBeTruthy();
    expect(composerInput().value).toBe('');
    expect(rows()).toEqual(['a*', 'b', 'c', 'd', 'e*']);
    await settle();
    expect(document.activeElement?.id).toBe('dlg-e');
    // Save commits the list and the new row together.
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['a', 'e']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('commits an active inline draft directly on Save in one click without requiring a prior Add click', () => {
    const onCommit = vi.fn();
    const onClose = vi.fn();
    const onSave = vi.fn();
    drawWithComposer({ onCommit, onClose, onSave });
    const saveBtn = screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    typeDraft('tokens');
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(['a', 'b', 'e']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('adds on Enter in the composer’s field, never saving the dialog', () => {
    const onCommit = vi.fn();
    const onSave = vi.fn();
    drawWithComposer({ onCommit, onSave });
    typeDraft('tokens');
    fireEvent.keyDown(composerInput(), { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(rows()).toEqual(['a*', 'b*', 'c', 'd', 'e*']);
  });

  it('clears the inline draft with nothing added and keeps the list draft intact', async () => {
    const onCommit = vi.fn();
    drawWithComposer({ onCommit });
    key('c', 'Home');
    fireEvent.click(document.getElementById('dlg-c')!);
    typeDraft('tokens');
    fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_CLEAR }));
    expect(onCommit).not.toHaveBeenCalled();
    expect(composerInput().value).toBe('');
    expect(rows()).toEqual(['c*', 'a*', 'b*', 'd']);
    expect((screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement).disabled).toBe(false);
    await settle();
  });

  it('shows the slot’s keyboard ring on the inline row only when focus came from the keyboard (`data-keyboard-focus`)', async () => {
    resetInputTracking();
    drawWithComposer();
    await settle();
    const row = () => document.querySelector<HTMLElement>('#dlg-composer [data-pick-order-composer-row]')!;
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.focus(composerInput());
    expect(row().hasAttribute('data-keyboard-focus')).toBe(true);
    fireEvent.blur(composerInput());
    expect(row().hasAttribute('data-keyboard-focus')).toBe(false);
    fireEvent.pointerDown(window, { pointerType: 'mouse' });
    fireEvent.focus(composerInput());
    expect(row().hasAttribute('data-keyboard-focus')).toBe(false);
  });

  it('drops the added row with the list on the dialog’s Cancel', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    drawWithComposer({ onSave, onClose });
    typeDraft('tokens');
    fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION }));
    fireEvent.click(document.getElementById('dlg-cancel')!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('removes a row that carries Remove: hidden at rest, named by its label, part of the draft until Save (UI review 12)', () => {
    const onSave = vi.fn();
    drawWithComposer({ onSave, removable: ['d'] });
    // Only the removable row draws the control, in a slot hidden at rest and shown on the row's hover or focus.
    expect(document.querySelectorAll('[data-pick-remove]')).toHaveLength(1);
    const control = screen.getByRole('button', { name: 'Remove Delta' });
    expect(control.closest('[data-pick-remove-slot]')!.className).toMatch(/opacity-0/);
    expect(control.closest('[data-pick-remove-slot]')!.className).toMatch(/group-focus-within\/pick-row:opacity-100/);
    const save = screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(control);
    expect(rows()).toEqual(['a*', 'b*', 'c']);
    // The checks did not change, but the removal waits on Save.
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(['a', 'b']);
  });

  it('removes a checked row from the picks too', () => {
    const onSave = vi.fn();
    drawWithComposer({ onSave, removable: ['b'] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Beta' }));
    expect(rows()).toEqual(['a*', 'c', 'd']);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['a']);
  });

  it('cancels a pending focus hand-off when the dialog unmounts (code review #19)', () => {
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const view = drawWithComposer();
    typeDraft('tokens');
    fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION }));
    const calls = cancel.mock.calls.length;
    view.unmount();
    expect(cancel.mock.calls.length).toBeGreaterThan(calls);
    cancel.mockRestore();
  });

  it('takes Escape in two steps while a draft is dirty: clears the draft first, then closes the dialog', async () => {
    resetInputTracking();
    const onClose = vi.fn();
    drawWithComposer({ onClose });
    await settle();
    typeDraft('tokens');
    act(() => composerInput().focus());
    await press(document, 'Escape', (step) => act(step));
    expect(composerInput().value).toBe('');
    expect(onClose).not.toHaveBeenCalled();
    await settle();
    expect(document.activeElement).toBe(composerInput());
    await press(document, 'Escape', (step) => act(step));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clears a dirty draft first on Escape with focus outside the composer; the next Escape closes the dialog', async () => {
    const onClose = vi.fn();
    drawWithComposer({ onClose });
    typeDraft('tokens');
    await settle();
    act(() => document.getElementById('dlg-a')!.focus());
    fireEvent.keyDown(document.getElementById('dlg-a')!, { key: 'Escape' });
    await settle();
    expect(composerInput().value).toBe('');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a press on the scrim clears a dirty draft first, then closes the dialog', async () => {
    const onClose = vi.fn();
    drawWithComposer({ onClose });
    typeDraft('tokens');
    await settle();
    const scrim = () => document.querySelector('[role=dialog]')!.parentElement!.previousElementSibling!;
    fireEvent.click(scrim());
    await settle();
    expect(composerInput().value).toBe('');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(scrim());
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

const DELETE_LABEL = accSectionDeleteLabel('Cost & usage');

/** A view section as `useSectionEdit()` hands it over, recording what Save and Confirm do. */
const sectionEdit = (log: string[], over: Partial<SectionEdit> = {}, disabled = false): SectionEdit => ({
  name: 'Cost & usage',
  defaultName: 'Cost & usage',
  maxLength: 60,
  rename: (name) => log.push(`rename:${name}`),
  delete: { label: DELETE_LABEL, subject: 'Cost & usage', disabled, run: () => log.push('delete') },
  ...over,
});
const nameField = () => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;
const saveButton = () => document.getElementById('dlg-save') as HTMLButtonElement;
const resetButton = () => document.getElementById('dlg-reset')!;

// A view section's Edit dialog
// has the section's name as its title field, nothing else on the title line, and its delete at the footer's start.
describe('AdkPickOrderDialog as a section’s Edit dialog', () => {
  it('draws the plain title and no delete unless a host passes a section', () => {
    draw(['a']);
    expect(screen.queryByRole('textbox', { name: ACC_SECTION_NAME_FIELD })).toBeNull();
    expect(screen.getByRole('heading', { name: ACC_AGENTS_COLS_DIALOG_TITLE })).toBeTruthy();
    expect(document.querySelector('[data-pick-order-delete]')).toBeNull();
    expect(document.querySelector('[data-section-edit-footer-start]')).toBeNull();
  });

  it('makes the title the name’s field in place: the heading’s type, the muted pencil after it, no focus on open', () => {
    drawWithComposer({ section: sectionEdit([]) });
    const field = nameField();
    expect(field.value).toBe('Cost & usage');
    // Inside the dialog's heading, which still names the dialog.
    const heading = field.closest('h2')!;
    expect(heading).toBeTruthy();
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBe(heading.id);
    // The box is the field's label, so a press on the glyph puts the caret in the field; the glyph is muted, small, bare.
    const box = field.closest('label')!;
    expect(box.hasAttribute('data-section-name-field')).toBe(true);
    const glyph = box.querySelector('[data-section-name-glyph]')!;
    expect(glyph.textContent).toBe('edit');
    expect(glyph.getAttribute('aria-hidden')).toBe('true');
    expect(glyph.className).toContain('text-ui-on-surface-variant');
    expect(field.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // At rest no box; the state layer on hover, the editing look with focus inside (`INLINE_TITLE_FIELD_BOX`).
    expect(box.className.split(' ')).toEqual(
      expect.arrayContaining(['[&:not(:focus-within)]:hover:bg-ui-state-hover', 'focus-within:bg-ui-surface-dim', 'focus-within:outline-ui-on-surface', '-mx-1', 'px-1']),
    );
    expect(field.className.split(' ')).toEqual(expect.arrayContaining(['bg-transparent', 'p-0', 'outline-none', '[field-sizing:content]']));
    expect(field.maxLength).toBe(60);
    expect(field.placeholder).toBe('Cost & usage');
    // The dialog's first focus is its panel, never the field (no keyboard opens on a phone).
    expect(document.activeElement).not.toBe(field);
    // Nothing else on the title line: the delete is not in the header.
    expect(heading.closest('header')!.querySelector('button')).toBeNull();
  });

  it('holds the name in the draft: a change readies Save and Reset; Save stores it with the picks', () => {
    const log: string[] = [];
    drawWithComposer({ section: sectionEdit(log), onSave: (k) => log.push(`save:${k.join(',')}`), onClose: () => log.push('close') });
    expect(saveButton().disabled).toBe(true);
    expect(resetButton().getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(nameField(), { target: { value: '  Spend  ' } });
    expect(saveButton().disabled).toBe(false);
    expect(resetButton().getAttribute('aria-disabled')).toBeNull();
    // The name alone changed: the picks are not saved again, the name is stored trimmed, the dialog closes.
    fireEvent.click(saveButton());
    expect(log).toEqual(['rename:Spend', 'close']);
  });

  it('stores the picks and the name together, and never renames when only the picks changed', () => {
    const log: string[] = [];
    const { unmount } = drawWithComposer({ section: sectionEdit(log), onSave: (k) => log.push(`save:${k.join(',')}`) });
    fireEvent.click(document.getElementById('dlg-c')!);
    fireEvent.change(nameField(), { target: { value: 'Spend' } });
    fireEvent.click(saveButton());
    expect(log).toEqual(['save:a,b,c', 'rename:Spend']);
    unmount();
    log.length = 0;
    drawWithComposer({ section: sectionEdit(log), onSave: (k) => log.push(`save:${k.join(',')}`) });
    fireEvent.click(document.getElementById('dlg-c')!);
    fireEvent.click(saveButton());
    expect(log).toEqual(['save:a,b,c']);
  });

  it('drops the name on Cancel and on Escape', () => {
    const log: string[] = [];
    drawWithComposer({ section: sectionEdit(log), onClose: () => log.push('close') });
    fireEvent.change(nameField(), { target: { value: 'Spend' } });
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(log).toEqual(['close']);
    cleanup();
    log.length = 0;
    drawWithComposer({ section: sectionEdit(log), onClose: () => log.push('close') });
    fireEvent.change(nameField(), { target: { value: 'Spend' } });
    fireEvent.keyDown(nameField(), { key: 'Escape' });
    expect(log).toEqual(['close']);
  });

  it('gives the default name back for an empty name, and Reset to default puts it in the draft with the default picks', () => {
    const log: string[] = [];
    const renamed = sectionEdit(log, { name: 'Spend', defaultName: 'Cost & usage' });
    const { unmount } = drawWithComposer({ section: renamed, onClose: () => log.push('close') });
    // Off its default name, Reset is ready although the picks are the default.
    expect(resetButton().getAttribute('aria-disabled')).toBeNull();
    fireEvent.change(nameField(), { target: { value: '   ' } });
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    expect(log).toEqual(['rename:', 'close']);
    unmount();
    log.length = 0;
    drawWithComposer({ section: renamed, onSave: (k) => log.push(`save:${k.join(',')}`) });
    fireEvent.click(document.getElementById('dlg-c')!);
    fireEvent.click(resetButton());
    expect(nameField().value).toBe('Cost & usage');
    expect(rows()).toEqual(['a*', 'b*', 'c', 'd']);
    expect(resetButton().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(saveButton());
    expect(log).toEqual(['rename:']);
  });

  it('saves on Enter in the field, as in the dialog’s other fields, never while an input method composes', () => {
    const log: string[] = [];
    drawWithComposer({ section: sectionEdit(log), onClose: () => log.push('close') });
    fireEvent.change(nameField(), { target: { value: 'Spend' } });
    const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true });
    nameField().dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(true);
    fireEvent.submit(nameField().form!);
    expect(log).toEqual(['rename:Spend', 'close']);
  });

  it('starts the footer with the inline delete, then Reset to default; Cancel and Save end it', () => {
    drawWithComposer({ section: sectionEdit([]) });
    const footer = screen.getByRole('dialog').querySelector('footer')!;
    const names = [...footer.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toEqual([DELETE_LABEL, ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]);
    const start = footer.querySelector('[data-section-edit-footer-start]')!;
    expect(start.className.split(' ')).toContain('me-auto');
    const del = screen.getByRole('button', { name: DELETE_LABEL });
    expect(del.id).toBe('dlg-delete');
    expect(del.querySelector('[data-inline-delete-glyph]')).toBeTruthy();
    // Its ink on the dialog's text axis: the button hangs 4px past the footer's padding.
    expect(del.closest('[data-pick-order-delete]')!.className.split(' ')).toContain('-ms-1');
    // Reset leaves the text-axis offset to the delete in front of it.
    expect(resetButton().className.split(' ')).not.toContain('mr-auto');
  });

  it('arms in place: Reset steps aside, the trash keeps its place and backs out; Escape backs out; Confirm closes, then deletes', () => {
    const log: string[] = [];
    drawWithComposer({ section: sectionEdit(log), onClose: () => log.push('close') });
    const del = screen.getByRole('button', { name: DELETE_LABEL });
    const resetSlot = document.querySelector('[data-section-edit-reset]')!;
    fireEvent.mouseEnter(del);
    expect(screen.getByRole('tooltip')).toHaveTextContent(DELETE_LABEL);
    fireEvent.click(del);
    expect(log).toEqual([]);
    expect(del.getAttribute('aria-label')).toBe(ACC_INLINE_DELETE_CANCEL);
    expect(resetSlot.className.split(' ')).toContain('hidden');
    // The drawer opens after the trash, in the footer's start group.
    const confirm = screen.getByRole('button', { name: accInlineDeleteConfirmLabel('Cost & usage') });
    expect(del.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirm.closest('[data-section-edit-footer-start]')).toBeTruthy();
    // The pressed spot is the armed trash: a second press backs out.
    fireEvent.click(del);
    expect(del.getAttribute('aria-label')).toBe(DELETE_LABEL);
    expect(resetSlot.className.split(' ')).not.toContain('hidden');
    // Armed, Escape backs out and the dialog stays open.
    fireEvent.click(del);
    act(() => screen.getByRole('button', { name: accInlineDeleteConfirmLabel('Cost & usage') }).focus());
    fireEvent.keyDown(screen.getByRole('button', { name: accInlineDeleteConfirmLabel('Cost & usage') }), { key: 'Escape' });
    expect(log).toEqual([]);
    expect(del.getAttribute('aria-label')).toBe(DELETE_LABEL);
    fireEvent.click(del);
    fireEvent.click(screen.getByRole('button', { name: accInlineDeleteConfirmLabel('Cost & usage') }));
    expect(log).toEqual(['close', 'delete']);
  });

  it('omits the delete button when the section cannot be deleted, aligning Reset to default on the dialog text axis', () => {
    const log: string[] = [];
    drawWithComposer({ section: sectionEdit(log, {}, true), onClose: () => log.push('close') });
    expect(screen.queryByRole('button', { name: DELETE_LABEL })).toBeNull();
    expect(document.querySelector('[data-pick-order-delete]')).toBeNull();
    expect(document.querySelector('[data-section-edit-footer-start]')).toBeNull();
    const footer = screen.getByRole('dialog').querySelector('footer')!;
    const names = [...footer.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toEqual([ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]);
    expect(resetButton().className.split(' ')).toEqual(expect.arrayContaining(['mr-auto', '-ms-1']));
    expect(log).toEqual([]);
  });
});

// E3: a section whose body has no Edit dialog gets the same dialog with the name alone.
describe('SectionNameDialog', () => {
  const drawName = (section: SectionEdit, onClose: () => void = () => {}) =>
    render(
      <ThemeProvider>
        <SectionNameDialog id="dlg" open onClose={onClose} section={section} />
      </ThemeProvider>,
    );

  it('is the name field, no lead and no list, and the section dialog’s footer', () => {
    drawName(sectionEdit([], { name: 'Fleet map', defaultName: 'Fleet map', delete: { label: accSectionDeleteLabel('Fleet map'), subject: 'Fleet map', disabled: false, run: () => {} } }));
    const dialog = screen.getByRole('dialog');
    expect(nameField().value).toBe('Fleet map');
    expect(dialog.querySelector('[data-dialog-lead]')).toBeNull();
    expect(dialog.querySelector('[data-pick-option]')).toBeNull();
    const names = [...dialog.querySelectorAll('footer button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toEqual([accSectionDeleteLabel('Fleet map'), ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]);
    expect(saveButton().disabled).toBe(true);
    expect(resetButton().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).not.toBe(nameField());
  });

  it('saves a new name, drops it on Cancel, and gives the default back through Reset to default', () => {
    const log: string[] = [];
    drawName(sectionEdit(log, { name: 'Map', defaultName: 'Fleet map' }), () => log.push('close'));
    fireEvent.change(nameField(), { target: { value: 'Agents map' } });
    fireEvent.click(saveButton());
    expect(log).toEqual(['rename:Agents map', 'close']);
    cleanup();
    log.length = 0;
    drawName(sectionEdit(log, { name: 'Map', defaultName: 'Fleet map' }), () => log.push('close'));
    fireEvent.change(nameField(), { target: { value: 'Agents map' } });
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(log).toEqual(['close']);
    cleanup();
    log.length = 0;
    drawName(sectionEdit(log, { name: 'Map', defaultName: 'Fleet map' }), () => log.push('close'));
    fireEvent.click(resetButton());
    expect(nameField().value).toBe('Fleet map');
    fireEvent.click(saveButton());
    expect(log).toEqual(['rename:', 'close']);
  });

  it('holds the dialog footer rule: the inline delete is its own owner, then kit Buttons, the text Cancel, the tonal Save', () => {
    drawName(sectionEdit([]));
    const panel = screen.getByRole('dialog');
    expect(footerButtons(panel).map((b) => b.label)).toEqual([ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]);
    expect(dialogFooterFaults(panel)).toEqual([]);
    // Armed, its Confirm and Back out are the control's too.
    fireEvent.click(screen.getByRole('button', { name: DELETE_LABEL }));
    expect(dialogFooterFaults(panel)).toEqual([]);
    cleanup();
    // Any other button in a footer is still judged.
    render(<FormDialog id="fd" open onClose={() => {}} title={ACC_KM_DIALOG_RESET} actions={<button type="button">{BUTTON_CANCEL}</button>} />);
    expect(dialogFooterFaults(screen.getByRole('dialog'))).toContain(`"${BUTTON_CANCEL}" is not a kit Button`);
  });

  it('deletes from its footer: Confirm closes the dialog, then deletes', () => {
    const log: string[] = [];
    drawName(sectionEdit(log), () => log.push('close'));
    fireEvent.click(screen.getByRole('button', { name: DELETE_LABEL }));
    expect(document.querySelector('[data-section-edit-reset]')!.className.split(' ')).toContain('hidden');
    fireEvent.click(screen.getByRole('button', { name: accInlineDeleteConfirmLabel('Cost & usage') }));
    expect(log).toEqual(['close', 'delete']);
  });

  it('omits the delete button when the section cannot be deleted and aligns Reset on the text axis', () => {
    drawName(sectionEdit([], {}, true));
    expect(screen.queryByRole('button', { name: DELETE_LABEL })).toBeNull();
    expect(document.querySelector('[data-pick-order-delete]')).toBeNull();
    const footer = screen.getByRole('dialog').querySelector('footer')!;
    const names = [...footer.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toEqual([ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE]);
    expect(resetButton().className.split(' ')).toEqual(expect.arrayContaining(['mr-auto', '-ms-1']));
  });
});

// The dialog keeps its top edge while the composer opens and closes (the kit Dialog's `keepTop`;
// without it the dialog jumped 134px when the slot was pressed, and back on Add).
describe('AdkPickOrderDialog keeps its top', () => {
  const panel = () => screen.getByRole('dialog');
  it('opens centered, then keeps its top through the composer opening and Add', async () => {
    const offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get() {
        return (this as HTMLElement).getAttribute('role') === 'dialog' ? 172 : 0;
      },
    });
    try {
      drawWithComposer();
      await settle();
      expect(panel().getAttribute('data-dialog-keep-top')).toBe('kept');
      expect(panel().style.marginTop).toBe('156px');
      expect(panel().style.maxHeight).toBe('calc(100vh - 204px)');
      expect(panel().parentElement!.className).toMatch(/\bitems-start\b/);
      typeDraft('tokens');
      await settle();
      expect(panel().style.marginTop).toBe('156px');
      fireEvent.click(screen.getByRole('button', { name: ACC_CUSTOM_MODULE_ADD_ACTION }));
      await settle();
      expect(panel().style.marginTop).toBe('156px');
      expect(panel().parentElement!.className).toMatch(/\bitems-start\b/);
    } finally {
      if (offset) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offset);
    }
  });
});
