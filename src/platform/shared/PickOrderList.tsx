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
 * The pick-and-order list: every option of a set as one row of a list
 * view, hairlines only between rows (no card treatment per item), its grip and then its check at the row's end as on Manager onboarding's sections list
 * (`AccManagerSectionsList`). The check picks what shows; a drag on the row or its grip, or the arrow keys, Home and End on
 * the grip, set the order; Escape cancels a drag. A row's name rests in full ink while checked and muted while not. A row
 * acts, so hover paints the state layer 8px past the content in the row highlight's shape and hides the two hairlines it
 * touches (`ACC_GRID_ROW`).
 *
 * The list is controlled: `items` come in the list's order, `onReorder` hears each finished move. While a row is held the
 * list keeps its own draft (the rows open the slot under the pointer on the spring), no row lights under the pointer, and a
 * lifted copy follows the pointer on a float above any dialog (`GHOST`). Near the edge of a scrolling dialog body the drag
 * scrolls it. Touch drags from the grip only, so a swipe on a row still scrolls. The drag, the keys, the glide, the
 * scrolling, the sound and the announcements are the SDK's (`useReorder`, preset `pickOrder`).
 *
 * `locked` (optional) names rows that cannot be picked up (Builder's Agents, on the band's ground, in the view's Edit
 * dialog): they keep their check and have no grip, a press or a key on them moves nothing, and they move aside when
 * another row passes them, in both directions (the SDK's `disabled`), as the section does on the page.
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { cn } from '../../lib/utils.ts';
import { DIVIDER_BELOW } from '../../ui/foundation/Divider.tsx';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { ACC_FLOAT_SURFACE } from '../../ui/shared/elevation.ts';
import { ACC_FOCUS_RING, ACC_GRID_ROW, ACC_HOVER_LAYER, ACC_ROW_BLEED_FULL, ACC_ROW_SHAPE } from '../../ui/shared/hoverInk.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { useReorder } from '../../sdk/react/useReorder.ts';
import { GripIcon, REORDER_GHOST, REORDER_GRABBING, useCardFeedback } from '../../sdk/patterns/connected-cards/reorderParts.tsx';
import { ACC_STATUS_MOVE_HINT, ACC_STATUS_MOVE_TIP, accStatusMove, accStatusMoved } from '../../copy.ts';

export interface PickOrderItem<K extends string = string> {
  key: K;
  label: string;
  /** Muted at the row's end, before the grip: what the option reads today (a metric's figure). */
  meta?: React.ReactNode;
  /**
   * Optional hover-revealed Configure/Edit action before Remove and the grip (used by `CustomSectionDialog` so a
   * person can tweak a module's chart, breakdown, width or title in place). Unset: no control.
   */
  editLabel?: string;
  /**
   * The option can leave the list (a custom module the person added): the row gains an icon-only Remove before its
   * grip, named by this label ("Remove Spend by model") and shown on the row's hover or focus. Unset: no control.
   */
  removeLabel?: string;
  /**
   * The Remove control's glyph: an icon font name, or a glyph element (`HeaderIconButton` sizes it). Default `close`
   * (take a module out of the list); the inline delete's idle trash (`InlineDeleteGlyph`) for a row whose Remove deletes
   * the thing itself (a view's section), so it looks as the section header's Delete does.
   */
  removeIcon?: string | React.ReactElement<{ size?: number }>;
}

export interface PickOrderListProps<K extends string> {
  /** Each check's id is `<id>-<key>`, each grip's `<id>-move-<key>`. */
  id: string;
  /** Every option, in the list's order. */
  items: readonly PickOrderItem<K>[];
  picked: ReadonlySet<K>;
  onToggle: (key: K, on: boolean) => void;
  /** A finished move: every key in its new order, and the key that moved. */
  onReorder: (order: K[], moved: K) => void;
  /** The list's accessible name. */
  label: string;
  /** A row's Edit action was pressed (only rows with an `editLabel` draw it). */
  onEdit?: (key: K) => void;
  /** A row's Remove was pressed (only rows with a `removeLabel` draw it). */
  onRemove?: (key: K) => void;
  /**
   * Rows that cannot be picked up (a view's section on the band's ground, Builder's Agents): drawn in the list's order
   * with their check and no grip, and no drag starts on them. Another row passes them in both directions, and they move
   * aside for it. `onReorder` hears every key. Unset: every row moves.
   */
  locked?: readonly K[];
}

/**
 * A row: the UI kit one-line list item, 56px, so 16px over and under the name, its text on the content edges and its box 8px past them, in the row
 * highlight's shape.
 */
const ROW = `group/pick-row flex min-h-14 items-center gap-3 ${ACC_ROW_BLEED_FULL} ${ACC_ROW_SHAPE}`;
/**
 * A row's Remove: hidden at rest, shown while the pointer is on the row or focus is in it, and always on a touch screen
 * (an icon-only row action rests hidden). It keeps its 36px slot, so nothing moves.
 */
const REMOVE_REVEAL =
  'flex shrink-0 items-center opacity-0 transition-opacity duration-150 group-hover/pick-row:opacity-100 group-focus-within/pick-row:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none';
/** A row at rest acts: the state layer on hover and press, hiding the hairlines it touches. */
const ROW_ACTS = `${ACC_HOVER_LAYER} ${ACC_GRID_ROW}`;
const GRIP =
  'flex size-8 items-center justify-center rounded-full cursor-grab touch-none text-ui-on-surface transition-colors duration-150 hover:bg-ui-surface-dim motion-reduce:transition-none';

interface RowProps<K extends string> {
  item: PickOrderItem<K>;
  checked: boolean;
  boxId?: string;
  lifted?: boolean;
  /** A row is held somewhere in the list: no row lights under the pointer. */
  dragging?: boolean;
  /** The held row's own slot: kept in the flow, drawn by the lifted copy. */
  holding?: boolean;
  onToggle?: (on: boolean) => void;
  onEdit?: () => void;
  editId?: string;
  onRemove?: () => void;
  removeId?: string;
  onRowPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  /** The row cannot be picked up (`locked`): no grip and no grip slot, the check keeps the row's end. */
  locked?: boolean;
  grip?: {
    id: string;
    describedBy: string;
    pressed: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  };
}

function PickRow<K extends string>({ item, checked, boxId, lifted = false, dragging = false, holding = false, onToggle, onEdit, editId, onRemove, removeId, onRowPointerDown, locked = false, grip }: RowProps<K>) {
  return (
    <div
      data-pick-row={lifted ? undefined : item.key}
      data-pick-locked={locked ? '' : undefined}
      data-checked={checked ? 'true' : 'false'}
      onPointerDown={onRowPointerDown}
      className={cn(ROW, lifted ? ACC_FLOAT_SURFACE : !dragging && ROW_ACTS, holding && 'opacity-0')}
    >
      {/* The name is the list item's title, Body L; a figure is its supporting text, Body M muted, on the name's baseline. */}
      <label htmlFor={boxId} className="flex min-w-0 flex-1 cursor-pointer select-none items-baseline justify-between gap-3 body-large">
        <span
          data-pick-label=""
          className={cn(
            'min-w-0 transition-colors duration-150 motion-reduce:transition-none',
            checked ? 'text-ui-on-surface' : 'text-ui-on-surface-variant',
          )}
        >
          {item.label}
        </span>
        {item.meta != null && item.meta !== '' && (
          <span data-pick-meta="" className="shrink-0 body-medium tabular-nums text-ui-on-surface-variant">
            {item.meta}
          </span>
        )}
      </label>
      <div className="flex shrink-0 items-center gap-0.5">
        {item.editLabel &&
          (editId ? (
            <span className={REMOVE_REVEAL} data-pick-edit-slot="">
              <HeaderIconButton id={editId} icon="edit" label={item.editLabel} data-pick-edit={item.key} onClick={onEdit} />
            </span>
          ) : (
            <span aria-hidden className="size-9 shrink-0" />
          ))}
        {item.removeLabel &&
          (removeId ? (
            // Its own slot, so a press on it never starts a drag or toggles the check.
            <span className={REMOVE_REVEAL} data-pick-remove-slot="">
              <HeaderIconButton id={removeId} icon={item.removeIcon ?? 'close'} label={item.removeLabel} data-pick-remove={item.key} onClick={onRemove} />
            </span>
          ) : (
            // The lifted copy keeps the slot's width, with nothing in it to press.
            <span aria-hidden className="size-9 shrink-0" />
          ))}
        {grip ? (
          <span className="flex shrink-0 items-center" data-pick-grip-slot="">
            {/* An icon-only control names itself on hover and focus: the grip says its gesture, as
                the Key metrics cards' and the Home sections' grips do. Held, it says nothing. */}
            <Tooltip content={ACC_STATUS_MOVE_TIP} disabled={dragging || grip.pressed}>
              <button
                id={grip.id}
                type="button"
                aria-label={accStatusMove(item.label)}
                aria-pressed={grip.pressed || undefined}
                aria-describedby={grip.describedBy}
                data-pick-grip={item.key}
                onPointerDown={grip.onPointerDown}
                onKeyDown={grip.onKeyDown}
                className={cn(GRIP, ACC_FOCUS_RING)}
              >
                <GripIcon size={18} />
              </button>
            </Tooltip>
          </span>
        ) : locked ? null : (
          <span className="flex size-8 shrink-0 items-center justify-center text-ui-on-surface">
            <GripIcon size={18} />
          </span>
        )}
        {/* The check's 36px target pulls back 8px, so its 20px box sits on the content edge (the tables' rule). */}
        <span className="-me-2 flex shrink-0 items-center" data-pick-check-slot="">
          <Checkbox
            id={boxId}
            size="s"
            checked={checked}
            tabIndex={lifted ? -1 : undefined}
            aria-label={lifted ? item.label : undefined}
            onChange={(on) => onToggle?.(on)}
          />
        </span>
      </div>
    </div>
  );
}

const NO_LOCKED: readonly never[] = [];

export function PickOrderList<K extends string>({ id, items, picked, onToggle, onReorder, label, onEdit, onRemove, locked = NO_LOCKED }: PickOrderListProps<K>) {
  const hintId = useId();
  const feedback = useCardFeedback();
  const byKey = new Map(items.map((item) => [item.key, item]));
  const labels = useRef(byKey);
  // The locked rows stay reorder items, so they move aside for a row that passes them; the engine never picks them up.
  const lockedNow = useRef(locked);
  useLayoutEffect(() => {
    labels.current = byKey;
    lockedNow.current = locked;
  });
  const listRef = useRef<HTMLUListElement | null>(null);
  const liftedEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const [lifted, setLifted] = useState<{ key: K; width: number } | null>(null);
  const moved = (say: { key: string; position: number; total: number }) => accStatusMoved(labels.current.get(say.key as K)?.label ?? say.key, say.position, say.total);

  const { order, draft, itemProps, handleProps, reorder } = useReorder({
    preset: 'pickOrder',
    // Touch drags from the grip only (rows refuse it), whose `touch-none` already lifts it with no hold.
    hold: false,
    value: items.map((item) => item.key),
    onValueChange: (next, details) => onReorder(next as K[], details.key as K),
    disabled: (key) => lockedNow.current.includes(key as K),
    feedback,
    label: (key) => labels.current.get(key as K)?.label,
    announce: (text) => {
      if (liveEl.current && text) liveEl.current.textContent = text;
    },
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    preview: { adopt: true, of: () => liftedEl.current, onRemove: () => setLifted(null) },
    onDrag: (event) => {
      if (event.phase !== 'lift') return;
      const row = listRef.current?.querySelector(`[data-pick-option="${CSS.escape(event.key)}"]`);
      const box = row?.getBoundingClientRect();
      if (box) flushSync(() => setLifted({ key: event.key as K, width: box.width }));
    },
  });

  const keys = (order as K[]).filter((k) => byKey.has(k));
  // A row is held from the lift to the release; with no landing glide its slot shows again at the release.
  const dragKey = (draft?.pointer && draft.phase === 'moving' ? draft.key : null) as K | null;
  /** A press on a row (mouse or pen, not on its grip or check) or on its grip (any pointer) starts a drag. */
  const press = (k: K, fromGrip: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    if (!fromGrip && (e.pointerType === 'touch' || (e.target as HTMLElement | null)?.closest('[data-pick-grip-slot], [data-pick-check-slot], [data-pick-remove-slot], [data-pick-edit-slot]'))) return;
    reorder.pointerdown(e.nativeEvent, k, e.currentTarget);
    if (fromGrip) e.preventDefault();
  };
  const liftedItem = lifted ? byKey.get(lifted.key) : undefined;
  return (
    <div className="flex w-full flex-col" data-pick-order="">
      <ul ref={listRef} aria-label={label} className="relative flex w-full flex-col">
        {keys.map((k, i) => {
          const item = byKey.get(k)!;
          const { onKeyDown } = handleProps(k) as { onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void };
          const isLocked = locked.includes(k);
          return (
            // Hairlines run only between two rows: none over the first, none under the last.
            <li
              key={k}
              {...itemProps(k, {
                className: cn('list-none', i < keys.length - 1 && DIVIDER_BELOW),
                'data-pick-option': k,
              })}
            >
              <PickRow
                item={item}
                boxId={`${id}-${k}`}
                checked={picked.has(k)}
                dragging={dragKey !== null}
                holding={dragKey === k}
                onToggle={(on) => onToggle(k, on)}
                onEdit={onEdit ? () => onEdit(k) : undefined}
                editId={`${id}-edit-${k}`}
                onRemove={onRemove ? () => onRemove(k) : undefined}
                removeId={`${id}-remove-${k}`}
                // A locked row moves aside for the others, but no drag starts on it.
                locked={isLocked}
                onRowPointerDown={isLocked ? undefined : press(k, false)}
                grip={
                  isLocked
                    ? undefined
                    : {
                        id: `${id}-move-${k}`,
                        describedBy: hintId,
                        pressed: dragKey === k,
                        onPointerDown: press(k, true),
                        onKeyDown,
                      }
                }
              />
            </li>
          );
        })}
      </ul>
      <span id={hintId} className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-pick-live="" />
      {lifted &&
        liftedItem &&
        createPortal(
          <div ref={liftedEl} aria-hidden data-pick-lifted="" className={REORDER_GHOST} style={{ width: lifted.width }}>
            <PickRow item={liftedItem} checked={picked.has(lifted.key)} lifted />
          </div>,
          document.body,
        )}
    </div>
  );
}
