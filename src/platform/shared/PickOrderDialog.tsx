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

/**
 * The edit dialog that picks and orders a set, one for every such
 * dialog: a table's columns (`AllAgentsColumnsDialog`) and a page's Key metrics or a Manager section's stats
 * (`KeyMetricsDialog`). 560px, `AdkDialog`'s width for a form (420 is the UI kit Basic dialog, a question): the title and one line on where the pick applies, every option
 * as a row of the pick-and-order list (`AccPickOrderList`: its name, a figure where it has one, then the grip and the
 * check at the row's end), then the footer.
 *
 * The draft opens in the surface's order: what shows, in its order, then the rest in the catalog's. A check adds or
 * removes an option where its row stands, and a drag or the arrow keys move a row, checked or not; Save keeps the checked
 * rows in the list's order. Every change previews behind the scrim. The footer: Reset to default at its start (the default
 * picks in the default order; at the default it rests disabled but stays focusable, `aria-disabled`, so a key press never
 * drops focus out of the dialog), then Cancel and a tonal Save. A surface keeps at least one option: with none picked, Save
 * waits and the broken-rule line says why, 4px under the list (`AdkFieldHelp`).
 *
 * `addCustom` (optional, off by default): the dialog's inline custom-module composer, drawn
 * directly 16px under the list with no collapsed button step, no hairline, and no container frame. At rest it renders
 * the kit's tonal 48px inline row (`ADD_SLOT`) holding `add_2`, the live describe input, and a compact metric picker;
 * typing or picking reveals compact inline selectors, a tonal Add pill, and the live dashed `StatusCard` preview
 * (`PREVIEW_EDGES` with "Preview" at its title line's end) directly below. The dialog keeps its top edge while the
 * composer grows and shrinks (`keepTop`), scrolling the body once (250ms, instant with reduced motion) when a preview
 * grows past the body's end. Add (or Enter) appends the new row last and checked and resets the inline bar for another
 * module; clicking Save while a valid preview is active commits it together with the list in one click. Clearing (the
 * inline clear control or Escape/scrim while dirty) resets the draft back to idle without closing the dialog; the next
 * Escape or scrim press closes the dialog. Cancel drops all uncommitted picks, additions and removals.
 *
 * `section` (optional; a view section's own Edit dialog, `useSectionEdit()`): the dialog edits the
 * section too. Its title is the section's name as a field in place (`SectionNameField`), part of the draft: a change readies
 * Save and Reset to default, Save stores it with the picks, Cancel, Escape and the scrim drop it, and Reset to default puts
 * the default name back with the default picks. The title line
 * holds nothing else; the footer starts with the section's inline delete (`InlineDeleteButton`, named
 * "Delete <section>"), its ink on the dialog's text axis, then Reset to default (`SectionEditFooterStart`). A press arms
 * it: the trash stays, Confirm and Back out open after it and Reset to default steps aside, so nothing moves under the
 * pointer; a second press on the trash backs out. Confirm closes the dialog, then deletes. While `disabled` (the view's
 * only section) the delete action is omitted and Reset to default aligns on the dialog's text axis.
 * `SectionNameDialog` is the same dialog with the name alone, for a section whose body has no Edit dialog of its own.
 *
 * A row whose item has a `removeLabel` (a custom module) shows Remove on hover and focus; its press takes the row out of
 * the draft (`onRemove`), which Save commits and Cancel drops. `pending` says the host holds such a change, so Save waits
 * on neither the checks nor the order.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { ADD_SLOT, ADD_SLOT_GLYPH } from '../../ui/shared/addSlot.ts';
import { InlineDeleteButton } from '../../ui/shared/InlineDeleteButton.tsx';
import { ACC_EASE_STANDARD } from '../../ui/shared/motion.ts';
import { isFocusFromKeyboard, prefersReducedMotion, trackInput } from '../../sdk/core/kernel/index.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { PickOrderList, type PickOrderItem } from './PickOrderList.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FieldHelp } from './fields.tsx';
import {
  EditableTitleField,
  SectionNameField,
  useEditableTitleDraft,
  useSectionNameDraft,
  type EditableDialogTitle,
  type SectionEdit,
  type SectionNameDraft,
} from './SectionNameField.tsx';
import {
  ACC_KM_DIALOG_RESET,
  BUTTON_CANCEL,
  BUTTON_SAVE,
} from '../../copy.ts';

/** The body's one scroll that brings an expanded preview into view: 250ms on the standard curve. */
const REVEAL_S = 0.25;
/** Room under the inline composer before the footer when a preview card is expanded (16px). */
const COMPOSER_END_ROOM = 'pb-4';

/**
 * Reset's label on the dialog's 24px text axis, with the title and the rows: the 12px padding of the 36px text button
 * hangs 4px past the footer's 16px padding.
 */
const RESET_ON_TEXT_AXIS = 'mr-auto -ms-1';
/** At the default: the disabled label and no hover. Not `disabled`: that would drop the focus a key press left on it. */
const RESET_AT_DEFAULT = 'pointer-events-none !text-ui-state-disabled-label';
/**
 * The section's delete at the footer's start, its trash's ink on the dialog's 24px text axis with the title's words: the
 * 36px button's 20px glyph box starts 8px in and the 10.5px trash 4.75px into it, so the button hangs 4px past the
 * footer's 16px padding (the ink starts 24.75px in).
 */
const DELETE_ON_TEXT_AXIS = '-ms-1 flex';

export type { SectionEdit } from './SectionNameField.tsx';

/**
 * The footer's start in a section's Edit dialog: the section's inline delete, then `children` (Reset to default), which
 * steps aside while the delete is armed, so the drawer opens where Reset stood and nothing moves under the pointer; the
 * pressed spot stays on the armed trash, which backs out. Cancel and Save keep the footer's end.
 */
const SectionEditFooterStart: React.FC<{ id: string; section: SectionEdit; onClose: () => void; children: React.ReactNode }> = ({
  id,
  section,
  onClose,
  children,
}) => {
  const [armed, setArmed] = useState(false);
  const del = section.delete;
  return (
    <div className="me-auto flex min-w-0 items-center gap-2" data-section-edit-footer-start="">
      <span className={DELETE_ON_TEXT_AXIS} data-pick-order-delete="">
        <InlineDeleteButton
          id={`${id}-delete`}
          subject={del.subject}
          label={del.label}
          onArmedChange={setArmed}
          onConfirm={() => {
            onClose();
            del.run();
          }}
        />
      </span>
      <span className={cn('flex', armed && 'hidden')} data-section-edit-reset="">
        {children}
      </span>
    </div>
  );
};

/** Reset to default: a text button, at the default its disabled label (focusable, `aria-disabled`). */
const ResetButton: React.FC<{ id: string; atDefault: boolean; onTextAxis: boolean; onReset: () => void }> = ({ id, atDefault, onTextAxis, onReset }) => (
  <Button
    id={`${id}-reset`}
    type="button"
    variant="on-surface"
    size="ui-small"
    className={cn(onTextAxis && RESET_ON_TEXT_AXIS, atDefault && RESET_AT_DEFAULT)}
    aria-disabled={atDefault || undefined}
    onClick={onReset}
  >
    {ACC_KM_DIALOG_RESET}
  </Button>
);

/** The title of a section's Edit dialog: the name's field. */
const sectionTitle = (id: string, section: SectionEdit, draft: SectionNameDraft) => (
  <SectionNameField id={`${id}-name`} draft={draft} placeholder={section.defaultName} maxLength={section.maxLength} />
);

/** The draft's first order: the shown keys in their order, then every other catalog key in the catalog's order. */
export const pickOrderOf = <K extends string>(catalog: readonly K[], shown: readonly K[]): K[] => [
  ...shown,
  ...catalog.filter((k) => !shown.includes(k)),
];

export interface PickOrderDialogProps<K extends string> {
  id: string;
  open: boolean;
  onClose: () => void;
  title: string;
  /** Where the pick applies, one line. */
  lead: string;
  /** The list's accessible name. */
  listLabel: string;
  /** The broken-rule line while nothing is picked. */
  minError: string;
  /** Every option the surface can show, in the catalog's order. */
  catalog: readonly PickOrderItem<K>[];
  /** What the surface showed when opened, by key, in its order (snapshotted on mount as the draft's baseline). */
  shown: readonly K[];
  /** The surface's default, by key, in its order: what Reset to default brings back. */
  defaults: readonly K[];
  onSave: (keys: K[]) => void;
  onPreview?: (keys: K[]) => void;
  /** The custom module section: the add slot under the list and its composer in place (see the file comment). */
  addCustom?: PickOrderAddCustom;
  /** A row's Remove was pressed: the host drops the item from `catalog` (in its draft, until Save). */
  onRemove?: (key: K) => void;
  /** The host holds an unsaved change the keys do not show (an added or removed row), so Save is ready. */
  pending?: boolean;
  /**
   * Keys whose row cannot be picked up (`PickOrderList`'s `locked`: a view's section on the band's ground): no grip,
   * and they move aside when another row passes them. Unset: every row moves.
   */
  locked?: readonly K[];
  /**
   * The view section the dialog edits (`useSectionEdit()`): its name is the title's field and part of the draft, and the
   * footer starts with its inline delete, then Reset to default (see the file comment). Unset or null (not a view
   * section's Edit dialog: a table's columns on a detail page, the traces table): the title is `title`, no delete.
   */
  section?: SectionEdit | null;
  /** Optional inline-editable dialog title (used for custom view rename inside its Edit sections modal). */
  editableTitle?: EditableDialogTitle | null;
}

export interface PickOrderAddCustom {
  /** The inline composer's accessible group label ("Add custom module"). */
  label: string;
  /** The composer's commit button label. Default "Add". */
  addLabel?: string;
  /** The inline composer, rendered directly beneath the list with no collapsed button step. */
  renderComposer: (composer: PickOrderComposerProps) => React.ReactNode;
}

export interface PickOrderComposerProps {
  /** The inline composer's DOM id (`<dialog id>-composer`); the composer's parts may start with it. */
  frameId: string;
  /**
   * The inline 48px tonal control row (`ADD_SLOT`): `add_2`, then `field`, and an optional compact `trailing` control
   * (`Pick metric` when idle, clear `×` when composing).
   */
  row: (field: React.ReactNode, trailing?: React.ReactNode) => React.ReactNode;
  /** The composer made a row (the host adds it to `catalog`): it joins the list last and checked. */
  onAdded: (key: string) => void;
  /** Registers the composer's commit (returns the newly added key when a valid draft was committed). */
  registerSubmit: (submit: () => string | void) => void;
  /** Registers the composer's clear handler (Escape / scrim clears a dirty draft before closing the dialog). */
  registerClear: (clear: () => void) => void;
  /** Reports whether the composer currently holds a valid preview (`ready`) or typed/picked draft (`dirty`). */
  onDraftChange: (status: { ready: boolean; dirty: boolean }) => void;
  /** Runs the registered commit: what Enter in a field of the composer does. */
  submit: () => void;
  /** Optional commit button label from `addCustom.addLabel`. */
  addLabel?: string;
}

/** The composer, drawn as its own element so it keeps its state while the dialog renders around it. */
const PickOrderComposer: React.FC<PickOrderComposerProps & { render: PickOrderAddCustom['renderComposer'] }> = ({ render, ...composer }) => (
  <>{render(composer)}</>
);

/**
 * The inline 48px tonal row (`ADD_SLOT`): the `add_2` glyph, the composer's describe field, and an optional compact
 * trailing control (`Pick metric` at rest, or clear `×` while composing). Keyboard focus shows the slot's ring through
 * `data-keyboard-focus` (a field matches `:focus-visible` on a click too), as on the page's slot.
 */
const ComposerRow: React.FC<{ children: React.ReactNode; trailing?: React.ReactNode }> = ({ children, trailing }) => {
  const [keyboard, setKeyboard] = useState(false);
  return (
    <div
      className={ADD_SLOT}
      data-pick-order-composer-row=""
      data-keyboard-focus={keyboard ? '' : undefined}
      onFocus={() => setKeyboard(isFocusFromKeyboard())}
      onBlur={() => setKeyboard(false)}
    >
      <Icon aria-hidden size={20} className={ADD_SLOT_GLYPH}>
        add_2
      </Icon>
      {children}
      {trailing && <div className="-me-2 flex shrink-0 items-center gap-1">{trailing}</div>}
    </div>
  );
};

const composerRow = (field: React.ReactNode, trailing?: React.ReactNode) => <ComposerRow trailing={trailing}>{field}</ComposerRow>;

export function PickOrderDialog<K extends string>({
  id,
  open,
  onClose,
  title,
  lead,
  listLabel,
  minError,
  catalog,
  shown,
  defaults,
  onSave,
  onPreview,
  addCustom,
  onRemove,
  pending = false,
  locked,
  section,
  editableTitle,
}: PickOrderDialogProps<K>) {
  const name = useSectionNameDraft(section);
  const titleDraft = useEditableTitleDraft(section ? null : editableTitle);
  const [draft, setDraft] = useState<{ ready: boolean; dirty: boolean }>({ ready: false, dirty: false });
  // The composer's commit and clear handlers: stored in refs so handovers never re-render the dialog.
  const commit = useRef<(() => string | void) | null>(null);
  const clear = useRef<(() => void) | null>(null);
  const registerSubmit = useCallback((run: () => string | void) => {
    commit.current = run;
  }, []);
  const registerClear = useCallback((run: () => void) => {
    clear.current = run;
  }, []);
  const handleDraftChange = useCallback((nextDraft: { ready: boolean; dirty: boolean }) => {
    setDraft((prev) => (prev.ready === nextDraft.ready && prev.dirty === nextDraft.dirty ? prev : nextDraft));
  }, []);
  const submit = useCallback(() => {
    commit.current?.();
  }, []);
  const frameId = `${id}-composer`;
  // Focus hand-offs wait a frame for the part they target to mount; an unmount in between cancels the pending one.
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const afterMount = (run: () => void) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(run);
  };
  const focusSoon = (target: string) => afterMount(() => document.getElementById(target)?.focus({ preventScroll: true }));
  const focusComposerInput = () =>
    afterMount(() => document.getElementById(frameId)?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true }));
  // Track input source while the inline composer is mounted so keyboard focus draws the ring only on keyboard navigation.
  useEffect(() => {
    if (addCustom) trackInput();
  }, [addCustom]);
  // Whenever the inline composer grows past the dialog body's end (user types or picks a metric and the preview card
  // opens, or picks a taller chart), scroll the body once (250ms on the standard curve, instant with reduced motion)
  // just enough to show all of it, never scrolling the inline row out of view. The dialog keeps its top (`keepTop`).
  useEffect(() => {
    if (!addCustom || !open) return;
    const el = document.getElementById(frameId);
    const body = el?.closest<HTMLElement>('[data-dialog-body]');
    if (!el || !body || typeof ResizeObserver === 'undefined') return;
    let height = el.getBoundingClientRect().height;
    let raf = 0;
    let run: { stop: () => void } | null = null;
    const reveal = () => {
      const room = body.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const past = box.bottom - room.bottom;
      const delta = Math.min(past, box.top - room.top);
      if (delta <= 0.5) return;
      const from = body.scrollTop;
      const to = Math.min(from + delta, body.scrollHeight - body.clientHeight);
      run?.stop();
      if (prefersReducedMotion()) body.scrollTop = to;
      else run = animate(from, to, { duration: REVEAL_S, ease: ACC_EASE_STANDARD, onUpdate: (v) => (body.scrollTop = v) });
    };
    const ro = new ResizeObserver(() => {
      const next = el.getBoundingClientRect().height;
      const grew = next > height + 0.5;
      height = next;
      if (!grew) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(reveal);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      run?.stop();
    };
  }, [addCustom, open, frameId]);
  const clearDraft = () => {
    clear.current?.();
    focusComposerInput();
  };
  // The host keys the dialog per opening, so every opening snapshots the committed surface as its baseline.
  const [initialShown] = useState<readonly K[]>(() => [...shown]);
  const [picked, setPicked] = useState<ReadonlySet<K>>(() => new Set(initialShown));
  const [order, setOrder] = useState<readonly K[]>(() => pickOrderOf(catalog.map((c) => c.key), initialShown));
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  // A key the catalog gains while the dialog is open joins the end.
  const listed = [...order, ...catalog.map((c) => c.key).filter((k) => !order.includes(k))];
  const items = listed.flatMap((k) => {
    const item = byKey.get(k);
    return item ? [item] : [];
  });
  const next = listed.filter((k) => picked.has(k));
  const picksChanged = pending || next.join('|') !== initialShown.join('|');
  const picksAtDefault = next.join('|') === defaults.join('|');
  // The section's name, an editable dialog title, or an active inline preview draft all ready Save.
  const titleInvalid = Boolean(titleDraft?.invalid);
  const changed = picksChanged || Boolean(name?.changed) || Boolean(titleDraft?.changed) || draft.ready;
  const atDefault = picksAtDefault && (name?.atDefault ?? true);
  const none = catalog.length > 0 && picked.size === 0 && !draft.ready;

  const reset = () => {
    if (atDefault) return;
    name?.reset();
    if (picksAtDefault) return;
    setPicked(new Set(defaults));
    setOrder(pickOrderOf(catalog.map((c) => c.key), defaults));
    onPreview?.([...defaults]);
  };
  const toggle = (k: K, on: boolean) => {
    const out = new Set(picked);
    if (on) out.add(k);
    else out.delete(k);
    setPicked(out);
    onPreview?.(listed.filter((x) => out.has(x)));
  };
  // The list moves the rows it draws; a stored key the catalog lacks keeps its place.
  const reorder = (visible: K[]) => {
    const queue = [...visible];
    const out = listed.map((k) => (byKey.has(k) ? (queue.shift() ?? k) : k));
    setOrder(out);
    const keys = out.filter((k) => picked.has(k));
    if (keys.join('|') !== next.join('|')) onPreview?.(keys);
  };
  const save = () => {
    if (none || titleInvalid || !changed) return;
    let finalNext = next;
    let didAdd = false;
    if (draft.ready && commit.current) {
      const addedRaw = commit.current();
      if (typeof addedRaw === 'string') {
        const key = addedRaw as K;
        finalNext = [...next.filter((k) => k !== key), key];
        didAdd = true;
      }
    }
    if (picksChanged || didAdd) onSave(finalNext);
    name?.commit();
    titleDraft?.commit();
    onClose();
  };
  // The inline composer added a row: it joins the list last and checked; the inline bar resets ready for another add.
  const added = (raw: string) => {
    const key = raw as K;
    const out = new Set(picked).add(key);
    const nextOrder = [...listed.filter((k) => k !== key), key];
    setPicked(out);
    setOrder(nextOrder);
    onPreview?.(nextOrder.filter((k) => out.has(k)));
    focusSoon(`${id}-${key}`);
  };
  const remove = (key: K) => {
    const out = new Set(picked);
    out.delete(key);
    setPicked(out);
    setOrder(listed.filter((k) => k !== key));
    onRemove?.(key);
    onPreview?.(listed.filter((k) => k !== key && out.has(k)));
    // The row leaves: focus goes to the row now at its place, else the inline composer input.
    const at = items.findIndex((i) => i.key === key);
    const neighbor = items[at + 1] ?? items[at - 1];
    if (neighbor) focusSoon(`${id}-${neighbor.key}`);
    else focusComposerInput();
  };
  // Escape inside the composer clears a dirty draft first (leaving the dialog open); when idle, Escape bubbles to
  // close the dialog. An open select popup handles its own Escape (`defaultPrevented`).
  const frameKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented || isComposing(e)) return;
    if (!draft.dirty) return;
    e.preventDefault();
    e.stopPropagation();
    clearDraft();
  };
  // Dialog dismiss (Escape outside composer, or scrim press): clear a dirty inline draft first, then close on the next.
  const dismiss = draft.dirty ? clearDraft : onClose;
  const canDeleteSection = Boolean(section && !section.delete.disabled);
  const resetButton = <ResetButton id={id} atDefault={atDefault} onTextAxis={!canDeleteSection} onReset={reset} />;

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={dismiss}
      width={560}
      keepTop
      title={section && name ? section.name : titleDraft && editableTitle ? editableTitle.value : title}
      titleContent={
        section && name ? (
          sectionTitle(id, section, name)
        ) : titleDraft && editableTitle ? (
          <EditableTitleField
            id={`${id}-title-input`}
            draft={titleDraft}
            ariaLabel={editableTitle.label}
            placeholder={editableTitle.placeholder}
            maxLength={editableTitle.maxLength ?? 60}
          />
        ) : undefined
      }
      lead={<p>{lead}</p>}
      onSubmit={save}
      actions={
        <>
          {canDeleteSection && section ? (
            <SectionEditFooterStart id={id} section={section} onClose={onClose}>
              {resetButton}
            </SectionEditFooterStart>
          ) : (
            resetButton
          )}
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${id}-save`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={none || titleInvalid || !changed}
            aria-describedby={none ? `${id}-why` : undefined}
          >
            {BUTTON_SAVE}
          </Button>
        </>
      }
    >
      {/* One block, so the broken-rule line sits 4px under the list, not the body's gap away. */}
      <div className="flex flex-col">
        <PickOrderList
          id={id}
          items={items}
          picked={picked}
          onToggle={toggle}
          onReorder={reorder}
          label={listLabel}
          onRemove={onRemove ? remove : undefined}
          locked={locked}
        />
        <FieldHelp id={`${id}-why`} error={none ? minError : undefined} />
        {addCustom && (
          // Directly inline under the list with no collapsed button step and no container frame: the 48px tonal row is
          // always live and ready; compact pickers, Add and the dashed preview card appear below only while composing.
            <div
              id={frameId}
              role="group"
              aria-label={addCustom.label}
              data-pick-order-add-custom=""
              data-pick-order-composer=""
              data-sdk-own-escape={draft.dirty ? '' : undefined}
              onKeyDown={frameKeyDown}
              className={cn('mt-4 flex min-w-0 flex-col', draft.ready ? COMPOSER_END_ROOM : 'pb-1')}
            >
            <PickOrderComposer
              render={addCustom.renderComposer}
              frameId={frameId}
              row={composerRow}
              onAdded={added}
              registerSubmit={registerSubmit}
              registerClear={registerClear}
              onDraftChange={handleDraftChange}
              submit={submit}
              addLabel={addCustom.addLabel}
            />
          </div>
        )}
      </div>
    </FormDialog>
  );
}

/**
 * The Edit dialog of a view section whose body has none of its own (Fleet map, Needs attention, a block, an extension's
 * module): `PickOrderDialog`'s frame with the name alone. The title is the name's field, with no lead and no
 * list; the footer is the section dialog's: the inline delete, Reset to default (the default name), then Cancel and a tonal
 * Save, ready once the name changed. The host keys it per opening.
 */
export const SectionNameDialog: React.FC<{ id: string; open: boolean; onClose: () => void; section: SectionEdit }> = ({ id, open, onClose, section }) => {
  const name = useSectionNameDraft(section)!;
  const canDeleteSection = !section.delete.disabled;
  const resetButton = <ResetButton id={id} atDefault={name.atDefault} onTextAxis={!canDeleteSection} onReset={name.reset} />;
  const save = () => {
    if (!name.changed) return;
    name.commit();
    onClose();
  };
  return (
    <FormDialog
      id={id}
      open={open}
      onClose={onClose}
      width={560}
      keepTop
      title={section.name}
      titleContent={sectionTitle(id, section, name)}
      onSubmit={save}
      actions={
        <>
          {canDeleteSection ? (
            <SectionEditFooterStart id={id} section={section} onClose={onClose}>
              {resetButton}
            </SectionEditFooterStart>
          ) : (
            resetButton
          )}
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${id}-save`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={!name.changed}
          >
            {BUTTON_SAVE}
          </Button>
        </>
      }
    />
  );
};
